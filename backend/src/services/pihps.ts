// Pure PIHPS (Bank Indonesia "hargapangan") parsing + mapping helpers.
// No DB and no network here: backend/scripts/scrape-pihps.ts owns all I/O.

export const PIHPS_BASE_URL = 'https://www.bi.go.id/hargapangan/WebSite/TabelHarga'

// Fixed slug map keyed by the PIHPS `com_*` id (GetRefCommodityAndCategory, 24 Dec 2026).
// Kept fixed on purpose: if PIHPS renames or adds a commodity, the import must fail loudly
// instead of silently creating a new commodity id.
export const PIHPS_COMMODITY_SLUGS: Record<string, string> = {
  com_1: 'beras_kualitas_bawah_1',
  com_2: 'beras_kualitas_bawah_2',
  com_3: 'beras_kualitas_medium_1',
  com_4: 'beras_kualitas_medium_2',
  com_5: 'beras_kualitas_super_1',
  com_6: 'beras_kualitas_super_2',
  com_7: 'daging_ayam_ras_segar',
  com_8: 'daging_sapi_kualitas_1',
  com_9: 'daging_sapi_kualitas_2',
  com_10: 'telur_ayam_ras_segar',
  com_11: 'bawang_merah_ukuran_sedang',
  com_12: 'bawang_putih_ukuran_sedang',
  com_13: 'cabai_merah_besar',
  com_14: 'cabai_merah_keriting',
  com_15: 'cabai_rawit_hijau',
  com_16: 'cabai_rawit_merah',
  com_17: 'minyak_goreng_curah',
  com_18: 'minyak_goreng_kemasan_bermerk_1',
  com_19: 'minyak_goreng_kemasan_bermerk_2',
  com_20: 'gula_pasir_kualitas_premium',
  com_21: 'gula_pasir_lokal',
}

export const PIHPS_NATIONAL_ROW_NAME = 'Semua Provinsi'

export interface NationalPriceRow {
  date: string
  price: number
}

export interface MappedRefCommodity {
  pihpsId: string
  slug: string
  name: string
  unit: string
  sortOrder: number
}

// PIHPS grid date headers look like '24/12/2026'.
const DATE_HEADER_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

// The grid payload is `{ data: [...] }`; anything else means an unexpected response shape.
function extractDataArray(payload: unknown): unknown[] | null {
  const root = asRecord(payload)
  if (!root) return null
  return Array.isArray(root.data) ? (root.data as unknown[]) : null
}

// Parses '24/12/2026' into its parts and rejects impossible calendar dates.
function parseDateHeader(dateHeader: string): { day: string; month: string; year: string } {
  const match = DATE_HEADER_PATTERN.exec(dateHeader.trim())
  if (!match) {
    throw new Error(`Invalid PIHPS date header: "${dateHeader}" (expected dd/mm/yyyy)`)
  }
  const [, day, month, year] = match
  const iso = `${year}-${month}-${day}`
  const parsed = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    throw new Error(`Invalid PIHPS date header: "${dateHeader}" (not a real calendar date)`)
  }
  return { day, month, year }
}

export function pihpsDateToIso(dateHeader: string): string {
  const { day, month, year } = parseDateHeader(dateHeader)
  return `${year}-${month}-${day}`
}

// recorded_at convention: 00:00 Asia/Jakarta.
export function pihpsDateToTimestamp(dateHeader: string): string {
  return `${pihpsDateToIso(dateHeader)}T00:00:00+07:00`
}

// PIHPS price cells are strings like '89,250' (Indonesian thousands separator).
// '-' (no data), blanks, zero and junk all mean "no price" and must be skipped, never written as 0.
export function normalizePihpsPrice(value: unknown): number | null {
  let candidate: number
  if (typeof value === 'number') {
    candidate = value
  } else if (typeof value === 'string') {
    const trimmed = value.trim().replace(/\s/g, '')
    if (trimmed === '' || trimmed === '-') return null
    // Accept '89,250' / '89.250' thousands separators, or a plain integer string.
    if (!/^\d+([.,]\d{3})*$/.test(trimmed)) return null
    candidate = Number(trimmed.replace(/[.,]/g, ''))
  } else {
    return null
  }

  if (!Number.isFinite(candidate) || candidate <= 0) return null
  return candidate
}

// Reads the national row (`level === 0`, `name === 'Semua Provinsi'`) out of a GetGridDataKomoditas
// payload. Missing dates are skipped, never fabricated. Result is sorted ascending by date.
export function parseNationalRows(payload: unknown): NationalPriceRow[] {
  const data = extractDataArray(payload)
  if (!data) return []

  const nationalRow = data
    .map(asRecord)
    .find((row) => row !== null && row.level === 0 && row.name === PIHPS_NATIONAL_ROW_NAME)
  if (!nationalRow) return []

  const rows: NationalPriceRow[] = []
  for (const [key, cell] of Object.entries(nationalRow)) {
    if (!DATE_HEADER_PATTERN.test(key)) continue
    const price = normalizePihpsPrice(cell)
    if (price === null) continue
    rows.push({ date: pihpsDateToIso(key), price })
  }

  return rows.sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0))
}

// Maps GetRefCommodityAndCategory rows to TaniLink commodities. `cat_*` rows are ignored;
// an unknown `com_*` id throws so a PIHPS rename cannot silently change commodity ids.
export function mapRefCommodities(payload: unknown): MappedRefCommodity[] {
  const data = extractDataArray(payload)
  if (!data) return []

  const mapped: MappedRefCommodity[] = []
  for (const entry of data) {
    const row = asRecord(entry)
    if (!row) continue
    const id = row.id
    if (typeof id !== 'string' || !id.startsWith('com_')) continue

    const slug = PIHPS_COMMODITY_SLUGS[id]
    if (!slug) {
      const name = typeof row.name === 'string' ? row.name : 'unknown'
      throw new Error(
        `Unknown PIHPS commodity id "${id}" (${name}). Update PIHPS_COMMODITY_SLUGS in backend/src/services/pihps.ts.`,
      )
    }

    const sort = typeof row.sort === 'number' ? row.sort : Number(row.sort)
    mapped.push({
      pihpsId: id,
      slug,
      name: typeof row.name === 'string' ? row.name.trim() : '',
      unit: typeof row.denomination === 'string' ? row.denomination : 'kg',
      sortOrder: Number.isFinite(sort) ? Math.trunc(sort) : 0,
    })
  }

  return mapped
}
