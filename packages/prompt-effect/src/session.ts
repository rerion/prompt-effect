export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: unknown;
}

export type Message =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string;
      toolCalls?: readonly ToolCallRequest[];
    }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface SessionOptions {
  systemPrompt?: string;
  messages?: Message[];
}

/**
 * Conversation state owned by the runner.
 */
export class Session {
  systemPrompt?: string;
  messages: Message[];
  metadata: Record<string, unknown>;

  constructor({ systemPrompt, messages = [] }: SessionOptions = {}) {
    this.systemPrompt = systemPrompt;
    this.messages = [...messages];
    this.metadata = {};
  }

  addUserMessage(content: string): void {
    this.messages.push({ role: "user", content });
  }

  addAssistantMessage(content: string): void {
    this.messages.push({ role: "assistant", content });
  }

  getMessages(): Message[] {
    const messages = [...this.messages];
    if (this.systemPrompt) {
      messages.unshift({ role: "system", content: this.systemPrompt });
    }
    return messages;
  }
}
