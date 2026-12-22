import test from 'node:test'
import assert from 'node:assert/strict'
import { testPool } from '../helpers.ts'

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
