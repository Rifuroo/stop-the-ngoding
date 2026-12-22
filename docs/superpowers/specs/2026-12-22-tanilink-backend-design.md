# TaniLink Backend — Design

Date: 22 December 2026
Source of truth: `docs/backend-plan.md` (approved plan). This design only binds the plan to the real environment; it does not add features.

## Intent

Give the existing React prototype a real backend: offers live in Postgres, humans approve/reject/edit at the HITL gate, stock reservations are transactional, and the agent run is traceable. The frontend keeps its current look and interaction, but reads and writes through `/api`.

## What was decided before this document

From `docs/backend-plan.md` (do not reopen): TypeScript + Fastify + Zod; backend is the single source of truth for price reference, shipping cost, gate and stock; money is integer rupiah and volume is integer kg; all stock/status/outbox/audit mutations happen inside one Postgres function per operation; the LLM never computes the gate and never sends; outbox is simulated; auth is deferred and the actor is the literal label `Pengurus`; Realtime is deferred in favour of light polling.

## Decisions made here (environment-bound)

| Topic | Decision | Why |
| --- | --- | --- |
| Database target | Hosted Supabase Postgres 17.12, project `iyxnvihanxeitjncpwen`, region eu-central-1, reached through pooler `aws-0-eu-central-1.pooler.supabase.com:5432` | No Docker and no Supabase CLI on this machine; the hosted project is already provisioned and the schema is empty |
| DB access | Backend uses the `pg` driver with the database password (session pooler), not `supabase-js` | Only a database password was supplied; the password route also lets the agent run migrations with `psql` |
| Schema home | `public`, RLS enabled on every table, no policies for `anon`/`authenticated`, `anon`/`authenticated` grants revoked | Plan §2 point 6 |
| Migration runner | Plain SQL files `backend/supabase/migrations/0001_schema.sql`, `0002_functions.sql` applied with `psql`; `backend/supabase/seed.sql` after | `supabase db push` needs the CLI, which is absent |
| Backend port | `3001` default, `PORT` overrides | Port `3000` is occupied by an unrelated `next-server` |
| Agent model | `@google/adk` 2.7.0 with `LlmAgent` + `FunctionTool`, model `GEMINI_MODEL` (default `gemini-flash-latest`), key from `GEMINI_API_KEY` | Plan §5.4; model/key names verified from ADK docs |
| Agent when key is missing | `POST /agent/runs` still returns 202, the run is attempted and ends `failed` with a clear error; no offers, no outbox, no partial state | User choice; matches "run failed without key" |

## Alternatives considered

1. **In-memory store first, Postgres later.** Rejected: the interesting behaviour is transactional stock (FIFO reservation, double-approve 409, atomic bulk). In-memory proves none of it and doubles the code.
2. **`supabase-js` against the REST API with a secret key.** Viable but not chosen: no secret key was supplied, and REST cannot run multi-statement migrations as cleanly as `psql`.
3. **`pg` + SQL functions (chosen).** One implementation, real transactional proof, direct `psql` migration path.

## Parts of the plan carved into code

- **Schema** — the eleven tables of plan §3 with the listed constraints and indexes, plus enums and the `offer_id_seq` starting at 207.
- **Functions** — `create_offer_drafts`, `approve_offer`, `reject_offer`, `update_offer`, `bulk_approve_offers` (plan §7 Fase 1). Each is `SECURITY DEFINER` with an empty `search_path`, and `EXECUTE` is revoked from `PUBLIC`/`anon`/`authenticated` so only the backend's connection role may call them.
- **Routes** — the fifteen endpoints of plan §4, grouped in `backend/src/routes/`.
- **Serialization** — one module converts a joined database row to the exact camelCase offer shape the components already consume (`commodityId`, `commodity`, `buyerId`, `buyer`, `city`, `channel`, `volumeKg`, `marketRefPrice`, `offerPrice`, `logisticsCost`, `status`, `gateLevel`, `createdAt`, `deliveryDate`, `splitNote`, `reasons`, `messageDraft`, `trace`, `coords`, plus `farmerNet`).

## Naming rules (user requirement: rapi dan bisa ditracking)

- Domain terms stay identical across SQL, TypeScript, JSON and React: `offerPrice`, `marketRefPrice`, `volumeKg`, `logisticsCost`, `gateLevel`, `reservedKg`, `availableKg`, `harvestLotId`.
- SQL columns are `snake_case` of those same words; the serializer is the only place that translates.
- Every module name states its job: `routes/offers.ts`, `services/offerApproval.ts`, `lib/serializeOffer.ts`. No abbreviations such as `svc`, `mgr`, `h`.
- No generic names (`data`, `item`, `res`, `tmp`) outside loop bodies of three lines.

## Agent flow when the key exists

1. Insert `agent_runs` (`queued`), answer 202.
2. Background: `running`, `started_at`.
3. `LlmAgent` runs with tools `get_market_price`, `check_farmer_stock`, `query_buyers`, `calculate_offer`, `policy_guardrail`, `draft_offer_message`, `submit_offer_drafts`. Every tool call writes an `offer_trace_steps` row with duration and status.
4. `submit_offer_drafts` calls `create_offer_drafts`, which re-reads reference price, shipping rate and gate, allocates lots FIFO and reserves in one transaction; the whole submit rolls back if stock is short.
5. `completed` or `failed`; stale `queued`/`running` runs are marked `failed` at server start.

## Tests (plan §8, adapted)

- Unit: gate computation, farmer net, ticker delta/sparkline, Zod schemas.
- Integration against the hosted database (a `tanilink_test` schema or a transaction rollback harness — decided in the plan phase): FIFO reservation, over-stock rejection with no partial offers, volume edit realignment, gate flip on price edit, approve → consumed + one outbox + audit, double approve 409, parallel approve one winner, reject releases, final offers not editable, bulk atomic, `anon` cannot read tables.
- API through `fastify.inject`: response contracts, 400/404/409/422.
- Agent: tools tested directly against seed data; live Gemini smoke test only when `GEMINI_API_KEY` is present.

## Left to the builder

Exact SQL bodies, Fastify plugin layout, how the poll loop is cancelled, formatting helpers moved to `src/lib/format.js`, and the Vite proxy entry.
