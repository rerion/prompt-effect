import { describe, expect, it } from "vitest";
import { ask, isAskEffect, ASK } from "../src/effects/ask.js";

describe("ask", () => {
  it("creates an effect with prompt and options", () => {
    const effect = ask("hello", {
      noHistory: true,
      instructions: "be brief",
      metadata: { trace: "1" },
    });

    expect(effect.type).toBe(ASK);
    expect(effect.prompt).toBe("hello");
    expect(effect.noHistory).toBe(true);
    expect(effect.instructions).toBe("be brief");
    expect(effect.metadata).toEqual({ trace: "1" });
  });

  it("defaults options to empty", () => {
    const effect = ask("hello");
    expect(effect.prompt).toBe("hello");
    expect(effect.noHistory).toBeUndefined();
  });

  it("identifies ask effects", () => {
    expect(isAskEffect(ask("x"))).toBe(true);
    expect(isAskEffect(null)).toBe(false);
    expect(isAskEffect({ prompt: "x" })).toBe(false);
  });
});
