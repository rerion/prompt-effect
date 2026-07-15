import * as z from "zod";
import {
  ask,
  createRunner,
  defineMiddleware,
  mockOracle,
  type Middleware,
} from "../src/index.js";

interface AskTiming {
  prompt: string;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

interface SessionDiagnostics {
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  input: unknown;
  asks: AskTiming[];
  messageCount?: number;
  result?: unknown;
}

export interface RetentionMiddlewareOptions {
  /**
   * Called once when the session completes. Defaults to logging JSON to stdout.
   */
  onDump?: (diagnostics: SessionDiagnostics) => void;
}

/**
 * Retention middleware collects per-ask timings and session metadata, then
 * dumps a diagnostics report when the procedure finishes.
 */
export function createRetentionMiddleware(
  options: RetentionMiddlewareOptions = {},
): Middleware {
  let diagnostics: SessionDiagnostics;

  return defineMiddleware({
    onSessionStart({ session, input }) {
      diagnostics = {
        startedAt: new Date().toISOString(),
        input,
        asks: [],
      };
      session.metadata.retention = diagnostics;
    },

    handle: async (request, next) => {
      const start = performance.now();
      await next(request);
      const durationMs = performance.now() - start;

      diagnostics.asks.push({
        prompt: request.prompt,
        durationMs,
        metadata: request.metadata,
      });
    },

    onSessionEnd({ session, result }) {
      const endedAt = new Date();
      diagnostics.endedAt = endedAt.toISOString();
      diagnostics.durationMs =
        endedAt.getTime() - new Date(diagnostics.startedAt).getTime();
      diagnostics.messageCount = session.messages.length;
      diagnostics.result = result;

      const dump =
        options.onDump ??
        ((report) => {
          console.log(JSON.stringify(report, null, 2));
        });

      dump(diagnostics);
    },
  });
}

const OutlineSchema = z.object({
  steps: z.array(z.string()),
});
type Outline = z.infer<typeof OutlineSchema>;

function* researchProcedure(topic: string) {
  const outline: Outline = yield ask(`Outline: ${topic}`, {
    metadata: { step: "outline" },
    schema: z.toJSONSchema(OutlineSchema, { target: "draft-07" }),
  });

  const answer: string = yield ask(`Expand the outline`, {
    metadata: { step: "expand", stepCount: outline.steps.length },
  });

  return answer;
}

const runner = createRunner({
  systemPrompt: "You are a concise assistant.",
  oracle: mockOracle((prompt) => {
    if (prompt.startsWith("Outline")) {
      return JSON.stringify({ steps: ["research", "draft"] });
    }
    return "Expanded outline with supporting detail.";
  }),
  middleware: [createRetentionMiddleware()],
});

await runner.run(researchProcedure, "quarterly planning");
