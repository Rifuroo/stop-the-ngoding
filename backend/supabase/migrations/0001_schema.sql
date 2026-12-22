-- TaniLink schema. Column list and constraints: docs/backend-plan.md §3 "Model data".
-- Not idempotent on purpose: re-running needs a fresh public schema (see test/helpers.ts).

create extension if not exists pgcrypto;

create type offer_status as enum ('pending_approval', 'gate_price_low', 'sent', 'rejected');
create type gate_level as enum ('standard', 'elevated');
create type run_status as enum ('queued', 'running', 'completed', 'failed');
create type reservation_status as enum ('reserved', 'consumed', 'released');
create type trace_status as enum ('done', 'warning', 'error');
create type audit_type as enum ('tool', 'plan', 'gate', 'warning', 'approved', 'rejected', 'edit');

create sequence offer_id_seq start 207;

-- docs/backend-plan.md §3 "commodities"
create table commodities (
  id text primary key,
  name text not null,
  unit text not null default 'kg',
  created_at timestamptz not null default now()
);
comment on table commodities is 'docs/backend-plan.md §3 commodities';

-- docs/backend-plan.md §3 "farmers"
create table farmers (
  id text primary key,
  name text not null,
  village text not null,
  created_at timestamptz not null default now()
);
comment on table farmers is 'docs/backend-plan.md §3 farmers';

-- docs/backend-plan.md §3 "buyers"
create table buyers (
  id text primary key,
  name text not null,
  city text not null,
  type text not null,
  max_order_kg integer not null check (max_order_kg > 0),
  channel text not null check (channel in ('WhatsApp', 'Telegram', 'Email')),
  coords_x numeric not null,
  coords_y numeric not null,
  reliability integer not null check (reliability between 0 and 100),
  avg_price_vs_market_pct numeric(6, 2),
  logistics_cost_idr integer not null check (logistics_cost_idr >= 0),
  created_at timestamptz not null default now()
);
comment on table buyers is 'docs/backend-plan.md §3 buyers';

-- docs/backend-plan.md §3 "market_prices"
create table market_prices (
  id bigserial primary key,
  commodity_id text references commodities (id),
  region text not null,
  price_per_kg integer not null check (price_per_kg > 0),
  recorded_at timestamptz not null,
  source text not null default 'seed',
  created_at timestamptz not null default now()
);
comment on table market_prices is 'docs/backend-plan.md §3 market_prices';
create index market_prices_commodity_region_recorded_idx
  on market_prices (commodity_id, region, recorded_at desc);

-- docs/backend-plan.md §3 "harvest_lots"
create table harvest_lots (
  id text primary key,
  farmer_id text references farmers (id),
  commodity_id text references commodities (id),
  volume_kg integer not null check (volume_kg > 0),
  harvest_date date,
  quality text,
  created_at timestamptz not null default now()
);
comment on table harvest_lots is 'docs/backend-plan.md §3 harvest_lots';
create index harvest_lots_commodity_harvest_date_idx on harvest_lots (commodity_id, harvest_date);

-- docs/backend-plan.md §3 "buyer_commodities"
create table buyer_commodities (
  buyer_id text references buyers (id),
  commodity_id text references commodities (id),
  created_at timestamptz not null default now(),
  primary key (buyer_id, commodity_id)
);
comment on table buyer_commodities is 'docs/backend-plan.md §3 buyer_commodities';

-- docs/backend-plan.md §3 "agent_runs"
create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  prompt text not null,
  status run_status not null default 'queued',
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table agent_runs is 'docs/backend-plan.md §3 agent_runs';

-- docs/backend-plan.md §3 "offers"
create table offers (
  id text primary key default 'TL-' || nextval('offer_id_seq'),
  commodity_id text references commodities (id),
  buyer_id text references buyers (id),
  volume_kg integer not null check (volume_kg >= 10),
  market_ref_price integer not null check (market_ref_price > 0),
  offer_price integer not null check (offer_price >= 1000),
  logistics_cost integer not null check (logistics_cost >= 0),
  status offer_status not null,
  gate_level gate_level not null,
  delivery_date date,
  split_note text not null default '',
  reasons jsonb not null default '[]',
  message_draft text not null,
  run_id uuid references agent_runs (id),
  approved_at timestamptz,
  approved_by text,
  rejected_at timestamptz,
  rejected_by text,
  reject_reason text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table offers is 'docs/backend-plan.md §3 offers';
create index offers_status_idx on offers (status);
create index offers_commodity_idx on offers (commodity_id);
create index offers_buyer_idx on offers (buyer_id);
create index offers_created_at_idx on offers (created_at desc);

-- docs/backend-plan.md §3 "stock_reservations"
create table stock_reservations (
  id bigserial primary key,
  offer_id text references offers (id),
  harvest_lot_id text references harvest_lots (id),
  volume_kg integer not null check (volume_kg > 0),
  status reservation_status not null,
  created_at timestamptz not null default now()
);
comment on table stock_reservations is 'docs/backend-plan.md §3 stock_reservations';
create unique index stock_reservations_reserved_unique
  on stock_reservations (offer_id, harvest_lot_id) where status = 'reserved';
create index stock_reservations_lot_status_idx on stock_reservations (harvest_lot_id, status);

-- docs/backend-plan.md §3 "offer_trace_steps"
create table offer_trace_steps (
  id bigserial primary key,
  run_id uuid references agent_runs (id),
  offer_id text references offers (id),
  seq integer not null,
  tool text not null,
  result text not null,
  duration_ms integer,
  status trace_status not null default 'done',
  created_at timestamptz not null default now(),
  check (run_id is not null or offer_id is not null)
);
comment on table offer_trace_steps is 'docs/backend-plan.md §3 offer_trace_steps';
create index offer_trace_steps_offer_seq_idx on offer_trace_steps (offer_id, seq);
create index offer_trace_steps_run_seq_idx on offer_trace_steps (run_id, seq);

-- docs/backend-plan.md §3 "outbox_messages"
create table outbox_messages (
  id bigserial primary key,
  offer_id text not null unique references offers (id),
  channel text not null,
  recipient_name text not null,
  body text not null,
  status text not null default 'sent',
  simulated boolean not null default true,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
comment on table outbox_messages is 'docs/backend-plan.md §3 outbox_messages';

-- docs/backend-plan.md §3 "audit_logs"
create table audit_logs (
  id bigserial primary key,
  offer_id text references offers (id),
  run_id uuid references agent_runs (id),
  actor text not null,
  actor_type text not null check (actor_type in ('agent', 'human', 'system')),
  action text not null,
  type audit_type not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
comment on table audit_logs is 'docs/backend-plan.md §3 audit_logs';
create index audit_logs_created_at_idx on audit_logs (created_at desc);
create index audit_logs_offer_idx on audit_logs (offer_id);

alter table commodities enable row level security;
alter table market_prices enable row level security;
alter table farmers enable row level security;
alter table harvest_lots enable row level security;
alter table stock_reservations enable row level security;
alter table buyers enable row level security;
alter table buyer_commodities enable row level security;
alter table agent_runs enable row level security;
alter table offers enable row level security;
alter table offer_trace_steps enable row level security;
alter table outbox_messages enable row level security;
alter table audit_logs enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
