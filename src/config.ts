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

export interface AppConfig {
  port: number;
  apiKey: string;
  model: string;
  maxCostPerRequestUsd: number;
  dailyBudgetUsd: number;
  maxOutputTokens: number;
  rateCapacity: number;
  rateRefillPerSec: number;
}

/**
 * Fail fast on nonsensical numeric config instead of misbehaving later.
 * Example: RATE_REFILL_PER_SEC=0 turns every 429's Retry-After into Infinity
 * (a bucket that never refills). Refusing to boot beats running corrupted.
 * All problems are reported at once, each naming its env var.
 */
export function validateConfig(c: AppConfig): AppConfig {
  const problems: string[] = [];
  if (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535) {
    problems.push(`PORT must be an integer in 1..65535 (got ${c.port})`);
  }
  if (!(c.maxCostPerRequestUsd > 0)) {
    problems.push(`MAX_COST_PER_REQUEST_USD must be > 0 (got ${c.maxCostPerRequestUsd})`);
  }
  if (!(c.dailyBudgetUsd > 0)) {
    problems.push(`DAILY_BUDGET_USD must be > 0 (got ${c.dailyBudgetUsd})`);
  }
  if (!Number.isInteger(c.maxOutputTokens) || c.maxOutputTokens < 1) {
    problems.push(`MAX_OUTPUT_TOKENS must be an integer >= 1 (got ${c.maxOutputTokens})`);
  }
  if (!Number.isInteger(c.rateCapacity) || c.rateCapacity < 1) {
    problems.push(`RATE_CAPACITY must be an integer >= 1 (got ${c.rateCapacity})`);
  }
  if (!(c.rateRefillPerSec > 0)) {
    problems.push(`RATE_REFILL_PER_SEC must be > 0 (got ${c.rateRefillPerSec})`);
  }
  if (problems.length > 0) {
    throw new Error(`invalid configuration:\n- ${problems.join("\n- ")}`);
  }
  return c;
}

export const config: AppConfig = validateConfig({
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
});

/** Run without a network call (and without spending money) when there is no key. */
export const useMock =
  config.apiKey === "" || process.env.NODE_ENV === "test" || config.model === "mock";
