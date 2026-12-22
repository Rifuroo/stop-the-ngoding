import { query } from '../db.ts'
import { AppError } from '../errors.ts'
import { serializeOffer, type OfferResponse, type OfferRow, type TraceStepRow } from '../lib/serializeOffer.ts'
import { LOT_AVAILABLE_KG } from './stock.ts'

interface OfferDbRow extends OfferRow {
  trace: TraceStepRow[]
}

export interface OfferLotResponse {
  lotId: string
  quality: string | null
  totalKg: number
  reservedKg: number
  availableKg: number
  harvestDate: string | null
}

export interface OutboxResponse {
  channel: string
  recipientName: string
  sentAt: string | null
}

export interface OfferDetailResponse extends OfferResponse {
  lots: OfferLotResponse[]
  outbox: OutboxResponse | null
}

interface OfferLotRow {
  lot_id: string
  quality: string | null
  total_kg: number
  reserved_kg: number
  available_kg: number
  harvest_date: string | null
}

interface OutboxRow {
  channel: string
  recipient_name: string
  sent_at: Date | null
}

// Buyer columns feed the map, so the join is inner: a missing buyer is a broken row, not null coords.
const OFFER_SELECT = `
  select
    offer.id,
    offer.commodity_id,
    commodity.name as commodity_name,
    offer.buyer_id,
    buyer.name as buyer_name,
    buyer.city as buyer_city,
    buyer.channel as buyer_channel,
    buyer.latitude,
    buyer.longitude,
    offer.volume_kg,
    offer.market_ref_price,
    offer.offer_price,
    offer.logistics_cost,
    offer.status,
    offer.gate_level,
    offer.delivery_date,
    offer.split_note,
    offer.reasons,
    offer.message_draft,
    offer.created_at,
    coalesce(trace.steps, '[]'::json) as trace
  from offers offer
  join commodities commodity on commodity.id = offer.commodity_id
  join buyers buyer on buyer.id = offer.buyer_id
  left join lateral (
    select json_agg(
      json_build_object(
        'id', step.id,
        'tool', step.tool,
        'result', step.result,
        'duration_ms', step.duration_ms,
        'status', step.status
      )
      order by step.seq
    ) as steps
    from offer_trace_steps step
    -- Agent offers trace their steps under the run id (docs/backend-plan.md §5.4), so merge both.
    where step.offer_id = offer.id
       or (offer.run_id is not null and step.run_id = offer.run_id)
  ) trace on true
`

export async function listOffers(): Promise<OfferResponse[]> {
  const rows = await query<OfferDbRow>(`${OFFER_SELECT} order by offer.created_at desc, offer.id asc`)
  return rows.map((row) => serializeOffer(row, row.trace))
}

export async function listOffersByRun(runId: string): Promise<OfferResponse[]> {
  const rows = await query<OfferDbRow>(
    `${OFFER_SELECT} where offer.run_id = $1 order by offer.created_at asc, offer.id asc`,
    [runId],
  )
  return rows.map((row) => serializeOffer(row, row.trace))
}

export async function getOffer(id: string): Promise<OfferDetailResponse> {
  const [offerRow] = await query<OfferDbRow>(`${OFFER_SELECT} where offer.id = $1`, [id])
  if (!offerRow) throw new AppError('NOT_FOUND', `Offer ${id} not found`)

  const lotRows = await query<OfferLotRow>(
    `
    select
      lot.id as lot_id,
      lot.quality,
      lot.volume_kg as total_kg,
      coalesce((
        select sum(reservation.volume_kg)
        from stock_reservations reservation
        where reservation.harvest_lot_id = lot.id and reservation.status = 'reserved'
      ), 0)::int as reserved_kg,
      (${LOT_AVAILABLE_KG})::int as available_kg,
      lot.harvest_date
    from stock_reservations allocation
    join harvest_lots lot on lot.id = allocation.harvest_lot_id
    where allocation.offer_id = $1 and allocation.status <> 'released'
    order by lot.harvest_date nulls last, lot.id
  `,
    [id],
  )

  const [outboxRow] = await query<OutboxRow>(
    `select channel, recipient_name, sent_at from outbox_messages where offer_id = $1`,
    [id],
  )

  return {
    ...serializeOffer(offerRow, offerRow.trace),
    lots: lotRows.map((lot) => ({
      lotId: lot.lot_id,
      quality: lot.quality,
      totalKg: lot.total_kg,
      reservedKg: lot.reserved_kg,
      availableKg: lot.available_kg,
      harvestDate: lot.harvest_date,
    })),
    outbox: outboxRow
      ? {
          channel: outboxRow.channel,
          recipientName: outboxRow.recipient_name,
          sentAt: outboxRow.sent_at ? new Date(outboxRow.sent_at).toISOString() : null,
        }
      : null,
  }
}
