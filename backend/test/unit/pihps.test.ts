import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PIHPS_BASE_URL,
  PIHPS_COMMODITY_SLUGS,
  mapRefCommodities,
  normalizePihpsPrice,
  parseNationalRows,
  pihpsDateToIso,
  pihpsDateToTimestamp,
} from '../../src/services/pihps.ts'

// Literal fixtures from the live PIHPS payloads (24 Dec 2026).
const NATIONAL_GRID = {
  data: [
    {
      no: 'I',
      name: 'Semua Provinsi',
      level: 0,
      '22/12/2026': '105,450',
      '23/12/2026': '-',
      '24/12/2026': '89,250',
    },
    { no: 'II', name: 'Jawa Barat', level: 1, '22/12/2026': '84,000' },
  ],
}

const REF_COMMODITY_AND_CATEGORY = {
  data: [
    { id: 'cat_1', name: 'Beras', cat_id: null, denomination: 'kg', sort: 1 },
    { id: 'com_1', name: 'Beras Kualitas Bawah I', cat_id: 'cat_1', denomination: 'kg', sort: 1 },
    { id: 'cat_7', name: 'Cabai Merah', cat_id: null, denomination: 'kg', sort: 7 },
    {
      id: 'com_15',
      name: 'Cabai Rawit Hijau',
      cat_id: 'cat_7',
      denomination: 'kg',
      sort: 15,
    },
    {
      id: 'com_16',
      name: 'Cabai Rawit Merah',
      cat_id: 'cat_7',
      denomination: 'kg',
      sort: 16,
    },
  ],
}

test('parseNationalRows picks level 0 and converts comma prices, skipping dashes', () => {
  const rows = parseNationalRows(NATIONAL_GRID)
  assert.deepEqual(rows, [
    { date: '2026-12-22', price: 105450 },
    { date: '2026-12-24', price: 89250 },
  ])
})

test('parseNationalRows returns [] when data is not an array', () => {
  assert.deepEqual(parseNationalRows({ data: null }), [])
  assert.deepEqual(parseNationalRows({ data: { name: 'Semua Provinsi', level: 0 } }), [])
  assert.deepEqual(parseNationalRows(undefined), [])
  assert.deepEqual(parseNationalRows('not json'), [])
  assert.deepEqual(parseNationalRows(null), [])
})

test('parseNationalRows returns [] when no Semua Provinsi level 0 row exists', () => {
  assert.deepEqual(
    parseNationalRows({
      data: [
        { no: 'I', name: 'Jawa Barat', level: 1, '22/12/2026': '84,000' },
        { no: 'II', name: 'Semua Provinsi', level: 1, '22/12/2026': '84,000' },
        { no: 'III', name: 'Semua Provinsi', '22/12/2026': '84,000' },
      ],
    }),
    [],
  )
  assert.deepEqual(parseNationalRows({ data: [] }), [])
})

test('parseNationalRows sorts ascending by date and skips blank, zero, and unparseable cells', () => {
  const rows = parseNationalRows({
    data: [
      {
        no: 'I',
        name: 'Semua Provinsi',
        level: 0,
        '24/12/2026': '89,250',
        '22/12/2026': '105,450',
        '23/12/2026': '',
        '21/12/2026': '0',
        '18/12/2026': '-',
        '17/12/2026': 'n/a',
        no_2: 'XXXIII',
        '20/12/2026': 53050,
      },
    ],
  })
  assert.deepEqual(rows, [
    { date: '2026-12-20', price: 53050 },
    { date: '2026-12-22', price: 105450 },
    { date: '2026-12-24', price: 89250 },
  ])
})

test('normalizePihpsPrice converts PIHPS price strings', () => {
  assert.equal(normalizePihpsPrice('89,250'), 89250)
  assert.equal(normalizePihpsPrice('89.250'), 89250)
  assert.equal(normalizePihpsPrice(' 1,234,567 '), 1234567)
  assert.equal(normalizePihpsPrice('89250'), 89250)
  assert.equal(normalizePihpsPrice(53050), 53050)
})

test('normalizePihpsPrice returns null for dashes, blanks, zero, and junk', () => {
  assert.equal(normalizePihpsPrice('-'), null)
  assert.equal(normalizePihpsPrice(''), null)
  assert.equal(normalizePihpsPrice('   '), null)
  assert.equal(normalizePihpsPrice(0), null)
  assert.equal(normalizePihpsPrice('0'), null)
  assert.equal(normalizePihpsPrice('abc'), null)
  assert.equal(normalizePihpsPrice('12,3,4'), null)
  assert.equal(normalizePihpsPrice(null), null)
  assert.equal(normalizePihpsPrice(undefined), null)
  assert.equal(normalizePihpsPrice({}), null)
})

test('pihpsDateToIso converts dd/mm/yyyy to yyyy-mm-dd', () => {
  assert.equal(pihpsDateToIso('24/12/2026'), '2026-12-24')
  assert.equal(pihpsDateToIso('05/01/2026'), '2026-01-05')
})

test('pihpsDateToIso rejects malformed or impossible dates', () => {
  assert.throws(() => pihpsDateToIso('2026-12-24'), /date/i)
  assert.throws(() => pihpsDateToIso('24/13/2026'), /date/i)
  assert.throws(() => pihpsDateToIso('31/02/2026'), /date/i)
  assert.throws(() => pihpsDateToIso(''), /date/i)
  assert.throws(() => pihpsDateToIso('24/12/26'), /date/i)
})

test('pihpsDateToTimestamp returns midnight Asia/Jakarta', () => {
  assert.equal(pihpsDateToTimestamp('24/12/2026'), '2026-12-24T00:00:00+07:00')
  assert.equal(pihpsDateToTimestamp('01/01/2027'), '2027-01-01T00:00:00+07:00')
})

test('mapRefCommodities maps com_* rows and ignores cat_* rows', () => {
  assert.deepEqual(mapRefCommodities(REF_COMMODITY_AND_CATEGORY), [
    { pihpsId: 'com_1', slug: 'beras_kualitas_bawah_1', name: 'Beras Kualitas Bawah I', unit: 'kg', sortOrder: 1 },
    { pihpsId: 'com_15', slug: 'cabai_rawit_hijau', name: 'Cabai Rawit Hijau', unit: 'kg', sortOrder: 15 },
    { pihpsId: 'com_16', slug: 'cabai_rawit_merah', name: 'Cabai Rawit Merah', unit: 'kg', sortOrder: 16 },
  ])
})

test('mapRefCommodities throws a descriptive error for an unknown com_* id', () => {
  assert.throws(
    () =>
      mapRefCommodities({
        data: [{ id: 'com_999', name: 'Komoditas Baru', cat_id: 'cat_1', denomination: 'kg', sort: 99 }],
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, /com_999/)
      return true
    },
  )
})

test('mapRefCommodities returns [] when data is not an array', () => {
  assert.deepEqual(mapRefCommodities({}), [])
  assert.deepEqual(mapRefCommodities({ data: null }), [])
  assert.deepEqual(mapRefCommodities(undefined), [])
  assert.deepEqual(mapRefCommodities([]), [])
})

test('PIHPS_COMMODITY_SLUGS has 21 entries and all slugs are unique', () => {
  const entries = Object.entries(PIHPS_COMMODITY_SLUGS)
  assert.equal(entries.length, 21)
  assert.equal(new Set(entries.map(([, slug]) => slug)).size, 21)
  for (const [id, slug] of entries) assert.match(id, /^com_\d+$/)
  assert.equal(PIHPS_COMMODITY_SLUGS.com_16, 'cabai_rawit_merah')
  assert.equal(PIHPS_COMMODITY_SLUGS.com_15, 'cabai_rawit_hijau')
  assert.equal(PIHPS_COMMODITY_SLUGS.com_18, 'minyak_goreng_kemasan_bermerk_1')
})

test('PIHPS_BASE_URL points at the TabelHarga endpoints', () => {
  assert.equal(PIHPS_BASE_URL, 'https://www.bi.go.id/hargapangan/WebSite/TabelHarga')
})
