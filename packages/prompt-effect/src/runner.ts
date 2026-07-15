import { isAskEffect, type AskEffect, type AskRequest } from "./effects/ask.js";
import {
  invokeSessionEnd,
  invokeSessionStart,
  type Middleware,
  type RunContext,
} from "./middleware.js";
import type { ConsultResult, Oracle } from "./oracle.js";
import { parseResponse, validateAgainstSchema } from "./schema.js";
import { Session, type Message } from "./session.js";
import { type Tool } from "./tool.js";

export type { RunContext } from "./middleware.js";

export interface RunOptions {
  signal?: AbortSignal;
}

export interface RunnerOptions {
  oracle: Oracle;
  systemPrompt?: string;
  middleware?: Middleware[];
  onError?: (error: unknown, context: RunContext) => void;
}

type Yielded = AskEffect | Generator<Yielded, unknown, unknown>;

export type Procedure<TInput, TOutput> = (
  input: TInput,
) => Generator<Yielded, TOutput, unknown>;

const MAX_TOOL_ROUNDS = 32;

function isGenerator(
  value: unknown,
): value is Generator<Yielded, unknown, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof (value as Generator).next === "function" &&
    typeof (value as Generator).throw === "function"
  );
}

function buildMessages(session: Session, request: AskRequest): Message[] {
  const messages: Message[] = [];

  if (session.systemPrompt) {
    messages.push({ role: "system", content: session.systemPrompt });
  }

  if (!request.noHistory) {
    messages.push(...session.messages);
  }

  if (request.instructions) {
    messages.push({ role: "system", content: request.instructions });
  }

  messages.push({ role: "user", content: request.prompt });

  return messages;
}

function serializeToolResult(output: unknown): string {
  if (typeof output === "string") {
    return output;
  }

  return JSON.stringify(output);
}

function finalizeResult(
  content: string | object,
  schema: AskRequest["schema"],
): unknown {
  if (!schema) {
    return typeof content === "string" ? content : JSON.stringify(content);
  }

  if (typeof content === "string") {
    return parseResponse(content, schema);
  }

  validateAgainstSchema(content, schema);
  return content;
}

function serializeForSession(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

export class Runner {
  readonly oracle: Oracle;
  readonly systemPrompt?: string;
  readonly middleware: Middleware[];
  readonly onError?: (error: unknown, context: RunContext) => void;

  constructor(options: RunnerOptions) {
    this.oracle = options.oracle;
    this.systemPrompt = options.systemPrompt;
    this.middleware = options.middleware ?? [];
    this.onError = options.onError;
  }

  async run<TInput, TOutput>(
    procedure: Procedure<TInput, TOutput>,
    input: TInput,
    options: RunOptions = {},
  ): Promise<TOutput> {
    const session = new Session({ systemPrompt: this.systemPrompt });
    const context: RunContext = {
      session,
      input,
      signal: options.signal,
    };

    await invokeSessionStart(this.middleware, context);

    const generator = procedure(input);
    const result = await this.interpret(generator, context);

    await invokeSessionEnd(this.middleware, { ...context, result });

    return result;
  }

  private async interpret<TOutput>(
    generator: Generator<Yielded, TOutput, unknown>,
    context: RunContext,
  ): Promise<TOutput> {
    let step = generator.next();

    while (!step.done) {
      const value = step.value;

      if (isGenerator(value)) {
        const nested = await this.interpret(value, context);
        step = generator.next(nested);
        continue;
      }

      if (!isAskEffect(value)) {
        throw new TypeError(
          `Unknown effect yielded by procedure: ${String(value)}`,
        );
      }

      let response: unknown;
      try {
        response = await this.dispatchAsk(value, context);
      } catch (error) {
        this.onError?.(error, context);
        step = generator.throw(error);
        continue;
      }

      step = generator.next(response);
    }

    return step.value;
  }

  private async dispatchAsk(
    request: AskRequest,
    context: RunContext,
    index = 0,
  ): Promise<unknown> {
    if (index === this.middleware.length) {
      return this.executeAsk(request, context);
    }

    const layer = this.middleware[index];
    if (!layer) {
      return this.executeAsk(request, context);
    }

    if (!layer.handle) {
      return this.dispatchAsk(request, context, index + 1);
    }

    let response: unknown;

    await layer.handle(request, async (nextRequest) => {
      response = await this.dispatchAsk(nextRequest, context, index + 1);
    });

    if (response === undefined) {
      throw new Error(
        `Middleware at index ${index} did not call next() for ask: ${request.prompt}`,
      );
    }

    return response;
  }

  private async executeAsk(
    request: AskRequest,
    context: RunContext,
  ): Promise<unknown> {
    const { session, signal } = context;
    const messages = buildMessages(session, request);
    const tools = request.tools ?? [];
    const toolMap = new Map(tools.map((tool) => [tool.name, tool]));

    session.addUserMessage(request.prompt);

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const result = await this.oracle.consult({
        session,
        request,
        messages,
        tools,
        signal,
      });

      if (result.type === "result") {
        const response = finalizeResult(result.content, request.schema);

        session.addAssistantMessage(serializeForSession(response));
        return response;
      }

      await this.executeToolCalls(result, messages, toolMap);
    }

    throw new Error(
      `Tool call loop exceeded ${MAX_TOOL_ROUNDS} rounds for ask: ${request.prompt}`,
    );
  }

  private async executeToolCalls(
    result: Extract<ConsultResult, { type: "tool_calls" }>,
    messages: Message[],
    toolMap: Map<string, Tool>,
  ): Promise<void> {
    messages.push({
      role: "assistant",
      content: "",
      toolCalls: result.calls,
    });

    for (const call of result.calls) {
      const tool = toolMap.get(call.name);
      if (!tool) {
        throw new Error(`Unknown tool: ${call.name}`);
      }

      let output: unknown;

      try {
        if (tool.parameters) {
          validateAgainstSchema(call.arguments, tool.parameters);
        }

        output = await tool.execute(call.arguments);
      } catch (error) {
        output = {
          error: error instanceof Error ? error.message : String(error),
        };
      }

      messages.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: serializeToolResult(output),
      });
    }
  }
}

export function createRunner(options: RunnerOptions): Runner {
  return new Runner(options);
}
