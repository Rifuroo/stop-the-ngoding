-- RPC transactions from docs/backend-plan.md §3 "State machine offer" and §7 Fase 1.
-- Errors use custom SQLSTATEs (PT404/PT409/PT422) so the API layer can map them to HTTP codes.

-- Latest market price for a commodity, regardless of region. Offers and drafts carry no region yet,
-- so the seed keeps one region per commodity; add a region argument when they do.
create or replace function public.current_ref_price(p_commodity_id text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select m.price_per_kg
    from public.market_prices m
   where m.commodity_id = p_commodity_id
   order by m.recorded_at desc, m.id desc
   limit 1;
$$;

-- FIFO allocation (harvest_date, id). Caller must have released the offer's reserved rows first.
-- Locks the commodity row so concurrent drafts cannot overbook the same stock.
create or replace function public.allocate_offer_lots(
  p_offer_id text,
  p_commodity_id text,
  p_volume_kg integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_remaining_kg integer := p_volume_kg;
  v_take_kg integer;
  v_lot record;
begin
  perform 1 from public.commodities c where c.id = p_commodity_id for update;

  for v_lot in
    select h.id,
           h.volume_kg - coalesce((
             select sum(r.volume_kg)
               from public.stock_reservations r
              where r.harvest_lot_id = h.id
                and r.status in ('reserved', 'consumed')
           ), 0) as available_kg
      from public.harvest_lots h
     where h.commodity_id = p_commodity_id
     order by h.harvest_date asc nulls last, h.id asc
  loop
    exit when v_remaining_kg <= 0;
    continue when v_lot.available_kg <= 0;

    v_take_kg := least(v_lot.available_kg, v_remaining_kg);
    insert into public.stock_reservations (offer_id, harvest_lot_id, volume_kg, status)
    values (p_offer_id, v_lot.id, v_take_kg, 'reserved');
    v_remaining_kg := v_remaining_kg - v_take_kg;
  end loop;

  if v_remaining_kg > 0 then
    raise exception 'Stok tersedia tidak cukup, kurang % kg', v_remaining_kg
      using errcode = 'PT422';
  end if;
end;
$$;

create or replace function public.approve_offer(p_offer_id text, p_actor text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers%rowtype;
  v_buyer public.buyers%rowtype;
begin
  select * into v_offer from public.offers o where o.id = p_offer_id for update;
  if not found then
    raise exception 'Penawaran % tidak ditemukan', p_offer_id using errcode = 'PT404';
  end if;

  -- Final states are immutable; the row lock makes a concurrent second approve fail here.
  if v_offer.status in ('sent', 'rejected') then
    raise exception 'Penawaran % sudah diproses', p_offer_id using errcode = 'PT409';
  end if;

  select * into v_buyer from public.buyers b where b.id = v_offer.buyer_id;

  update public.stock_reservations r
     set status = 'consumed'
   where r.offer_id = p_offer_id and r.status = 'reserved';

  update public.offers o
     set status = 'sent', sent_at = now(), approved_at = now(), approved_by = p_actor
   where o.id = p_offer_id;

  insert into public.outbox_messages (offer_id, channel, recipient_name, body, status, simulated, sent_at)
  values (p_offer_id, v_buyer.channel, v_buyer.name, v_offer.message_draft, 'sent', true, now());

  insert into public.audit_logs (offer_id, actor, actor_type, action, type, metadata)
  values (
    p_offer_id,
    p_actor,
    'human',
    'Menyetujui #' || p_offer_id || ' dan mengirim draf via ' || v_buyer.channel,
    'approved',
    jsonb_build_object('gate', v_offer.gate_level, 'volumeKg', v_offer.volume_kg, 'offerPrice', v_offer.offer_price)
  );

  return p_offer_id;
end;
$$;

create or replace function public.reject_offer(p_offer_id text, p_actor text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers%rowtype;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'Ditolak oleh pengurus koperasi');
begin
  select * into v_offer from public.offers o where o.id = p_offer_id for update;
  if not found then
    raise exception 'Penawaran % tidak ditemukan', p_offer_id using errcode = 'PT404';
  end if;

  if v_offer.status in ('sent', 'rejected') then
    raise exception 'Penawaran % sudah diproses', p_offer_id using errcode = 'PT409';
  end if;

  update public.stock_reservations r
     set status = 'released'
   where r.offer_id = p_offer_id and r.status = 'reserved';

  update public.offers o
     set status = 'rejected', rejected_at = now(), rejected_by = p_actor, reject_reason = v_reason
   where o.id = p_offer_id;

  insert into public.audit_logs (offer_id, actor, actor_type, action, type, metadata)
  values (
    p_offer_id,
    p_actor,
    'human',
    'Menolak #' || p_offer_id || ': ' || v_reason,
    'rejected',
    jsonb_build_object('reason', v_reason, 'volumeKg', v_offer.volume_kg, 'offerPrice', v_offer.offer_price)
  );

  return p_offer_id;
end;
$$;

create or replace function public.update_offer(
  p_offer_id text,
  p_offer_price integer,
  p_volume_kg integer,
  p_actor text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.offers%rowtype;
  v_ref_price integer;
  v_new_status public.offer_status;
  v_new_gate public.gate_level;
begin
  select * into v_offer from public.offers o where o.id = p_offer_id for update;
  if not found then
    raise exception 'Penawaran % tidak ditemukan', p_offer_id using errcode = 'PT404';
  end if;

  if v_offer.status in ('sent', 'rejected') then
    raise exception 'Penawaran % sudah diproses', p_offer_id using errcode = 'PT409';
  end if;

  if p_offer_price is null or p_offer_price < 1000 then
    raise exception 'Harga penawaran minimal Rp 1.000/kg' using errcode = 'PT422';
  end if;
  if p_volume_kg is null or p_volume_kg < 10 then
    raise exception 'Volume minimal 10 kg' using errcode = 'PT422';
  end if;
  if p_offer_price::bigint * p_volume_kg - v_offer.logistics_cost < 0 then
    raise exception 'Net petani tidak boleh negatif (harga x volume - ongkir < 0)' using errcode = 'PT422';
  end if;

  if p_volume_kg <> v_offer.volume_kg then
    update public.stock_reservations r
       set status = 'released'
     where r.offer_id = p_offer_id and r.status = 'reserved';
    -- Raises PT422 and rolls the whole call back when stock is short.
    perform public.allocate_offer_lots(p_offer_id, v_offer.commodity_id, p_volume_kg);
  end if;

  v_ref_price := coalesce(public.current_ref_price(v_offer.commodity_id), v_offer.market_ref_price);
  if p_offer_price < v_ref_price then
    v_new_status := 'gate_price_low';
    v_new_gate := 'elevated';
  else
    v_new_status := 'pending_approval';
    v_new_gate := 'standard';
  end if;

  update public.offers o
     set offer_price = p_offer_price,
         volume_kg = p_volume_kg,
         market_ref_price = v_ref_price,
         status = v_new_status,
         gate_level = v_new_gate
   where o.id = p_offer_id;

  insert into public.audit_logs (offer_id, actor, actor_type, action, type, metadata)
  values (
    p_offer_id,
    p_actor,
    'human',
    'Mengubah #' || p_offer_id || ': harga Rp ' || p_offer_price || '/kg, volume ' || p_volume_kg || ' kg',
    'edit',
    jsonb_build_object(
      'before', jsonb_build_object('offerPrice', v_offer.offer_price, 'volumeKg', v_offer.volume_kg, 'status', v_offer.status),
      'after', jsonb_build_object('offerPrice', p_offer_price, 'volumeKg', p_volume_kg, 'status', v_new_status, 'marketRefPrice', v_ref_price)
    )
  );

  return p_offer_id;
end;
$$;

create or replace function public.bulk_approve_offers(p_commodity_id text, p_actor text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids text[] := '{}';
  v_offer_id text;
begin
  for v_offer_id in
    select o.id
      from public.offers o
     where o.commodity_id = p_commodity_id
       and o.status in ('pending_approval', 'gate_price_low')
     order by o.created_at asc, o.id asc
       for update
  loop
    perform public.approve_offer(v_offer_id, p_actor);
    v_ids := v_ids || v_offer_id;
  end loop;

  return v_ids;
end;
$$;

create or replace function public.create_offer_drafts(p_run_id uuid, p_offers jsonb, p_actor text)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft jsonb;
  v_commodity_id text;
  v_buyer_id text;
  v_volume_kg integer;
  v_offer_price integer;
  v_buyer public.buyers%rowtype;
  v_ref_price integer;
  v_status public.offer_status;
  v_gate public.gate_level;
  v_offer_id text;
begin
  if jsonb_typeof(p_offers) <> 'array' then
    raise exception 'Daftar penawaran harus berupa array' using errcode = 'PT422';
  end if;

  for v_draft in select value from jsonb_array_elements(p_offers) loop
    v_commodity_id := nullif(trim(v_draft ->> 'commodityId'), '');
    v_buyer_id := nullif(trim(v_draft ->> 'buyerId'), '');

    -- Drafts come from the LLM, so cast failures must surface as PT422, not as a raw 22P02.
    if (v_draft ->> 'volumeKg') is null or (v_draft ->> 'volumeKg') !~ '^\d+$' then
      raise exception 'Field volumeKg wajib berupa bilangan bulat' using errcode = 'PT422';
    end if;
    if (v_draft ->> 'offerPrice') is null or (v_draft ->> 'offerPrice') !~ '^\d+$' then
      raise exception 'Field offerPrice wajib berupa bilangan bulat' using errcode = 'PT422';
    end if;
    if coalesce(v_draft ->> 'deliveryDate', '') <> '' and (v_draft ->> 'deliveryDate') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Field deliveryDate harus berformat YYYY-MM-DD' using errcode = 'PT422';
    end if;

    v_volume_kg := (v_draft ->> 'volumeKg')::integer;
    v_offer_price := (v_draft ->> 'offerPrice')::integer;

    if v_commodity_id is null then
      raise exception 'Field commodityId wajib diisi' using errcode = 'PT422';
    end if;
    if v_buyer_id is null then
      raise exception 'Field buyerId wajib diisi' using errcode = 'PT422';
    end if;
    if v_volume_kg is null or v_volume_kg < 10 then
      raise exception 'Field volumeKg minimal 10' using errcode = 'PT422';
    end if;
    if v_offer_price is null or v_offer_price < 1000 then
      raise exception 'Field offerPrice minimal 1000' using errcode = 'PT422';
    end if;

    if not exists (select 1 from public.commodities c where c.id = v_commodity_id) then
      raise exception 'Komoditas % tidak dikenal', v_commodity_id using errcode = 'PT422';
    end if;

    -- Reference price and logistics cost are re-read here; caller-sent values are ignored.
    select * into v_buyer from public.buyers b where b.id = v_buyer_id;
    if not found then
      raise exception 'Pembeli % tidak dikenal', v_buyer_id using errcode = 'PT422';
    end if;
    if v_volume_kg > v_buyer.max_order_kg then
      raise exception 'Volume % kg melebihi batas order pembeli % (% kg)',
        v_volume_kg, v_buyer.name, v_buyer.max_order_kg using errcode = 'PT422';
    end if;
    if v_offer_price::bigint * v_volume_kg - v_buyer.logistics_cost_idr < 0 then
      raise exception 'Net petani untuk % tidak boleh negatif (harga x volume - ongkir < 0)', v_buyer.name
        using errcode = 'PT422';
    end if;

    v_ref_price := public.current_ref_price(v_commodity_id);
    if v_ref_price is null then
      raise exception 'Harga acuan untuk % belum tersedia', v_commodity_id using errcode = 'PT422';
    end if;

    if v_offer_price < v_ref_price then
      v_status := 'gate_price_low';
      v_gate := 'elevated';
    else
      v_status := 'pending_approval';
      v_gate := 'standard';
    end if;

    insert into public.offers (
      commodity_id, buyer_id, volume_kg, market_ref_price, offer_price, logistics_cost,
      status, gate_level, delivery_date, split_note, reasons, message_draft, run_id
    )
    values (
      v_commodity_id,
      v_buyer_id,
      v_volume_kg,
      v_ref_price,
      v_offer_price,
      v_buyer.logistics_cost_idr,
      v_status,
      v_gate,
      nullif(v_draft ->> 'deliveryDate', '')::date,
      coalesce(v_draft ->> 'splitNote', ''),
      coalesce(nullif(v_draft -> 'reasons', 'null'::jsonb), '[]'::jsonb),
      coalesce(v_draft ->> 'messageDraft', ''),
      p_run_id
    )
    returning id into v_offer_id;

    perform public.allocate_offer_lots(v_offer_id, v_commodity_id, v_volume_kg);

    insert into public.audit_logs (offer_id, run_id, actor, actor_type, action, type, metadata)
    values (
      v_offer_id,
      p_run_id,
      p_actor,
      'agent',
      'Draf #' || v_offer_id || ' dibuat untuk ' || v_buyer.name || ' (' || v_volume_kg || ' kg)',
      'plan',
      jsonb_build_object('offerPrice', v_offer_price, 'marketRefPrice', v_ref_price, 'status', v_status)
    );

    -- Backend enforces the price guardrail even when the agent never called the tool.
    if v_offer_price < v_ref_price then
      insert into public.offer_trace_steps (offer_id, seq, tool, result, duration_ms, status)
      values (
        v_offer_id,
        coalesce((select max(t.seq) from public.offer_trace_steps t where t.offer_id = v_offer_id), 0) + 1,
        'policy_guardrail("below_market_threshold")',
        'Harga Rp ' || v_offer_price || '/kg di bawah acuan Rp ' || v_ref_price || '/kg: wajib konfirmasi manual',
        null,
        'warning'
      );
    end if;

    return next v_offer_id;
  end loop;
end;
$$;

revoke all on function public.current_ref_price(text) from public;
revoke all on function public.allocate_offer_lots(text, text, integer) from public;
revoke all on function public.approve_offer(text, text) from public;
revoke all on function public.reject_offer(text, text, text) from public;
revoke all on function public.update_offer(text, integer, integer, text) from public;
revoke all on function public.bulk_approve_offers(text, text) from public;
revoke all on function public.create_offer_drafts(uuid, jsonb, text) from public;

grant execute on function public.current_ref_price(text) to postgres;
grant execute on function public.allocate_offer_lots(text, text, integer) to postgres;
grant execute on function public.approve_offer(text, text) to postgres;
grant execute on function public.reject_offer(text, text, text) to postgres;
grant execute on function public.update_offer(text, integer, integer, text) to postgres;
grant execute on function public.bulk_approve_offers(text, text) to postgres;
grant execute on function public.create_offer_drafts(uuid, jsonb, text) to postgres;
