export interface RateDecision {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
}

interface Bucket {
  tokens: number;
  last: number;
}

/**
 * Token-bucket rate limiter, keyed per client (API key or IP).
 *
 * In-memory and single-instance on purpose: it is dependency-free and obvious.
 * For multiple instances, back the bucket with Redis (INCR + EXPIRE) using the same shape.
 */
export class TokenBucketLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private lastSweep = 0;
  /** Time for a fully drained bucket to refill to capacity; also the sweep cadence. */
  private readonly sweepIntervalMs: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
  ) {
    this.sweepIntervalMs = (capacity / refillPerSec) * 1000;
  }

  /** Number of buckets currently held. Exposed so tests can assert memory stays bounded. */
  get size(): number {
    return this.buckets.size;
  }

  /**
   * Evict buckets that have refilled to capacity: a full bucket is
   * indistinguishable from an absent one, so keeping it is pure memory cost.
   * Without this, a caller cycling arbitrary keys grows the map without bound
   * (memory DoS). Runs at most once per full-refill interval, so the O(n) walk
   * amortizes to O(1) per take; active (partially drained) buckets are never
   * touched, so behavior for live keys is unchanged.
   */
  private sweep(now: number): void {
    if (now - this.lastSweep < this.sweepIntervalMs) return;
    this.lastSweep = now;
    for (const [key, bucket] of this.buckets) {
      const elapsedSec = Math.max(0, (now - bucket.last) / 1000);
      if (bucket.tokens + elapsedSec * this.refillPerSec >= this.capacity) {
        this.buckets.delete(key);
      }
    }
  }

  take(key: string, now: number = Date.now()): RateDecision {
    this.sweep(now);
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, last: now };

    const elapsedSec = Math.max(0, (now - bucket.last) / 1000);
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSec * this.refillPerSec);
    bucket.last = now;

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      this.buckets.set(key, bucket);
      return { allowed: true, retryAfterSec: 0, remaining: Math.floor(bucket.tokens) };
    }

    this.buckets.set(key, bucket);
    const needed = 1 - bucket.tokens;
    return {
      allowed: false,
      retryAfterSec: Math.ceil(needed / this.refillPerSec),
      remaining: 0,
    };
  }
}
