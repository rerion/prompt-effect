import { describe, expect, it } from "vitest";
import { Session } from "../src/session.js";
import {
  defineMiddleware,
  invokeSessionEnd,
  invokeSessionStart,
} from "../src/middleware.js";

describe("middleware", () => {
  it("defineMiddleware returns the given middleware", () => {
    const middleware = defineMiddleware({
      onSessionStart: () => {},
    });

    expect(typeof middleware.onSessionStart).toBe("function");
  });

  it("invokeSessionStart and invokeSessionEnd call hooks", async () => {
    const events: string[] = [];

    const middleware = defineMiddleware({
      onSessionStart: () => {
        events.push("start");
      },
      onSessionEnd: ({ result }) => {
        events.push(`end:${result}`);
      },
    });

    const context = {
      session: new Session(),
      input: { id: 1 },
    };

    await invokeSessionStart([middleware], context);
    await invokeSessionEnd([middleware], { ...context, result: "ok" });

    expect(events).toEqual(["start", "end:ok"]);
  });
});
