export class AuthRateLimitError extends Error {
  constructor(public readonly retryAfter: number) {
    super("Too many authentication requests. Please try again later.");
  }
}
// Bounded process-local limiter. No untrusted forwarded-IP headers are used.
// The global endpoint bucket also bounds requests with rotating account names.
export function createAuthRateLimiter(now = () => Date.now()) {
  const buckets = new Map<string, { count: number; until: number }>();
  return (key: string, limit: number, windowMs = 60000) => {
    const time = now();
    if (buckets.size >= 10000) {
      for (const [key, bucket] of buckets) if (bucket.until <= time) buckets.delete(key);
      if (buckets.size >= 10000 && !buckets.has(key)) throw new AuthRateLimitError(60);
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.until <= time) {
      bucket = { count: 0, until: time + windowMs };
      buckets.set(key, bucket);
    }
    if (bucket.count >= limit)
      throw new AuthRateLimitError(Math.max(1, Math.ceil((bucket.until - time) / 1000)));
    bucket.count++;
  };
}
export const enforceAuthLimit = createAuthRateLimiter();
