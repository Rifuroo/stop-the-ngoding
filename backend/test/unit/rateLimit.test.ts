import assert from 'node:assert/strict'
import test from 'node:test'
import { createRateLimiter } from '../../src/lib/rateLimit.ts'

test('rate limiter allows up to maxRequests then returns retryAfterSeconds', () => {
  const check = createRateLimiter(2, 60_000)
  assert.equal(check('ip-1', 1000).allowed, true)
  assert.equal(check('ip-1', 2000).allowed, true)

  const blocked = check('ip-1', 3000)
  assert.equal(blocked.allowed, false)
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 60)

  // Different IP is tracked independently.
  assert.equal(check('ip-2', 3000).allowed, true)

  // Once the window slides past the oldest hit, requests are allowed again.
  assert.equal(check('ip-1', 61_001).allowed, true)
})
