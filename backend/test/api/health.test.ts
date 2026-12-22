import '../useTestDatabase.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'

test('GET /api/health reports database up', async () => {
  const server = buildServer()
  const response = await server.inject({ method: 'GET', url: '/api/health' })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true, database: 'up' })
  await server.close()
})

test('GET /api/unknown returns the unified error shape', async () => {
  const server = buildServer()
  const response = await server.inject({ method: 'GET', url: '/api/unknown' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
  await server.close()
})
