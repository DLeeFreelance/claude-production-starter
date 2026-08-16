import { describe, it, expect } from "vitest";
import { validateConfig, config, type AppConfig } from "../src/config";

const valid: AppConfig = {
  port: 3000,
  apiKey: "",
  model: "claude-3-5-haiku-latest",
  maxCostPerRequestUsd: 0.05,
  dailyBudgetUsd: 5,
  maxOutputTokens: 512,
  rateCapacity: 5,
  rateRefillPerSec: 1,
};

describe("validateConfig", () => {
  it("accepts a sane config unchanged", () => {
    expect(validateConfig(valid)).toEqual(valid);
  });

  it("rejects a zero refill rate (would make Retry-After Infinity)", () => {
    expect(() => validateConfig({ ...valid, rateRefillPerSec: 0 })).toThrow(/RATE_REFILL_PER_SEC/);
  });

  it("rejects a negative refill rate", () => {
    expect(() => validateConfig({ ...valid, rateRefillPerSec: -1 })).toThrow();
  });

  it("rejects a rate capacity below 1", () => {
    expect(() => validateConfig({ ...valid, rateCapacity: 0 })).toThrow(/RATE_CAPACITY/);
  });

  it("rejects a fractional rate capacity", () => {
    expect(() => validateConfig({ ...valid, rateCapacity: 1.5 })).toThrow(/RATE_CAPACITY/);
  });

  it("rejects non-positive budgets, caps, and output token limits", () => {
    expect(() => validateConfig({ ...valid, dailyBudgetUsd: 0 })).toThrow(/DAILY_BUDGET_USD/);
    expect(() => validateConfig({ ...valid, maxCostPerRequestUsd: 0 })).toThrow(/MAX_COST_PER_REQUEST_USD/);
    expect(() => validateConfig({ ...valid, maxOutputTokens: 0 })).toThrow(/MAX_OUTPUT_TOKENS/);
  });

  it("rejects an out-of-range port", () => {
    expect(() => validateConfig({ ...valid, port: 0 })).toThrow(/PORT/);
    expect(() => validateConfig({ ...valid, port: 70_000 })).toThrow(/PORT/);
  });

  it("reports every problem at once, naming each env var", () => {
    let message = "";
    try {
      validateConfig({ ...valid, rateRefillPerSec: 0, dailyBudgetUsd: -1 });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("RATE_REFILL_PER_SEC");
    expect(message).toContain("DAILY_BUDGET_USD");
  });

  it("the config actually loaded by the app passed validation", () => {
    expect(() => validateConfig(config)).not.toThrow();
  });
});
