import type { Tool } from "../tool.js";
import type { JSONSchema } from "../schema.js";

export type { JSONSchema } from "../schema.js";

export type { Tool } from "../tool.js";

export interface AskOptions {
  /**
   * Exclude the current conversation history when constructing the prompt.
   */
  noHistory?: boolean;

  /**
   * Additional instructions for this request only.
   */
  instructions?: string;

  /**
   * Request a structured response.
   * The runner validates the response against the schema and yields the parsed value.
   */
  schema?: JSONSchema;

  /**
   * Tools the model is allowed to invoke.
   */
  tools?: readonly Tool[];

  /**
   * Opaque metadata for middleware.
   * The core library never interprets this.
   */
  metadata?: Record<string, unknown>;
}

export const ASK = Symbol("prompt-effect.ask");

export interface AskRequest extends AskOptions {
  prompt: string;
}

export interface AskEffect extends AskRequest {
  readonly type: typeof ASK;
}

/**
 * Describe an oracle consultation. Does not execute — the runner interprets this.
 */
export function ask(
  prompt: string,
  options: AskOptions = {},
): AskEffect {
  return {
    type: ASK,
    prompt,
    ...options,
  };
}

export function isAskEffect(value: unknown): value is AskEffect {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as AskEffect).type === ASK
  );
}
