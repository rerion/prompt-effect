import type { Message, ToolDefinition } from "prompt-effect";

type OpenAIChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export function toOpenAIMessages(
  messages: readonly Message[],
): OpenAIChatMessage[] {
  const result: OpenAIChatMessage[] = [];

  for (const message of messages) {
    switch (message.role) {
      case "system":
      case "user":
        result.push({ role: message.role, content: message.content });
        break;
      case "assistant":
        if (message.toolCalls?.length) {
          result.push({
            role: "assistant",
            content: message.content || null,
            tool_calls: message.toolCalls.map((call) => ({
              id: call.id,
              type: "function",
              function: {
                name: call.name,
                arguments: JSON.stringify(call.arguments ?? {}),
              },
            })),
          });
        } else {
          result.push({
            role: "assistant",
            content: message.content,
          });
        }
        break;
      case "tool":
        result.push({
          role: "tool",
          tool_call_id: message.toolCallId,
          content: message.content,
        });
        break;
    }
  }

  return result;
}

export type OpenAITool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
};

export function toOpenAITools(
  tools: readonly ToolDefinition[],
): OpenAITool[] {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: (tool.parameters ?? {
        type: "object",
        properties: {},
      }) as Record<string, unknown>,
    },
  }));
}
