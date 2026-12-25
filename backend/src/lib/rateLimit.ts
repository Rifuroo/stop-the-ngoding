// Simple in-memory sliding-window limiter to protect the Gemini quota on public demo deployments.
export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds: number
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>()

  return function check(key: string, now: number = Date.now()): RateLimitResult {
    const windowStart = now - windowMs
    const recent = (hits.get(key) ?? []).filter((timestamp) => timestamp > windowStart)

    if (recent.length >= maxRequests) {
      const oldest = recent[0]
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      hits.set(key, recent)
      return { allowed: false, retryAfterSeconds }
    }

    recent.push(now)
    hits.set(key, recent)
    return { allowed: true, retryAfterSeconds: 0 }
  }
}
