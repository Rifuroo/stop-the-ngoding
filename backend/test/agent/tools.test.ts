import '../useTestDatabase.ts'
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { resetTestDatabase, testPool } from '../helpers.ts'
import {
  calculateOffer,
  checkPriceGuardrail,
  findMatchingBuyers,
  readFarmerStock,
  readMarketPrice,
  submitOfferDrafts,
} from '../../src/agent/tools.ts'

before(async () => {
  await resetTestDatabase()
})

test('readMarketPrice returns the latest reference price and delta', async () => {
  const result = await readMarketPrice({ commodityId: 'cabai_rawit' })
  assert.equal(result.price, 48000)
  assert.equal(result.unit, 'kg')
  assert.equal(result.delta, 11.1)
})

test('readFarmerStock reports available kg after reservations', async () => {
  const result = await readFarmerStock({ commodityId: 'cabai_rawit' })
  assert.equal(result.availableKg, 20)
  assert.equal(result.lots.length, 4)
})

test('findMatchingBuyers respects max order and suggests a split', async () => {
  const result = await findMatchingBuyers({ commodityId: 'cabai_rawit', volumeKg: 300 })
  assert.ok(result.buyers.length >= 1)
  assert.deepEqual(
    result.suggestedSplit.map((part) => part.volumeKg),
    [180, 120],
  )
  assert.ok(result.suggestedSplit.every((part) => part.volumeKg <= part.maxOrderKg))
  assert.equal(result.unallocatedKg, 0)
})

test('calculateOffer recomputes net and gate from the database, not arguments', async () => {
  const result = await calculateOffer({
    commodityId: 'cabai_rawit',
    buyerId: 'B-01',
    offerPrice: 47000,
    volumeKg: 150,
  })
  assert.equal(result.logisticsCost, 450000)
  assert.equal(result.marketRefPrice, 48000)
  assert.equal(result.farmerNet, 6600000)
  assert.equal(result.status, 'gate_price_low')
})

test('checkPriceGuardrail flags a price below the reference', async () => {
  const low = await checkPriceGuardrail({ commodityId: 'cabai_rawit', offerPrice: 47000 })
  assert.equal(low.allowed, false)
  assert.equal(low.marketRefPrice, 48000)
  const ok = await checkPriceGuardrail({ commodityId: 'cabai_rawit', offerPrice: 49000 })
  assert.equal(ok.allowed, true)
})

test('submitOfferDrafts rejects over-stock drafts with no partial rows', async () => {
  await assert.rejects(
    submitOfferDrafts({
      runId: null,
      offers: [{ commodityId: 'tomat', buyerId: 'B-03', offerPrice: 12000, volumeKg: 500 }],
    }),
    (error: { code: string }) => error.code === 'BUSINESS_RULE',
  )
  const rows = await testPool.query("select count(*)::int as n from offers where id > 'TL-206'")
  assert.equal(rows.rows[0].n, 0)
})

test('tools write one trace row per call under the run id', async () => {
  const run = await testPool.query<{ id: string }>("insert into agent_runs (prompt) values ('uji trace') returning id")
  const runId = run.rows[0].id
  await readMarketPrice({ commodityId: 'cabai_rawit' }, runId)
  await readFarmerStock({ commodityId: 'cabai_rawit' }, runId)
  const rows = await testPool.query<{ seq: number; tool: string; status: string }>(
    'select seq, tool, status from offer_trace_steps where run_id = $1 order by seq',
    [runId],
  )
  assert.deepEqual(
    rows.rows.map((row) => row.seq),
    [1, 2],
  )
  assert.match(rows.rows[0].tool, /^get_market_price\(/)
  assert.equal(rows.rows[0].status, 'done')
})
