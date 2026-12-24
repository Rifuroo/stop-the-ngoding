# TaniLink Backend

Fastify + TypeScript API for TaniLink: harvest offers, HITL approval gate, transactional stock
reservations, outbox, audit log, and an ADK agent run endpoint.

## Prerequisites

- Node 26 (`node --version` must print v26.x). The code runs `.ts` directly through Node's type
  stripping, so there is no build step for the server.
- `psql` (PostgreSQL 18 client) on `PATH`. The migrations and seed are applied with it.
- A Postgres database you may modify. The Supabase project used for the demo is reached over the
  pooler URL in `backend/.env`.

## Environment

Copy the template and fill it in:

```bash
cp backend/.env.example backend/.env
```

| Variable | Required | Meaning |
| --- | --- | --- |
| `PORT` | no (default `3001`) | HTTP port |
| `CORS_ORIGIN` | no (default `http://localhost:5173`) | allowed browser origin |
| `SUPABASE_DB_URL` | **yes** | Postgres connection string the server uses |
| `TEST_SUPABASE_DB_URL` | for tests | same server, database `tanilink_test` |
| `GEMINI_API_KEY` | no | Gemini key for `POST /api/agent/runs` |
| `GEMINI_MODEL` | no (default `gemini-2.5-flash`) | Gemini model id |

Both `.env` files are read: the backend loads `../.env` then `./.env`, so a value in
`backend/.env` wins over the same key at the repo root. Never commit either file.

Without `GEMINI_API_KEY`, `POST /api/agent/runs` still returns `202` with a `runId`, and the run
then ends with `status: "failed"` and `error: "GEMINI_API_KEY tidak diset"`. It writes no offers,
no outbox row, and no trace steps. Every other endpoint works without the key.

## Migrations and seed

```bash
bash backend/scripts/migrate.sh            # uses $SUPABASE_DB_URL from backend/.env
bash backend/scripts/migrate.sh --test     # uses $TEST_SUPABASE_DB_URL
bash backend/scripts/migrate.sh '<url>'    # explicit URL wins over both
```

The script applies `supabase/migrations/0001_schema.sql`, `0002_functions.sql`,
`0003_trace_seq_unique.sql`, `0004_buyer_coordinates.sql`, `0005_commodity_sort_order.sql`,
`0006_market_price_unique.sql`, then `supabase/seed.sql`.

`scripts/migrate.sh` is **not idempotent**: the seed uses plain inserts, so a second run collides
with the rows already there. It expects a fresh `public` schema. To reset the demo data:

```bash
cd backend
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -c 'drop schema if exists public cascade; create schema public;'
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/0001_schema.sql \
  -f supabase/migrations/0002_functions.sql \
  -f supabase/migrations/0003_trace_seq_unique.sql \
  -f supabase/migrations/0004_buyer_coordinates.sql \
  -f supabase/migrations/0005_commodity_sort_order.sql \
  -f supabase/migrations/0006_market_price_unique.sql \
  -f supabase/seed.sql
```

That drops and recreates the whole `public` schema. Only synthetic demo data lives there.

To wipe every application table instead of reseeding (schema stays, next offer id restarts at `TL-207`):

```bash
cd backend
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -c "truncate table public.audit_logs, public.outbox_messages, public.offer_trace_steps, public.stock_reservations, public.offers, public.agent_runs, public.buyer_commodities, public.buyers, public.harvest_lots, public.farmers, public.market_prices, public.commodities restart identity cascade; alter sequence public.offer_id_seq restart with 207;"
```

`seed.sql` stays for the test database and demo resets.

## Run

```bash
cd backend && npm install
cd backend && npm run dev     # node --watch, reads ../.env then ./.env
cd backend && npm start       # same, without the watcher
```

Health check: `curl -s localhost:3001/api/health` → `{"ok":true,"database":"up"}`.

Frontend, from the repo root: `npm run dev` → <http://localhost:5173>. Vite proxies `/api` to
`http://localhost:3001`; point it elsewhere with `VITE_API_URL`.

## Tests

```bash
cd backend && npm test
```

84 tests, `node --test`, no test framework. `npm run typecheck` runs `tsc --noEmit`.

**Test database guard.** Database tests import `test/useTestDatabase.ts` first. It sets
`SUPABASE_DB_URL` to `TEST_SUPABASE_DB_URL` before `src/config.ts` is evaluated, so routes under
test talk to `tanilink_test` and never to the demo database. If `TEST_SUPABASE_DB_URL` is unset,
that module throws `TEST_SUPABASE_DB_URL must be set to run database tests` and the test file
aborts instead of falling back to production data. Each database test file also drops and rebuilds
the `public` schema of the test database from the same SQL files `migrate.sh` applies, serialised
by a Postgres advisory lock.

Expect the suite to take about two minutes; it rebuilds the schema per file.

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | `select 1` through the pool |
| GET | `/api/offers` | full list, serialized camelCase |
| GET | `/api/offers/:id` | one offer, trace ordered by `seq` |
| POST | `/api/offers/:id/approve` | 409 if already sent/rejected |
| POST | `/api/offers/:id/reject` | optional `reason` |
| PATCH | `/api/offers/:id` | edit price/volume, recomputes gate |
| POST | `/api/offers/bulk-approve` | body `{commodityId}`, atomic |
| GET | `/api/market-prices`, `/api/commodities` | market history and catalogue |
| GET | `/api/farmers`, `/api/buyers` | directory, buyers include real `coords { lat, lng }` |
| GET | `/api/regions` | cooperative origin `{ name, city, latitude, longitude }` |
| GET | `/api/logs?limit=` | audit log, default limit 100 |
| POST | `/api/agent/runs` | `202 {runId}`; needs `GEMINI_API_KEY` |
| GET | `/api/agent/runs/:runId` | run status, error, trace, offers |

## Verification (2026-12-22, observed)

Suite: `npm test` → **84 tests, 84 pass, 0 fail** (126 s).

Live sequence against a backend on `PORT=3100` with the freshly seeded database:

| Request | Result |
| --- | --- |
| `GET /api/health` | `200 {"ok":true,"database":"up"}` |
| `GET /api/offers` | `200`, five offers, camelCase keys |
| `POST /api/offers/TL-204/approve` | `200`, `status: "sent"`, outbox block with `sentAt` |
| `POST /api/offers/TL-204/approve` again | `409` `{"code":"CONFLICT","message":"Penawaran TL-204 sudah diproses"}` |
| `GET /api/logs?limit=5` | `200`, newest row `Menyetujui #TL-204 dan mengirim draf via WhatsApp` |
| `GET /api/offers/NOPE` | `404 {"code":"NOT_FOUND"}` |
| `POST /api/agent/runs` (no key) | `202`, then `GET` shows `failed` / `GEMINI_API_KEY tidak diset`, `trace: []`, `offers: []` |
| `POST /api/offers/bulk-approve` `{commodityId:"cabai_rawit_merah"}` | `200 {"approvedCount":2,"offerIds":["TL-204","TL-205"]}` |

Database after the TL-204 approval:

```
select status, count(*) from stock_reservations where offer_id = 'TL-204' group by 1;
 consumed|2
select count(*) from outbox_messages where offer_id = 'TL-204';
 1
```

`consumed|2` rather than the single row the plan predicted: seed gives TL-204 two reservations
(`L-CR-01` 90 kg, `L-CR-02` 60 kg). One outbox row per offer, as designed.

Browser (Chrome via `agent-browser`), Vite on 5173 against the backend on 3100:

- Ticker showed four commodities from the API (Cabai Rawit, Bawang Merah, Tomat, Beras).
- Offer table listed five offers, TL-204 already `Terkirim`.
- Approving TL-205 from its drawer flipped the row to `Terkirim` without a reload.
- Approval queue after the approvals held only TL-206 (`Gate Harga`).
- "Stok Anggota" showed Cabai Rawit availability 20 kg (only `L-CR-04` has stock left).
- Log Audit showed the new TL-205 approval row.
- Peta Rute: "Setujui Semua Rute" sent both cabai routes and the button became `Semua Terkirim`;
  the API answered `approvedCount: 2`.

Stok Anggota reads 20 kg both before and after approving TL-204. That is correct: availability
subtracts `reserved` and `consumed` alike, and the seed already held TL-204's 150 kg as reserved.

**CORS and the browser edit path:** `@fastify/cors` defaults to `methods: 'GET,HEAD,POST'`, which
left PATCH out of the preflight allow-list and made the approval-queue edit fail in Chrome with
`net::ERR_FAILED` while the same PATCH succeeded from curl. `src/server.ts` now passes
`methods: ['GET', 'HEAD', 'POST', 'PATCH']`, and `test/api/cors.test.ts` asserts the preflight
allows PATCH (and still allows POST) from the configured origin.

## Known gaps

Live Gemini is unverified: no `GEMINI_API_KEY` exists in this environment, so every agent run ends
`failed` with `GEMINI_API_KEY tidak diset` and the real model turn, tool-call ordering under a live
model, and the 60 s timeout path against a slow model have never executed. The ADK API shapes were
checked against the installed 2.7.0 type definitions. Five `minor` review findings are deferred
(delta uses the oldest sparkline point instead of the literal 7-day point; the market sparkline is
not region-scoped; the audit-log query defeats its indexes; `/commodities` has no route test; the
trace order returned by `GET /offers/:id` is not asserted in a test). Six moderate npm advisories
sit in the `@google/adk` dependency tree and were not investigated. `scripts/migrate.sh` is not
idempotent and expects a fresh `public` schema, and the demo reset above drops that schema.

Fixed since the first review and covered by tests: CORS PATCH preflight (`test/api/cors.test.ts`),
approve consuming every reserved row plus its `approved` audit entry (`test/db/rpcOffers.test.ts`),
trace results stored as short prose instead of clipped JSON (`test/agent/tools.test.ts`), and
`isPgError` no longer classifying a 5-character OS code like `EPERM` (`test/unit/errors.test.ts`).

Fixed since the first review but verified only by build and manual inspection: Indonesian date
formatting in the UI, and the frontend run poller surviving transient errors (fails only after 3
consecutive ones). The repo has no frontend test harness, so neither has a test.
