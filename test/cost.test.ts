import { describe, it, expect, vi } from "vitest";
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

  it("tryReserve records the estimate in the same step it checks it", () => {
    const budget = new BudgetTracker(1.0);
    expect(budget.tryReserve(0.6)).toBe(true);
    // The reservation is visible immediately: a second reserve sees the funds gone.
    expect(budget.tryReserve(0.6)).toBe(false);
    expect(budget.spent).toBeCloseTo(0.6, 9);
  });

  it("a failed tryReserve reserves nothing", () => {
    const budget = new BudgetTracker(0.5);
    expect(budget.tryReserve(0.6)).toBe(false);
    expect(budget.spent).toBe(0);
  });

  it("settle reconciles a reservation down to actual usage", () => {
    const budget = new BudgetTracker(1.0);
    budget.tryReserve(0.6);
    budget.settle(0.6, 0.1);
    expect(budget.spent).toBeCloseTo(0.1, 9);
    expect(budget.remaining()).toBeCloseTo(0.9, 9);
  });

  it("settle with zero actual releases the reservation entirely", () => {
    const budget = new BudgetTracker(1.0);
    budget.tryReserve(0.6);
    budget.settle(0.6, 0);
    expect(budget.spent).toBe(0);
  });

  it("warns when settling an actual above the estimate pushes the day over budget", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const budget = new BudgetTracker(1.0);
      budget.tryReserve(0.5);
      // The provider reported usage far above the estimate; the gate already passed.
      budget.settle(0.5, 1.5);
      expect(budget.spent).toBeCloseTo(1.5, 9);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toMatch(/daily budget/);
    } finally {
      warn.mockRestore();
    }
  });

  it("does not warn when settlement stays within the budget", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const budget = new BudgetTracker(1.0);
      budget.tryReserve(0.6);
      budget.settle(0.6, 0.1);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
