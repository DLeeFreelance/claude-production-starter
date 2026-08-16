import { PRICING } from "../config";

/**
 * Rough token estimate for pre-flight budgeting: ~4 characters per token.
 * Good enough to decide whether to spend; the real usage comes back from the API.
 */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function costUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICING[model] ?? PRICING["mock"]!;
  return (inputTokens / 1_000_000) * price.inputPerMTok + (outputTokens / 1_000_000) * price.outputPerMTok;
}

function currentDay(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Tracks spend against a rolling daily budget. In-memory and single-instance;
 * swap the counter for a shared store (Redis/DB) to enforce budgets across a fleet.
 */
export class BudgetTracker {
  private spentToday = 0;
  private day = currentDay();

  constructor(private readonly dailyBudgetUsd: number) {}

  private roll(): void {
    const today = currentDay();
    if (today !== this.day) {
      this.day = today;
      this.spentToday = 0;
    }
  }

  remaining(): number {
    this.roll();
    return Math.max(0, this.dailyBudgetUsd - this.spentToday);
  }

  canAfford(estimatedCostUsd: number): boolean {
    return estimatedCostUsd <= this.remaining();
  }

  record(costUsd: number): void {
    this.roll();
    this.spentToday += costUsd;
  }

  get spent(): number {
    this.roll();
    return this.spentToday;
  }
}
