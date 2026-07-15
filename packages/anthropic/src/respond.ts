import type { JSONSchema, ToolDefinition } from "prompt-effect";
import type Anthropic from "@anthropic-ai/sdk";

const RESPOND_TOOL_BASE = "_respond";

export type AnthropicTool = Anthropic.Messages.Tool;

export function isRespondToolName(name: string): boolean {
  return name === RESPOND_TOOL_BASE || /^_respond_\d+$/.test(name);
}

export function resolveRespondToolName(
  tools: readonly ToolDefinition[],
): string {
  let name = RESPOND_TOOL_BASE;
  let suffix = 2;

  while (tools.some((tool) => tool.name === name)) {
    name = `${RESPOND_TOOL_BASE}_${suffix}`;
    suffix += 1;
  }

  return name;
}

export function createRespondTool(
  name: string,
  schema: JSONSchema,
): AnthropicTool {
  return {
    name,
    description:
      "Submit the final structured response. Call this when you have the answer.",
    input_schema: toInputSchema(schema),
  };
}

function toInputSchema(schema: JSONSchema): Anthropic.Messages.Tool.InputSchema {
  if (schema.type === "object") {
    return schema as Anthropic.Messages.Tool.InputSchema;
  }

  return {
    type: "object",
    properties: schema.properties ?? {},
    required: schema.required,
    additionalProperties: schema.additionalProperties,
  };
}
