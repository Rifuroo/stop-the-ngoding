import '../useTestDatabase.ts'
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { resetTestDatabase, testPool } from '../helpers.ts'
import {
  calculateOffer,
  checkPriceGuardrail,
  draftOfferMessage,
  findMatchingBuyers,
  readFarmerStock,
  readMarketPrice,
  submitOfferDrafts,
} from '../../src/agent/tools.ts'

before(async () => {
  await resetTestDatabase()
})

test('readMarketPrice returns the latest reference price and delta', async () => {
  const result = await readMarketPrice({ commodityId: 'cabai_rawit_merah' })
  assert.equal(result.price, 48000)
  assert.equal(result.unit, 'kg')
  assert.equal(result.delta, 11.1)
})

test('readFarmerStock reports available kg after reservations', async () => {
  const result = await readFarmerStock({ commodityId: 'cabai_rawit_merah' })
  assert.equal(result.availableKg, 20)
  assert.equal(result.lots.length, 4)
})

test('findMatchingBuyers respects max order and suggests a split', async () => {
  const result = await findMatchingBuyers({ commodityId: 'cabai_rawit_merah', volumeKg: 300 })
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
    commodityId: 'cabai_rawit_merah',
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
  const low = await checkPriceGuardrail({ commodityId: 'cabai_rawit_merah', offerPrice: 47000 })
  assert.equal(low.allowed, false)
  assert.equal(low.marketRefPrice, 48000)
  const ok = await checkPriceGuardrail({ commodityId: 'cabai_rawit_merah', offerPrice: 49000 })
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
  await readMarketPrice({ commodityId: 'cabai_rawit_merah' }, runId)
  await readFarmerStock({ commodityId: 'cabai_rawit_merah' }, runId)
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

// The studio renders trace results verbatim, so a stored clipped JSON blob would show as broken data.
function assertStoredResultIsReadable(result: string) {
  assert.equal(typeof result, 'string')
  assert.ok(result.length > 0)
  assert.ok(result.length <= 400, `trace result too long (${result.length}): ${result}`)
  // Prose passes through; anything that looks like JSON must still parse.
  if (result.startsWith('{') || result.startsWith('[')) JSON.parse(result)
}

test('every tool stores a short readable trace result', async () => {
  const run = await testPool.query<{ id: string }>("insert into agent_runs (prompt) values ('uji ringkas') returning id")
  const runId = run.rows[0].id
  await readMarketPrice({ commodityId: 'cabai_rawit_merah' }, runId)
  await readFarmerStock({ commodityId: 'cabai_rawit_merah' }, runId)
  await findMatchingBuyers({ commodityId: 'cabai_rawit_merah', volumeKg: 300 }, runId)
  await calculateOffer({ commodityId: 'cabai_rawit_merah', buyerId: 'B-01', offerPrice: 49000, volumeKg: 10 }, runId)
  await checkPriceGuardrail({ commodityId: 'cabai_rawit_merah', offerPrice: 47000 }, runId)
  await draftOfferMessage(
    { commodityId: 'cabai_rawit_merah', buyerId: 'B-01', offerPrice: 49000, volumeKg: 10 },
    runId,
  )
  await submitOfferDrafts({
    runId,
    offers: [{ commodityId: 'cabai_rawit_merah', buyerId: 'B-01', offerPrice: 49000, volumeKg: 10 }],
  })

  const rows = await testPool.query<{ tool: string; result: string }>(
    'select tool, result from offer_trace_steps where run_id = $1 order by seq',
    [runId],
  )
  assert.equal(rows.rows.length, 7)
  for (const row of rows.rows) assertStoredResultIsReadable(row.result)
})

test('check_farmer_stock stores prose under 400 chars, not truncated JSON', async () => {
  const run = await testPool.query<{ id: string }>("insert into agent_runs (prompt) values ('uji stok') returning id")
  const runId = run.rows[0].id
  await readFarmerStock({ commodityId: 'cabai_rawit_merah' }, runId)
  const row = await testPool.query<{ result: string }>(
    "select result from offer_trace_steps where run_id = $1 and tool like 'check_farmer_stock(%'",
    [runId],
  )
  const stored = row.rows[0].result
  assert.ok(stored.length < 400, `stored result is ${stored.length} chars`)
  let parsed: unknown = stored
  try {
    parsed = JSON.parse(stored)
  } catch {
    parsed = stored
  }
  assert.equal(typeof parsed, 'string')
  assert.match(stored, /kg tersedia dari \d+ lot/)
})
