import express from "express";
import { config, useMock } from "./config";
import { TokenBucketLimiter } from "./guards/rateLimit";
import { BudgetTracker } from "./guards/cost";
import { MockProvider } from "./llm/mock";
import { runPipeline, type Deps } from "./pipeline";
import type { LLMProvider } from "./llm/provider";

export async function buildProvider(): Promise<LLMProvider> {
  if (useMock) return new MockProvider();
  const { AnthropicProvider } = await import("./llm/anthropic");
  return new AnthropicProvider(config.apiKey);
}

/**
 * Build the Express app. Dependencies are injectable so tests drive the pipeline
 * with a mock provider, a fresh limiter, and a controlled budget.
 */
export async function createServer(overrides: Partial<Deps> = {}) {
  const provider = overrides.provider ?? (await buildProvider());
  const limiter = overrides.limiter ?? new TokenBucketLimiter(config.rateCapacity, config.rateRefillPerSec);
  const budget = overrides.budget ?? new BudgetTracker(config.dailyBudgetUsd);

  const app = express();
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, provider: provider.name, mock: useMock });
  });

  app.post("/chat", async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    if (message.trim() === "") {
      res.status(400).json({ error: "message is required" });
      return;
    }
    const clientKey = (req.header("x-api-key") ?? req.ip ?? "anon").toString();

    try {
      const outcome = await runPipeline(clientKey, message, { provider, limiter, budget });
      if (outcome.status === 429) res.setHeader("Retry-After", String(outcome.retryAfterSec));
      const { status, ...body } = outcome;
      res.status(status).json(body);
    } catch (err) {
      res.status(502).json({ error: "upstream model error", detail: (err as Error).message });
    }
  });

  return app;
}
