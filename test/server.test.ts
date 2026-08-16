import { describe, it, expect } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createServer } from "../src/index";
import { MockProvider } from "../src/llm/mock";
import { TokenBucketLimiter } from "../src/guards/rateLimit";
import { BudgetTracker } from "../src/guards/cost";
import type { Deps } from "../src/pipeline";

/** Boot the real Express app on an ephemeral port and hand the test its base URL. */
async function withApp(
  overrides: Partial<Deps>,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = await createServer(overrides);
  const server: Server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function chat(baseUrl: string, message: string, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ message }),
  });
}

describe("upstream error handling over HTTP", () => {
  it("does not leak upstream error text to the client", async () => {
    const sensitive = "connect ECONNREFUSED api.internal:8443 (key sk-ant-SECRET)";
    const overrides = {
      provider: {
        name: "boom",
        async complete(): Promise<never> {
          throw new Error(sensitive);
        },
      },
      limiter: new TokenBucketLimiter(10, 10),
      budget: new BudgetTracker(5),
    };
    await withApp(overrides, async (baseUrl) => {
      const res = await chat(baseUrl, "hello there");
      expect(res.status).toBe(502);
      const body = await res.text();
      expect(body).not.toContain("SECRET");
      expect(body).not.toContain("ECONNREFUSED");
      expect(JSON.parse(body).error).toBe("upstream model error");
    });
  });
});

describe("rate limiting over HTTP", () => {
  it("cannot be bypassed by rotating the x-api-key header from the same IP", async () => {
    // Capacity 1, negligible refill: the same caller gets exactly one request.
    const overrides = {
      provider: new MockProvider(),
      limiter: new TokenBucketLimiter(1, 0.001),
      budget: new BudgetTracker(5),
    };
    await withApp(overrides, async (baseUrl) => {
      const first = await chat(baseUrl, "hello there", { "x-api-key": "key-A" });
      expect(first.status).toBe(200);

      // Same IP, different self-declared key. A forged header must not mint a fresh bucket.
      const second = await chat(baseUrl, "hello again", { "x-api-key": "key-B" });
      expect(second.status).toBe(429);
      expect(second.headers.get("retry-after")).not.toBeNull();
    });
  });
});
