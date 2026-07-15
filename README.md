# prompt-effect

Define AI-powered procedures as ordinary generator functions.

```ts
import * as z from "zod";

const Summary = z.object({
  needsMoreContext: z.boolean(),
  text: z.string(),
});
type Summary = z.infer<typeof Summary>;

function* summarizeIssue(issue: string) {
  const summary: Summary = yield ask(`Summarize:\n${issue}`, {
    schema: z.toJSONSchema(Summary, { target: "draft-07" }),
  });

  if (summary.needsMoreContext) {
    const comments = loadComments(); // ordinary JavaScript
    return yield ask(`Update the summary:\n${comments}`);
  }

  return summary;
}
```

The procedure contains your business logic. The runner provides the AI.

Unlike calling an `ask()` function directly, `yield ask()` describes an oracle query instead of executing it immediately. This separation allows the same procedure to run with different execution strategies while remaining pure business logic.

The runner is responsible for conversation state, prompt construction, model execution, streaming, retries, tracing, caching, middleware, and model routing. The procedure only expresses **when** it needs to consult the oracle.

This leads to a simple mental model:

> **A procedure is deterministic JavaScript plus explicit oracle queries.**

No graphs. No state machines. No callback-based orchestration. Just ordinary control flow (`if`, `for`, `try/catch`, helper generators) with explicit AI interactions.

The core abstraction is intentionally minimal. Everything beyond `ask()` is implemented by the runner and middleware, keeping AI concerns separate from application logic.

## What it is not

**Not an agent framework.** There is no graph DSL, planner loop, or workflow engine to learn. Procedures are plain generator functions — the same control-flow primitives you already use.

**Not a direct model call.** `yield ask()` does not hit the network. It describes a consultation that the runner executes. That lets you swap oracles, add middleware, mock responses in tests, and retry without touching procedure code.

**Not a prompt library.** Prompts live inline in your business logic, next to the branches and data access that motivate them. There is no separate templating layer or string-building framework.

**Not tied to one provider.** The core library knows nothing about OpenAI, Anthropic, or Gemini. Provider packages implement the oracle interface; your procedures stay the same.

## Core feature rundown

### `ask(prompt, options?)`

Describe a model consultation. Does not execute on its own — the runner handles it.

```ts
import * as z from "zod";

yield ask("What is the capital of France?");

const TicketSchema = z.object({
  priority: z.enum(["low", "medium", "high"]),
});
type Ticket = z.infer<typeof TicketSchema>;

yield ask("Classify this ticket", {
  schema: z.toJSONSchema(TicketSchema, { target: "draft-07" }),
});

yield ask("Find the docs", {
  tools: [search],
  instructions: "Be concise.",
  noHistory: true,
  metadata: { ticketId: "123" },
});
```

When `schema` is set, the runner validates and **yields the parsed object**. Annotate with `z.infer<>`:

```ts
const PlanSchema = z.object({ steps: z.array(z.string()) });
type Plan = z.infer<typeof PlanSchema>;

const plan: Plan = yield ask("...", {
  schema: z.toJSONSchema(PlanSchema, { target: "draft-07" }),
});
```

Without a schema, `yield ask(...)` returns a string. Use `{ target: "draft-07" }` so Zod's JSON Schema output matches prompt-effect's validator.

### `createRunner({ oracle, systemPrompt?, middleware?, onError? })`

Runs a procedure generator to completion.

- Maintains session history across asks
- Executes tool-call loops (up to 32 rounds per ask)
- Validates schema on final responses and yields the parsed value
- Supports nested generators via `yield*`
- Ask errors can be recovered with `try/catch` inside the procedure

```ts
import * as z from "zod";
import { ask, createRunner, tool } from "prompt-effect";
import { createOpenAIOracle } from "@prompt-effect/openai";
import OpenAI from "openai";

const SearchInput = z.object({
  query: z.string(),
});

const search = tool(
  "search",
  (input: z.infer<typeof SearchInput>) => `results for "${input.query}"`,
  "Search documentation",
  z.toJSONSchema(SearchInput, { target: "draft-07" }),
);

const OutlineSchema = z.object({
  steps: z.array(z.string()),
});
type Outline = z.infer<typeof OutlineSchema>;

function* summarize(topic: string) {
  const outline: Outline = yield ask(`Outline: ${topic}`, {
    schema: z.toJSONSchema(OutlineSchema, { target: "draft-07" }),
  });

  const answer: string = yield ask(`Expand the outline with research`, {
    tools: [search],
  });

  return answer;
}

const runner = createRunner({
  oracle: createOpenAIOracle({
    client: new OpenAI(),
    model: "gpt-4.1",
  }),
});

const result = await runner.run(summarize, "quarterly planning");
```

### `tool(name, fn, description?, inputSchema?)`

Define a callable tool. Tools extend `ToolDefinition` and include `execute`.

### `mockOracle(responder)`

Deterministic oracle for tests and local development.

### Middleware

Middleware can wrap each `ask` (`handle`) and observe session lifecycle (`onSessionStart`, `onSessionEnd`). Use `session.metadata` to store cross-ask state.

```ts
import { createRunner, defineMiddleware } from "prompt-effect";

const runner = createRunner({
  oracle,
  middleware: [
    defineMiddleware({
      onSessionStart({ session, input }) {
        session.metadata.startedAt = Date.now();
      },
      handle: async (request, next) => {
        const start = performance.now();
        await next(request);
        // record timing in session.metadata...
      },
      onSessionEnd({ session, result }) {
        console.log(session.metadata, result);
      },
    }),
  ],
});
```

See [`examples/retention-middleware.ts`](./packages/prompt-effect/examples/retention-middleware.ts) for a retention middleware that records per-ask timings and dumps session diagnostics on completion.

```bash
pnpm --filter prompt-effect example:retention
```

## Adapters

| Package | Description |
|---|---|
| [`prompt-effect`](./packages/prompt-effect) | Core runner, `ask`, tools, middleware, schema validation |
| [`@prompt-effect/generic`](./packages/generic) | Text-to-text oracle wrapper with programmatic schema and tool layers |
| [`@prompt-effect/openai`](./packages/openai) | OpenAI-compatible chat completions adapter |
| [`@prompt-effect/anthropic`](./packages/anthropic) | Anthropic Messages API adapter |
| [`@prompt-effect/gemini`](./packages/gemini) | Google Gemini adapter with structured outputs |

Provider packages take a client instance and declare the SDK as a peer dependency.

### OpenAI

Uses native `json_schema` response format and function tools.

```ts
import OpenAI from "openai";
import { createOpenAIOracle } from "@prompt-effect/openai";

createOpenAIOracle({
  client: new OpenAI(),
  model: "gpt-4.1",
});
```

Peer dependency: `openai`

### Anthropic

Schema requests inject a virtual `_respond` tool. When the model calls it, the oracle treats that input as the final structured result.

```ts
import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicOracle } from "@prompt-effect/anthropic";

createAnthropicOracle({
  client: new Anthropic(),
  model: "claude-sonnet-4-20250514",
});
```

Peer dependency: `@anthropic-ai/sdk`

### Gemini

Uses native structured outputs via `responseMimeType: "application/json"` and `responseJsonSchema`.

```ts
import { GoogleGenAI } from "@google/genai";
import { createGeminiOracle } from "@prompt-effect/gemini";

createGeminiOracle({
  client: new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }),
  model: "gemini-2.0-flash",
});
```

Peer dependency: `@google/genai`

### Generic

Wrap any text-in/text-out model. Serializes conversation history to a prompt, then adds programmatic layers for schema validation/retries and strict JSON tool-call parsing.

```ts
import { createGenericOracle } from "@prompt-effect/generic";

createGenericOracle({
  oracle: async (prompt) => myTextModel(prompt),
  maxSchemaRetries: 3,
});
```

## Development

```bash
pnpm install
pnpm build
pnpm test
pnpm example
```

Optional Nix dev shell:

```bash
nix develop
```

## License

MIT
