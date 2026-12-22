import { query } from '../db.ts'
import type { LogsQuery } from '../lib/validation.ts'

export interface AuditLogResponse {
  id: string
  createdAt: string
  time: string
  offerId: string | null
  actor: string
  action: string
  type: AuditTypeResponse
}

export type AuditTypeResponse = 'tool' | 'plan' | 'gate' | 'warning' | 'approved' | 'rejected' | 'edit'

interface AuditLogRow {
  id: number
  created_at: Date
  offer_id: string | null
  actor: string
  action: string
  type: AuditTypeResponse
  time: string
}

// Newest first. $1 is the limit; $2 filters by offer and is null when the caller passes no offerId.
export async function listAuditLogs(options: LogsQuery): Promise<AuditLogResponse[]> {
  const rows = await query<AuditLogRow>(
    `
    select
      id,
      created_at,
      offer_id,
      actor,
      action,
      type,
      to_char(created_at at time zone 'Asia/Jakarta', 'HH24:MI:SS') as time
    from audit_logs
    where $2::text is null or offer_id = $2
    order by created_at desc, id desc
    limit $1
  `,
    [options.limit, options.offerId ?? null],
  )

  return rows.map((row) => ({
    id: `L-${row.id}`,
    createdAt: row.created_at.toISOString(),
    time: row.time,
    offerId: row.offer_id,
    actor: row.actor,
    action: row.action,
    type: row.type,
  }))
}
