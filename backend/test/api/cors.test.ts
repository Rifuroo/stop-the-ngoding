import '../useTestDatabase.ts'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'
import { config } from '../../src/config.ts'

const server = buildServer()

after(async () => {
  await server.close()
})

// The browser sends a preflight before PATCH; without PATCH in the allow-list Chrome blocks the
// approval-queue edit even though curl succeeds.
test('preflight allows PATCH from the configured origin', async () => {
  const response = await server.inject({
    method: 'OPTIONS',
    url: '/api/offers/TL-204',
    headers: {
      origin: config.corsOrigin,
      'access-control-request-method': 'PATCH',
      'access-control-request-headers': 'content-type',
    },
  })
  assert.equal(response.headers['access-control-allow-origin'], config.corsOrigin)
  const allowedMethods = String(response.headers['access-control-allow-methods'])
  assert.match(allowedMethods, /PATCH/)
})

test('preflight still allows POST', async () => {
  const response = await server.inject({
    method: 'OPTIONS',
    url: '/api/offers/TL-204/approve',
    headers: {
      origin: config.corsOrigin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  })
  assert.equal(response.headers['access-control-allow-origin'], config.corsOrigin)
  assert.match(String(response.headers['access-control-allow-methods']), /POST/)
})
