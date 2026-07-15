import { describe, expect, it, vi } from "vitest";
import {
  SchemaValidationError,
  createRunner,
  ask,
  type Message,
} from "prompt-effect";
import {
  appendSchemaInstruction,
  appendToolsInstruction,
  messagesToPrompt,
} from "../src/prompt.js";
import {
  ToolResponseError,
  parseToolResponse,
} from "../src/tools.js";
import { createGenericOracle } from "../src/index.js";

describe("messagesToPrompt", () => {
  it("formats conversation messages as text", () => {
    const messages: Message[] = [
      { role: "system", content: "be helpful" },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ];

    expect(messagesToPrompt(messages)).toBe(
      "[System]\nbe helpful\n\n[User]\nhello\n\n[Assistant]\nhi",
    );
  });
});

describe("parseToolResponse", () => {
  it("parses tool call JSON", () => {
    expect(
      parseToolResponse(
        '{"tool_calls":[{"name":"search","arguments":{"query":"x"}}]}',
      ),
    ).toEqual({
      type: "tool_calls",
      calls: [{ id: "call_1", name: "search", arguments: { query: "x" } }],
    });
  });

  it("parses string results", () => {
    expect(parseToolResponse('{"result":"done"}')).toEqual({
      type: "result",
      content: "done",
    });
  });

  it("parses object results", () => {
    expect(parseToolResponse('{"result":{"ok":true}}')).toEqual({
      type: "result",
      content: { ok: true },
    });
  });

  it("rejects responses with both tool_calls and result", () => {
    expect(() =>
      parseToolResponse('{"tool_calls":[],"result":"x"}'),
    ).toThrow(ToolResponseError);
  });

  it("rejects malformed JSON", () => {
    expect(() => parseToolResponse("plain answer")).toThrow(ToolResponseError);
  });
});

describe("createGenericOracle", () => {
  it("delegates plain asks to the text oracle", async () => {
    const oracle = vi.fn(async () => "answer");

    const runner = createRunner({
      oracle: createGenericOracle({ oracle }),
    });

    const procedure = function* () {
      const response: string = yield ask("hello");
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("answer");
    expect(oracle).toHaveBeenCalledOnce();
    expect(oracle.mock.calls[0]?.[0]).toContain("[User]\nhello");
  });

  it("retries structured output until validation passes", async () => {
    const oracle = vi
      .fn()
      .mockResolvedValueOnce("not json")
      .mockResolvedValueOnce(JSON.stringify({ ok: true }));

    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const runner = createRunner({
      oracle: createGenericOracle({ oracle, maxSchemaRetries: 2 }),
    });

    const procedure = function* () {
      const response: { ok: boolean } = yield ask("structured", { schema });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toEqual({ ok: true });
    expect(oracle).toHaveBeenCalledTimes(2);
    expect(oracle.mock.calls[1]?.[0]).toContain("Your previous response was invalid");
  });

  it("throws after schema retries are exhausted", async () => {
    const oracle = vi.fn(async () => "still bad");

    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const runner = createRunner({
      oracle: createGenericOracle({ oracle, maxSchemaRetries: 1 }),
    });

    const procedure = function* () {
      const response: string = yield ask("structured", { schema });
      return response;
    };

    await expect(runner.run(procedure, undefined)).rejects.toThrow(
      SchemaValidationError,
    );
    expect(oracle).toHaveBeenCalledTimes(2);
  });

  it("returns tool calls parsed from JSON", async () => {
    const search = {
      name: "search",
      description: "search docs",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
      execute: (input: { query: string }) => `found ${input.query}`,
    };

    const oracle = vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          tool_calls: [{ name: "search", arguments: { query: "widgets" } }],
        }),
      )
      .mockResolvedValueOnce(JSON.stringify({ result: "done" }));

    const runner = createRunner({
      oracle: createGenericOracle({ oracle }),
    });

    const procedure = function* () {
      const response: string = yield ask("find it", { tools: [search] });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("done");
    expect(oracle).toHaveBeenCalledTimes(2);
    expect(oracle.mock.calls[0]?.[0]).toContain("exactly one of these shapes");
  });

  it("retries malformed tool responses before succeeding", async () => {
    const search = {
      name: "search",
      execute: () => "ok",
    };

    const oracle = vi
      .fn()
      .mockResolvedValueOnce("not json")
      .mockResolvedValueOnce(
        JSON.stringify({
          tool_calls: [{ name: "search", arguments: {} }],
        }),
      )
      .mockResolvedValueOnce(JSON.stringify({ result: "done" }));

    const runner = createRunner({
      oracle: createGenericOracle({ oracle, maxSchemaRetries: 1 }),
    });

    const procedure = function* () {
      const response: string = yield ask("find it", { tools: [search] });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("done");
    expect(oracle).toHaveBeenCalledTimes(3);
    expect(oracle.mock.calls[1]?.[0]).toContain("Your previous response was invalid");
  });

  it("validates structured results returned under result", async () => {
    const search = {
      name: "search",
      execute: () => "ok",
    };

    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const oracle = vi.fn().mockResolvedValue(
      JSON.stringify({ result: { ok: true } }),
    );

    const runner = createRunner({
      oracle: createGenericOracle({ oracle }),
    });

    const procedure = function* () {
      const response: { ok: boolean } = yield ask("finish", { tools: [search], schema });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toEqual({ ok: true });
  });
});

describe("prompt helpers", () => {
  it("appendSchemaInstruction includes schema JSON", () => {
    const schema = { type: "object", properties: { ok: { type: "boolean" } } };
    expect(appendSchemaInstruction("base", schema)).toContain(
      '"type": "boolean"',
    );
  });

  it("appendToolsInstruction lists available tools and required shapes", () => {
    expect(
      appendToolsInstruction("base", [
        { name: "search", description: "search docs" },
      ]),
    ).toContain("- search — search docs");
    expect(
      appendToolsInstruction("base", [{ name: "search" }]),
    ).toContain('{"result": "your final answer"}');
  });
});
