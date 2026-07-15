import { describe, expect, it, vi } from "vitest";
import { ask, createRunner } from "prompt-effect";
import {
  resolveRespondToolName,
  isRespondToolName,
} from "../src/respond.js";
import {
  splitSystemMessages,
  toAnthropicMessages,
  toAnthropicTools,
} from "../src/messages.js";
import { createAnthropicOracle } from "../src/index.js";

describe("respond tool helpers", () => {
  it("uses _respond when available", () => {
    expect(resolveRespondToolName([{ name: "search" }])).toBe("_respond");
    expect(isRespondToolName("_respond")).toBe(true);
    expect(isRespondToolName("_respond_2")).toBe(true);
    expect(isRespondToolName("search")).toBe(false);
  });

  it("picks a variant when _respond is already taken", () => {
    expect(
      resolveRespondToolName([
        { name: "_respond" },
        { name: "search" },
      ]),
    ).toBe("_respond_2");
  });
});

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
      toAnthropicMessages([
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
        content: [
          {
            type: "tool_use",
            id: "call_1",
            name: "search",
            input: { query: "x" },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "call_1",
            content: "found x",
          },
        ],
      },
    ]);
  });
});

describe("createAnthropicOracle", () => {
  it("returns text results from messages", async () => {
    const create = vi.fn(async () => ({
      content: [{ type: "text", text: "hello" }],
    }));

    const runner = createRunner({
      oracle: createAnthropicOracle({
        client: { messages: { create } } as never,
        model: "claude-sonnet-4-20250514",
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
        model: "claude-sonnet-4-20250514",
        max_tokens: 4096,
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
        content: [
          {
            type: "tool_use",
            id: "call_1",
            name: "search",
            input: { query: "widgets" },
          },
        ],
      })
      .mockResolvedValueOnce({
        content: [{ type: "text", text: "done" }],
      });

    const runner = createRunner({
      oracle: createAnthropicOracle({
        client: { messages: { create } } as never,
        model: "claude-sonnet-4-20250514",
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
      tools: toAnthropicTools([search]).tools,
    });
  });

  it("treats _respond tool calls as final structured results", async () => {
    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const create = vi.fn(async () => ({
      content: [
        {
          type: "tool_use",
          id: "call_1",
          name: "_respond",
          input: { ok: true },
        },
      ],
    }));

    const runner = createRunner({
      oracle: createAnthropicOracle({
        client: { messages: { create } } as never,
        model: "claude-sonnet-4-20250514",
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
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "_respond",
            input_schema: schema,
          }),
        ]),
      }),
      { signal: undefined },
    );
  });

  it("uses a respond tool variant when _respond is already taken", async () => {
    const schema = {
      type: "object",
      properties: { value: { type: "string" } },
      required: ["value"],
    };

    const respond = {
      name: "_respond",
      execute: () => "should not run",
    };

    const create = vi.fn(async () => ({
      content: [
        {
          type: "tool_use",
          id: "call_1",
          name: "_respond_2",
          input: { value: "done" },
        },
      ],
    }));

    const runner = createRunner({
      oracle: createAnthropicOracle({
        client: { messages: { create } } as never,
        model: "claude-sonnet-4-20250514",
      }),
    });

    const procedure = function* () {
      const response: { value: string } = yield ask("structured", {
        schema,
        tools: [respond],
      });
      return response;
    };

    const result = await runner.run(procedure, undefined);

    expect(result).toEqual({ value: "done" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        tools: expect.arrayContaining([
          expect.objectContaining({ name: "_respond" }),
          expect.objectContaining({ name: "_respond_2", input_schema: schema }),
        ]),
      }),
      { signal: undefined },
    );
  });
});
