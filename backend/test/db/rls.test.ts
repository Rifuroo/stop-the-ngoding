import test from 'node:test'
import assert from 'node:assert/strict'
import { resetTestDatabase, testPool } from '../helpers.ts'

test('anon cannot read offers through the Data API role', async () => {
  const client = await testPool.connect()
  try {
    await client.query('begin')
    await client.query('set local role anon')
    await assert.rejects(
      client.query('select count(*) from public.offers'),
      /permission denied/i,
    )
  } finally {
    await client.query('rollback')
    client.release()
  }
})

// Deferred from Task 2: needs >= 5 seeded offers.
test('service connection can read offers', async () => {
  await resetTestDatabase()
  const result = await testPool.query('select count(*)::int as n from public.offers')
  assert.ok(result.rows[0].n >= 5, `expected at least 5 offers, got ${result.rows[0].n}`)
})
