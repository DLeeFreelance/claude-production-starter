import { describe, it, expect } from "vitest";
import { estimateTokens, costUsd, BudgetTracker } from "../src/guards/cost";

describe("token and cost math", () => {
  it("estimates tokens at ~4 chars each", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("a".repeat(400))).toBe(100);
    expect(estimateTokens("")).toBe(1);
  });

  it("computes cost from the pricing table", () => {
    // haiku: 0.80 input + 4.00 output per 1M tokens
    expect(costUsd("claude-3-5-haiku-latest", 1_000_000, 1_000_000)).toBeCloseTo(4.8, 6);
  });

  it("treats the mock model as free", () => {
    expect(costUsd("mock", 1_000_000, 1_000_000)).toBe(0);
  });
});

describe("BudgetTracker", () => {
  it("gates on remaining budget", () => {
    const budget = new BudgetTracker(1.0);
    expect(budget.canAfford(0.5)).toBe(true);
    budget.record(0.8);
    expect(budget.remaining()).toBeCloseTo(0.2, 6);
    expect(budget.canAfford(0.5)).toBe(false);
  });

  it("affords nothing positive on a zero budget", () => {
    const budget = new BudgetTracker(0);
    expect(budget.canAfford(0.0001)).toBe(false);
    expect(budget.canAfford(0)).toBe(true);
  });
});
