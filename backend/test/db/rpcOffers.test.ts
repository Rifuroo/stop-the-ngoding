import test from 'node:test'
import assert from 'node:assert/strict'
import { resetTestDatabase, testPool } from '../helpers.ts'

type PgError = { code: string }

test('approve consumes reserved stock exactly once', async () => {
  await resetTestDatabase()
  const first = await testPool.query("select approve_offer('TL-204','Pengurus') as id")
  assert.equal(first.rows[0].id, 'TL-204')
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id = 'TL-204'")
  assert.equal(outbox.rows[0].n, 1)
  // Seed reserves 90 kg on L-CR-01 and 60 kg on L-CR-02; approve must consume every one of them.
  const consumed = await testPool.query(
    "select count(*)::int as n from stock_reservations where offer_id = 'TL-204' and status = 'consumed'",
  )
  assert.equal(consumed.rows[0].n, 2)
  const stillReserved = await testPool.query(
    "select count(*)::int as n from stock_reservations where offer_id = 'TL-204' and status = 'reserved'",
  )
  assert.equal(stillReserved.rows[0].n, 0)
  const audit = await testPool.query(
    `select actor, actor_type, type from audit_logs
      where offer_id = 'TL-204' and type = 'approved' and actor = 'Pengurus'`,
  )
  assert.equal(audit.rows.length, 1)
  assert.deepEqual(audit.rows[0], { actor: 'Pengurus', actor_type: 'human', type: 'approved' })
  await assert.rejects(
    testPool.query("select approve_offer('TL-204','Pengurus')"),
    (error: PgError) => error.code === 'PT409',
  )
})

test('double approve writes one outbox row under concurrency', async () => {
  await resetTestDatabase()
  const results = await Promise.allSettled([
    testPool.query("select approve_offer('TL-205','Pengurus')"),
    testPool.query("select approve_offer('TL-205','Pengurus')"),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id = 'TL-205'")
  assert.equal(outbox.rows[0].n, 1)
})

test('edit price flips the gate both ways', async () => {
  await resetTestDatabase()
  await testPool.query("select update_offer('TL-204', 47000, 150, 'Pengurus')")
  let row = await testPool.query("select status, gate_level from offers where id = 'TL-204'")
  assert.deepEqual(row.rows[0], { status: 'gate_price_low', gate_level: 'elevated' })
  await testPool.query("select update_offer('TL-204', 48000, 150, 'Pengurus')")
  row = await testPool.query("select status, gate_level from offers where id = 'TL-204'")
  assert.deepEqual(row.rows[0], { status: 'pending_approval', gate_level: 'standard' })
})

test('raising volume past available stock rolls back', async () => {
  await resetTestDatabase()
  await assert.rejects(
    testPool.query("select update_offer('TL-204', 49000, 400, 'Pengurus')"),
    (error: PgError) => error.code === 'PT422',
  )
  const row = await testPool.query("select volume_kg from offers where id = 'TL-204'")
  assert.equal(row.rows[0].volume_kg, 150)
  const reserved = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as kg from stock_reservations where offer_id = 'TL-204' and status = 'reserved'",
  )
  assert.equal(reserved.rows[0].kg, 150)
})

test('changing volume re-reserves lots of the offer commodity', async () => {
  await resetTestDatabase()
  await testPool.query("select update_offer('TL-204', 49000, 100, 'Pengurus')")
  const reserved = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as kg from stock_reservations where status = 'reserved' and harvest_lot_id like 'L-CR-%'",
  )
  assert.equal(reserved.rows[0].kg, 250)
  const own = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as kg from stock_reservations where offer_id = 'TL-204' and status = 'reserved' and harvest_lot_id like 'L-CR-%'",
  )
  assert.equal(own.rows[0].kg, 100)
})

test('edit whose farmer net is negative is rejected without changing the offer', async () => {
  await resetTestDatabase()
  // 1000 * 10 - 450000 = -440000
  await assert.rejects(
    testPool.query("select update_offer('TL-204', 1000, 10, 'Pengurus')"),
    (error: PgError) => error.code === 'PT422',
  )
  const row = await testPool.query("select offer_price, volume_kg from offers where id = 'TL-204'")
  assert.deepEqual(row.rows[0], { offer_price: 49000, volume_kg: 150 })
  const reserved = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as kg from stock_reservations where offer_id = 'TL-204' and status = 'reserved'",
  )
  assert.equal(reserved.rows[0].kg, 150)
})

test('create_offer_drafts rejects a draft whose farmer net is negative', async () => {
  await resetTestDatabase()
  // 1000 * 10 - 400000 = -390000; stock and max_order would otherwise pass.
  await assert.rejects(
    testPool.query(`select create_offer_drafts(null, '[
      {"commodityId":"tomat","buyerId":"B-02","volumeKg":10,"offerPrice":1000}
    ]'::jsonb, 'Agen')`),
    (error: PgError) => error.code === 'PT422',
  )
  const count = await testPool.query("select count(*)::int as n from offers where id > 'TL-206'")
  assert.equal(count.rows[0].n, 0)
})

test('reject releases reserved stock and blocks later edit', async () => {
  await resetTestDatabase()
  await testPool.query("select reject_offer('TL-204','Pengurus','uji')")
  const available = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as reserved from stock_reservations where status='reserved' and harvest_lot_id like 'L-CR-%'",
  )
  assert.equal(available.rows[0].reserved, 150)
  await assert.rejects(
    testPool.query("select update_offer('TL-204', 49000, 150, 'Pengurus')"),
    (error: PgError) => error.code === 'PT409',
  )
})

test('create_offer_drafts is atomic when one draft exceeds stock', async () => {
  await resetTestDatabase()
  await assert.rejects(
    testPool.query(`select create_offer_drafts(null, '[
      {"commodityId":"cabai_rawit_merah","buyerId":"B-01","volumeKg":40,"offerPrice":49000}
    ]'::jsonb, 'Agen')`),
    (error: PgError) => error.code === 'PT422',
  )
  const count = await testPool.query(
    "select count(*)::int as n from offers where run_id is null and id like 'TL-%' and id::text > 'TL-206'",
  )
  assert.equal(count.rows[0].n, 0)
})

test('bulk approve is atomic per commodity', async () => {
  await resetTestDatabase()
  const result = await testPool.query("select bulk_approve_offers('cabai_rawit_merah','Pengurus') as ids")
  assert.equal(result.rows[0].ids.length, 2)
  const outbox = await testPool.query(
    "select count(*)::int as n from outbox_messages where offer_id in ('TL-204','TL-205')",
  )
  assert.equal(outbox.rows[0].n, 2)
})

test('bulk approve returns an empty array when nothing is pending', async () => {
  await resetTestDatabase()
  await testPool.query("select bulk_approve_offers('cabai_rawit_merah','Pengurus')")
  const second = await testPool.query("select bulk_approve_offers('cabai_rawit_merah','Pengurus') as ids")
  assert.deepEqual(second.rows[0].ids, [])
})

test('create_offer_drafts reserves stock and adds the price guardrail trace', async () => {
  await resetTestDatabase()
  const created = await testPool.query(`select create_offer_drafts(null, '[
    {"commodityId":"tomat","buyerId":"B-02","volumeKg":50,"offerPrice":12000,"deliveryDate":"2026-12-29"},
    {"commodityId":"tomat","buyerId":"B-03","volumeKg":40,"offerPrice":11000}
  ]'::jsonb, 'Agen') as id`)
  assert.deepEqual(created.rows.map((row) => row.id), ['TL-207', 'TL-208'])

  const rows = await testPool.query(
    "select id, status, gate_level, logistics_cost, market_ref_price from offers where id > 'TL-206' order by id",
  )
  // Caller-sent prices for logistics/ref are ignored; the buyer and market rows win.
  assert.deepEqual(rows.rows, [
    { id: 'TL-207', status: 'pending_approval', gate_level: 'standard', logistics_cost: 400000, market_ref_price: 12000 },
    { id: 'TL-208', status: 'gate_price_low', gate_level: 'elevated', logistics_cost: 180000, market_ref_price: 12000 },
  ])

  const trace = await testPool.query(
    "select offer_id, tool, status from offer_trace_steps where offer_id > 'TL-206' order by offer_id",
  )
  assert.deepEqual(trace.rows, [
    { offer_id: 'TL-208', tool: 'policy_guardrail("below_market_threshold")', status: 'warning' },
  ])

  const reserved = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as kg from stock_reservations where offer_id > 'TL-206' and status = 'reserved'",
  )
  assert.equal(reserved.rows[0].kg, 90)
})
