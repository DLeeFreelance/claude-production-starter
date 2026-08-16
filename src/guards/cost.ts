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

  /**
   * Check-and-record in one synchronous step. A plain canAfford-then-record pair
   * has a gap where a concurrent request also passes the check on the same funds;
   * reserving the estimate up front closes it (single-threaded JS makes this
   * atomic as long as no await sits between check and record, which is why the
   * two live in one method). Returns false, reserving nothing, if the estimate
   * does not fit the remaining budget.
   */
  tryReserve(estimatedCostUsd: number): boolean {
    this.roll();
    if (estimatedCostUsd > this.dailyBudgetUsd - this.spentToday) return false;
    this.spentToday += estimatedCostUsd;
    return true;
  }

  /**
   * Reconcile a reservation to the actual cost reported by the API (pass 0 to
   * release it entirely, e.g. when the call failed). If the UTC day rolled
   * between reserve and settle, the reservation was already zeroed with the old
   * day; clamp at 0 rather than crediting the new day.
   */
  settle(reservedUsd: number, actualUsd: number): void {
    this.roll();
    this.spentToday = Math.max(0, this.spentToday - reservedUsd + actualUsd);
    // Honesty guard, not a gate: the reservation was an estimate, so the actual
    // usage the API reports can land the day over budget after the fact. That
    // overshoot cannot be prevented pre-flight; make it observable in the logs
    // instead of silent (see README, Known limitations).
    if (actualUsd > reservedUsd && this.spentToday > this.dailyBudgetUsd) {
      console.warn(
        `budget overshoot: actual cost $${actualUsd.toFixed(6)} exceeded the reserved estimate ` +
          `$${reservedUsd.toFixed(6)}; spent today $${this.spentToday.toFixed(6)} is over the ` +
          `daily budget $${this.dailyBudgetUsd}`,
      );
    }
  }

  get spent(): number {
    this.roll();
    return this.spentToday;
  }
}
