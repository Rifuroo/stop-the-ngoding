import test from 'node:test'
import assert from 'node:assert/strict'
import { serializeOffer, type OfferRow, type TraceStepRow } from '../../src/lib/serializeOffer.ts'

const offerRow: OfferRow = {
  id: 'TL-204',
  commodity_id: 'cabai_rawit_merah',
  commodity_name: 'Cabai Rawit Merah',
  buyer_id: 'B-01',
  buyer_name: 'Resto Sambal Nusantara',
  buyer_city: 'Jakarta Selatan',
  buyer_channel: 'WhatsApp',
  latitude: '-6.2615',
  longitude: '106.8106',
  volume_kg: 150,
  market_ref_price: 48000,
  offer_price: 49000,
  logistics_cost: 450000,
  status: 'pending_approval',
  gate_level: 'standard',
  delivery_date: '2026-12-28',
  split_note: 'Pecah 300 kg menjadi 150/150 kg.',
  reasons: ['alasan satu', 'alasan dua', 'alasan tiga'],
  message_draft: 'Halo Tim Resto Sambal Nusantara,',
  created_at: new Date('2026-12-22T09:00:00.000Z'),
}

const traceRows: TraceStepRow[] = [
  { id: 1, tool: 'get_market_price("cabai_rawit_merah", "Bogor")', result: 'Rp 48.000/kg', duration_ms: 142, status: 'done' },
  { id: 2, tool: 'check_farmer_stock("cabai_rawit_merah")', result: '320 kg tersedia', duration_ms: 115, status: 'done' },
]

test('serializeOffer maps joined columns to the camelCase response shape', () => {
  const result = serializeOffer(offerRow, traceRows)

  assert.equal(result.id, 'TL-204')
  assert.equal(result.commodityId, 'cabai_rawit_merah')
  assert.equal(result.commodity, 'Cabai Rawit Merah')
  assert.equal(result.buyerId, 'B-01')
  assert.equal(result.buyer, 'Resto Sambal Nusantara')
  assert.equal(result.city, 'Jakarta Selatan')
  assert.equal(result.channel, 'WhatsApp')
  assert.deepEqual(result.coords, { lat: -6.2615, lng: 106.8106 })
  assert.equal(result.volumeKg, 150)
  assert.equal(result.marketRefPrice, 48000)
  assert.equal(result.offerPrice, 49000)
  assert.equal(result.logisticsCost, 450000)
  assert.equal(result.status, 'pending_approval')
  assert.equal(result.gateLevel, 'standard')
  assert.equal(result.deliveryDate, '2026-12-28')
  assert.equal(result.splitNote, 'Pecah 300 kg menjadi 150/150 kg.')
  assert.equal(result.reasons.length, 3)
  assert.equal(result.messageDraft, 'Halo Tim Resto Sambal Nusantara,')
  assert.equal(result.farmerNet, 6900000)
  assert.equal(result.createdAt, '2026-12-22T09:00:00.000Z')
})

test('serializeOffer maps trace steps to camelCase with numeric durationMs', () => {
  const result = serializeOffer(offerRow, traceRows)

  assert.equal(result.trace.length, 2)
  assert.equal(result.trace[0]?.tool, 'get_market_price("cabai_rawit_merah", "Bogor")')
  assert.equal(typeof result.trace[0]?.durationMs, 'number')
  assert.equal(result.trace[0]?.durationMs, 142)
  assert.equal(result.trace[0]?.status, 'done')
})

test('serializeOffer leaves no snake_case keys', () => {
  const result = serializeOffer(offerRow, traceRows)

  assert.equal(Object.keys(result).some((key) => key.includes('_')), false)
})
