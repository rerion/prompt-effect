import {
  SchemaValidationError,
  validateResponse,
  type JSONSchema,
} from "prompt-effect";
import {
  appendSchemaInstruction,
  buildSchemaFixPrompt,
} from "./prompt.js";

export async function consultStructured(
  oracle: (prompt: string) => Promise<string>,
  basePrompt: string,
  schema: JSONSchema,
  maxRetries: number,
): Promise<string> {
  let prompt = appendSchemaInstruction(basePrompt, schema);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await oracle(prompt);

    try {
      validateResponse(response, schema);
      return response;
    } catch (error) {
      if (attempt === maxRetries) {
        throw error;
      }

      const message =
        error instanceof SchemaValidationError
          ? error.message
          : String(error);

      prompt = buildSchemaFixPrompt(basePrompt, schema, response, message);
    }
  }

  throw new Error("Structured consult failed unexpectedly");
}
