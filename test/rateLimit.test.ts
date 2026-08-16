import { describe, it, expect } from "vitest";
import { TokenBucketLimiter } from "../src/guards/rateLimit";

describe("TokenBucketLimiter", () => {
  it("allows up to capacity, then blocks", () => {
    const limiter = new TokenBucketLimiter(2, 1);
    const now = 1000;
    expect(limiter.take("k", now).allowed).toBe(true);
    expect(limiter.take("k", now).allowed).toBe(true);
    const third = limiter.take("k", now);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("refills over time", () => {
    const limiter = new TokenBucketLimiter(1, 1);
    expect(limiter.take("k", 0).allowed).toBe(true);
    expect(limiter.take("k", 0).allowed).toBe(false);
    expect(limiter.take("k", 1000).allowed).toBe(true);
  });

  it("tracks each client key separately", () => {
    const limiter = new TokenBucketLimiter(1, 1);
    expect(limiter.take("a", 0).allowed).toBe(true);
    expect(limiter.take("b", 0).allowed).toBe(true);
  });
});
