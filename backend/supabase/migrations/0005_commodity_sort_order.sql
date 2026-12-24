alter table public.commodities add column if not exists sort_order integer;
create index if not exists commodities_sort_order_idx on public.commodities (sort_order);
