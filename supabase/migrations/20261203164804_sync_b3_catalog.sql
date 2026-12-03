alter table public.instruments drop constraint instruments_kind_check;
alter table public.instruments add constraint instruments_kind_check
  check (kind in ('stock','unit','fii','fiagro','etf','bdr','fund'));
alter table public.instruments add column sector text, add column catalog_session date;

alter table public.daily_prices add column distribution_code text;

create or replace view public.market_assets with (security_invoker = true) as
select i.id, i.issuer_id, i.name, s.symbol, i.kind, i.currency, i.active, i.benchmark,
       q.session_date, q.close, q.volume, q.source,
       round((q.close / q.previous_close - 1) * 100, 4) as change_pct,
       (q.session_date = (select max(session_date) from public.daily_prices)) as is_latest_session,
       i.sector
from public.instruments i
join public.instrument_symbols s on i.id = s.instrument_id and s.valid_to is null
left join lateral (
  select * from public.daily_prices p where p.instrument_id = i.id order by session_date desc limit 1
) q on true;

create function public.sync_b3_catalog(snapshot_day date, listings jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item record;
  previous_day date;
  by_symbol uuid;
  by_isin uuid;
  target uuid;
  archived int;
begin
  perform pg_advisory_xact_lock(670129340);
  select max(session_date) into previous_day from private.sync_runs
    where source = 'B3 Catalog' and status = 'success';
  if snapshot_day is null or snapshot_day > (now() at time zone 'America/Sao_Paulo')::date
    or (previous_day is not null and snapshot_day < previous_day)
    or jsonb_typeof(listings) is distinct from 'array' then
    raise exception 'Data ou formato do cadastro inválido.';
  end if;
  if jsonb_array_length(listings) < 100 or jsonb_array_length(listings) <
    (select count(*) * 0.85 from public.instruments where exchange = 'BVMF'
      and catalog_session is not null and active) then
    raise exception 'Cadastro incompleto: a quantidade de ativos caiu abaixo do mínimo esperado.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text, name text, kind text)
    where r.symbol is null or r.symbol !~ '^[A-Z0-9]{1,16}$' or r.isin is null
      or r.isin !~ '^BR[A-Z0-9]{9}[0-9]$' or nullif(trim(r.name), '') is null or r.kind is null
  ) or exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text)
    group by symbol having count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text)
    group by isin having count(*) > 1
  ) then
    raise exception 'Cadastro com dados inválidos ou identidades duplicadas.';
  end if;

  for item in select * from jsonb_to_recordset(listings)
    as r(symbol text, isin text, name text, kind text, sector text, cvm_id text)
  loop
    select i.id into by_symbol from public.instruments i
      join public.instrument_symbols s on s.instrument_id = i.id
      where s.symbol = item.symbol and s.valid_to is null and i.exchange = 'BVMF';
    select id into by_isin from public.instruments where exchange = 'BVMF' and isin = item.isin;

    if by_symbol is not null and by_symbol is distinct from by_isin
      and exists (select 1 from public.instruments where id = by_symbol and isin is not null) then
      raise exception 'Ticker % tem ISIN divergente. Revise a identidade antes de sincronizar.', item.symbol;
    end if;
    if by_symbol is not null and by_isin is not null and by_symbol <> by_isin then
      raise exception 'Ticker e ISIN de % apontam para instrumentos diferentes.', item.symbol;
    end if;
    target := coalesce(by_isin, by_symbol);
    if item.cvm_id is not null then
      insert into public.issuers(name, cvm_id) values (item.name, item.cvm_id)
        on conflict (cvm_id) do nothing;
    end if;

    if target is null then
      insert into public.instruments(name, kind, isin, sector, issuer_id, catalog_session)
        values (item.name, item.kind, item.isin, item.sector,
          (select id from public.issuers where cvm_id = item.cvm_id), snapshot_day)
        returning id into target;
    else
      update public.instruments set
        name = case when catalog_session is null and isin is null then name else item.name end,
        kind = item.kind, isin = item.isin, active = true,
        sector = coalesce(item.sector, sector),
        issuer_id = coalesce(issuer_id, (select id from public.issuers where cvm_id = item.cvm_id)),
        catalog_session = snapshot_day
      where id = target;
    end if;
    if by_symbol is null then
      update public.instrument_symbols set valid_to = snapshot_day
        where instrument_id = target and valid_to is null;
      insert into public.instrument_symbols(instrument_id, symbol, valid_from)
        values (target, item.symbol, snapshot_day);
    end if;
  end loop;

  update public.instruments set active = false
    where exchange = 'BVMF' and active and catalog_session < snapshot_day;
  get diagnostics archived = row_count;
  insert into private.sync_runs(source, session_date, rows_loaded, status)
    values ('B3 Catalog', snapshot_day, jsonb_array_length(listings), 'success');
  return jsonb_build_object('listed', jsonb_array_length(listings), 'archived', archived);
end
$$;
grant select on private.sync_runs to service_role;
revoke all on function public.sync_b3_catalog(date,jsonb) from public, anon, authenticated;
grant execute on function public.sync_b3_catalog(date,jsonb) to service_role;

-- Historical quotes resolve by ISIN. A legacy ticker by itself cannot claim a reused symbol.
create function public.sync_b3_prices(session_day date, prices jsonb)
returns int language plpgsql security invoker set search_path = '' as $$
declare
  loaded int;
begin
  if session_day is null or session_day >= (now() at time zone 'America/Sao_Paulo')::date
    or jsonb_typeof(prices) is distinct from 'array' or jsonb_array_length(prices) < 20 then
    raise exception 'Lote de preços B3 inválido; use pregões completos até D-1.';
  end if;
  perform pg_advisory_xact_lock(670129340);
  if jsonb_array_length(prices) <
    (select count(*) * 0.85 from public.daily_prices where session_date = session_day and source = 'B3 · COTAHIST') then
    raise exception 'Lote de preços menor que a importação anterior.';
  end if;

  insert into public.daily_prices(instrument_id, session_date, close, previous_close, volume, source, distribution_code)
  select i.id, session_day, p.close,
    case when exists (select 1 from public.corporate_actions a
      where a.instrument_id = i.id and a.effective_on = session_day)
      then null else coalesce(p.previous_close, case when prior.distribution_code = p.distribution
      then prior.close end) end,
    p.volume, 'B3 · COTAHIST', p.distribution
  from jsonb_to_recordset(prices) as p(isin text, close numeric, previous_close numeric, volume numeric, distribution text)
  join public.instruments i on i.exchange = 'BVMF' and i.isin = p.isin
  left join lateral (
    select close, distribution_code from public.daily_prices d
    where d.instrument_id = i.id and d.session_date < session_day
    order by session_date desc limit 1
  ) prior on true
  on conflict (instrument_id,session_date) do update set close = excluded.close,
    previous_close = excluded.previous_close, volume = excluded.volume,
    source = excluded.source, distribution_code = excluded.distribution_code, collected_at = now();
  get diagnostics loaded = row_count;
  if loaded <> jsonb_array_length(prices) then
    raise exception 'Lote de preços possui ISIN não cadastrado.';
  end if;
  insert into private.sync_runs(source, session_date, rows_loaded, status)
    values ('B3 · COTAHIST', session_day, loaded, 'success');
  return loaded;
end
$$;
revoke all on function public.sync_b3_prices(date,jsonb) from public, anon, authenticated;
grant execute on function public.sync_b3_prices(date,jsonb) to service_role;
