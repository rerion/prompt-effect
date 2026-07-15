import type { Message, ToolDefinition } from "prompt-effect";
import type { JSONSchema } from "prompt-effect";
import type Anthropic from "@anthropic-ai/sdk";
import {
  createRespondTool,
  resolveRespondToolName,
  type AnthropicTool,
} from "./respond.js";

type AnthropicContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string };

type AnthropicMessageParam = {
  role: "user" | "assistant";
  content: string | AnthropicContentBlock[];
};

export function splitSystemMessages(messages: readonly Message[]): {
  system?: string;
  conversation: Message[];
} {
  const systemParts: string[] = [];
  const conversation: Message[] = [];

  for (const message of messages) {
    if (message.role === "system") {
      systemParts.push(message.content);
      continue;
    }

    conversation.push(message);
  }

  return {
    system: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    conversation,
  };
}

export function toAnthropicMessages(
  messages: readonly Message[],
): AnthropicMessageParam[] {
  const result: AnthropicMessageParam[] = [];
  let pendingToolResults: AnthropicContentBlock[] = [];

  const flushToolResults = () => {
    if (pendingToolResults.length === 0) {
      return;
    }

    result.push({
      role: "user",
      content: pendingToolResults,
    });
    pendingToolResults = [];
  };

  for (const message of messages) {
    switch (message.role) {
      case "user":
        flushToolResults();
        result.push({ role: "user", content: message.content });
        break;
      case "assistant": {
        flushToolResults();

        if (message.toolCalls?.length) {
          const content: AnthropicContentBlock[] = [];

          if (message.content) {
            content.push({ type: "text", text: message.content });
          }

          for (const call of message.toolCalls) {
            content.push({
              type: "tool_use",
              id: call.id,
              name: call.name,
              input: call.arguments ?? {},
            });
          }

          result.push({ role: "assistant", content });
        } else {
          result.push({ role: "assistant", content: message.content });
        }
        break;
      }
      case "tool":
        pendingToolResults.push({
          type: "tool_result",
          tool_use_id: message.toolCallId,
          content: message.content,
        });
        break;
    }
  }

  flushToolResults();
  return result;
}

export function toAnthropicTools(
  tools: readonly ToolDefinition[],
  schema?: JSONSchema,
): { tools: AnthropicTool[]; respondToolName?: string } {
  const apiTools: AnthropicTool[] = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: {
      type: "object",
      properties: tool.parameters?.properties ?? {},
      required: tool.parameters?.required,
      additionalProperties: tool.parameters?.additionalProperties,
    },
  }));

  if (!schema) {
    return { tools: apiTools };
  }

  const respondToolName = resolveRespondToolName(tools);
  apiTools.push(createRespondTool(respondToolName, schema));

  return { tools: apiTools, respondToolName };
}
