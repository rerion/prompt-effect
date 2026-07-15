import type { JSONSchema, Message, ToolDefinition } from "prompt-effect";

export function messagesToPrompt(messages: readonly Message[]): string {
  const parts: string[] = [];

  for (const message of messages) {
    switch (message.role) {
      case "system":
        parts.push(`[System]\n${message.content}`);
        break;
      case "user":
        parts.push(`[User]\n${message.content}`);
        break;
      case "assistant":
        if (message.toolCalls?.length) {
          parts.push(
            `[Assistant]\n${JSON.stringify({ tool_calls: message.toolCalls })}`,
          );
        } else {
          parts.push(`[Assistant]\n${message.content}`);
        }
        break;
      case "tool":
        parts.push(`[Tool: ${message.name}]\n${message.content}`);
        break;
    }
  }

  return parts.join("\n\n");
}

export function appendSchemaInstruction(
  prompt: string,
  schema: JSONSchema,
): string {
  return `${prompt}

Respond with JSON only matching this schema:
${JSON.stringify(schema, null, 2)}`;
}

export function buildSchemaFixPrompt(
  basePrompt: string,
  schema: JSONSchema,
  badResponse: string,
  error: string,
): string {
  return `${appendSchemaInstruction(basePrompt, schema)}

Your previous response was invalid:
${badResponse}

Validation errors:
${error}

Please fix the response. Reply with JSON only.`;
}

export function appendToolsInstruction(
  prompt: string,
  tools: readonly ToolDefinition[],
  schema?: JSONSchema,
): string {
  const descriptions = tools
    .map((tool) => {
      const params = tool.parameters
        ? ` parameters: ${JSON.stringify(tool.parameters)}`
        : "";
      const description = tool.description ? ` — ${tool.description}` : "";
      return `- ${tool.name}${description}${params}`;
    })
    .join("\n");

  const resultShape = schema
    ? '{"result": <value matching the schema below>}'
    : '{"result": "your final answer"}';

  const schemaBlock = schema
    ? `\n\nSchema for result values:\n${JSON.stringify(schema, null, 2)}`
    : "";

  return `${prompt}

You have access to these tools:
${descriptions}

Respond with JSON only using exactly one of these shapes:
{"tool_calls":[{"name":"tool_name","arguments":{}}]}
${resultShape}${schemaBlock}`;
}

export function buildToolFixPrompt(
  basePrompt: string,
  tools: readonly ToolDefinition[],
  schema: JSONSchema | undefined,
  badResponse: string,
  error: string,
): string {
  return `${appendToolsInstruction(basePrompt, tools, schema)}

Your previous response was invalid:
${badResponse}

Validation errors:
${error}

Please fix the response. Reply with JSON only using the required shape.`;
}
