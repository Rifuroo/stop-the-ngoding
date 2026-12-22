import { query } from '../db.ts'
import { computeDelta } from '../lib/money.ts'
import { LOT_AVAILABLE_KG } from './stock.ts'

interface MarketPriceRow {
  id: string
  name: string
  unit: string
  region: string
  price: number
  sparkline: number[]
  stock_kg: number
}

export interface MarketPriceResponse {
  id: string
  name: string
  price: number
  delta: number
  unit: string
  region: string
  sparkline: number[]
  stockKg: number
}

export interface CommodityResponse {
  id: string
  name: string
  unit: string
}

// Latest price, full history and available stock per commodity.
// Ordering follows the first inserted price point so the ticker keeps the seed order.
export async function listMarketPrices(): Promise<MarketPriceResponse[]> {
  const rows = await query<MarketPriceRow>(`
    select
      commodity.id,
      commodity.name,
      commodity.unit,
      coalesce(latest_price.region, '') as region,
      coalesce(latest_price.price, 0) as price,
      coalesce(price_history.sparkline, '{}'::integer[]) as sparkline,
      coalesce(stock.available_kg, 0)::int as stock_kg
    from commodities commodity
    left join lateral (
      select price.region, price.price_per_kg as price
      from market_prices price
      where price.commodity_id = commodity.id
      order by price.recorded_at desc, price.id desc
      limit 1
    ) latest_price on true
    left join lateral (
      select array_agg(price.price_per_kg order by price.recorded_at, price.id) as sparkline
      from market_prices price
      where price.commodity_id = commodity.id
    ) price_history on true
    left join lateral (
      select sum(${LOT_AVAILABLE_KG}) as available_kg
      from harvest_lots lot
      where lot.commodity_id = commodity.id
    ) stock on true
    order by (
      select min(price.id) from market_prices price where price.commodity_id = commodity.id
    )
  `)

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    price: row.price,
    delta: computeDelta(row.sparkline),
    unit: row.unit,
    region: row.region,
    sparkline: row.sparkline,
    stockKg: row.stock_kg,
  }))
}

export async function listCommodities(): Promise<CommodityResponse[]> {
  return query<CommodityResponse>(`
    select id, name, unit
    from commodities
    order by (
      select min(price.id) from market_prices price where price.commodity_id = commodities.id
    )
  `)
}
