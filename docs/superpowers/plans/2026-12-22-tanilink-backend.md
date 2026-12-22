# TaniLink Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the TaniLink backend exactly as specified in `docs/backend-plan.md` on the already-provisioned hosted Supabase Postgres, then wire the existing React app to it.

**Architecture:** A standalone `backend/` TypeScript + Fastify 5 + Zod 4 service. Every stock/status/outbox/audit mutation runs inside one Postgres function (`SECURITY DEFINER`, empty `search_path`, EXECUTE revoked from PUBLIC). React talks REST through a Vite proxy, polls lightly, and keeps its current UI.

**Tech Stack:** Node 26 (native TypeScript execution, built-in `node:test`), Fastify 5.12, Zod 4.6, `pg` 8.23, `@google/adk` 2.7.0 (Gemini), `psql` for migrations, Supabase Postgres 17.12 (project `iyxnvihanxeitjncpwen`, region eu-central-1), React 19 + Vite 6.

**Spec:** `docs/superpowers/specs/2026-12-22-tanilink-backend-design.md` and the approved `docs/backend-plan.md`.

## Global Constraints

- Money is integer rupiah; volume is integer kg. Never a float for money.
- `offer_price < market_ref_price` → `status = 'gate_price_low'`, `gate_level = 'elevated'`; otherwise `pending_approval` + `standard`. Backend enforces this; the LLM never does.
- The agent has no send tool. Outbox rows are written only inside approve, with `simulated = true`, one row per offer (`offer_id` unique).
- Actor label is the literal string `Pengurus`; `actor_type` is `human` for manager actions, `agent` for agent actions, `system` for gate/cleanup.
- Every mutation writes `audit_logs`. Audit is append-only; no update/delete endpoint.
- RLS enabled on all eleven tables, no policies for `anon`/`authenticated`, and their table privileges revoked.
- Domain names identical in SQL, TypeScript, JSON and React: `offerPrice`, `marketRefPrice`, `volumeKg`, `logisticsCost`, `gateLevel`, `reservedKg`, `availableKg`. SQL uses the snake_case spelling. One serializer module is the only translation point.
- Backend listens on `PORT` (default `3001`). `CORS_ORIGIN` default `http://localhost:5173`.
- Frontend base URL is `import.meta.env.VITE_API_URL || '/api'`; Vite dev proxies `/api` to `http://localhost:3001`.
- `createdAt` and timestamps are ISO 8601 strings; `deliveryDate` is `YYYY-MM-DD`. Date formatting stays in the frontend.
- Backend never logs or returns the database password. `.env` stays git-ignored.
- Response shape for an offer (all endpoints that return offers):
  `id, commodityId, commodity, buyerId, buyer, city, channel, volumeKg, marketRefPrice, offerPrice, logisticsCost, farmerNet, status, gateLevel, createdAt, deliveryDate, splitNote, reasons[], messageDraft, trace[], coords{x,y}`.
- Error shape: `{ error: { code, message, details } }` with codes `VALIDATION_ERROR` 400, `NOT_FOUND` 404, `CONFLICT` 409, `BUSINESS_RULE` 422, `INTERNAL` 500.

## Review Focus

- **Approve twice / approve in parallel** — a double click or two tabs must yield one `sent` and exactly one outbox row; the loser gets 409.
- **Stock can never go negative** — over-reserving, raising volume past available, or bulk-approving stale drafts must fail atomically with 422 and leave the offer unchanged.
- **Edit flips the gate both ways** — lowering the price below the reference must show `gate_price_low`; raising it back must restore `pending_approval`.
- **Agent run must never send** — nothing the agent (or its fallback path) does may create an outbox row or a `sent` offer.
- **RLS for anon** — `GET /rest/v1/<table>` with the publishable key must stay inaccessible; the backend's own role must still read.

---

## File Structure

```
backend/
  package.json                     deps, scripts (dev/start/test/db:*)
  tsconfig.json                    typecheck-only config (Node runs TS directly)
  .env.example                     every variable name, no secrets
  src/
    config.ts                      read + validate env with Zod, export typed config
    db.ts                          pg Pool, query helpers, transaction helper
    server.ts                      Fastify instance, CORS, error mapping, route registration
    start.ts                       process entry: stale-run cleanup, listen
    errors.ts                      AppError classes carrying code/status/details
    routes/
      health.ts                    GET /health
      market.ts                    GET /market-prices, GET /commodities
      offers.ts                    GET /offers, GET /offers/:id, POST approve/reject/bulk, PATCH
      agentRuns.ts                 POST /agent/runs, GET /agent/runs/:runId
      directory.ts                 GET /farmers, GET /buyers
      logs.ts                      GET /logs
    services/
      offerQueries.ts              read + serialize offers (shared by routes and agent tools)
      offerMutations.ts            call the RPC functions, map Postgres errors to AppError
      stock.ts                     available/reserved kg calculations and FIFO preview
      market.ts                    ticker rows: latest price, delta, sparkline
      agentRunStore.ts             run lifecycle rows + trace rows
      audit.ts                     insert audit rows (for non-RPC paths)
    agent/
      instructions.ts              Indonesian system instruction
      tools.ts                     seven ADK FunctionTools backed by services
      runner.ts                    executeAgentRun: LlmAgent + InMemoryRunner, timeout, failure path
    lib/
      serializeOffer.ts            DB row -> offer JSON (only translation point)
      money.ts                     farmerNet, gate computation, price delta
      validation.ts                Zod schemas for every request body/query
  supabase/
    migrations/
      0001_schema.sql              enums, tables, constraints, indexes, RLS, grants
      0002_functions.sql           five RPC functions
    seed.sql                       commodities, prices, farmers, lots, buyers, offers, traces, logs, outbox, reservations
  test/
    helpers.ts                     test pool against tanilink_test, migrate+seed helper, fixture reset
    unit/money.test.ts
    unit/validation.test.ts
    unit/serializeOffer.test.ts
    db/rpcOffers.test.ts
    db/rls.test.ts
    api/readRoutes.test.ts
    api/mutationRoutes.test.ts
    agent/tools.test.ts
```

Frontend changes (existing files only, plus two new):
```
src/lib/api.js                     fetch wrapper, unified error parsing, typed helpers
src/lib/format.js                  formatRp, getPriceDiff (moved from mockData)
src/App.jsx                        API as data source, polling, mutation refetch
src/components/LiveTicker.jsx      no change (already prop-driven)
src/components/DataViews.jsx       accept farmers/buyers props
src/components/RouteMapView.jsx    import formatRp from lib/format
src/components/OverviewTable.jsx   import formatRp/getPriceDiff from lib/format
src/components/ApprovalQueue.jsx   import formatRp/getPriceDiff from lib/format
src/components/AgentGraphStudio.jsx drop TL-204 hardcode, real run polling
src/data/mockData.js               keep only COMMODITIES fallback? No: delete; replaced by API
vite.config.js                     add /api proxy
```

**Seed facts that every task can rely on** (from `docs/backend-plan.md` §7 and the mock):
- Commodities: `cabai_rawit` (Cabai Rawit, Bogor), `bawang_merah` (Bawang Merah, Brebes / Bogor), `tomat` (Tomat, Puncak / Bogor), `beras` (Beras, Cianjur / Bogor).
- Latest prices: 48000, 34000, 12000, 14500 with 8 historical points each.
- Farmers F-01..F-07 and lots totalling cabai 320 kg, bawang 240 kg, tomat 410 kg, beras 1250 kg.
- Offers TL-202..TL-206 exactly as in `src/data/mockData.js` (`INITIAL_OFFERS`), with reservations: TL-204 150 kg + TL-205 150 kg reserved (cabai available 20 kg), TL-206 200 kg reserved (tomat available 210 kg), TL-203 120 kg consumed (bawang available 120 kg), TL-202 500 kg consumed (beras available 750 kg).
- Outbox rows only for TL-202 and TL-203.

---

### Task 1: Backend scaffold and health endpoint

**Files:**
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/.env.example`, `backend/src/config.ts`, `backend/src/db.ts`, `backend/src/errors.ts`, `backend/src/server.ts`, `backend/src/start.ts`
- Test: `backend/test/api/health.test.ts`

**Interfaces:**
- Produces:
  - `config: { port: number; corsOrigin: string; databaseUrl: string; geminiApiKey?: string; geminiModel: string }` from `src/config.ts`
  - `pool: Pool`, `query<T>(sql: string, params?: unknown[]): Promise<T[]>` from `src/db.ts`
  - `class AppError extends Error { constructor(code: ErrorCode, message: string, details?: unknown, status?: number) }` from `src/errors.ts`
  - `buildServer(): FastifyInstance` from `src/server.ts`
  - `GET /api/health` → `{ ok: true, database: 'up' }`; database failure → 503 `{ error: { code: 'INTERNAL', ... } }`

- [ ] **Step 1: Create the package manifest and config files**

`backend/package.json`: `"type": "module"`, deps `fastify@^5.12.10`, `@fastify/cors@^11.4.3`, `zod@^4.6.7`, `pg@^8.23.1`, `@google/adk@2.7.0`; devDeps `@types/node`, `@types/pg`, `typescript`. Scripts: `"dev": "node --watch --env-file-if-exists=../.env --env-file-if-exists=.env src/start.ts"`, `"start": "node --env-file-if-exists=../.env --env-file-if-exists=.env src/start.ts"`, `"test": "node --test --env-file-if-exists=../.env test/**/*.test.ts"`, `"typecheck": "tsc --noEmit"`, `"db:migrate": "bash scripts/migrate.sh"`.

`backend/tsconfig.json`: `target ES2023`, `module NodeNext`, `moduleResolution NodeNext`, `strict true`, `noEmit true`, `allowImportingTsExtensions true`, `types ["node"]`.

`backend/.env.example`:
```
PORT=3001
CORS_ORIGIN=http://localhost:5173
SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require
TEST_SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/tanilink_test?sslmode=require
GEMINI_API_KEY=
GEMINI_MODEL=gemini-flash-latest
```

Add `backend/.env` locally with the real values (it is git-ignored by the root `.gitignore` rule `.env.*` and `.env`). Compose `SUPABASE_DB_URL` from `SUPABASE_DB_PASSWORD` in the root `.env`; do not copy the password into any tracked file.

- [ ] **Step 2: Write the failing health test**

`backend/test/api/health.test.ts`:
```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildServer } from '../../src/server.ts'

test('GET /api/health reports database up', async () => {
  const server = buildServer()
  const response = await server.inject({ method: 'GET', url: '/api/health' })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true, database: 'up' })
  await server.close()
})

test('GET /api/unknown returns the unified error shape', async () => {
  const server = buildServer()
  const response = await server.inject({ method: 'GET', url: '/api/unknown' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
  await server.close()
})
```

- [ ] **Step 3: Run it and confirm it fails**

Run: `cd backend && node --test test/api/health.test.ts`
Expected: FAIL — `Cannot find module '../../src/server.ts'`.

- [ ] **Step 4: Implement config, db, errors, server, start**

`src/config.ts`: Zod object over `process.env` (`PORT` coerced int default 3001, `CORS_ORIGIN` default, `SUPABASE_DB_URL` required, `GEMINI_API_KEY` optional, `GEMINI_MODEL` default `gemini-flash-latest`); parse once at import and throw with the failing keys listed.

`src/db.ts`: `new Pool({ connectionString: config.databaseUrl, ssl: { rejectUnauthorized: false }, max: 10 })`; `query` wraps `pool.query`; `withTransaction<T>(fn)` takes a client, BEGIN/COMMIT/ROLLBACK.

`src/errors.ts`: `ErrorCode` union of the five codes; `AppError` with `code`, `httpStatus`, `details`; `isPgError(error)` type guard for `{ code: string }`.

`src/server.ts`: Fastify with `logger: { level: 'warn' }`, `@fastify/cors` (`origin: config.corsOrigin`), all routes under prefix `/api`, `setErrorHandler` mapping `AppError` → its shape and unknown errors → 500 `INTERNAL` (log the original at error level), `setNotFoundHandler` → 404 `NOT_FOUND`, and an `/api/health` route registered by `routes/health.ts` that runs `select 1`.

`src/start.ts`: call `buildServer()`, `await server.listen({ port: config.port, host: '0.0.0.0' })`.

- [ ] **Step 5: Run the tests**

Run: `cd backend && node --test --env-file-if-exists=../.env test/api/health.test.ts`
Expected: 2 passing.

- [ ] **Step 6: Typecheck and commit**

Run: `cd backend && npx tsc --noEmit`
Expected: no output.

```bash
git add backend/package.json backend/tsconfig.json backend/.env.example backend/src backend/test/api/health.test.ts
git commit -m "feat(backend): scaffold Fastify service with health endpoint"
```

---

### Task 2: Schema migration, RLS, and test database

**Files:**
- Create: `backend/supabase/migrations/0001_schema.sql`, `backend/scripts/migrate.sh`
- Test: `backend/test/db/rls.test.ts`, `backend/test/helpers.ts`

**Interfaces:**
- Consumes: `config`, `pool` from Task 1.
- Produces: all eleven tables from plan §3 in `public`; `offer_id_seq` starting at 207; `test/helpers.ts` exporting `resetTestDatabase(): Promise<void>` and `testPool: Pool` bound to `TEST_SUPABASE_DB_URL`, which run `0001`+`0002`+`seed` into `tanilink_test` when asked.

- [ ] **Step 1: Write the failing RLS test**

`backend/test/db/rls.test.ts`:
```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { testPool } from '../helpers.ts'

test('anon cannot read offers through the Data API role', async () => {
  const client = await testPool.connect()
  try {
    await client.query('begin')
    await client.query("set local role anon")
    await assert.rejects(
      client.query('select count(*) from public.offers'),
      /permission denied/i,
    )
  } finally {
    await client.query('rollback')
    client.release()
  }
})

test('service connection can read offers', async () => {
  const rows = await testPool.query('select count(*)::int as total from public.offers')
  assert.ok(rows.rows[0].total >= 5)
})
```
`backend/test/helpers.ts` initially exports a `testPool` built from `TEST_SUPABASE_DB_URL`; `resetTestDatabase` arrives in Step 4.

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd backend && node --test --env-file-if-exists=../.env test/db/rls.test.ts`
Expected: FAIL — relation `public.offers` does not exist.

- [ ] **Step 3: Write `0001_schema.sql`**

Include, in this order: `create extension if not exists pgcrypto;` the six enums with the exact values from plan §3; the eleven tables with every column, type, `check`, default and foreign key from plan §3; partial unique index `stock_reservations_reserved_unique on (offer_id, harvest_lot_id) where status = 'reserved'`; the listed indexes; `create sequence offer_id_seq start 207;`; `alter table offers alter column id set default 'TL-' || nextval('offer_id_seq');`; `enable row level security` on every table; `revoke all on all tables in schema public from anon, authenticated;`. Add a comment on each table naming the plan section that defines it.

- [ ] **Step 4: Write `helpers.ts` reset and `scripts/migrate.sh`**

`backend/scripts/migrate.sh`: `psql "$1" -v ON_ERROR_STOP=1 -f supabase/migrations/0001_schema.sql -f supabase/migrations/0002_functions.sql -f supabase/seed.sql`, where `$1` is the connection URL (defaults to `$SUPABASE_DB_URL`, and `--test` selects `$TEST_SUPABASE_DB_URL`).

`backend/test/helpers.ts`: `resetTestDatabase()` drops schema `public` cascade, recreates it, then executes the three SQL files in order through `testPool` (read files with `node:fs`); export `seedIds` constants (`pendingOfferId = 'TL-204'`, `gateOfferId = 'TL-206'`).

- [ ] **Step 5: Apply to the real database and run the tests**

Run: `cd backend && bash scripts/migrate.sh --test` (after `0002` and `seed.sql` exist in Task 3 this command is complete; for now run only `0001` against `TEST_SUPABASE_DB_URL` with `psql -f supabase/migrations/0001_schema.sql`), then `node --test --env-file-if-exists=../.env test/db/rls.test.ts`.
Expected: the RLS test passes after seed; for this task the two tests pass once at least five offers exist — if seed is not ready, keep only the first test green and note the second as covered in Task 3.

- [ ] **Step 6: Commit**

```bash
git add backend/supabase/migrations/0001_schema.sql backend/scripts/migrate.sh backend/test
git commit -m "feat(backend): add schema migration with RLS"
```

---

### Task 3: RPC functions and seed data

**Files:**
- Create: `backend/supabase/migrations/0002_functions.sql`, `backend/supabase/seed.sql`
- Modify: `backend/test/helpers.ts` (finalize `resetTestDatabase`)
- Test: `backend/test/db/rpcOffers.test.ts`

**Interfaces:**
- Produces five functions, exact names and parameters:
  - `create_offer_drafts(p_run_id uuid, p_offers jsonb, p_actor text) returns setof text`
  - `approve_offer(p_offer_id text, p_actor text) returns text`
  - `reject_offer(p_offer_id text, p_actor text, p_reason text) returns text`
  - `update_offer(p_offer_id text, p_offer_price integer, p_volume_kg integer, p_actor text) returns text`
  - `bulk_approve_offers(p_commodity_id text, p_actor text) returns text[]`
- Errors raised as SQLSTATE `PT409` (conflict), `PT422` (business rule), `PT404` (not found), caught by Task 4's mapper.

- [ ] **Step 1: Write the failing RPC tests**

`backend/test/db/rpcOffers.test.ts` (pattern for all cases; each test starts with `await resetTestDatabase()`):
```ts
test('approve consumes reserved stock exactly once', async () => {
  const first = await testPool.query("select approve_offer('TL-204','Pengurus') as id")
  assert.equal(first.rows[0].id, 'TL-204')
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id = 'TL-204'")
  assert.equal(outbox.rows[0].n, 1)
  await assert.rejects(
    testPool.query("select approve_offer('TL-204','Pengurus')"),
    (error: { code: string }) => error.code === 'PT409',
  )
})

test('double approve writes one outbox row under concurrency', async () => {
  const results = await Promise.allSettled([
    testPool.query("select approve_offer('TL-205','Pengurus')"),
    testPool.query("select approve_offer('TL-205','Pengurus')"),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id = 'TL-205'")
  assert.equal(outbox.rows[0].n, 1)
})

test('edit price flips the gate both ways', async () => {
  await testPool.query("select update_offer('TL-204', 47000, 150, 'Pengurus')")
  let row = await testPool.query("select status, gate_level from offers where id = 'TL-204'")
  assert.deepEqual(row.rows[0], { status: 'gate_price_low', gate_level: 'elevated' })
  await testPool.query("select update_offer('TL-204', 48000, 150, 'Pengurus')")
  row = await testPool.query("select status, gate_level from offers where id = 'TL-204'")
  assert.deepEqual(row.rows[0], { status: 'pending_approval', gate_level: 'standard' })
})

test('raising volume past available stock rolls back', async () => {
  await assert.rejects(
    testPool.query("select update_offer('TL-204', 49000, 400, 'Pengurus')"),
    (error: { code: string }) => error.code === 'PT422',
  )
  const row = await testPool.query("select volume_kg from offers where id = 'TL-204'")
  assert.equal(row.rows[0].volume_kg, 150)
})

test('reject releases reserved stock and blocks later edit', async () => {
  await testPool.query("select reject_offer('TL-204','Pengurus','uji')")
  const available = await testPool.query(
    "select coalesce(sum(volume_kg),0)::int as reserved from stock_reservations where status='reserved' and harvest_lot_id like 'L-CR-%'",
  )
  assert.equal(available.rows[0].reserved, 150)
  await assert.rejects(
    testPool.query("select update_offer('TL-204', 49000, 150, 'Pengurus')"),
    (error: { code: string }) => error.code === 'PT409',
  )
})

test('create_offer_drafts is atomic when one draft exceeds stock', async () => {
  await assert.rejects(
    testPool.query(`select create_offer_drafts(null, '[
      {"commodityId":"cabai_rawit","buyerId":"B-01","volumeKg":40,"offerPrice":49000}
    ]'::jsonb, 'Agen')`),
    (error: { code: string }) => error.code === 'PT422',
  )
  const count = await testPool.query("select count(*)::int as n from offers where run_id is null and id like 'TL-%' and id::text > 'TL-206'")
  assert.equal(count.rows[0].n, 0)
})

test('bulk approve is atomic per commodity', async () => {
  const result = await testPool.query("select bulk_approve_offers('cabai_rawit','Pengurus') as ids")
  assert.equal(result.rows[0].ids.length, 2)
  const outbox = await testPool.query(
    "select count(*)::int as n from outbox_messages where offer_id in ('TL-204','TL-205')",
  )
  assert.equal(outbox.rows[0].n, 2)
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && node --test --env-file-if-exists=../.env test/db/rpcOffers.test.ts`
Expected: FAIL — function `approve_offer` does not exist.

- [ ] **Step 3: Write `0002_functions.sql`**

Each function: `security definer set search_path = ''`, fully schema-qualified references (`public.offers`), and `revoke all on function ... from public;`. Bodies:

- `approve_offer`: `select * from public.offers where id = p_offer_id for update`; raise `PT404` when absent; raise `PT409` when `status in ('sent','rejected')`; `update public.stock_reservations set status = 'consumed' where offer_id = p_offer_id and status = 'reserved'`; `update public.offers set status = 'sent', sent_at = now(), approved_at = now(), approved_by = p_actor`; insert one `public.outbox_messages` row using `message_draft`, buyer `channel` and `name`, `status 'sent'`, `simulated true`; insert `public.audit_logs` with `type 'approved'`, `actor_type 'human'`, metadata `{ gate: gate_level, volumeKg, offerPrice }`; return the id.
- `reject_offer`: same lock/status guards; `status = 'released'` for reserved rows; set `rejected_at`, `rejected_by`, `reject_reason` (`coalesce(nullif(trim(p_reason),''), 'Ditolak oleh pengurus koperasi')`), `status 'rejected'`; audit `type 'rejected'`.
- `update_offer`: lock; `PT409` when final; validate `p_offer_price >= 1000` and `p_volume_kg >= 10` (`PT422`); when volume changes, release current reserved rows and re-allocate FIFO over `harvest_lots` for the offer's commodity ordered by `harvest_date, id`, skipping lots whose available kg is insufficient, raising `PT422` and letting the transaction roll back if total available is short; recompute `market_ref_price` from the latest `market_prices` row for the commodity's seed region; set `status`/`gate_level` by the global rule; audit `type 'edit'` with before/after.
- `bulk_approve_offers`: select pending/gate offers for the commodity `for update`; loop calling the same logic as `approve_offer` (inline or a shared internal function); return the array of ids; empty input returns `{}`.
- `create_offer_drafts`: for each element validate required fields (`PT422` with a message naming the field), re-read `market_prices` for reference price and `buyers` for `logistics_cost_idr` and `max_order_kg` (`PT422` when `volumeKg > max_order_kg`), compute `status`/`gate_level`, insert the offer with `run_id`, allocate lots FIFO and insert `reserved` rows, insert an `audit_logs` row `type 'plan'`; insert an extra `offer_trace_steps` row `tool 'policy_guardrail'`, `status 'warning'` when the price is below reference; return the ids.

- [ ] **Step 4: Write `seed.sql`**

Insert the four commodities; eight `market_prices` rows per commodity ending at the latest price with `recorded_at` spaced one day apart; seven farmers with the villages from the mock; harvest lots with ids `L-CR-01`..`L-CR-04` (90/85/75/70 kg cabai), `L-BM-01` (240), `L-TM-01` (410), `L-BR-01` (1250) and the harvest dates from the mock; five buyers with `coords_x`/`coords_y`, `logistics_cost_idr` per mock offers (B-01 450000, B-02 400000, B-03 180000, B-04 220000, B-05 650000), `avg_price_vs_market_pct` (+2.1, 0.0, -4.2, +1.5, 0.0), `buyer_commodities` from the mock; offers TL-202..TL-206 with the exact field values of `INITIAL_OFFERS` (map the Indonesian date strings to real `YYYY-MM-DD`: 28 Dec 2026, 23 Dec 2026, 27 Dec 2026, 25 Dec 2026); reservations matching the stock table above; `offer_trace_steps` per offer from the mock `trace` arrays (`seq` 1..5, same tool strings, results, durations, warning statuses); `outbox_messages` for TL-202 and TL-203; five `audit_logs` rows matching `INITIAL_LOGS` with `actor_type` `agent`/`human`.

- [ ] **Step 5: Apply and run every test so far**

Run: `cd backend && bash scripts/migrate.sh --test && node --test --env-file-if-exists=../.env test/`
Expected: all tests from Tasks 1–3 pass, including RLS and all seven RPC cases.

- [ ] **Step 6: Apply to production schema and verify stock numbers**

Run: `cd backend && bash scripts/migrate.sh` then
`psql "$SUPABASE_DB_URL" -Atc "select commodity_id, sum(volume_kg) from harvest_lots group by 1;"` and verify `cabai_rawit` available is 20 kg, tomat 210, bawang 120, beras 750 via the plans `available_kg` query.
Expected: numbers match the spec exactly.

- [ ] **Step 7: Commit**

```bash
git add backend/supabase backend/scripts backend/test
git commit -m "feat(backend): add RPC functions and seed data"
```

---

### Task 4: Money helpers, serialization, and Zod validation

**Files:**
- Create: `backend/src/lib/money.ts`, `backend/src/lib/serializeOffer.ts`, `backend/src/lib/validation.ts`
- Test: `backend/test/unit/money.test.ts`, `backend/test/unit/serializeOffer.test.ts`, `backend/test/unit/validation.test.ts`

**Interfaces:**
- Produces:
  - `computeGate(offerPrice: number, marketRefPrice: number): { status: OfferStatus; gateLevel: GateLevel }`
  - `computeFarmerNet(offerPrice: number, volumeKg: number, logisticsCost: number): number`
  - `computeDelta(sparkline: number[]): number`
  - `serializeOffer(row: OfferRow): OfferResponse` where `OfferRow` carries snake_case columns plus joined `commodity_name`, `buyer_name`, `buyer_city`, `buyer_channel`, `coords_x`, `coords_y`, and a `trace` array
  - Zod schemas: `rejectOfferBody`, `updateOfferBody` (strict, only `offerPrice`/`volumeKg`), `bulkApproveBody`, `agentRunBody` (prompt 1..500), `logsQuery` (limit 1..500 default 100, optional `offerId`)

- [ ] **Step 1: Write the failing unit tests**

`money.test.ts`: `computeGate(47000, 48000)` → `{status:'gate_price_low', gateLevel:'elevated'}`; `computeGate(48000, 48000)` → pending/standard; `computeGate(49000, 48000)` → pending/standard; `computeFarmerNet(49000, 150, 450000)` → 6900000; `computeDelta([100, 102])` → 2; `computeDelta([100])` → 0; `computeDelta([])` → 0.

`serializeOffer.test.ts`: a fixture row for TL-204 yields `commodityId 'cabai_rawit'`, `commodity 'Cabai Rawit'`, `buyer 'Resto Sambal Nusantara (Simulasi)'`, `coords {x:265,y:125}`, `farmerNet 6900000`, `reasons` array of three strings, `trace[0].durationMs` numeric, `createdAt` an ISO string, and **no** snake_case keys (`assert.equal(Object.keys(result).some((key) => key.includes('_')), false)`).

`validation.test.ts`: `updateOfferBody.parse({ offerPrice: 1000, volumeKg: 10 })` succeeds; `{ offerPrice: 999 }` fails; `{ offerPrice: 1000, status: 'sent' }` fails (strict); `agentRunBody.parse({ prompt: '' })` fails; `agentRunBody.parse({ prompt: 'x'.repeat(501) })` fails; `logsQuery.parse({})` → `{ limit: 100 }`.

- [ ] **Step 2: Run and confirm each fails**

Run: `cd backend && node --test --env-file-if-exists=../.env test/unit/`
Expected: FAIL — modules missing.

- [ ] **Step 3: Implement the three modules**

`money.ts` and `validation.ts` bodies follow directly from the tests. `serializeOffer.ts` is one pure mapping function taking the row and a trace array; dates via `new Date(value).toISOString()` and `deliveryDate` passed through as `YYYY-MM-DD` (pg returns `date` as a string with the right `pg` type parser — set `pg.types.setTypeParser(1082, (value) => value)` in `db.ts`).

- [ ] **Step 4: Run the tests**

Run: `cd backend && node --test --env-file-if-exists=../.env test/unit/`
Expected: all passing.

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib backend/test/unit
git commit -m "feat(backend): add gate, serialization, and validation helpers"
```

---

### Task 5: Read endpoints — market, commodities, offers, farmers, buyers, logs

**Files:**
- Create: `backend/src/services/market.ts`, `backend/src/services/offerQueries.ts`, `backend/src/services/stock.ts`, `backend/src/routes/market.ts`, `backend/src/routes/offers.ts` (read routes only), `backend/src/routes/directory.ts`, `backend/src/routes/logs.ts`
- Modify: `backend/src/server.ts` (register routes), `backend/src/lib/validation.ts` (share `logsQuery`)
- Test: `backend/test/api/readRoutes.test.ts`

**Interfaces:**
- Consumes: `query` (Task 1), `serializeOffer`/`computeDelta` (Task 4).
- Produces:
  - `GET /api/market-prices` → `Array<{ id, name, price, delta, unit, region, sparkline: number[], stockKg }>`
  - `GET /api/commodities` → `Array<{ id, name, unit }>`
  - `GET /api/offers` → `OfferResponse[]` newest first, each with its `trace`
  - `GET /api/offers/:id` → `OfferResponse & { lots: Array<{ lotId, quality, totalKg, reservedKg, availableKg, harvestDate }>, outbox: { channel, recipientName, sentAt } | null }`; unknown id → 404 `NOT_FOUND`
  - `GET /api/farmers` → `Array<{ id, name, village, commodity, commodityId, volumeKg, harvestDate, quality, totalVolumeKg, reservedKg, lots: [...] }>` where `volumeKg` is available kg
  - `GET /api/buyers` → `Array<{ id, name, city, type, commodities: string[], maxOrderKg, channel, coords, reliability, avgPriceVsMarket, logisticsCost }>`
  - `GET /api/logs?limit=&offerId=` → `Array<{ id: 'L-<n>', createdAt, time, offerId, actor, action, type }>`

- [ ] **Step 1: Write the failing API tests**

`readRoutes.test.ts` (uses `buildServer()` + `inject`, database reset once in `before`):
```ts
test('GET /api/offers returns the five seed offers with frontend field names', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers' })
  assert.equal(response.statusCode, 200)
  const offers = response.json()
  assert.equal(offers.length, 5)
  const pending = offers.find((offer) => offer.id === 'TL-204')
  assert.equal(pending.commodity, 'Cabai Rawit')
  assert.equal(pending.channel, 'WhatsApp')
  assert.deepEqual(pending.coords, { x: 265, y: 125 })
  assert.equal(pending.farmerNet, 6900000)
  assert.equal(pending.trace.length, 5)
  assert.ok(!('commodity_id' in pending))
})

test('GET /api/offers/:id returns lots and null outbox while pending', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers/TL-204' })
  const offer = response.json()
  assert.equal(offer.outbox, null)
  assert.ok(offer.lots.length >= 1)
  assert.ok(offer.lots.reduce((sum, lot) => sum + lot.availableKg, 0) >= 0)
})

test('GET /api/offers/:id with unknown id is 404 with the error shape', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/offers/TL-999' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.json().error.code, 'NOT_FOUND')
})

test('GET /api/market-prices returns four rows with sparkline and stock', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/market-prices' })
  const rows = response.json()
  assert.equal(rows.length, 4)
  const chili = rows.find((row) => row.id === 'cabai_rawit')
  assert.equal(chili.price, 48000)
  assert.equal(chili.sparkline.length, 8)
  assert.equal(chili.stockKg, 20)
  assert.equal(chili.unit, 'kg')
})

test('GET /api/farmers exposes available kg, not total', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/farmers' })
  const farmers = response.json()
  const chiliLots = farmers.filter((farmer) => farmer.commodityId === 'cabai_rawit')
  const available = chiliLots.reduce((sum, farmer) => sum + farmer.volumeKg, 0)
  assert.equal(available, 20)
  assert.ok(chiliLots.every((farmer) => farmer.totalVolumeKg >= farmer.volumeKg))
})

test('GET /api/buyers returns five buyers with formatted delta', async () => {
  const response = await server.inject({ method: 'GET', url: '/api/buyers' })
  const buyers = response.json()
  assert.equal(buyers.length, 5)
  assert.equal(buyers[0].avgPriceVsMarket, '+2.1%')
})

test('GET /api/logs respects limit and offerId', async () => {
  const filtered = await server.inject({ method: 'GET', url: '/api/logs?offerId=TL-204&limit=2' })
  const logs = filtered.json()
  assert.equal(logs.length, 2)
  assert.ok(logs.every((log) => log.offerId === 'TL-204'))
  assert.match(logs[0].id, /^L-\d+$/)
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && node --test --env-file-if-exists=../.env test/api/readRoutes.test.ts`
Expected: FAIL — 404 on the routes.

- [ ] **Step 3: Implement the services and routes**

`market.ts`: one SQL statement joining `commodities` with a lateral latest-price row, a lateral sparkline aggregation (`array_agg(price_per_kg order by recorded_at)`), and a lateral available-stock sum; compute `delta` with `computeDelta`. `offerQueries.ts`: `listOffers()` with `join commodities`, `join buyers`, and a lateral trace aggregation returning JSON objects ordered by `seq`; `getOffer(id)` adds lot allocation sums and the outbox row. `stock.ts`: `availableKg(lotId)` logic in SQL, reused by farmers and market. `directory.ts`: two queries with `json_agg` for `buyer_commodities` names. `logs.ts`: `select ... order by created_at desc limit $1` with optional `$2` offer filter, map `id` to `'L-' || id` and `time` to `to_char(created_at at time zone 'Asia/Jakarta', 'HH24:MI:SS')`.

- [ ] **Step 4: Run the tests**

Run: `cd backend && node --test --env-file-if-exists=../.env test/api/readRoutes.test.ts`
Expected: all seven passing.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services backend/src/routes backend/src/server.ts backend/test/api/readRoutes.test.ts
git commit -m "feat(backend): add read endpoints for offers, market, directory, logs"
```

---

### Task 6: Mutation endpoints — approve, reject, edit, bulk approve

**Files:**
- Create: `backend/src/services/offerMutations.ts`
- Modify: `backend/src/routes/offers.ts` (add mutations), `backend/src/server.ts` (error mapping for `PT409`/`PT422`/`PT404`)
- Test: `backend/test/api/mutationRoutes.test.ts`

**Interfaces:**
- Consumes: RPCs (Task 3), `updateOfferBody`/`rejectOfferBody`/`bulkApproveBody` (Task 4), `getOffer` (Task 5).
- Produces:
  - `POST /api/offers/:id/approve` → 200 `OfferResponse`
  - `POST /api/offers/:id/reject` body `{ reason?: string }` → 200 `OfferResponse`
  - `PATCH /api/offers/:id` body `{ offerPrice?, volumeKg? }` → 200 `OfferResponse`
  - `POST /api/offers/bulk-approve` body `{ commodityId }` → `{ approvedCount, offerIds }` (0 when none pending)
  - Postgres `PT409` → 409 `CONFLICT`, `PT422` → 422 `BUSINESS_RULE`, `PT404` → 404 `NOT_FOUND`

- [ ] **Step 1: Write the failing mutation tests**

```ts
test('approve twice returns 409 on the second call and one outbox row', async () => {
  const first = await server.inject({ method: 'POST', url: '/api/offers/TL-204/approve' })
  assert.equal(first.statusCode, 200)
  assert.equal(first.json().status, 'sent')
  const second = await server.inject({ method: 'POST', url: '/api/offers/TL-204/approve' })
  assert.equal(second.statusCode, 409)
  assert.equal(second.json().error.code, 'CONFLICT')
})

test('reject stores the reason and rejects empty edits afterwards', async () => {
  const rejected = await server.inject({ method: 'POST', url: '/api/offers/TL-205/reject', payload: {} })
  assert.equal(rejected.statusCode, 200)
  assert.equal(rejected.json().status, 'rejected')
  const edit = await server.inject({ method: 'PATCH', url: '/api/offers/TL-205', payload: { offerPrice: 49000 } })
  assert.equal(edit.statusCode, 409)
})

test('patch below reference flips gate, above restores pending', async () => {
  const low = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 47000 } })
  assert.equal(low.json().status, 'gate_price_low')
  assert.equal(low.json().gateLevel, 'elevated')
  const high = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 48000 } })
  assert.equal(high.json().status, 'pending_approval')
})

test('patch rejects unknown fields and out-of-range values', async () => {
  const unknown = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { status: 'sent' } })
  assert.equal(unknown.statusCode, 400)
  const cheap = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { offerPrice: 999 } })
  assert.equal(cheap.statusCode, 400)
})

test('patch volume above availability is 422 and leaves the offer unchanged', async () => {
  const response = await server.inject({ method: 'PATCH', url: '/api/offers/TL-204', payload: { volumeKg: 400 } })
  assert.equal(response.statusCode, 422)
  const after = await server.inject({ method: 'GET', url: '/api/offers/TL-204' })
  assert.equal(after.json().volumeKg, 150)
})

test('bulk approve returns zero when nothing is pending', async () => {
  const response = await server.inject({ method: 'POST', url: '/api/offers/bulk-approve', payload: { commodityId: 'beras' } })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { approvedCount: 0, offerIds: [] })
})
```

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && node --test --env-file-if-exists=../.env test/api/mutationRoutes.test.ts`
Expected: FAIL — routes missing.

- [ ] **Step 3: Implement**

`offerMutations.ts` exports `approveOffer(id)`, `rejectOffer(id, reason)`, `updateOffer(id, patch)`, `bulkApprove(commodityId)`, each calling the RPC in a transaction with `Pengurus` as actor, then re-reading with `getOffer`. Map Postgres errors by `error.code` in one `mapPgError` helper. Validation with the strict Zod schemas before touching the database.

- [ ] **Step 4: Run the tests**

Run: `cd backend && node --test --env-file-if-exists=../.env test/api/mutationRoutes.test.ts`
Expected: all passing, and `test/db/rpcOffers.test.ts` still passes.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/offerMutations.ts backend/src/routes/offers.ts backend/src/server.ts backend/test/api/mutationRoutes.test.ts
git commit -m "feat(backend): add approve, reject, edit, bulk-approve endpoints"
```

---

### Task 7: Agent runner, tools, and run endpoints

**Files:**
- Create: `backend/src/agent/instructions.ts`, `backend/src/agent/tools.ts`, `backend/src/agent/runner.ts`, `backend/src/services/agentRunStore.ts`, `backend/src/routes/agentRuns.ts`
- Modify: `backend/src/server.ts` (register routes), `backend/src/start.ts` (stale run cleanup)
- Test: `backend/test/agent/tools.test.ts`, `backend/test/api/agentRuns.test.ts`

**Interfaces:**
- Consumes: `listOffers`/`getOffer` (Task 5), `market`/`stock` services, `create_offer_drafts` RPC (Task 3).
- Produces:
  - `POST /api/agent/runs` body `{ prompt }` → 202 `{ runId }`; validation failure 400
  - `GET /api/agent/runs/:runId` → `{ runId, status, error, trace: Array<{ seq, tool, result, durationMs, status }>, offers: OfferResponse[] }`; unknown 404
  - `runAgent(prompt: string, runId: string): Promise<void>` from `runner.ts`
  - `markStaleRunsFailed(): Promise<number>` used by `start.ts`
  - Tool functions `readMarketPrice`, `readFarmerStock`, `findMatchingBuyers`, `calculateOffer`, `checkPriceGuardrail`, `draftOfferMessage`, `submitOfferDrafts` exported from `tools.ts` for direct testing

- [ ] **Step 1: Write the failing tool test and run test**

`tools.test.ts`:
```ts
test('readMarketPrice returns the latest reference price and delta', async () => {
  const result = await readMarketPrice({ commodityId: 'cabai_rawit' })
  assert.equal(result.price, 48000)
  assert.equal(result.unit, 'kg')
})

test('readFarmerStock reports available kg after reservations', async () => {
  const result = await readFarmerStock({ commodityId: 'cabai_rawit' })
  assert.equal(result.availableKg, 20)
  assert.equal(result.lots.length, 4)
})

test('findMatchingBuyers respects max order and suggests a split', async () => {
  const result = await findMatchingBuyers({ commodityId: 'cabai_rawit', volumeKg: 300 })
  assert.ok(result.buyers.length >= 1)
  assert.ok(result.suggestedSplit.every((part) => part.volumeKg <= part.maxOrderKg))
})

test('calculateOffer recomputes net and gate from the database, not arguments', async () => {
  const result = await calculateOffer({ commodityId: 'cabai_rawit', buyerId: 'B-01', offerPrice: 47000, volumeKg: 150 })
  assert.equal(result.logisticsCost, 450000)
  assert.equal(result.farmerNet, 6600000)
  assert.equal(result.status, 'gate_price_low')
})

test('submitOfferDrafts rejects over-stock drafts with no partial rows', async () => {
  await assert.rejects(
    submitOfferDrafts({ runId: null, offers: [{ commodityId: 'tomat', buyerId: 'B-03', offerPrice: 12000, volumeKg: 500 }] }),
    (error: { code: string }) => error.code === 'BUSINESS_RULE',
  )
  const rows = await testPool.query("select count(*)::int as n from offers where id > 'TL-206'")
  assert.equal(rows.rows[0].n, 0)
})
```
`agentRuns.test.ts`:
```ts
test('POST /api/agent/runs validates the prompt', async () => {
  const response = await server.inject({ method: 'POST', url: '/api/agent/runs', payload: { prompt: '' } })
  assert.equal(response.statusCode, 400)
})

test('a run without GEMINI_API_KEY ends failed with no offers and no outbox', async () => {
  const created = await server.inject({ method: 'POST', url: '/api/agent/runs', payload: { prompt: 'Anggota panen cabai rawit 100 kg.' } })
  assert.equal(created.statusCode, 202)
  const { runId } = created.json()
  const final = await pollRun(server, runId)
  assert.equal(final.status, 'failed')
  assert.match(final.error, /GEMINI_API_KEY/)
  assert.deepEqual(final.offers, [])
  const outbox = await testPool.query("select count(*)::int as n from outbox_messages where offer_id > 'TL-206'")
  assert.equal(outbox.rows[0].n, 0)
})
```
Define `pollRun(server, runId)` in the test file: loop up to 60 × 250 ms calling `GET /api/agent/runs/:runId` until `status` is `completed` or `failed`.

- [ ] **Step 2: Run and confirm failure**

Run: `cd backend && node --test --env-file-if-exists=../.env test/agent test/api/agentRuns.test.ts`
Expected: FAIL — modules missing.

- [ ] **Step 3: Implement `tools.ts`**

Seven exported functions with the signatures the tests use; each writes an `offer_trace_steps` row (run id when present) with duration measured by `performance.now()`. `submitOfferDrafts` calls the RPC and maps `PT422` to `AppError('BUSINESS_RULE', ...)`. Wrap them with `new FunctionTool({ name, description, parameters: zodSchema, execute })` in a `buildAgentTools(runId)` factory so the trace rows carry the run id.

- [ ] **Step 4: Implement `runner.ts` and the run endpoints**

`runner.ts`: if `config.geminiApiKey` is absent, mark the run `failed` with `error = 'GEMINI_API_KEY tidak diset'` and return — no offers are created. Otherwise `new LlmAgent({ name: 'tanilink_offer_agent', model: config.geminiModel, instruction, tools: buildAgentTools(runId) })`, run through `InMemoryRunner` with a fresh session, an `AbortSignal.timeout(60_000)` guard that marks the run `failed` on timeout, and a tool-call counter that fails the run past 12 steps. On success, mark `completed` and `completed_at`; on any error, `failed` with the message. Never call approve or write outbox.

`routes/agentRuns.ts`: insert the run row, answer 202, and `void runAgent(prompt, runId)` so the HTTP response returns first. `GET` reads the run, its trace ordered by `seq`, and offers where `run_id` matches, serialized.

- [ ] **Step 5: Run the tests**

Run: `cd backend && node --test --env-file-if-exists=../.env test/agent test/api/agentRuns.test.ts`
Expected: all passing (the no-key path is the one exercised in CI).

- [ ] **Step 6: Commit**

```bash
git add backend/src/agent backend/src/services/agentRunStore.ts backend/src/routes/agentRuns.ts backend/src/start.ts backend/src/server.ts backend/test
git commit -m "feat(backend): add agent tools, ADK runner, and run endpoints"
```

---

### Task 8: Frontend API client and data-source switch

**Files:**
- Create: `src/lib/api.js`, `src/lib/format.js`
- Modify: `vite.config.js`, `src/App.jsx`, `src/components/DataViews.jsx`, `src/components/OverviewTable.jsx`, `src/components/ApprovalQueue.jsx`, `src/components/RouteMapView.jsx`, `src/components/LiveTicker.jsx`
- Delete: `src/data/mockData.js` (after imports are gone)
- Test: none (verified by the manual flow in Task 10)

**Interfaces:**
- Produces in `src/lib/api.js`: `apiGet(path)`, `apiSend(method, path, body)`, `ApiError { code, message, status }`, plus `fetchMarketPrices()`, `fetchOffers()`, `fetchOffer(id)`, `fetchFarmers()`, `fetchBuyers()`, `fetchLogs(params)`, `approveOffer(id)`, `rejectOffer(id, reason)`, `updateOffer(id, patch)`, `bulkApprove(commodityId)`, `startAgentRun(prompt)`, `fetchAgentRun(runId)`.
- `src/lib/format.js` exports `formatRp(value)` and `getPriceDiff(offer)` unchanged from the mock.

- [ ] **Step 1: Add the Vite proxy**

`vite.config.js`: add `server: { proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: true } } }`.

- [ ] **Step 2: Create `src/lib/format.js` and `src/lib/api.js`**

Move `formatRp` and `getPriceDiff` verbatim. `api.js`: `const BASE_URL = import.meta.env.VITE_API_URL || '/api'`; `request()` parses JSON, throws `ApiError` with the server's `error.code`/`error.message` on non-2xx, and turns a network failure into `ApiError('NETWORK', 'Tidak dapat menghubungi server')`. Every helper is a one-line call.

- [ ] **Step 3: Point components at the format module**

Update the five imports in `OverviewTable.jsx`, `ApprovalQueue.jsx`, `RouteMapView.jsx`, `LiveTicker.jsx`, `AgentGraphStudio.jsx` from `'../data/mockData'` to `'../lib/format'`; keep `COOPERATIVE_ORIGIN` in `RouteMapView.jsx` as a local constant with the exact values from the deleted mock:

```js
const COOPERATIVE_ORIGIN = { name: 'Gudang Koperasi (Bogor)', city: 'Bogor', coords: { x: 380, y: 365 } }
```

Verify no import remains: `grep -rn "data/mockData" src/` returns nothing.

- [ ] **Step 4: Make `DataViews.jsx` prop-driven**

`FarmersView({ farmers })` and `BuyersView({ buyers })`; replace `FARMERS`/`BUYERS` with the props and add the empty state text "Memuat data dari server…" when the array is empty.

- [ ] **Step 5: Rewire `App.jsx`**

Remove `INITIAL_OFFERS`, `INITIAL_LOGS`, `COMMODITIES` imports and the local mutation implementations. Add state `{ offers, logs, commodities, farmers, buyers, loading, loadError }`; `refreshOffers()`, `refreshLogs()`, `refreshMarket()` defined with `useCallback`; a mount effect that loads everything and starts intervals (offers+logs 5000 ms, market 45000 ms, farmers/buyers 60000 ms); every interval cleared on unmount. Handlers call the API, then refetch offers and logs, then toast success; on `ApiError` show the server message with tone `warn`. `selectedOfferId` defaults to the first pending offer once offers load. Pass `onUpdateOffer` to `ApprovalQueue` mapped to `PATCH`. Show a dismissible banner when `loadError` is set.

- [ ] **Step 6: Delete the mock module and verify the build**

Remove `src/data/mockData.js` once `grep -r "mockData" src/` returns nothing.
Run: `npm run build`
Expected: build succeeds.

- [ ] **Step 7: Commit**

```bash
git add src vite.config.js
git rm src/data/mockData.js
git commit -m "feat(frontend): read offers, logs, and market from the API"
```

---

### Task 9: Frontend agent studio and map wiring

**Files:**
- Modify: `src/components/AgentGraphStudio.jsx`, `src/components/RouteMapView.jsx`, `src/App.jsx`
- Test: none (manual flow in Task 10)

**Interfaces:**
- Consumes: `startAgentRun`, `fetchAgentRun`, `bulkApprove` (Task 8).
- Produces: `AgentGraphStudio({ offers, agentRun, onStartAgentRun, onApprove, onReject, onGoToApproval })` where `agentRun` is `{ status, trace, offers, error } | null`.

- [ ] **Step 1: Remove the TL-204 hardcode**

`pendingCabai` becomes `offers.find((offer) => offer.id === 'TL-204')` only if it still exists, otherwise the first `pending_approval`/`gate_price_low` offer, otherwise `offers[0]` — keep the fallback chain but drop the assumption that TL-204 is pending.

- [ ] **Step 2: Drive node animation from the real trace**

Replace the four `setTimeout` step timers with `useEffect` on `agentRun.trace.length`: `step` becomes `Math.min(trace.length + 1, 5)` while `status === 'running'`, `5` (paused) when completed with pending offers, `6` when the run's offers are all sent. Show `agentRun.error` in the existing `simError` slot. Keep the static node labels but replace the two hardcoded subtitles for price and stock with values from the last matching trace entry when available.

- [ ] **Step 3: Wire the run button and the map button**

`runSimulation()` calls `onStartAgentRun(prompt.trim())`; App polls `fetchAgentRun` every 800 ms until `completed`/`failed`, stores `agentRun`, then refetches offers and logs. `RouteMapView`'s approve-all button calls `bulkApprove('cabai_rawit')` through an App handler and toasts `{approvedCount}` successes; `approvedCount === 0` toasts "Tidak ada rute yang menunggu persetujuan".

- [ ] **Step 4: Verify the build**

Run: `npm run build`
Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/components/AgentGraphStudio.jsx src/components/RouteMapView.jsx src/App.jsx
git commit -m "feat(frontend): drive agent studio from real runs and wire bulk approve"
```

---

### Task 10: End-to-end verification and run documentation

**Files:**
- Create: `backend/README.md`
- Modify: `README.md` (root: how to run both processes)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the backend README**

Commands to install deps, fill `.env` from `.env.example`, run migrations (`bash backend/scripts/migrate.sh`), start the server (`npm run dev` in `backend/`), start the frontend (`npm run dev` in root), and run tests. State the `GEMINI_API_KEY` requirement and the exact failure behaviour without it.

- [ ] **Step 2: Run the full backend suite**

Run: `cd backend && node --test --env-file-if-exists=../.env test/`
Expected: every test passes; record the count in the README.

- [ ] **Step 3: Exercise the live server with curl in the documented order**

Start the backend, then run:
```bash
curl -s localhost:3001/api/health
curl -s localhost:3001/api/offers | head -c 400
curl -s -X POST localhost:3001/api/offers/TL-204/approve -H 'content-type: application/json' -d '{}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3001/api/offers/TL-204/approve
curl -s 'localhost:3001/api/logs?limit=5'
```
Expected: health ok, offers JSON, first approve 200 with `status: "sent"`, second approve prints `409`, logs show the approval.

- [ ] **Step 4: Verify stock changed in the database**

Run: `psql "$SUPABASE_DB_URL" -Atc "select status, count(*) from stock_reservations where offer_id = 'TL-204' group by 1;"` and `select count(*) from outbox_messages where offer_id = 'TL-204';`
Expected: `consumed|1` and `1`.

- [ ] **Step 5: Run the frontend against the live API**

Run `npm run dev` in the root, open `http://localhost:5173`, and confirm in order: ticker shows four commodities from the API; the offer table lists five offers; opening TL-205 in the drawer and approving changes the row to Terkirim without a reload; the approval queue edit flips the gate badge; "Stok Anggota" shows cabai available 20 kg before the approval in Step 3 and different numbers after; the log tab shows the new approval row; the map page's "Setujui Semua Rute" reports the count from the API. Record each result in the README verification section.

- [ ] **Step 6: Reset demo data**

Run the seed only against the `public` schema so the demo starts in its documented state: `psql "$SUPABASE_DB_URL" -f backend/supabase/seed.sql` after truncating the mutable tables (or re-run the full migration script on a fresh `public` schema). Confirm the five seed offers and stock numbers are back.

- [ ] **Step 7: Commit**

```bash
git add README.md backend/README.md
git commit -m "docs: document how to run and verify TaniLink locally"
```

---

## Self-Review Notes

- **Spec coverage:** plan §4's fifteen endpoints → Tasks 1, 5, 6, 7; §5.1–5.9 → Tasks 3, 5, 6, 7, 9, 10; §6 frontend integration → Tasks 8, 9; §7 phases → Tasks 1–10 in order; §8 tests → Tasks 2, 3, 4, 5, 6, 7. Auth (§9, deferred) has no task, matching the plan.
- **Type consistency:** `computeGate` returns `{status, gateLevel}` used by both `serializeOffer` and the tool tests; `getOffer` is the single re-read used by mutations and run polling; `buildAgentTools(runId)` is the only tool factory.
- **Review Focus tests:** double approve → Task 6 Step 1 and Task 3 Step 1; stock never negative → Task 3 (over-stock draft, volume raise) and Task 6 (422); gate flip both ways → Task 3 and Task 6; agent never sends → Task 7 (no outbox after failed run); anon RLS → Task 2.
