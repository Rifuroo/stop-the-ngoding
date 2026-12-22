import { query } from '../db.ts'
import { LOT_AVAILABLE_KG } from './stock.ts'

export interface LotResponse {
  lotId: string
  quality: string | null
  totalKg: number
  reservedKg: number
  availableKg: number
  harvestDate: string | null
}

export interface FarmerResponse {
  id: string
  name: string
  village: string
  commodity: string | null
  commodityId: string | null
  volumeKg: number
  harvestDate: string | null
  quality: string | null
  totalVolumeKg: number
  reservedKg: number
  lots: LotResponse[]
}

export interface BuyerResponse {
  id: string
  name: string
  city: string
  type: string
  commodities: string[]
  maxOrderKg: number
  channel: string
  coords: { lat: number; lng: number }
  reliability: number
  avgPriceVsMarket: string
  logisticsCost: number
}

interface FarmerRow {
  id: string
  name: string
  village: string
  commodity: string | null
  commodity_id: string | null
  harvest_date: string | null
  quality: string | null
  lots: LotResponse[]
}

interface BuyerRow {
  id: string
  name: string
  city: string
  type: string
  commodities: string[]
  max_order_kg: number
  channel: string
  latitude: number
  longitude: number
  reliability: number
  avg_price_vs_market_pct: string | null
  logistics_cost_idr: number
}

// One row per farmer and commodity, so the flat fields stay meaningful when a farmer grows several crops.
// volumeKg is available stock, never the gross lot volume.
export async function listFarmers(): Promise<FarmerResponse[]> {
  const rows = await query<FarmerRow>(`
    select
      farmer.id,
      farmer.name,
      farmer.village,
      commodity.name as commodity,
      lot.commodity_id,
      (array_agg(lot.harvest_date order by lot.harvest_date nulls last, lot.id))[1] as harvest_date,
      (array_agg(lot.quality order by lot.harvest_date nulls last, lot.id))[1] as quality,
      json_agg(
        json_build_object(
          'lotId', lot.id,
          'quality', lot.quality,
          'totalKg', lot.volume_kg,
          'reservedKg', coalesce(reserved.reserved_kg, 0)::int,
          'availableKg', (${LOT_AVAILABLE_KG})::int,
          'harvestDate', lot.harvest_date
        )
        order by lot.harvest_date nulls last, lot.id
      ) as lots
    from farmers farmer
    join harvest_lots lot on lot.farmer_id = farmer.id
    left join commodities commodity on commodity.id = lot.commodity_id
    left join lateral (
      select sum(reservation.volume_kg) as reserved_kg
      from stock_reservations reservation
      where reservation.harvest_lot_id = lot.id and reservation.status = 'reserved'
    ) reserved on true
    group by farmer.id, farmer.name, farmer.village, lot.commodity_id, commodity.name
    order by farmer.id, min(lot.id)
  `)

  return rows.map((row) => {
    const lots = row.lots
    return {
      id: row.id,
      name: row.name,
      village: row.village,
      commodity: row.commodity,
      commodityId: row.commodity_id,
      volumeKg: lots.reduce((sum, lot) => sum + lot.availableKg, 0),
      harvestDate: row.harvest_date,
      quality: row.quality,
      totalVolumeKg: lots.reduce((sum, lot) => sum + lot.totalKg, 0),
      reservedKg: lots.reduce((sum, lot) => sum + lot.reservedKg, 0),
      lots,
    }
  })
}

// The mock prints a leading + for gains and none for zero or losses.
function formatPercent(value: string | null): string {
  if (value === null) return '0.0%'
  const percent = Number(value)
  return `${percent > 0 ? '+' : ''}${percent.toFixed(1)}%`
}

export async function listBuyers(): Promise<BuyerResponse[]> {
  const rows = await query<BuyerRow>(`
    select
      buyer.id,
      buyer.name,
      buyer.city,
      buyer.type,
      coalesce(commodities.names, '[]'::json) as commodities,
      buyer.max_order_kg,
      buyer.channel,
      buyer.latitude,
      buyer.longitude,
      buyer.reliability,
      buyer.avg_price_vs_market_pct,
      buyer.logistics_cost_idr
    from buyers buyer
    left join lateral (
      select json_agg(commodity.name order by commodity.name) as names
      from buyer_commodities link
      join commodities commodity on commodity.id = link.commodity_id
      where link.buyer_id = buyer.id
    ) commodities on true
    order by buyer.id
  `)

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    city: row.city,
    type: row.type,
    commodities: row.commodities,
    maxOrderKg: row.max_order_kg,
    channel: row.channel,
    coords: { lat: Number(row.latitude), lng: Number(row.longitude) },
    reliability: row.reliability,
    avgPriceVsMarket: formatPercent(row.avg_price_vs_market_pct),
    logisticsCost: row.logistics_cost_idr,
  }))
}
