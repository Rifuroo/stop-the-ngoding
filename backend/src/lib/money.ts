// Response types shared by the serializers; mirror the pg enums in 0001_schema.sql.
export type OfferStatus = 'pending_approval' | 'gate_price_low' | 'sent' | 'rejected'
export type GateLevel = 'standard' | 'elevated'
export type TraceStatus = 'done' | 'warning' | 'error'

export interface GateResult {
  status: OfferStatus
  gateLevel: GateLevel
}

// Rule from docs/backend-plan.md §3: strictly below reference drops into the elevated gate.
export function computeGate(offerPrice: number, marketRefPrice: number): GateResult {
  if (offerPrice < marketRefPrice) return { status: 'gate_price_low', gateLevel: 'elevated' }
  return { status: 'pending_approval', gateLevel: 'standard' }
}

export function computeFarmerNet(offerPrice: number, volumeKg: number, logisticsCost: number): number {
  return offerPrice * volumeKg - logisticsCost
}

// Percent change from the oldest sparkline point to the newest.
export function computeDelta(sparkline: number[]): number {
  const first = sparkline[0]
  const last = sparkline.at(-1)
  if (first === undefined || last === undefined || first === 0) return 0
  return Number((((last - first) / first) * 100).toFixed(1))
}
