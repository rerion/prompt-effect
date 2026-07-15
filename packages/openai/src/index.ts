import {
  defineOracle,
  type ConsultResult,
  type Oracle,
  type OracleContext,
} from "prompt-effect";
import type OpenAI from "openai";
import { toOpenAIMessages, toOpenAITools } from "./messages.js";

export interface OpenAIOracleOptions {
  client: OpenAI;
  model: string;
}

export function createOpenAIOracle(
  options: OpenAIOracleOptions,
): Oracle {
  const { client, model } = options;

  return defineOracle({
    async consult(context: OracleContext): Promise<ConsultResult> {
      const { messages, request, tools, signal } = context;

      const response = await client.chat.completions.create(
        {
          model,
          messages: toOpenAIMessages(messages),
          ...(tools.length > 0 ? { tools: toOpenAITools(tools) } : {}),
          ...(request.schema
            ? {
                response_format: {
                  type: "json_schema",
                  json_schema: {
                    name: "response",
                    schema: request.schema,
                    strict: true,
                  },
                },
              }
            : {}),
        },
        { signal },
      );

      const message = response.choices[0]?.message;
      if (!message) {
        throw new Error("OpenAI returned no message");
      }

      if (message.tool_calls?.length) {
        const calls = message.tool_calls.flatMap((call) => {
          if (call.type !== "function") {
            return [];
          }

          return [
            {
              id: call.id,
              name: call.function.name,
              arguments: parseToolArguments(call.function.arguments),
            },
          ];
        });

        if (calls.length > 0) {
          return { type: "tool_calls", calls };
        }
      }

      return {
        type: "result",
        content: message.content ?? "",
      };
    },
  });
}

function parseToolArguments(argumentsJson: string): unknown {
  try {
    return JSON.parse(argumentsJson);
  } catch {
    return argumentsJson;
  }
}
