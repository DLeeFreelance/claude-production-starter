export interface ModelPricing {
  inputPerMTok: number;
  outputPerMTok: number;
}

/**
 * Approximate public list prices in USD per 1M tokens.
 * These are configuration, not gospel. Update them when pricing changes.
 */
export const PRICING: Record<string, ModelPricing> = {
  "claude-3-5-haiku-latest": { inputPerMTok: 0.8, outputPerMTok: 4.0 },
  "claude-sonnet-4-latest": { inputPerMTok: 3.0, outputPerMTok: 15.0 },
  mock: { inputPerMTok: 0, outputPerMTok: 0 },
};

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  port: num("PORT", 3000),
  apiKey: process.env.ANTHROPIC_API_KEY ?? "",
  model: process.env.MODEL ?? "claude-3-5-haiku-latest",
  // Cost control
  maxCostPerRequestUsd: num("MAX_COST_PER_REQUEST_USD", 0.05),
  dailyBudgetUsd: num("DAILY_BUDGET_USD", 5),
  maxOutputTokens: num("MAX_OUTPUT_TOKENS", 512),
  // Rate limiting
  rateCapacity: num("RATE_CAPACITY", 5),
  rateRefillPerSec: num("RATE_REFILL_PER_SEC", 1),
};

/** Run without a network call (and without spending money) when there is no key. */
export const useMock =
  config.apiKey === "" || process.env.NODE_ENV === "test" || config.model === "mock";
