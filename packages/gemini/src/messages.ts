import type { Message, ToolDefinition } from "prompt-effect";
import type { FunctionDeclaration } from "@google/genai";

type GeminiContent = {
  role: "user" | "model";
  parts: GeminiPart[];
};

type GeminiPart =
  | { text: string }
  | {
      functionCall: {
        id?: string;
        name: string;
        args: Record<string, unknown>;
      };
    }
  | {
      functionResponse: {
        id?: string;
        name: string;
        response: Record<string, unknown>;
      };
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

export function toGeminiContents(messages: readonly Message[]): GeminiContent[] {
  const result: GeminiContent[] = [];
  let pendingToolResults: GeminiPart[] = [];

  const flushToolResults = () => {
    if (pendingToolResults.length === 0) {
      return;
    }

    result.push({
      role: "user",
      parts: pendingToolResults,
    });
    pendingToolResults = [];
  };

  for (const message of messages) {
    switch (message.role) {
      case "user":
        flushToolResults();
        result.push({
          role: "user",
          parts: [{ text: message.content }],
        });
        break;
      case "assistant": {
        flushToolResults();

        if (message.toolCalls?.length) {
          const parts: GeminiPart[] = [];

          if (message.content) {
            parts.push({ text: message.content });
          }

          for (const call of message.toolCalls) {
            parts.push({
              functionCall: {
                id: call.id,
                name: call.name,
                args: toFunctionArgs(call.arguments),
              },
            });
          }

          result.push({ role: "model", parts });
        } else {
          result.push({
            role: "model",
            parts: [{ text: message.content }],
          });
        }
        break;
      }
      case "tool":
        pendingToolResults.push({
          functionResponse: {
            id: message.toolCallId,
            name: message.name,
            response: parseToolResult(message.content),
          },
        });
        break;
    }
  }

  flushToolResults();
  return result;
}

export function toGeminiTools(
  tools: readonly ToolDefinition[],
): Array<{ functionDeclarations: FunctionDeclaration[] }> {
  if (tools.length === 0) {
    return [];
  }

  return [
    {
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parametersJsonSchema: {
          type: "object",
          properties: tool.parameters?.properties ?? {},
          required: tool.parameters?.required,
          additionalProperties: tool.parameters?.additionalProperties ?? false,
        },
      })),
    },
  ];
}

function toFunctionArgs(argumentsValue: unknown): Record<string, unknown> {
  if (
    typeof argumentsValue === "object" &&
    argumentsValue !== null &&
    !Array.isArray(argumentsValue)
  ) {
    return argumentsValue as Record<string, unknown>;
  }

  return { value: argumentsValue };
}

function parseToolResult(content: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(content) as unknown;

    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }

    return { output: parsed };
  } catch {
    return { output: content };
  }
}
