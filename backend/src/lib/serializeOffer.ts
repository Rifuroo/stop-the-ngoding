import { computeFarmerNet, type GateLevel, type OfferStatus, type TraceStatus } from './money.ts'

// Raw pg row: offers columns plus joined names, buyer coords, and (optionally) buyer runtime values.
// numeric columns arrive as strings; deliveryDate arrives as YYYY-MM-DD once db.ts sets the date parser.
export interface OfferRow {
  id: string
  commodity_id: string | null
  commodity_name: string | null
  buyer_id: string | null
  buyer_name: string | null
  buyer_city: string | null
  buyer_channel: string | null
  latitude: string | number | null
  longitude: string | number | null
  volume_kg: number
  market_ref_price: number
  offer_price: number
  logistics_cost: number
  status: OfferStatus
  gate_level: GateLevel
  delivery_date: string | null
  split_note: string
  reasons: string[]
  message_draft: string
  created_at: Date | string
}

export interface TraceStepRow {
  id: number | string
  tool: string
  result: string
  duration_ms: number | null
  status: TraceStatus
}

export interface TraceStepResponse {
  id: string
  tool: string
  result: string
  durationMs: number
  status: TraceStatus
}

export interface OfferResponse {
  id: string
  commodityId: string | null
  commodity: string | null
  buyerId: string | null
  buyer: string | null
  city: string | null
  channel: string | null
  volumeKg: number
  marketRefPrice: number
  offerPrice: number
  logisticsCost: number
  status: OfferStatus
  gateLevel: GateLevel
  createdAt: string
  deliveryDate: string | null
  splitNote: string
  reasons: string[]
  messageDraft: string
  farmerNet: number
  trace: TraceStepResponse[]
  coords: { lat: number; lng: number } | null
}

export function serializeTrace(trace: TraceStepRow[]): TraceStepResponse[] {
  return trace.map((step) => ({
    id: String(step.id),
    tool: step.tool,
    result: step.result,
    durationMs: step.duration_ms ?? 0,
    status: step.status,
  }))
}

// ponytail: farmerNet computed here, never stored, so it always matches offerPrice and logisticsCost.
export function serializeOffer(row: OfferRow, trace: TraceStepRow[]): OfferResponse {
  return {
    id: row.id,
    commodityId: row.commodity_id,
    commodity: row.commodity_name,
    buyerId: row.buyer_id,
    buyer: row.buyer_name,
    city: row.buyer_city,
    channel: row.buyer_channel,
    volumeKg: row.volume_kg,
    marketRefPrice: row.market_ref_price,
    offerPrice: row.offer_price,
    logisticsCost: row.logistics_cost,
    status: row.status,
    gateLevel: row.gate_level,
    createdAt: new Date(row.created_at).toISOString(),
    deliveryDate: row.delivery_date,
    splitNote: row.split_note,
    reasons: row.reasons,
    messageDraft: row.message_draft,
    farmerNet: computeFarmerNet(row.offer_price, row.volume_kg, row.logistics_cost),
    trace: serializeTrace(trace),
    coords:
      row.latitude === null || row.longitude === null
        ? null
        : { lat: Number(row.latitude), lng: Number(row.longitude) },
  }
}
