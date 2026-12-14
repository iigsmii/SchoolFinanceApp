export interface FixedWindowRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxBuckets: number;
}

/**
 * Fixed-window limiter with a hard bound on key cardinality. Expired keys are evicted before
 * refusing a new key; when all buckets are still live, unknown keys fail closed rather than
 * allowing attacker-controlled IP churn to grow the in-memory map without limit.
 */
export function createFixedWindowRateLimiter({
  maxRequests,
  windowMs,
  maxBuckets,
}: FixedWindowRateLimiterOptions): (key: string, now?: number) => boolean {
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || !Number.isFinite(windowMs) || windowMs < 1 || !Number.isInteger(maxBuckets) || maxBuckets < 1) {
    throw new Error('Invalid fixed-window rate limiter configuration.');
  }

  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (key: string, now = Date.now()): boolean => {
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (!bucket && buckets.size >= maxBuckets) {
        for (const [existingKey, existing] of buckets) {
          if (existing.resetAt <= now) buckets.delete(existingKey);
        }
        if (buckets.size >= maxBuckets) return false;
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    return bucket.count <= maxRequests;
  };
}
