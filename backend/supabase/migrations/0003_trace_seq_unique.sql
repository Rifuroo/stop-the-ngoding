-- ADK runs same-turn tool calls in parallel, so a read-then-insert seq can collide.
-- The unique index makes the collision loud; tools.ts retries once with a recomputed seq.
create unique index if not exists offer_trace_steps_run_seq_unique
  on offer_trace_steps (run_id, seq)
  where run_id is not null;
