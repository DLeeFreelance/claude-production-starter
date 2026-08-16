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

  it("bounds memory by evicting fully-refilled idle buckets", () => {
    const limiter = new TokenBucketLimiter(2, 1);
    // A caller cycling arbitrary keys (the memory-DoS shape) fills the map.
    for (let i = 0; i < 5000; i++) limiter.take(`transient-${i}`, 0);
    expect(limiter.size).toBe(5000);
    // 10s later every transient bucket has refilled to capacity and carries no
    // state worth keeping. Continued traffic must not drag thousands of dead
    // buckets along.
    limiter.take("fresh", 10_000);
    expect(limiter.size).toBeLessThanOrEqual(2);
  });

  it("never evicts a bucket that still holds rate-limit state", () => {
    const limiter = new TokenBucketLimiter(5, 1);
    for (let i = 0; i < 5; i++) limiter.take("drained", 0);
    // Touch it mid-refill so it is not yet back to capacity when the sweep runs.
    limiter.take("drained", 3000);
    limiter.take("other", 5000); // crosses the sweep interval
    expect(limiter.size).toBe(2); // "drained" survived, its partial state intact
    // And its limiting state is really intact: not enough tokens for 5 more takes.
    let allowed = 0;
    for (let i = 0; i < 5; i++) if (limiter.take("drained", 5000).allowed) allowed += 1;
    expect(allowed).toBeLessThan(5);
  });
});
