// Imports national (Semua Provinsi) PIHPS Bank Indonesia food prices into commodities + market_prices.
//
// Usage: npm run scrape:prices -- [--days N] [--end YYYY-MM-DD]
//   --days N            days before --end (N+1 calendar days total, inclusive); default 8
//   --end YYYY-MM-DD    last day of the window; default today in Asia/Jakarta
//
// Writes `source = 'pihps'`, `region = 'Nasional'` rows and is safe to rerun: an existing pihps row
// for the same (commodity, date) is replaced, and old `source = 'seed'` mock rows for an imported
// commodity are deleted. Transactional tables (offers, stock, buyers, farmers, audit logs) are
// never touched. Exits 0 on success, 1 when the reference fetch or any commodity import fails.

import { parseArgs } from 'node:util'
import { pool, withTransaction } from '../src/db.ts'
import {
  PIHPS_BASE_URL,
  mapRefCommodities,
  parseNationalRows,
  pihpsDateToTimestamp,
  type MappedRefCommodity,
  type NationalPriceRow,
} from '../src/services/pihps.ts'

const NAV_REGION = 'Nasional'
const PIHPS_SOURCE = 'pihps'
const SEED_SOURCE = 'seed'

const DEFAULT_DAYS = 8
const MAX_ATTEMPTS = 3
// PIHPS resets connections when hammered, so attempts back off and commodities are paced.
const RETRY_DELAYS_MS = [1000, 2000]
const REQUEST_DELAY_MS = 300
const REQUEST_TIMEOUT_MS = 30_000

const REQUEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'TaniLink/1.0 (PIHPS public price import)',
}

const JAKARTA_UTC_OFFSET_HOURS = 7
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

interface CliOptions {
  days: number
  endDate: string
}

interface CommodityImportResult {
  inserted: number
  replaced: number
}

class HttpError extends Error {
  status: number

  constructor(url: string, status: number, statusText: string, bodyPreview: string) {
    super(`GET ${url} failed with HTTP ${status} ${statusText}${bodyPreview ? `: ${bodyPreview}` : ''}`)
    this.name = 'HttpError'
    this.status = status
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Calendar dates are handled as UTC midnights so the host timezone never shifts a day.
function utcDateMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`)
}

function isoFromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

// Today in Asia/Jakarta (UTC+7, no DST) as yyyy-mm-dd.
function todayInJakarta(): string {
  return isoFromUtcMs(Date.now() + JAKARTA_UTC_OFFSET_HOURS * 60 * 60 * 1000)
}

function parseCliOptions(argv: string[]): CliOptions {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      days: { type: 'string' },
      end: { type: 'string' },
    },
    allowPositionals: true,
  })

  if (positionals.length > 0) {
    throw new Error(`Unexpected argument: ${positionals.join(' ')}`)
  }

  let days = DEFAULT_DAYS
  if (values.days !== undefined) {
    if (!/^\d+$/.test(values.days)) {
      throw new Error(`--days must be a non-negative integer, got "${values.days}"`)
    }
    days = Number(values.days)
  }

  let endDate = todayInJakarta()
  if (values.end !== undefined) {
    const parsed = ISO_DATE_PATTERN.test(values.end) ? utcDateMs(values.end) : Number.NaN
    if (Number.isNaN(parsed) || isoFromUtcMs(parsed) !== values.end) {
      throw new Error(`--end must be a calendar date in YYYY-MM-DD form, got "${values.end}"`)
    }
    endDate = values.end
  }

  return { days, endDate }
}

function buildUrl(endpoint: string, params?: Record<string, string>): string {
  const url = new URL(`${PIHPS_BASE_URL}/${endpoint}`)
  if (params) {
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  }
  return url.toString()
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const cause: unknown = (error as Error & { cause?: unknown }).cause
    if (cause instanceof Error && cause.message) return `${error.message} (${cause.message})`
    return error.message
  }
  return String(error)
}

// Network errors and 5xx responses are transient; a 4xx means our request is wrong and fails at once.
function isRetryable(error: unknown): boolean {
  if (error instanceof HttpError) return error.status >= 500
  return true
}

// Fetches a JSON endpoint, retrying transient failures up to MAX_ATTEMPTS with a short backoff.
async function fetchJson(url: string): Promise<unknown> {
  let lastError: unknown

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: REQUEST_HEADERS,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })

      if (!response.ok) {
        const bodyPreview = (await response.text().catch(() => '')).trim().slice(0, 200)
        throw new HttpError(url, response.status, response.statusText, bodyPreview)
      }

      const body = await response.text()
      try {
        return JSON.parse(body)
      } catch {
        throw new Error(`GET ${url} returned a non-JSON body: ${body.trim().slice(0, 120)}`)
      }
    } catch (error) {
      lastError = error
      if (!isRetryable(error) || attempt === MAX_ATTEMPTS) break
      const delayMs = RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)]
      console.warn(
        `  attempt ${attempt}/${MAX_ATTEMPTS} failed for ${url}: ${describeError(error)}; retrying in ${delayMs}ms`,
      )
      await sleep(delayMs)
    }
  }

  throw lastError
}

async function fetchReferenceCommodities(): Promise<MappedRefCommodity[]> {
  const url = buildUrl('GetRefCommodityAndCategory')
  const payload = await fetchJson(url)
  const commodities = mapRefCommodities(payload)
  if (commodities.length === 0) {
    throw new Error(`PIHPS reference returned no mapped commodities (${url})`)
  }
  return commodities
}

function gridUrl(pihpsId: string, startDate: string, endDate: string): string {
  return buildUrl('GetGridDataKomoditas', {
    price_type_id: '1',
    comcat_id: pihpsId,
    province_id: '',
    regency_id: '',
    showKota: 'false',
    showPasar: 'false',
    tipe_laporan: '1',
    start_date: startDate,
    end_date: endDate,
  })
}

const UPSERT_COMMODITY_SQL = `
  insert into commodities (id, name, unit, sort_order)
  values ($1, $2, $3, $4)
  on conflict (id) do update
    set name = excluded.name,
        unit = excluded.unit,
        sort_order = excluded.sort_order
`

const DELETE_EXISTING_PIHPS_SQL = `
  delete from market_prices
   where commodity_id = $1 and region = $2 and recorded_at = $3 and source = $4
`

const INSERT_PIHPS_PRICE_SQL = `
  insert into market_prices (commodity_id, region, price_per_kg, recorded_at, source)
  values ($1, $2, $3, $4, $5)
`

const DELETE_SEED_PRICES_SQL = `
  delete from market_prices where commodity_id = $1 and source = $2
`

// Replace semantics on purpose: a rerun must overwrite a price that PIHPS revised, so
// idempotency comes from deleting any existing (commodity, region, recorded_at, source) row
// before inserting the new one. Migration 0006's partial unique index on pihps rows is the
// safety net against duplicates from a concurrent or interrupted run.
function importCommodity(
  commodity: MappedRefCommodity,
  rows: NationalPriceRow[],
): Promise<CommodityImportResult> {
  return withTransaction(async (client) => {
    await client.query(UPSERT_COMMODITY_SQL, [
      commodity.slug,
      commodity.name,
      commodity.unit,
      commodity.sortOrder,
    ])
    await client.query(DELETE_SEED_PRICES_SQL, [commodity.slug, SEED_SOURCE])

    let inserted = 0
    let replaced = 0

    for (const row of rows) {
      // parseNationalRows returns ISO dates (yyyy-mm-dd); pihpsDateToTimestamp wants dd/mm/yyyy.
      const [year, month, day] = row.date.split('-')
      const recordedAt = pihpsDateToTimestamp(`${day}/${month}/${year}`)

      const deleted = await client.query(DELETE_EXISTING_PIHPS_SQL, [
        commodity.slug,
        NAV_REGION,
        recordedAt,
        PIHPS_SOURCE,
      ])
      if ((deleted.rowCount ?? 0) > 0) replaced += 1

      await client.query(INSERT_PIHPS_PRICE_SQL, [
        commodity.slug,
        NAV_REGION,
        row.price,
        recordedAt,
        PIHPS_SOURCE,
      ])
      inserted += 1
    }

    return { inserted, replaced }
  })
}

async function main(): Promise<number> {
  const { days, endDate } = parseCliOptions(process.argv.slice(2))
  const startDate = isoFromUtcMs(utcDateMs(endDate) - days * 24 * 60 * 60 * 1000)
  console.log(`PIHPS national price import: ${startDate} .. ${endDate} (${days + 1} calendar days)`)

  let commodities: MappedRefCommodity[]
  try {
    commodities = await fetchReferenceCommodities()
  } catch (error) {
    console.error(`FATAL: could not load PIHPS reference commodities: ${describeError(error)}`)
    return 1
  }
  console.log(`Reference: ${commodities.length} commodities`)

  let rowsInserted = 0
  let rowsReplaced = 0
  let rowsSkippedEmpty = 0
  const failed: Array<{ slug: string; pihpsId: string; reason: string }> = []

  for (const [index, commodity] of commodities.entries()) {
    if (index > 0) await sleep(REQUEST_DELAY_MS)

    try {
      const payload = await fetchJson(gridUrl(commodity.pihpsId, startDate, endDate))
      const rows = parseNationalRows(payload)
      if (rows.length === 0) {
        rowsSkippedEmpty += 1
        console.warn(
          `  WARN ${commodity.slug}: no national rows for ${startDate}..${endDate}; prices skipped`,
        )
        continue
      }

      const result = await importCommodity(commodity, rows)
      rowsInserted += result.inserted
      rowsReplaced += result.replaced
      console.log(
        `  ok   ${commodity.slug}: ${result.inserted} rows written (${result.replaced} replaced existing)`,
      )
    } catch (error) {
      const reason = describeError(error)
      failed.push({ slug: commodity.slug, pihpsId: commodity.pihpsId, reason })
      console.error(`  FAIL ${commodity.slug} (${commodity.pihpsId}): ${reason}`)
    }
  }

  console.log('--- summary ---')
  console.log(`commodities processed: ${commodities.length}`)
  console.log(`rows written: ${rowsInserted}`)
  console.log(`rows replaced (same commodity + date re-imported): ${rowsReplaced}`)
  console.log(`commodities with no national rows: ${rowsSkippedEmpty}`)
  console.log(`failures: ${failed.length}`)
  if (failed.length > 0) {
    console.log(`failed commodity ids: ${failed.map((entry) => `${entry.slug} (${entry.pihpsId})`).join(', ')}`)
  }

  return failed.length > 0 ? 1 : 0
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
