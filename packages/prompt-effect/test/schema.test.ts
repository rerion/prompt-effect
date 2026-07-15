import { describe, expect, it } from "vitest";
import {
  SchemaValidationError,
  validateAgainstSchema,
  validateResponse,
} from "../src/schema.js";

const objectSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    count: { type: "number" },
  },
  required: ["name"],
} as const;

describe("validateAgainstSchema", () => {
  it("accepts valid values", () => {
    validateAgainstSchema({ name: "ada", count: 1 }, objectSchema);
  });

  it("rejects invalid values", () => {
    expect(() => validateAgainstSchema({ count: 1 }, objectSchema)).toThrow(
      SchemaValidationError,
    );
  });
});

describe("validateResponse", () => {
  it("parses and validates JSON strings", () => {
    validateResponse('{"name":"ada"}', objectSchema);
  });

  it("rejects non-JSON responses", () => {
    expect(() => validateResponse("not json", objectSchema)).toThrow(
      new SchemaValidationError("Response is not valid JSON"),
    );
  });

  it("rejects JSON that fails schema validation", () => {
    expect(() => validateResponse("{}", objectSchema)).toThrow(
      SchemaValidationError,
    );
  });
});
