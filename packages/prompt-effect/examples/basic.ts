import * as z from "zod";
import { ask, createRunner, mockOracle, tool } from "../src/index.js";

const PlanSchema = z.object({
  needsMoreContext: z.boolean(),
  steps: z.array(z.string()),
});
type Plan = z.infer<typeof PlanSchema>;

const SearchInput = z.object({
  query: z.string(),
});

const searchTool = tool(
  "search",
  (input: z.infer<typeof SearchInput>) => `docs about "${input.query}"`,
  "Search documentation",
  z.toJSONSchema(SearchInput, { target: "draft-07" }),
);

function* myProcedure(input: { topic: string; query: string }) {
  const plan: Plan = yield ask(`Outline a short plan for: ${input.topic}`, {
    schema: z.toJSONSchema(PlanSchema, { target: "draft-07" }),
  });

  if (plan.needsMoreContext) {
    const finished: Plan = yield ask(
      `Finish the plan as JSON for topic: ${input.topic}`,
      {
        instructions: "Return only valid JSON.",
        tools: [searchTool],
        schema: z.toJSONSchema(PlanSchema, { target: "draft-07" }),
      },
    );
    return finished;
  }

  return plan;
}

const runner = createRunner({
  systemPrompt: "You are a concise planning assistant. Reply with JSON only.",
  oracle: mockOracle((prompt, context) => {
    if (prompt.startsWith("Outline")) {
      return JSON.stringify({ needsMoreContext: true, steps: [] });
    }

    if (context.tools.length > 0 && !context.messages.some((m) => m.role === "tool")) {
      return {
        type: "tool_calls",
        calls: [
          {
            id: "call_1",
            name: "search",
            arguments: { query: "content calendar" },
          },
        ],
      };
    }

    return JSON.stringify({
      needsMoreContext: false,
      steps: ["research", "draft", "review"],
    });
  }),
});

const result = await runner.run(myProcedure, {
  topic: "launch blog",
  query: "content calendar",
});

console.log(result);
