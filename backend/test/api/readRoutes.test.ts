import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'
import { resetTestDatabase } from '../helpers.ts'
import type { OfferResponse } from '../../src/lib/serializeOffer.ts'
import type { OfferDetailResponse } from '../../src/services/offerQueries.ts'
import type { MarketPriceResponse } from '../../src/services/market.ts'
import type { BuyerResponse, FarmerResponse } from '../../src/services/directory.ts'
import type { AuditLogResponse } from '../../src/services/auditLogs.ts'

const server = buildServer()

before(async () => {
  await resetTestDatabase()
})

after(async () => {
  await server.close()
})

test('GET /api/offers returns the five seed offers with frontend field names', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers' })
  assert.equal(response.statusCode, 200)
  const offers = response.json<OfferResponse[]>()
  assert.equal(offers.length, 5)
  const pending = offers.find((offer) => offer.id === 'TL-204')
  assert.ok(pending)
  assert.equal(pending.commodity, 'Cabai Rawit')
  assert.equal(pending.channel, 'WhatsApp')
  assert.deepEqual(pending.coords, { x: 265, y: 125 })
  assert.equal(pending.farmerNet, 6900000)
  assert.equal(pending.trace.length, 5)
  assert.ok(!('commodity_id' in pending))
})

test('GET /api/offers/:id returns lots and null outbox while pending', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers/TL-204' })
  const offer = response.json<OfferDetailResponse>()
  assert.equal(offer.outbox, null)
  assert.ok(offer.lots.length >= 1)
  assert.ok(offer.lots.reduce((sum, lot) => sum + lot.availableKg, 0) >= 0)
})

test('GET /api/offers/:id with unknown id is 404 with the error shape', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers/TL-999' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
})

test('GET /api/market-prices returns four rows with sparkline and stock', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/market-prices' })
  const rows = response.json<MarketPriceResponse[]>()
  assert.equal(rows.length, 4)
  const chili = rows.find((row) => row.id === 'cabai_rawit')
  assert.ok(chili)
  assert.equal(chili.price, 48000)
  assert.equal(chili.sparkline.length, 8)
  assert.equal(chili.stockKg, 20)
  assert.equal(chili.unit, 'kg')
})

test('GET /api/farmers exposes available kg, not total', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/farmers' })
  const farmers = response.json<FarmerResponse[]>()
  const chiliLots = farmers.filter((farmer) => farmer.commodityId === 'cabai_rawit')
  const available = chiliLots.reduce((sum, farmer) => sum + farmer.volumeKg, 0)
  assert.equal(available, 20)
  assert.ok(chiliLots.every((farmer) => farmer.totalVolumeKg >= farmer.volumeKg))
})

test('GET /api/buyers returns five buyers with formatted delta', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/buyers' })
  const buyers = response.json<BuyerResponse[]>()
  assert.equal(buyers.length, 5)
  assert.equal(buyers[0].avgPriceVsMarket, '+2.1%')
})

test('GET /api/logs respects limit and offerId', async () => {
  const filtered = await server.inject({ method: 'GET', url: '/api/logs?offerId=TL-204&limit=2' })
  const logs = filtered.json<AuditLogResponse[]>()
  assert.equal(logs.length, 2)
  assert.ok(logs.every((log) => log.offerId === 'TL-204'))
  assert.match(logs[0].id, /^L-\d+$/)
})
