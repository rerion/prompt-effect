import { describe, expect, it, vi } from "vitest";
import { ask, createRunner } from "prompt-effect";
import {
  splitSystemMessages,
  toGeminiContents,
  toGeminiTools,
} from "../src/messages.js";
import { createGeminiOracle } from "../src/index.js";

describe("message conversion", () => {
  it("extracts system prompts and batches tool results", () => {
    expect(
      splitSystemMessages([
        { role: "system", content: "base" },
        { role: "user", content: "hi" },
      ]),
    ).toEqual({
      system: "base",
      conversation: [{ role: "user", content: "hi" }],
    });

    expect(
      toGeminiContents([
        { role: "user", content: "find it" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            { id: "call_1", name: "search", arguments: { query: "x" } },
          ],
        },
        {
          role: "tool",
          toolCallId: "call_1",
          name: "search",
          content: "found x",
        },
      ]),
    ).toEqual([
      { role: "user", parts: [{ text: "find it" }] },
      {
        role: "model",
        parts: [
          {
            functionCall: {
              id: "call_1",
              name: "search",
              args: { query: "x" },
            },
          },
        ],
      },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "call_1",
              name: "search",
              response: { output: "found x" },
            },
          },
        ],
      },
    ]);
  });
});

describe("createGeminiOracle", () => {
  it("returns text results from generateContent", async () => {
    const generateContent = vi.fn(async () => ({
      text: "hello",
    }));

    const runner = createRunner({
      oracle: createGeminiOracle({
        client: { models: { generateContent } } as never,
        model: "gemini-2.0-flash",
      }),
    });

    const procedure = function* () {
      const response: string = yield ask("hi");
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("hello");
    expect(generateContent).toHaveBeenCalledWith({
      model: "gemini-2.0-flash",
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      config: {
        maxOutputTokens: 4096,
        abortSignal: undefined,
      },
    });
  });

  it("maps tool calls and follow-up results", async () => {
    const search = {
      name: "search",
      execute: () => "found",
    };

    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          {
            id: "call_1",
            name: "search",
            args: { query: "widgets" },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: "done",
      });

    const runner = createRunner({
      oracle: createGeminiOracle({
        client: { models: { generateContent } } as never,
        model: "gemini-2.0-flash",
      }),
    });

    const procedure = function* () {
      const response: string = yield ask("find it", { tools: [search] });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("done");
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(generateContent.mock.calls[0]?.[0]).toMatchObject({
      config: {
        tools: toGeminiTools([search]),
      },
    });
  });

  it("uses structured outputs when schema is set", async () => {
    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({ ok: true }),
    }));

    const runner = createRunner({
      oracle: createGeminiOracle({
        client: { models: { generateContent } } as never,
        model: "gemini-2.0-flash",
      }),
    });

    const procedure = function* () {
      const response: { ok: boolean } = yield ask("structured", { schema });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toEqual({ ok: true });
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          responseMimeType: "application/json",
          responseJsonSchema: schema,
        }),
      }),
    );
  });
});
