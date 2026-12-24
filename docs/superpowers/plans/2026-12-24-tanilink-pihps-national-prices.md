# PIHPS National Price Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace seeded Bogor-only market prices with real national PIHPS prices for all 21 commodities, and split `cabai_rawit` into merah/hijau.

**Architecture:** A one-shot TypeScript script under `backend/scripts/` fetches PIHPS reference and national grid endpoints, maps them to fixed slugs, and upserts `commodities` + `market_prices` with `source='pihps'`. A migration adds `commodities.sort_order`; the script bootstraps the `cabai_rawit` → `cabai_rawit_merah` move for existing production data. No new API endpoint or scheduler.

**Tech Stack:** TypeScript 5.9 (Node 24/26, native fetch), Fastify backend, Postgres/Supabase, `node:test` tests.

**Spec:** `docs/superpowers/specs/2026-12-24-tanilink-pihps-national-prices-design.md`

## Global Constraints

- Ticker shows national PIHPS prices, not Bogor.
- Rename `cabai_rawit` to `cabai_rawit_merah` everywhere: production data, `backend/supabase/seed.sql`, backend tests, and any hardcoded agent/test IDs.
- No API key; PIHPS public endpoints only.
- Import must be safe to rerun and must not delete offers, stock, farmers, buyers, or audit logs.
- `seed.sql` and backend tests rename `cabai_rawit` to `cabai_rawit_merah`; `cabai_rawit_hijau` is added by the import (and optionally to seed) with no stock/buyers.
- Existing empty-DB behavior and all backend tests must stay green.
- PIHPS endpoints: `https://www.bi.go.id/hargapangan/WebSite/TabelHarga/` + `GetRefCommodityAndCategory`, `GetGridDataKomoditas`, `GetRefProvince`.
- Native grid row filter: use `level === 0` and name `Semua Provinsi`; skip `'-'` or empty price cells; never fabricate missing dates.
- `recorded_at` = date at 00:00 Asia/Jakarta; `region = 'Nasional'`; `source = 'pihps'`.
- Frontend changes are limited to `LiveTicker` copy and `OverviewTable` filter/`RouteMapView` commodity label if they hardcode `Cabai Rawit`.
- Backend `npm test`, `npm run typecheck`, frontend `npm run build` must pass.

## Review Focus

- PIHPS returns a `'-'` or blank cell for a date: skip that date, never write 0 or fabricate a price.
- PIHPS request times out, resets, or returns non-JSON: retry a bounded number of times, fail loudly with non-zero exit, and never partially write reference rows without prices.
- Script rerun after a successful import: no duplicate `market_prices`, no duplicate `commodities`, no error when `cabai_rawit` is already gone.
- Existing production offers/stocks/buyers/reservations after `cabai_rawit` split: all still point to `cabai_rawit_merah`, `offers`/`stock_reservations` FKs intact, pending offers still approve.
- Existing tests and `seed.sql` after rename: every `cabai_rawit` reference updated, no orphan market prices, test DB reset still works.
- PIHPS commodity name or `com_*` id changes: fixed slug map must fail loudly on unknown commodity instead of silently creating a new id.

---

### Task 1: Add `commodities.sort_order` migration and rename demos to `cabai_rawit_merah`

**Files:**
- Create: `backend/supabase/migrations/0005_commodity_sort_order.sql`
- Modify: `backend/supabase/seed.sql`
- Modify: `backend/src/services/market.ts`
- Modify: `backend/test/helpers.ts`, `backend/test/api/readRoutes.test.ts`, `backend/test/api/mutationRoutes.test.ts`, `backend/test/api/agentRuns.test.ts`, `backend/test/agent/tools.test.ts`, `backend/test/agent/runner.test.ts`, `backend/test/unit/serializeOffer.test.ts`
- Modify: `src/components/OverviewTable.jsx`, `src/App.jsx`, `src/components/RouteMapView.jsx` where `Cabai Rawit`/`cabai_rawit` is hardcoded for demo flow

**Interfaces:**
- Consumes: none
- Produces: `commodities.sort_order integer null`; `market.ts` API returns rows ordered by `sort_order nulls last, name`; all test seed IDs use `cabai_rawit_merah`

- [ ] **Step 1: Add migration `0005_commodity_sort_order.sql`**

```sql
alter table public.commodities add column if not exists sort_order integer;
create index if not exists commodities_sort_order_idx on public.commodities (sort_order);
```

- [ ] **Step 2: Rename `cabai_rawit` to `cabai_rawit_merah` in seed and tests**

In `backend/supabase/seed.sql`:
- commodity row: `('cabai_rawit_merah', 'Cabai Rawit Merah', 'kg')`
- all market price, harvest lot, buyer_commodities, offers, reservations, trace, audit references follow the rename.
- keep `tomat`, `beras`, `bawang_merah` rows.

Run mechanical search/replace across `backend/supabase/seed.sql` and `backend/test/**` from `cabai_rawit` to `cabai_rawit_merah`.

- [ ] **Step 3: Update `market.ts` ordering query**

In `backend/src/services/market.ts`, change `listMarketPrices` and `listCommodities` `order by` to:

```sql
order by commodity.sort_order nulls last, commodity.name
```

- [ ] **Step 4: Update frontend hardcoded labels**

- `src/App.jsx`: `CABAI_RAWIT_ID = 'cabai_rawit_merah'`, messages/subtitle say `Cabai Rawit Merah`.
- `src/components/OverviewTable.jsx`: filter list includes `Cabai Rawit Merah` (replace `Cabai Rawit`).
- `src/components/RouteMapView.jsx`: filter `o.commodity === 'Cabai Rawit Merah'`, labels and sample trace strings use `cabai_rawit_merah`.

- [ ] **Step 5: Run backend tests and typecheck**

```bash
cd backend && npm run typecheck && npm test
```

Expected: all tests pass, with only `cabai_rawit_merah` in seed references.

- [ ] **Step 6: Run frontend build**

```bash
npm run build
```

Expected: Vite build passes.

- [ ] **Step 7: Commit**

```bash
git add backend/supabase/migrations/0005_commodity_sort_order.sql backend/supabase/seed.sql backend/src/services/market.ts backend/test src/App.jsx src/components/OverviewTable.jsx src/components/RouteMapView.jsx
git commit -m "refactor: split cabai rawit merah and add commodity sort order"
```

---

### Task 2: Build PIHPS parsing + mapping modules with unit tests

**Files:**
- Create: `backend/src/services/pihps.ts`
- Create: `backend/test/unit/pihps.test.ts`
- Modify: `backend/src/config.ts` only if a PIHPS base URL override is useful (default constant in `pihps.ts`)

**Interfaces:**
- Consumes: none
- Produces:
  - `PIHPS_BASE_URL: string`
  - `PHPS_COMMODITY_SLUGS: Record<string, string>` (21 entries keyed by PIHPS `com_*` id)
  - `parseNationalRows(payload: unknown): Array<{ date: string; price: number }>` — reads `level === 0`, `name === 'Semua Provinsi'`, date headers like `24/12/2026`, price strings like `89,250`; skips `'-'` and invalid values
  - `mapRefCommodities(payload: unknown): Array<{ pihpsId: string; slug: string; name: string; unit: string; sortOrder: number }>` — uses fixed slug map; throws descriptive `Error` for unknown `com_*` id
  - `normalizePihpsPrice(value: unknown): number | null`
  - `pihpsDateToIso(dateHeader: string): string` — `dd/mm/yyyy` → `yyyy-mm-dd`
  - `pihpsDateToTimestamp(dateHeader: string): string` — ISO timestamp at `00:00:00+07:00`

- [ ] **Step 1: Write failing unit tests in `backend/test/unit/pihps.test.ts`**

Cover with literal examples from the live PIHPS payloads:
```ts
test('parseNationalRows picks level 0 and converts comma prices, skipping dashes', () => {
  const rows = parseNationalRows({ data: [
    { no: 'I', name: 'Semua Provinsi', level: 0, '22/12/2026': '105,450', '23/12/2026': '-', '24/12/2026': '89,250' },
    { no: 'II', name: 'Jawa Barat', level: 1, '22/12/2026': '84,000' },
  ] })
  assert.deepEqual(rows, [
    { date: '2026-12-22', price: 105450 },
    { date: '2026-12-24', price: 89250 },
  ])
})
```
Also test:
- `parseNationalRows` returns `[]` when `data` is not an array or no `Semua Provinsi` row exists.
- `normalizePihpsPrice('89,250') === 89250`, `normalizePihpsPrice('-') === null`, `normalizePihpsPrice('') === null`, `normalizePihpsPrice(0) === null`.
- `pihpsDateToTimestamp('24/12/2026') === '2026-12-24T00:00:00+07:00'`.
- `mapRefCommodities` maps `com_16` → `cabai_rawit_merah`, `com_15` → `cabai_rawit_hijau`, raises for `com_999`.
- `PHPS_COMMODITY_SLUGS` has 21 entries and all slugs are unique.

- [ ] **Step 2: Run the unit test and verify it fails**

```bash
cd backend && node --test test/unit/pihps.test.ts
```

Expected: module not found / functions not defined.

- [ ] **Step 3: Implement `backend/src/services/pihps.ts`**

Use the fixture above to guide the exact shapes. Keep this file pure: no DB, no network; `scripts/scrape-pihps.ts` owns I/O.

- [ ] **Step 4: Run the unit test and verify it passes**

```bash
cd backend && node --test test/unit/pihps.test.ts
```

Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/pihps.ts backend/test/unit/pihps.test.ts
git commit -m "feat: add PIHPS national price parser and slug map"
```

---

### Task 3: Build the import script and CLI

**Files:**
- Create: `backend/scripts/scrape-pihps.ts`
- Modify: `backend/package.json` (script `"scrape:prices": "node --env-file-if-exists=../.env --env-file-if-exists=.env scripts/scrape-pihps.ts"`)

**Interfaces:**
- Consumes: `pihps.ts` exports from Task 2; DB `query()`/pool from `backend/src/db.ts`; `config.databaseUrl` from `backend/src/config.ts`
- Produces: `npm run scrape:prices -- [--days 8] [--end YYYY-MM-DD]` exits 0 on success, 1 on fatal reference/fetch/DB failure. Idempotent upsert:
  - `insert into commodities (id, name, unit, sort_order) values (...) on conflict (id) do update set name = excluded.name, unit = excluded.unit, sort_order = excluded.sort_order`
  - `delete from market_prices where commodity_id = $1 and source = 'seed'` then `insert into market_prices (commodity_id, region, price_per_kg, recorded_at, source) values ($1, 'Nasional', $2, $3, 'pihps') on conflict (commodity_id, region, recorded_at, source) do update set price_per_kg = excluded.price_per_kg`
  - create unique index in the same script? No — add it in Task 4 migration instead; for Task 3 use `delete existing pihps row for (commodity, region, recorded_at)` then insert, so rerun is idempotent without a new constraint.

- [ ] **Step 1: Write the script against the exact endpoints**

Implementation notes:
- Fetch `GetRefCommodityAndCategory` and validate with `mapRefCommodities`.
- For each mapped commodity, fetch `GetGridDataKomoditas` with `price_type_id=1`, `comcat_id=<pihpsId>`, `province_id=''`, `regency_id=''`, `showKota='false'`, `showPasar='false'`, `tipe_laporan=1`, `start_date`, `end_date`. Send `Accept: application/json` and a plain `User-Agent: TaniLink/1.0 (PIHPS public price import)`.
- Retry each HTTP request up to 3 times on network error/5xx with a short backoff; throw on 4xx or final failure.
- Parse dates with `parseNationalRows`, write timestamps with `pihpsDateToTimestamp`.
- Default date range: `end = today in Asia/Jakarta`; `start = end - days` (default 8), inclusive. The PIHPS API returns weekday-only data; weekend gaps are skipped.
- Print a summary: commodities processed, rows inserted, failures count; exit 1 if any commodity failed.
- Use one pooled client and close it in `finally`.

- [ ] **Step 2: Add the npm script**

`"scrape:prices": "node --env-file-if-exists=../.env --env-file-if-exists=.env scripts/scrape-pihps.ts"`

- [ ] **Step 3: Run script against the test database first**

```bash
cd backend
set -a && . ./.env && set +a
SUPABASE_DB_URL="$TEST_SUPABASE_DB_URL" npm run scrape:prices -- --days 5
```

Expected: exit 0, summary shows 21 commodities; querying `TEST_SUPABASE_DB_URL` shows 21 commodity rows and `source='pihps'`, `region='Nasional'` rows.

- [ ] **Step 4: Re-run the same command**

Expected: exit 0, row counts do not double (idempotent for same date range).

- [ ] **Step 5: Commit**

```bash
git add backend/scripts/scrape-pihps.ts backend/package.json
git commit -m "feat: add PIHPS national price import script"
```

---

### Task 4: Bootstrap `cabai_rawit` split in production and add unique pihps price constraint

**Files:**
- Create: `backend/scripts/split-cabai-rawit.ts` (or a `--bootstrap` branch inside `scrape-pihps.ts`; prefer a small separate script so the move is explicit and auditable)
- Create: `backend/supabase/migrations/0006_market_price_unique.sql`

**Interfaces:**
- Consumes: DB from `backend/src/db.ts`
- Produces: idempotent `cabai_rawit` → `cabai_rawit_merah` data move; unique constraint/index for pihps rows

- [ ] **Step 1: Add migration `0006_market_price_unique.sql`**

```sql
create unique index if not exists market_prices_pihps_unique
  on public.market_prices (commodity_id, region, recorded_at, source)
  where source = 'pihps';
```

(Partial index avoids colliding with any remaining seed duplicates while making pihps upsert safe.)

- [ ] **Step 2: Write `backend/scripts/split-cabai-rawit.ts`**

Behavior:
- In one transaction: if `commodities` has `cabai_rawit` and not `cabai_rawit_merah`, insert `cabai_rawit_merah` (`Cabai Rawit Merah`, `kg`, sort_order 15) copying no historical prices (Task 5 import supplies prices); update `offers`, `harvest_lots`, `buyer_commodities`, `stock_reservations`, `market_prices` `commodity_id = 'cabai_rawit'` to `'cabai_rawit_merah'`; delete `cabai_rawit` from `commodities`.
- If `cabai_rawit` is absent, exit 0 with "already split".
- Print counts updated for each table.

- [ ] **Step 3: Run on the test database**

```bash
cd backend
set -a && . ./.env && set +a
SUPABASE_DB_URL="$TEST_SUPABASE_DB_URL" node scripts/split-cabai-rawit.ts
```

Expected: exit 0; second run prints "already split" and exits 0.

- [ ] **Step 4: Commit**

```bash
git add backend/scripts/split-cabai-rawit.ts backend/supabase/migrations/0006_market_price_unique.sql
git commit -m "feat: bootstrap cabai rawit merah split"
```

---

### Task 5: Run production migration/import and update ticker copy

**Files:**
- Modify: `src/components/LiveTicker.jsx`
- Modify: `src/App.jsx` only if subtitle/title mention stale price origin

**Interfaces:**
- Consumes: 21 `market_prices` rows from Task 3/Task 4; `commodities.sort_order`
- Produces: ticker label "Harga nasional PIHPS" and 21-item horizontally scrollable ticker

- [ ] **Step 1: Update `LiveTicker` copy**

Change the right-side hint from `Perubahan 7 hari terakhir` to a label that states the source and window, e.g.:

```jsx
Harga nasional PIHPS · perubahan {days} hari terakhir
```

where `days` is derived from `commodities[0]?.sparkline?.length` and omitted if not available. Do not hardcode "7" if the imported window has a different number of points.

- [ ] **Step 2: Run build**

```bash
npm run build
```

Expected: Vite build passes.

- [ ] **Step 3: Run production migration and import**

```bash
cd backend
npm run db:migrate
set -a && . ./.env && set +a
node scripts/split-cabai-rawit.ts
npm run scrape:prices -- --days 8
```

Expected: 21 commodities; `market_prices` has `source='pihps'` and `region='Nasional'`; old `TL-207`/`TL-208` now `cabai_rawit_merah`; no `cabai_rawit` row left.

- [ ] **Step 4: Verify API responses**

```bash
curl -sS http://localhost:3001/api/market-prices | head -c 500
```

Expected: 21 rows with `region: 'Nasional'`, Cabai Rawit Merah and Hijau separate. `GET /api/offers` still returns `TL-207`/`TL-208`.

- [ ] **Step 5: Commit**

```bash
git add src/components/LiveTicker.jsx src/App.jsx
git commit -m "feat: show national PIHPS price context in ticker"
```

---

### Task 6: Verify end-to-end and update docs

**Files:**
- Modify: `backend/src/agent/instructions.ts` if it names `cabai_rawit`; no hardcoded ID remains
- Modify: `docs/backend-plan.md` (note PIHPS import script replaces seed prices)

**Interfaces:**
- Consumes: all prior tasks
- Produces: documented PIHPS workflow; passing test/typecheck/build

- [ ] **Step 1: Check agent/instructions for hardcoded commodity IDs**

Run `grep -rn "cabai_rawit" backend/src src`. Expected: only tests, seed, migration data, or generic docs; no agent instruction/tool describe string pointing at the old id.

- [ ] **Step 2: Add a short PIHPS note to `docs/backend-plan.md`**

Under the "Harga pasar" row or in "Ditunda dan risiko", record: prices are imported from PIHPS Bank Indonesia national (`Semua Provinsi`) rows via `backend/scripts/scrape-pihps.ts`; `npm run scrape:prices -- --days 8` in `backend/`; no scheduler.

- [ ] **Step 3: Run full verification**

```bash
cd backend && npm run typecheck && npm test
cd .. && npm run build
git diff --check
```

Expected: typecheck 0, backend tests all pass, build passes, no whitespace errors.

- [ ] **Step 4: Commit**

```bash
git add backend/src/agent/instructions.ts docs/backend-plan.md
git commit -m "docs: document PIHPS price import workflow"
```
