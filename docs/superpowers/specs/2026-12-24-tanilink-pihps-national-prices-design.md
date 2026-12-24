# PIHPS National Price Import Design

Date: 24 December 2026
Status: waiting for user approval

## Intent

Replace TaniLink's seeded, Bogor-only market prices with real Indonesian national food
prices scraped from PIHPS Bank Indonesia. The app is meant to cover all of Indonesia, so the
ticker should show national reference prices for all 21 PIHPS commodities, not one hand-made
Cabai Rawit series.

## Goals

- Import all 21 PIHPS commodities and their national daily price history ("Semua Provinsi")
  into `commodities` + `market_prices` with `source = 'pihps'`.
- Ticker, market-price API, and agent guardrail read the same national prices.
- Split the current `cabai_rawit` commodity into `cabai_rawit_merah` and `cabai_rawit_hijau` to
  match PIHPS (prices differ a lot: national 24 Dec 2026 Rp 89.250 vs Rp 53.050/kg).
- Move existing stock lots, buyer links, reservations, and pending offers from `cabai_rawit`
  to `cabai_rawit_merah` so the demo flow keeps working.
- Keep the import rerunnable (idempotent) and non-destructive to transactional tables.

## Non-goals

- No province/kabupaten price storage yet; only the national row is kept.
- No scheduled job, endpoint, or UI refresh button.
- No new buyer/farmer/stock data for the other 20 commodities; the agent can only draft offers
  for commodities that have stock and buyers (`cabai_rawit_merah` today).
- No live PIHPS call from the frontend.

## Approach

### Script import manual (chosen)

`backend/scripts/scrape-pihps.ts` run via `npm run scrape:prices` in `backend/`.
It fetches PIHPS reference + grid endpoints, maps to stable slugs, and upserts with
`ON CONFLICT` / delete of old seed rows. Simple, no new server surface, easy to rerun before a demo.

### Rejected alternatives

- Endpoint/job scheduler: extra state and failure surface for a local hackathon.
- Frontend scraping: CORS/rate-limit risk and no shared store for the agent.

## Implementation Shape

- PIHPS endpoints (direct, no aggregator dependency):
  - `GetRefCommodityAndCategory` → 21 `com_*` commodities, unit, category.
  - `GetGridDataKomoditas?comcat_id=<id>&province_id=&showKota=false&showPasar=false&tipe_laporan=1&start_date=...&end_date=...`
    → rows; use the `level = 0` row named `Semua Provinsi` as national price per date.
  - Send a browser-like `User-Agent`; retry transient failures; fail loudly with a non-zero exit
    if reference or any commodity fails.
- Days: PIHPS reports weekdays only; missing dates are skipped, never fabricated. Script accepts
  `--days` (default 8) and `--end` (default today) options.
- Mapping: 21 stable slugs derived from PIHPS names, e.g.
  `beras_kualitas_bawah_1`, `daging_ayam_ras_segar`, `cabai_rawit_merah`, `cabai_rawit_hijau`,
  `minyak_goreng_kemasan_bermerk_1`. A fixed map lives in the script so renames in PIHPS
  cannot silently change IDs.
- `region` stored as `'Nasional'`; `recorded_at` = date at 00:00 Asia/Jakarta (or UTC noon;
  pick one constant in the script); `source = 'pihps'`.
- First run/bootstrap migration or script step moves `cabai_rawit` rows to `cabai_rawit_merah`
  (offers, harvest_lots, buyer_commodities, stock_reservations, market_prices, stock) and
  removes `cabai_rawit` from `commodities`; then upsert the 21 commodities. Keep it re-runnable:
  when `cabai_rawit` does not exist, skip the move.
- Remove seed price rows for commodities beyond what the demo needs? Decision: after import,
  `market_prices` has only `source = 'pihps'` rows; old seed rows (`source='seed'`) are deleted
  for all imported commodities. Demo reference data (farmers/lots/buyers) is not touched.
- Seed file `backend/supabase/seed.sql` stays usable for tests, but tests that assert market
  prices/commodities need updating if seed commodities change. `seed.sql` should reflect
  `cabai_rawit_merah` (the demo commodity) and can keep the 4 seed commodities; the PIHPS
  import adds the other 17 at runtime.
- Backend query: `listMarketPrices` / `listCommodities` keep current shape. Ordering: by
  commodity category/sort from import, not seed `min(price.id)` alone; simplest is `order by name`
  or preserve PIHPS sort in a new `sort_order` column. Decision: add `sort_order integer` to
  `commodities` via migration, set by script; queries order by `sort_order nulls last, name`.
  Existing seed rows need a value or null.
- Ticker copy: add period hint that prices are national ("Harga nasional PIHPS") and update the
  existing "Perubahan 7 hari terakhir" if the last N points differ.
- Agent: instructions/tool description mention commodity IDs come from `commodities`; no
  hardcoded `cabai_rawit`. `referencePrice` already reads `listMarketPrices`.

## Constraints

- Ticker shows national PIHPS prices, not Bogor.
- Rename `cabai_rawit` to `cabai_rawit_merah` everywhere: production data, `backend/supabase/seed.sql`, backend tests, and any hardcoded agent/test IDs.
- No API key; PIHPS public endpoints only.
- Import must be safe to rerun and must not delete offers, stock, farmers, buyers, or audit logs.
- `seed.sql` and backend tests rename `cabai_rawit` to `cabai_rawit_merah`; `cabai_rawit_hijau` is added
  by the import (and optionally to seed) with no stock/buyers.
- Existing empty-DB behavior and all backend tests must stay green.

## Verification

- `npm run scrape:prices` imports 21 commodities and at least 5 recent trading days per
  commodity; rerun does not duplicate rows.
- `GET /api/market-prices` returns 21 rows with `region = 'Nasional'`, `source` not exposed but
  DB rows say `pihps`; Cabai Rawit Merah and Hijau are separate.
- Production DB: old `TL-207`/`TL-208` now point to `cabai_rawit_merah`; buyer links and stock
  reservations moved; `cabai_rawit` no longer exists.
- Ticker renders 21 items; agent run for cabai rawit merah still finds stock/buyers.
- `cd backend && npm test`, `npm run typecheck`, `npm run build` pass.
