import {
  defineOracle,
  type ConsultResult,
  type Oracle,
  type OracleContext,
} from "prompt-effect";
import type Anthropic from "@anthropic-ai/sdk";
import {
  splitSystemMessages,
  toAnthropicMessages,
  toAnthropicTools,
} from "./messages.js";

export interface AnthropicOracleOptions {
  client: Anthropic;
  model: string;
  maxTokens?: number;
}

export function createAnthropicOracle(
  options: AnthropicOracleOptions,
): Oracle {
  const { client, model, maxTokens = 4096 } = options;

  return defineOracle({
    async consult(context: OracleContext): Promise<ConsultResult> {
      const { messages, request, tools, signal } = context;
      const { system, conversation } = splitSystemMessages(messages);
      const { tools: apiTools, respondToolName } = toAnthropicTools(
        tools,
        request.schema,
      );

      const response = await client.messages.create(
        {
          model,
          max_tokens: maxTokens,
          ...(system ? { system } : {}),
          messages: toAnthropicMessages(conversation),
          ...(apiTools.length > 0 ? { tools: apiTools } : {}),
        },
        { signal },
      );

      return toConsultResult(response.content, respondToolName);
    },
  });
}

function toConsultResult(
  content: Anthropic.Messages.ContentBlock[],
  respondToolName?: string,
): ConsultResult {
  const textParts: string[] = [];
  const toolUses: Array<{ id: string; name: string; input: unknown }> = [];

  for (const block of content) {
    if (block.type === "text") {
      textParts.push(block.text);
      continue;
    }

    if (block.type === "tool_use") {
      toolUses.push({
        id: block.id,
        name: block.name,
        input: block.input,
      });
    }
  }

  if (respondToolName) {
    const respondCall = toolUses.find((call) => call.name === respondToolName);
    if (respondCall) {
      return {
        type: "result",
        content: respondCall.input as object,
      };
    }
  }

  if (toolUses.length > 0) {
    return {
      type: "tool_calls",
      calls: toolUses.map((call) => ({
        id: call.id,
        name: call.name,
        arguments: call.input,
      })),
    };
  }

  return {
    type: "result",
    content: textParts.join(""),
  };
}
