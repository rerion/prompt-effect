import { describe, expect, it } from "vitest";
import { ask } from "../src/effects/ask.js";
import { defineMiddleware } from "../src/middleware.js";
import { defineOracle, mockOracle } from "../src/oracle.js";
import { SchemaValidationError } from "../src/schema.js";
import { createRunner } from "../src/runner.js";
import { tool } from "../src/tool.js";

function replying(text: string) {
  return mockOracle(() => text);
}

describe("runner", () => {
  it("runs a procedure with a single ask", async () => {
    const procedure = function* () {
      const response: string = yield ask("ping");
      return response;
    };

    const runner = createRunner({ oracle: replying("pong") });
    const result = await runner.run(procedure, undefined);

    expect(result).toBe("pong");
  });

  it("supports yield* helper generators", async () => {
    function* helper() {
      const response: string = yield ask("inner");
      return response;
    }

    const procedure = function* () {
      const result: string = yield* helper();
      return result;
    };

    const runner = createRunner({ oracle: replying("nested") });
    const result = await runner.run(procedure, undefined);

    expect(result).toBe("nested");
  });

  it("runs ordinary JavaScript between asks", async () => {
    const procedure = function* (input: number) {
      const doubled = input * 2;
      const text: string = yield ask(String(doubled));
      return text.length;
    };

    const runner = createRunner({ oracle: replying("hello") });
    const result = await runner.run(procedure, 21);

    expect(result).toBe(5);
  });

  it("records conversation in the session", async () => {
    const procedure = function* () {
      const first: string = yield ask("first");
      const second: string = yield ask("second");
      return second;
    };

    const prompts: string[] = [];
    const runner = createRunner({
      oracle: mockOracle((prompt) => {
        prompts.push(prompt);
        return prompt;
      }),
    });

    await runner.run(procedure, undefined);

    expect(prompts).toEqual(["first", "second"]);
  });

  it("excludes history when noHistory is set", async () => {
    const procedure = function* () {
      const first: string = yield ask("first");
      const second: string = yield ask("second", { noHistory: true });
      void first;
      void second;
    };

    const runner = createRunner({
      oracle: mockOracle((_prompt, { messages }) => {
        const userMessages = messages.filter((m) => m.role === "user");
        if (userMessages.at(-1)?.content === "second") {
          expect(userMessages).toHaveLength(1);
        }
        return "ok";
      }),
    });

    await runner.run(procedure, undefined);
  });

  describe("schema validation", () => {
    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    it("accepts valid structured responses", async () => {
      const procedure = function* () {
        const response: { ok: boolean } = yield ask("structured", { schema });
        return response;
      };

      const runner = createRunner({
        oracle: replying(JSON.stringify({ ok: true })),
      });

      const result = await runner.run(procedure, undefined);
      expect(result).toEqual({ ok: true });
    });

    it("accepts pre-parsed object results", async () => {
      const procedure = function* () {
        const response: { ok: boolean } = yield ask("structured", { schema });
        return response;
      };

      const runner = createRunner({
        oracle: mockOracle(() => ({ ok: true })),
      });

      const result = await runner.run(procedure, undefined);
      expect(result).toEqual({ ok: true });
    });

    it("rejects non-JSON responses", async () => {
      const procedure = function* () {
        const response: { ok: boolean } = yield ask("structured", { schema });
        return response;
      };

      const runner = createRunner({
        oracle: replying("not json"),
      });

      await expect(runner.run(procedure, undefined)).rejects.toThrow(
        SchemaValidationError,
      );
    });

    it("rejects JSON that does not match the schema", async () => {
      const procedure = function* () {
        const response: { ok: boolean } = yield ask("structured", { schema });
        return response;
      };

      const runner = createRunner({
        oracle: replying(JSON.stringify({ ok: "not-a-boolean" })),
      });

      await expect(runner.run(procedure, undefined)).rejects.toThrow(
        SchemaValidationError,
      );
    });
  });

  it("executes tool calls and consults the oracle again", async () => {
    const search = tool(
      "search",
      (input: { query: string }) => `results for ${input.query}`,
      "search docs",
      {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    );

    let consults = 0;

    const procedure = function* () {
      const response: string = yield ask("find it", { tools: [search] });
      return response;
    };

    const runner = createRunner({
      oracle: mockOracle((_prompt, context) => {
        consults += 1;

        if (context.messages.some((m) => m.role === "tool")) {
          return "done";
        }

        return {
          type: "tool_calls",
          calls: [
            { id: "1", name: "search", arguments: { query: "widgets" } },
          ],
        };
      }),
    });

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("done");
    expect(consults).toBe(2);
  });

  it("lets procedures recover from ask errors via try/catch", async () => {
    const askErrors: unknown[] = [];

    const procedure = function* () {
      try {
        const response: string = yield ask("boom");
        void response;
        return "unreachable";
      } catch (error) {
        return `recovered: ${(error as Error).message}`;
      }
    };

    const runner = createRunner({
      oracle: defineOracle({
        async consult() {
          throw new Error("oracle down");
        },
      }),
      onError: (error) => {
        askErrors.push(error);
      },
    });

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("recovered: oracle down");
    expect(askErrors).toHaveLength(1);
  });

  it("terminates when the procedure throws after an ask", async () => {
    const askErrors: unknown[] = [];

    const procedure = function* () {
      const response: string = yield ask("ok");
      void response;
      throw new Error("procedure boom");
    };

    const runner = createRunner({
      oracle: replying("fine"),
      onError: (error) => {
        askErrors.push(error);
      },
    });

    await expect(runner.run(procedure, undefined)).rejects.toThrow(
      "procedure boom",
    );

    expect(askErrors).toHaveLength(0);
  });

  it("calls onError when schema validation fails", async () => {
    const schema = {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    };

    const askErrors: unknown[] = [];

    const procedure = function* () {
      const response: string = yield ask("bad schema", { schema });
      void response;
    };

    const runner = createRunner({
      oracle: replying("{}"),
      onError: (error) => {
        askErrors.push(error);
      },
    });

    await expect(runner.run(procedure, undefined)).rejects.toThrow(
      SchemaValidationError,
    );

    expect(askErrors).toHaveLength(1);
  });

  it("runs ask middleware that transforms and wraps requests through a chain", async () => {
    const stages: string[] = [];

    const procedure = function* () {
      const response: string = yield ask("hi");
      return response;
    };

    const runner = createRunner({
      oracle: mockOracle((prompt) => prompt),
      middleware: [
        defineMiddleware({
          handle: async (request, next) => {
            stages.push("outer:before");
            await next({ ...request, prompt: `prefix:${request.prompt}` });
            stages.push("outer:after");
          },
        }),
        defineMiddleware({
          handle: async (request, next) => {
            stages.push("inner");
            await next({ ...request, prompt: `${request.prompt}:suffix` });
          },
        }),
      ],
    });

    const result = await runner.run(procedure, undefined);

    expect(result).toBe("prefix:hi:suffix");
    expect(stages).toEqual(["outer:before", "inner", "outer:after"]);
  });

  it("invokes session middleware hooks", async () => {
    const events: string[] = [];

    const procedure = function* () {
      const response: string = yield ask("hi");
      return response;
    };

    const runner = createRunner({
      oracle: replying("yo"),
      middleware: [
        defineMiddleware({
          onSessionStart: ({ input }) => {
            events.push(`start:${input}`);
          },
          onSessionEnd: ({ result }) => {
            events.push(`end:${result}`);
          },
        }),
      ],
    });

    const result = await runner.run(procedure, "input");

    expect(result).toBe("yo");
    expect(events).toEqual(["start:input", "end:yo"]);
  });

  it("rejects unknown yielded values", async () => {
    const procedure = function* () {
      yield { not: "an ask" } as unknown as ReturnType<typeof ask>;
    };

    const runner = createRunner({ oracle: replying("x") });

    await expect(runner.run(procedure, undefined)).rejects.toThrow(TypeError);
  });
});
