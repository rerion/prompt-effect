import {
  defineOracle,
  type ConsultResult,
  type Oracle,
  type OracleContext,
} from "prompt-effect";
import type { GenerateContentResponse, GoogleGenAI } from "@google/genai";
import {
  splitSystemMessages,
  toGeminiContents,
  toGeminiTools,
} from "./messages.js";

export interface GeminiOracleOptions {
  client: GoogleGenAI;
  model: string;
  maxOutputTokens?: number;
}

export function createGeminiOracle(options: GeminiOracleOptions): Oracle {
  const { client, model, maxOutputTokens = 4096 } = options;

  return defineOracle({
    async consult(context: OracleContext): Promise<ConsultResult> {
      const { messages, request, tools, signal } = context;
      const { system, conversation } = splitSystemMessages(messages);
      const geminiTools = toGeminiTools(tools);

      const response = await client.models.generateContent({
        model,
        contents: toGeminiContents(conversation),
        config: {
          ...(system ? { systemInstruction: system } : {}),
          ...(geminiTools.length > 0 ? { tools: geminiTools } : {}),
          ...(request.schema
            ? {
                responseMimeType: "application/json",
                responseJsonSchema: request.schema,
              }
            : {}),
          maxOutputTokens,
          abortSignal: signal,
        },
      });

      return toConsultResult(response);
    },
  });
}

function toConsultResult(response: GenerateContentResponse): ConsultResult {
  const functionCalls = response.functionCalls;

  if (functionCalls?.length) {
    return {
      type: "tool_calls",
      calls: functionCalls.map((call, index) => ({
        id: call.id ?? `call_${index}`,
        name: call.name ?? "",
        arguments: call.args ?? {},
      })),
    };
  }

  const text = response.text;
  if (text === undefined) {
    throw new Error("Gemini returned no content");
  }

  return {
    type: "result",
    content: text,
  };
}
