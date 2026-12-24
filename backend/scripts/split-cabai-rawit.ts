// One-off, idempotent move of the legacy `cabai_rawit` commodity onto `cabai_rawit_merah`.
//
// Usage: npm run split:cabai            (or: node scripts/split-cabai-rawit.ts)
//
// `cabai_rawit` was split into `cabai_rawit_merah` + `cabai_rawit_hijau`. Production data still
// carries the old id, so every row that references it (offers, harvest lots, buyer links,
// market prices) is rewritten to `cabai_rawit_merah` in a single transaction and the old
// commodity row is deleted. Prices are not copied anywhere: the PIHPS import supplies them.
//
// Safe to rerun: when `cabai_rawit` is absent (fresh seed, or already migrated) the script
// prints "already split" and exits 0. Exits 1 on any database error, rolling the move back.

import type pg from 'pg'
import { pool, withTransaction } from '../src/db.ts'

const LEGACY_ID = 'cabai_rawit'
const TARGET_ID = 'cabai_rawit_merah'
const TARGET_NAME = 'Cabai Rawit Merah'
const TARGET_UNIT = 'kg'
const TARGET_SORT_ORDER = 15

// Tables that point at commodities (commodities itself is handled separately). Only these have a
// `commodity_id` column: stock_reservations is linked through its harvest_lot_id/offer_id rows,
// so it follows the move automatically and is not rewritten here. offer_trace_steps and
// audit_logs store free-text rows that may still mention the old id; they are history and stay.
const COMMODITY_ID_TABLES = ['offers', 'harvest_lots', 'buyer_commodities', 'market_prices'] as const

const FIND_COMMODITY_SQL = `select id from commodities where id = $1`

const INSERT_TARGET_SQL = `
  insert into commodities (id, name, unit, sort_order)
  values ($1, $2, $3, $4)
  on conflict (id) do nothing
`

const DELETE_LEGACY_SQL = `delete from commodities where id = $1`

interface SplitResult {
  legacyPresent: boolean
  targetCreated: boolean
  updated: Record<string, number>
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function findCommodity(client: pg.PoolClient, id: string): Promise<boolean> {
  const existing = await client.query(FIND_COMMODITY_SQL, [id])
  return (existing.rowCount ?? 0) > 0
}

async function splitLegacyCommodity(): Promise<SplitResult> {
  return withTransaction(async (client) => {
    // Nothing to move on a fresh seed (cabai_rawit_merah only) or a second run.
    if (!(await findCommodity(client, LEGACY_ID))) {
      return { legacyPresent: false, targetCreated: false, updated: {} }
    }

    let targetCreated = false
    if (!(await findCommodity(client, TARGET_ID))) {
      await client.query(INSERT_TARGET_SQL, [TARGET_ID, TARGET_NAME, TARGET_UNIT, TARGET_SORT_ORDER])
      targetCreated = true
    }

    const updated: Record<string, number> = {}
    for (const table of COMMODITY_ID_TABLES) {
      if (table === 'buyer_commodities') {
        // PK is (buyer_id, commodity_id): a buyer linked to both ids would collide on update.
        // Drop the legacy link where the target link already exists, then move the rest.
        const dropped = await client.query(
          `delete from buyer_commodities legacy
             using buyer_commodities target
           where legacy.commodity_id = $2
             and target.commodity_id = $1
             and target.buyer_id = legacy.buyer_id`,
          [TARGET_ID, LEGACY_ID],
        )
        const result = await client.query(
          `update buyer_commodities set commodity_id = $1 where commodity_id = $2`,
          [TARGET_ID, LEGACY_ID],
        )
        updated[table] = (dropped.rowCount ?? 0) + (result.rowCount ?? 0)
        if ((dropped.rowCount ?? 0) > 0) {
          console.log(`  buyer_commodities: dropped ${dropped.rowCount} duplicate legacy link(s)`)
        }
        continue
      }
      const result = await client.query(
        // Table names come from the fixed list above, never from input.
        `update ${table} set commodity_id = $1 where commodity_id = $2`,
        [TARGET_ID, LEGACY_ID],
      )
      updated[table] = result.rowCount ?? 0
    }

    await client.query(DELETE_LEGACY_SQL, [LEGACY_ID])

    return { legacyPresent: true, targetCreated, updated }
  })
}

async function main(): Promise<number> {
  let result: SplitResult
  try {
    result = await splitLegacyCommodity()
  } catch (error) {
    console.error(`FATAL: cabai_rawit split failed, no rows changed: ${describeError(error)}`)
    return 1
  }

  if (!result.legacyPresent) {
    console.log('already split: no cabai_rawit commodity, nothing to move')
    return 0
  }

  console.log(
    result.targetCreated
      ? `created commodity ${TARGET_ID} (${TARGET_NAME}, ${TARGET_UNIT}, sort_order ${TARGET_SORT_ORDER})`
      : `kept existing commodity ${TARGET_ID}`,
  )
  console.log(`--- rows moved from ${LEGACY_ID} to ${TARGET_ID} ---`)
  for (const table of COMMODITY_ID_TABLES) {
    console.log(`  ${table}: ${result.updated[table] ?? 0} updated`)
  }
  console.log(`  commodities: deleted ${LEGACY_ID}`)
  console.log('split complete')
  return 0
}

let exitCode = 1
try {
  exitCode = await main()
} catch (error) {
  console.error(`FATAL: ${describeError(error)}`)
  exitCode = 1
} finally {
  // Always close the pool so the script exits instead of hanging on idle clients.
  await pool.end().catch(() => {})
}

process.exitCode = exitCode
