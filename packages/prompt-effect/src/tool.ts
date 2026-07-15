import type { JSONSchema } from "./effects/ask.js";

export type ToolFn = (input: any) => unknown;

export interface ToolDefinition {
  name: string;
  description?: string;
  parameters?: JSONSchema;
}

export interface Tool extends ToolDefinition {
  execute: ToolFn;
}

export function tool(
  name: string,
  fn: ToolFn,
  description?: string,
  inputSchema?: JSONSchema,
): Tool {
  return {
    name,
    execute: fn,
    description,
    parameters: inputSchema,
  };
}
