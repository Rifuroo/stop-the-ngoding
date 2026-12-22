import { query } from '../db.ts'
import { AppError, isPgError } from '../errors.ts'
import type { UpdateOfferBody } from '../lib/validation.ts'
import { getOffer, type OfferDetailResponse } from './offerQueries.ts'

// No auth yet: every mutation is attributed to the cooperative admin (docs/backend-plan.md §5.3).
const ACTOR = 'Pengurus'

const statusBySqlState: Record<string, 'NOT_FOUND' | 'CONFLICT' | 'BUSINESS_RULE'> = {
  PT404: 'NOT_FOUND',
  PT409: 'CONFLICT',
  PT422: 'BUSINESS_RULE',
}

// One statement is one transaction, so the RPC's own rollback already protects state.
async function runRpc<T>(sql: string, params: unknown[]): Promise<T[]> {
  try {
    return await query<T>(sql, params)
  } catch (error) {
    if (isPgError(error)) {
      const code = statusBySqlState[error.code]
      if (code) throw new AppError(code, error.message)
    }
    throw error
  }
}

export async function approveOffer(id: string): Promise<OfferDetailResponse> {
  await runRpc('select approve_offer($1, $2)', [id, ACTOR])
  return getOffer(id)
}

export async function rejectOffer(id: string, reason?: string): Promise<OfferDetailResponse> {
  // null reaches reject_offer(), which substitutes 'Ditolak oleh pengurus koperasi'.
  await runRpc('select reject_offer($1, $2, $3)', [id, ACTOR, reason ?? null])
  return getOffer(id)
}

export async function updateOffer(id: string, patch: UpdateOfferBody): Promise<OfferDetailResponse> {
  // update_offer() takes both columns, so the untouched one keeps its stored value.
  const [current] = await query<{ offer_price: number; volume_kg: number }>(
    'select offer_price, volume_kg from offers where id = $1',
    [id],
  )
  if (!current) throw new AppError('NOT_FOUND', `Offer ${id} not found`)

  await runRpc('select update_offer($1, $2, $3, $4)', [
    id,
    patch.offerPrice ?? current.offer_price,
    patch.volumeKg ?? current.volume_kg,
    ACTOR,
  ])
  return getOffer(id)
}

export async function bulkApprove(commodityId: string): Promise<{ approvedCount: number; offerIds: string[] }> {
  const [row] = await runRpc<{ ids: string[] }>('select bulk_approve_offers($1, $2) as ids', [commodityId, ACTOR])
  const offerIds = row?.ids ?? []
  return { approvedCount: offerIds.length, offerIds }
}
