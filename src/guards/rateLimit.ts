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

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
  ) {}

  take(key: string, now: number = Date.now()): RateDecision {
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
