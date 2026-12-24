-- Makes the PIHPS national price upsert safe: one row per commodity, region, timestamp and source.
-- Partial so it never collides with remaining `seed` duplicates, which the import migrates away.
create unique index if not exists market_prices_pihps_unique
  on public.market_prices (commodity_id, region, recorded_at, source)
  where source = 'pihps';
