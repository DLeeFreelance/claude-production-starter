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
    // Rate-limit on the transport identity (req.ip), which the caller cannot freely
    // forge. Never key the limiter on a client-supplied header like `x-api-key`:
    // anyone could rotate the value and mint a fresh bucket per request. `x-api-key`
    // may still be logged as an identity label, but real per-key limiting requires
    // upstream authentication that verifies the key before trusting it.
    const clientKey = (req.ip ?? "anon").toString();

    try {
      const outcome = await runPipeline(clientKey, message, { provider, limiter, budget });
      if (outcome.status === 429) res.setHeader("Retry-After", String(outcome.retryAfterSec));
      const { status, ...body } = outcome;
      res.status(status).json(body);
    } catch (err) {
      // Log the real failure server-side; never echo upstream/internal error text
      // to the client (it can carry hostnames, key fragments, or provider details).
      console.error("upstream model error:", err);
      res.status(502).json({ error: "upstream model error" });
    }
  });

  return app;
}
