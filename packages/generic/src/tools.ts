import {
  SchemaValidationError,
  validateAgainstSchema,
  validateResponse,
  type ConsultResult,
  type JSONSchema,
  type ToolCall,
  type ToolDefinition,
} from "prompt-effect";
import {
  appendToolsInstruction,
  buildToolFixPrompt,
} from "./prompt.js";

export class ToolResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolResponseError";
  }
}

export type ToolResponse =
  | { type: "tool_calls"; calls: ToolCall[] }
  | { type: "result"; content: string | object };

interface RawToolCall {
  name?: unknown;
  arguments?: unknown;
}

export function parseToolResponse(response: string): ToolResponse {
  let parsed: unknown;

  try {
    parsed = JSON.parse(response.trim());
  } catch {
    throw new ToolResponseError("Response is not valid JSON");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ToolResponseError(
      "Response must be a JSON object with either tool_calls or result",
    );
  }

  const record = parsed as {
    tool_calls?: unknown;
    result?: unknown;
  };

  const hasToolCalls = "tool_calls" in record;
  const hasResult = "result" in record;

  if (hasToolCalls === hasResult) {
    throw new ToolResponseError(
      "Response must contain exactly one of tool_calls or result",
    );
  }

  if (hasToolCalls) {
    const calls = record.tool_calls;
    if (!Array.isArray(calls) || calls.length === 0) {
      throw new ToolResponseError("tool_calls must be a non-empty array");
    }

    const toolCalls: ToolCall[] = [];

    for (const [index, call] of calls.entries()) {
      if (typeof call !== "object" || call === null) {
        throw new ToolResponseError("Each tool call must be an object");
      }

      const { name, arguments: args } = call as RawToolCall;
      if (typeof name !== "string") {
        throw new ToolResponseError("Each tool call must have a name");
      }

      toolCalls.push({
        id: `call_${index + 1}`,
        name,
        arguments: args ?? {},
      });
    }

    return { type: "tool_calls", calls: toolCalls };
  }

  const content = record.result;
  if (typeof content !== "string" && (typeof content !== "object" || content === null)) {
    throw new ToolResponseError("result must be a string or object");
  }

  return { type: "result", content };
}

function finalizeToolResult(
  content: string | object,
  schema?: JSONSchema,
): string | object {
  if (!schema) {
    return content;
  }

  if (typeof content === "string") {
    validateResponse(content, schema);
    return content;
  }

  validateAgainstSchema(content, schema);
  return content;
}

export async function consultWithTools(
  oracle: (prompt: string) => Promise<string>,
  basePrompt: string,
  tools: readonly ToolDefinition[],
  schema: JSONSchema | undefined,
  maxRetries: number,
): Promise<ConsultResult> {
  let prompt = appendToolsInstruction(basePrompt, tools, schema);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await oracle(prompt);

    try {
      const parsed = parseToolResponse(response);

      if (parsed.type === "tool_calls") {
        return { type: "tool_calls", calls: parsed.calls };
      }

      const content = finalizeToolResult(parsed.content, schema);
      return { type: "result", content };
    } catch (error) {
      if (attempt === maxRetries) {
        throw error;
      }

      const message =
        error instanceof ToolResponseError || error instanceof SchemaValidationError
          ? error.message
          : String(error);

      prompt = buildToolFixPrompt(
        basePrompt,
        tools,
        schema,
        response,
        message,
      );
    }
  }

  throw new Error("Tool consult failed unexpectedly");
}
