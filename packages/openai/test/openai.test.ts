import { describe, expect, it, vi } from "vitest";
import { ask, createRunner } from "prompt-effect";
import { toOpenAIMessages, toOpenAITools } from "../src/messages.js";
import { createOpenAIOracle } from "../src/index.js";

describe("toOpenAIMessages", () => {
  it("converts tool messages for the OpenAI API", () => {
    expect(
      toOpenAIMessages([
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
      { role: "user", content: "find it" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: {
              name: "search",
              arguments: '{"query":"x"}',
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "call_1",
        content: "found x",
      },
    ]);
  });
});

describe("createOpenAIOracle", () => {
  it("returns text results from chat completions", async () => {
    const create = vi.fn(async () => ({
      choices: [{ message: { content: "hello" } }],
    }));

    const runner = createRunner({
      oracle: createOpenAIOracle({
        client: { chat: { completions: { create } } } as never,
        model: "gpt-4.1",
      }),
    });

    const procedure = function* () {
      const response: string = yield ask("hi");
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("hello");
    expect(create).toHaveBeenCalledWith(
      {
        model: "gpt-4.1",
        messages: [{ role: "user", content: "hi" }],
      },
      { signal: undefined },
    );
  });

  it("maps tool calls and follow-up results", async () => {
    const search = {
      name: "search",
      execute: () => "found",
    };

    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: {
                    name: "search",
                    arguments: '{"query":"widgets"}',
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        choices: [{ message: { content: "done" } }],
      });

    const runner = createRunner({
      oracle: createOpenAIOracle({
        client: { chat: { completions: { create } } } as never,
        model: "gpt-4.1",
      }),
    });

    const procedure = function* () {
      const response: string = yield ask("find it", { tools: [search] });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("done");
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      tools: toOpenAITools([search]),
    });
  });

  it("passes json_schema response_format when schema is set", async () => {
    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const create = vi.fn(async () => ({
      choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
    }));

    const runner = createRunner({
      oracle: createOpenAIOracle({
        client: { chat: { completions: { create } } } as never,
        model: "gpt-4.1",
      }),
    });

    const procedure = function* () {
      const response: { ok: boolean } = yield ask("structured", { schema });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toEqual({ ok: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "response",
            schema,
            strict: true,
          },
        },
      }),
      { signal: undefined },
    );
  });
});
