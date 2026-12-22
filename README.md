# TaniLink

Sistem penawaran panen koperasi: agen ADK mengusulkan penawaran, pengurus koperasi menyetujui
lewat gerbang HITL, lalu backend mengonsumsi stok dan menulis pesan ke outbox.

Two processes: a React frontend at the repo root, a Fastify backend in `backend/`.

## Prerequisites

- Node 26
- `psql` (PostgreSQL 18 client) for migrations and the demo reset
- A Postgres database (Supabase project or local) reachable from `SUPABASE_DB_URL`

## Setup

```bash
npm install                 # frontend deps (repo root)
cd backend && npm install   # backend deps
cp backend/.env.example backend/.env   # then fill SUPABASE_DB_URL
```

`backend/.env` needs `SUPABASE_DB_URL` at minimum. `TEST_SUPABASE_DB_URL` is needed for the test
suite, `GEMINI_API_KEY` for live agent runs. Variable names and defaults are in
[`backend/README.md`](backend/README.md#environment).

## Migrate and seed

```bash
bash backend/scripts/migrate.sh
```

Not idempotent — it expects a fresh `public` schema. The reset recipe and the destructive
`drop schema public cascade` step are in
[`backend/README.md`](backend/README.md#migrations-and-seed).

To wipe every application table (schema stays, next offer id restarts at `TL-207`):

```bash
cd backend
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -c "truncate table public.audit_logs, public.outbox_messages, public.offer_trace_steps, public.stock_reservations, public.offers, public.agent_runs, public.buyer_commodities, public.buyers, public.harvest_lots, public.farmers, public.market_prices, public.commodities restart identity cascade; alter sequence public.offer_id_seq restart with 207;"
```

## Run

```bash
cd backend && npm run dev    # API on http://localhost:3001
npm run dev                  # in another shell, repo root: UI on http://localhost:5173
```

Vite proxies `/api` to `http://localhost:3001`. Override the port with `PORT` in `backend/.env`, the
proxy target with `VITE_API_URL`, and the allowed browser origin with `CORS_ORIGIN`.

## Test

```bash
cd backend && npm test       # 84 tests
```

Tests point `SUPABASE_DB_URL` at `TEST_SUPABASE_DB_URL` before the app config loads, and abort if it
is unset, so they never touch the demo database. Details in
[`backend/README.md`](backend/README.md#tests).

## Verification

Verified on 2026-12-22 against the real stack: 84/84 backend tests pass; health, offers, double
approve (409), logs, bulk approve (`approvedCount: 2`), and a no-key agent run (ends `failed` with
zero offers and zero outbox rows) all behave as documented; the browser run covered the offer
table, drawer approve, stock view, audit log, and map bulk approve.

Full results, the stock/outbox SQL, and the browser run's CORS finding (PATCH missing from the
preflight allow-list, fixed and covered by `backend/test/api/cors.test.ts`) are in
[`backend/README.md`](backend/README.md#verification-2026-12-22-observed).

## Known gaps

Live Gemini is unverified — no `GEMINI_API_KEY` here, so every run ends `failed` with
`GEMINI_API_KEY tidak diset` and the real model turn has never executed. Five `minor` review
findings are deferred: delta uses the oldest sparkline point rather than the literal 7-day point;
the market sparkline is not region-scoped; the audit-log query defeats its indexes; `/commodities`
has no route test; trace order on `GET /offers/:id` is not asserted. Six moderate npm advisories
come from the `@google/adk` tree and were not investigated. `scripts/migrate.sh` is not idempotent.
The approve path's `reserved -> consumed` move and its audit row are asserted in
`backend/test/db/rpcOffers.test.ts`; trace results are short prose (no JSON parsing in the UI), and
the run poller only fails after three consecutive errors.
