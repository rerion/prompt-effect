import { Ajv, type ErrorObject, type SchemaObject } from "ajv";

export type JSONSchema = SchemaObject;

export class SchemaValidationError extends Error {
  readonly errors: ErrorObject[];

  constructor(message: string, errors: ErrorObject[] = []) {
    super(message);
    this.name = "SchemaValidationError";
    this.errors = errors;
  }
}

const ajv = new Ajv({
  allErrors: true,
  strict: false,
});

const validatorCache = new Map<string, ReturnType<typeof ajv.compile>>();

function getValidator(schema: JSONSchema) {
  const key = JSON.stringify(schema);
  let validator = validatorCache.get(key);

  if (!validator) {
    validator = ajv.compile(schema);
    validatorCache.set(key, validator);
  }

  return validator;
}

export function validateAgainstSchema(
  value: unknown,
  schema: JSONSchema,
): void {
  const validate = getValidator(schema);

  if (!validate(value)) {
    throw new SchemaValidationError(
      ajv.errorsText(validate.errors),
      validate.errors ?? [],
    );
  }
}

export function parseResponse(
  response: string,
  schema: JSONSchema,
): unknown {
  let parsed: unknown;

  try {
    parsed = JSON.parse(response);
  } catch {
    throw new SchemaValidationError("Response is not valid JSON");
  }

  validateAgainstSchema(parsed, schema);
  return parsed;
}

export function validateResponse(
  response: string,
  schema: JSONSchema,
): void {
  parseResponse(response, schema);
}
