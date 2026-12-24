import '../useTestDatabase.ts'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'
import { resetTestDatabase, testPool } from '../helpers.ts'
import type { OfferDetailResponse } from '../../src/services/offerQueries.ts'
import type { AuditLogResponse } from '../../src/services/auditLogs.ts'

const server = buildServer()

before(async () => {
  await resetTestDatabase()
})

after(async () => {
  await server.close()
})

// Seed offers (reset per group): TL-204/TL-205 cabai_rawit_merah pending, TL-206 tomat gate_price_low, TL-202/203 sent.
// This group mutates TL-204..TL-206 once each, so each offer is used for one mutation only.
test('patch rejects unknown fields and out-of-range values', async () => {
  const unknown = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { status: 'sent' } })
  assert.equal(unknown.statusCode, 400)
  assert.equal(unknown.json().error.code, 'VALIDATION_ERROR')
  const cheap = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 999 } })
  assert.equal(cheap.statusCode, 400)
  assert.equal(cheap.json().error.code, 'VALIDATION_ERROR')
})

test('malformed JSON is 400 VALIDATION_ERROR, not 500', async () => {
  const response = await server.inject({
    method: 'POST',
    url: '/api/offers/TL-204/reject',
    headers: { 'content-type': 'application/json' },
    payload: '{"broken"',
  })
  assert.equal(response.statusCode, 400)
  assert.equal(response.json().error.code, 'VALIDATION_ERROR')
})

test('approve of an unknown offer is 404 NOT_FOUND', async () => {
  const response = await server.inject({ method: 'POST', url: '/api/offers/TL-999/approve' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
})

test('patch volume above availability is 422 and leaves the offer unchanged', async () => {
  const response = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { volumeKg: 400 } })
  assert.equal(response.statusCode, 422)
  assert.equal(response.json().error.code, 'BUSINESS_RULE')
  const after = await server.inject({ method: 'GET', url: '/api/offers/TL-204' })
  assert.equal(after.json().volumeKg, 150)
  assert.equal(after.json().offerPrice, 49000)
})

test('patch below reference flips gate, above restores pending', async () => {
  const low = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 47000 } })
  assert.equal(low.statusCode, 200)
  assert.equal(low.json().status, 'gate_price_low')
  assert.equal(low.json().gateLevel, 'elevated')
  const high = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 48000 } })
  assert.equal(high.statusCode, 200)
  assert.equal(high.json().status, 'pending_approval')
  assert.equal(high.json().gateLevel, 'standard')
})

test('patch volume alone keeps the current price', async () => {
  const response = await server.inject({ method: 'PATCH', url: '/api/offers/TL-205', payload: { volumeKg: 100 } })
  assert.equal(response.statusCode, 200)
  assert.equal(response.json().volumeKg, 100)
  assert.equal(response.json().offerPrice, 48000)
})

test('reject stores the reason and rejects empty edits afterwards', async () => {
  const rejected = await server.inject({ method: 'POST', url: '/api/offers/TL-205/reject', payload: {} })
  assert.equal(rejected.statusCode, 200)
  assert.equal(rejected.json().status, 'rejected')
  const edit = await server.inject({ method: 'PATCH', url: '/api/offers/TL-205', payload: { offerPrice: 49000 } })
  assert.equal(edit.statusCode, 409)
  assert.equal(edit.json().error.code, 'CONFLICT')
})

test('reject with an empty reason substitutes the default reason', async () => {
  const rejected = await server.inject({
    method: 'POST',
    url: '/api/offers/TL-206/reject',
    payload: { reason: '' },
  })
  assert.equal(rejected.statusCode, 200)
  assert.equal(rejected.json().status, 'rejected')
  const logs = await server.inject({ method: 'GET', url: '/api/logs?offerId=TL-206&limit=5' })
  const entries = logs.json<AuditLogResponse[]>()
  assert.ok(entries.some((entry) => entry.type === 'rejected' && entry.action.endsWith('Ditolak oleh pengurus koperasi')))
})

test('bulk approve returns zero when nothing is pending', async () => {
  const response = await server.inject({
    method: 'POST',
    url: '/api/offers/bulk-approve',
    payload: { commodityId: 'beras' },
  })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { approvedCount: 0, offerIds: [] })
})

test('bulk approve rejects a missing commodityId', async () => {
  const response = await server.inject({ method: 'POST', url: '/api/offers/bulk-approve', payload: {} })
  assert.equal(response.statusCode, 400)
  assert.equal(response.json().error.code, 'VALIDATION_ERROR')
})

// Fresh seed for the approve-once assertions: TL-204 and TL-205 are pending again.
test('approve twice returns 409 on the second call and one outbox row', async () => {
  await resetTestDatabase()
  const first = await server.inject({ method: 'POST', url: '/api/offers/TL-204/approve' })
  assert.equal(first.statusCode, 200)
  assert.equal(first.json().status, 'sent')
  const second = await server.inject({ method: 'POST', url: '/api/offers/TL-204/approve' })
  assert.equal(second.statusCode, 409)
  assert.equal(second.json().error.code, 'CONFLICT')
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id = 'TL-204'")
  assert.equal(outbox.rows[0].n, 1)
})

test('bulk approve sends every pending offer of the commodity and writes one outbox each', async () => {
  const response = await server.inject({
    method: 'POST',
    url: '/api/offers/bulk-approve',
    payload: { commodityId: 'cabai_rawit_merah' },
  })
  assert.equal(response.statusCode, 200)
  const body = response.json<{ approvedCount: number; offerIds: string[] }>()
  assert.equal(body.approvedCount, 1)
  assert.deepEqual(body.offerIds, ['TL-205'])
  const outbox = await testPool.query(
    "select offer_id from outbox_messages where offer_id in ('TL-204', 'TL-205') order by offer_id",
  )
  assert.deepEqual(
    outbox.rows.map((row: { offer_id: string }) => row.offer_id),
    ['TL-204', 'TL-205'],
  )
  const detail = await server.inject({ method: 'GET', url: '/api/offers/TL-205' })
  assert.equal(detail.json<OfferDetailResponse>().status, 'sent')
})
