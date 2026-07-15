import type { AskRequest } from "./effects/ask.js";
import type { Message } from "./session.js";
import type { Session } from "./session.js";
import type { ToolDefinition } from "./tool.js";

export interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export type ResultContent = string | object;

export type ConsultResult =
  | { type: "result"; content: ResultContent }
  | { type: "tool_calls"; calls: readonly ToolCall[] };

export interface OracleContext {
  session: Session;
  request: AskRequest;
  messages: Message[];
  tools: readonly ToolDefinition[];
  signal?: AbortSignal;
}

export interface Oracle {
  consult(context: OracleContext): Promise<ConsultResult>;
}

export function defineOracle(oracle: Oracle): Oracle {
  return oracle;
}

function isConsultResult(value: object): value is ConsultResult {
  return "type" in value && (value.type === "result" || value.type === "tool_calls");
}

function normalizeConsultResult(
  result: string | object | ConsultResult,
): ConsultResult {
  if (typeof result === "string") {
    return { type: "result", content: result };
  }

  if (isConsultResult(result)) {
    return result;
  }

  return { type: "result", content: result };
}

/**
 * Deterministic oracle for tests and local development.
 */
export function mockOracle(
  responder: (
    prompt: string,
    context: OracleContext,
  ) =>
    | string
    | object
    | ConsultResult
    | Promise<string | object | ConsultResult>,
): Oracle {
  return defineOracle({
    async consult(context) {
      const result = await responder(context.request.prompt, context);
      return normalizeConsultResult(result);
    },
  });
}
