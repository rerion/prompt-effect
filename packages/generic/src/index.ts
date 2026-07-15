import {
  defineOracle,
  type Oracle,
  type OracleContext,
} from "prompt-effect";
import { messagesToPrompt } from "./prompt.js";
import { consultStructured } from "./structured.js";
import { consultWithTools } from "./tools.js";

export type TextOracle = (prompt: string) => string | Promise<string>;

export interface GenericOracleOptions {
  oracle: TextOracle;
  maxSchemaRetries?: number;
}

const DEFAULT_MAX_SCHEMA_RETRIES = 3;

export function defineTextOracle(
  oracle: TextOracle,
): TextOracle {
  return oracle;
}

export function createGenericOracle(
  options: GenericOracleOptions,
): Oracle {
  const maxSchemaRetries =
    options.maxSchemaRetries ?? DEFAULT_MAX_SCHEMA_RETRIES;

  const call = async (prompt: string): Promise<string> => {
    return options.oracle(prompt);
  };

  return defineOracle({
    async consult(context: OracleContext) {
      const { messages, request, tools } = context;
      const basePrompt = messagesToPrompt(messages);

      if (tools.length > 0) {
        return consultWithTools(
          call,
          basePrompt,
          tools,
          request.schema,
          maxSchemaRetries,
        );
      }

      if (request.schema) {
        const content = await consultStructured(
          call,
          basePrompt,
          request.schema,
          maxSchemaRetries,
        );
        return { type: "result", content };
      }

      const response = await call(basePrompt);
      return { type: "result", content: response };
    },
  });
}

export { ToolResponseError } from "./tools.js";
export type { ToolResponse } from "./tools.js";
