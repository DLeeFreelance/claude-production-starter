import { config } from "./config";
import type { LLMProvider } from "./llm/provider";
import { TokenBucketLimiter } from "./guards/rateLimit";
import { inspectInput, wrapUserContent } from "./guards/promptInjection";
import { BudgetTracker, estimateTokens, costUsd } from "./guards/cost";
import { validateTicket, type Ticket } from "./schema/structured";

const SYSTEM = [
  "You classify customer support messages.",
  'Respond with ONLY a JSON object of the form {"category","sentiment","priority","summary"}.',
  "category is one of: question, complaint, request, feedback, other.",
  "sentiment is one of: positive, neutral, negative.",
  "priority is one of: low, medium, high.",
  "summary is one short sentence.",
].join("\n");

/**
 * Honesty guard, not a gate: the per-request cap is enforced pre-flight on a
 * token estimate, so the actual settled cost can exceed it. By then the money is
 * spent; log the overshoot instead of hiding it (see README, Known limitations).
 */
function warnIfOverCap(actualRequestUsd: number): void {
  if (actualRequestUsd > config.maxCostPerRequestUsd) {
    console.warn(
      `per-request cost overshoot: actual $${actualRequestUsd.toFixed(6)} exceeded ` +
        `MAX_COST_PER_REQUEST_USD=${config.maxCostPerRequestUsd} after settlement`,
    );
  }
}

export type PipelineOutcome =
  | { status: 200; data: Ticket; costUsd: number; provider: string }
  | { status: 400; error: string; risk: string; reasons: string[] }
  | { status: 429; error: string; retryAfterSec: number }
  | { status: 402; error: string; remainingUsd: number }
  | { status: 422; error: string };

export interface Deps {
  provider: LLMProvider;
  limiter: TokenBucketLimiter;
  budget: BudgetTracker;
}

/**
 * The four production guards, in order, around one model call:
 *   1. rate limit        2. prompt-injection guard
 *   3. cost/budget gate  4. model call -> structured-output validation (with one repair)
 */
export async function runPipeline(
  clientKey: string,
  message: string,
  deps: Deps,
): Promise<PipelineOutcome> {
  // 1. Rate limit
  const rl = deps.limiter.take(clientKey);
  if (!rl.allowed) {
    return { status: 429, error: "rate limit exceeded", retryAfterSec: rl.retryAfterSec };
  }

  // 2. Prompt-injection guard
  const verdict = inspectInput(message);
  if (!verdict.allowed) {
    return {
      status: 400,
      error: "input rejected by prompt-injection guard",
      risk: verdict.risk,
      reasons: verdict.reasons,
    };
  }
  const userContent = wrapUserContent(message);

  // 3. Cost control: refuse before spending. Two gates: a per-request ceiling and the
  //    daily budget. The estimate is *reserved* (check-and-record in one step) so a
  //    concurrent request cannot pass the affordability check on the same funds while
  //    this one is mid-flight; the reservation is settled to actual usage afterwards.
  const estInputTokens = estimateTokens(SYSTEM + userContent);
  const estCost = costUsd(config.model, estInputTokens, config.maxOutputTokens);
  if (estCost > config.maxCostPerRequestUsd) {
    return { status: 402, error: "request exceeds per-request cost cap", remainingUsd: deps.budget.remaining() };
  }
  if (!deps.budget.tryReserve(estCost)) {
    return { status: 402, error: "daily budget exhausted", remainingUsd: deps.budget.remaining() };
  }

  // 4. Model call, output capped. Release the reservation if the call fails.
  let first;
  try {
    first = await deps.provider.complete({
      system: SYSTEM,
      user: userContent,
      model: config.model,
      maxOutputTokens: config.maxOutputTokens,
    });
  } catch (err) {
    deps.budget.settle(estCost, 0);
    throw err;
  }
  const spent = costUsd(config.model, first.usage.inputTokens, first.usage.outputTokens);
  deps.budget.settle(estCost, spent);
  let totalSpent = spent;
  warnIfOverCap(totalSpent);

  // 5. Structured-output validation, with a single bounded repair attempt. The repair
  //    is a second spend, so it must re-pass both cost gates before it happens: the
  //    per-request cap on the request's cumulative cost, and a fresh reservation
  //    against whatever budget is left after the first call settled.
  let validated = validateTicket(first.text);
  if (!validated.ok) {
    const repairUser = `${userContent}\n\nYour previous answer was invalid: ${validated.error}.\nReturn ONLY corrected JSON.`;
    const estRepair = costUsd(config.model, estimateTokens(SYSTEM + repairUser), config.maxOutputTokens);
    if (totalSpent + estRepair > config.maxCostPerRequestUsd) {
      return { status: 402, error: "request exceeds per-request cost cap", remainingUsd: deps.budget.remaining() };
    }
    if (!deps.budget.tryReserve(estRepair)) {
      return { status: 402, error: "daily budget exhausted", remainingUsd: deps.budget.remaining() };
    }
    let repair;
    try {
      repair = await deps.provider.complete({
        system: SYSTEM,
        user: repairUser,
        model: config.model,
        maxOutputTokens: config.maxOutputTokens,
      });
    } catch (err) {
      deps.budget.settle(estRepair, 0);
      throw err;
    }
    const repairSpent = costUsd(config.model, repair.usage.inputTokens, repair.usage.outputTokens);
    deps.budget.settle(estRepair, repairSpent);
    totalSpent += repairSpent;
    warnIfOverCap(totalSpent);
    validated = validateTicket(repair.text);
  }
  if (!validated.ok) {
    return { status: 422, error: `model output failed validation: ${validated.error}` };
  }

  return {
    status: 200,
    data: validated.data,
    // Total across first call + repair: the same number the budget recorded.
    costUsd: Number(totalSpent.toFixed(6)),
    provider: deps.provider.name,
  };
}
