create function public.sync_brapi_catalog(snapshot_day date, listings jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item record;
  target uuid;
  former_isin text;
  claimed_by uuid;
  matches text[] := array[]::text[];
  conflicts int := 0;
begin
  perform pg_advisory_xact_lock(670129340);
  if snapshot_day is null or snapshot_day > (now() at time zone 'America/Sao_Paulo')::date
    or jsonb_typeof(listings) is distinct from 'array'
    or exists (select 1 from private.sync_runs
      where source = 'brapi · Catálogo' and status = 'success' and session_date > snapshot_day) then
    raise exception 'Data ou formato do catálogo brapi inválido.';
  end if;
  if jsonb_array_length(listings) < 100
    or jsonb_array_length(listings) < coalesce((
      select rows_loaded * 0.85 from private.sync_runs
      where source = 'brapi · Catálogo' and status = 'success'
      order by session_date desc, collected_at desc limit 1
    ), 0) then
    raise exception 'Catálogo brapi abaixo do tamanho esperado.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text, name text, kind text)
    where r.symbol is null or r.symbol !~ '^[A-Z0-9]{1,16}$'
      or (r.isin is not null and r.isin !~ '^BR[A-Z0-9]{9}[0-9]$')
      or nullif(trim(r.name), '') is null or r.kind is null
  ) or exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text)
      group by symbol having count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(listings) as r(symbol text, isin text)
      where isin is not null group by isin having count(*) > 1
  ) then
    raise exception 'Catálogo brapi com dados inválidos ou duplicados.';
  end if;

  for item in select * from jsonb_to_recordset(listings)
    as r(symbol text, isin text, name text, kind text, sector text)
  loop
    select i.id, i.isin into target, former_isin
      from public.instrument_symbols s join public.instruments i on i.id = s.instrument_id
      where s.symbol = item.symbol and s.valid_to is null and i.exchange = 'BVMF';
    select id into claimed_by from public.instruments where exchange = 'BVMF' and isin = item.isin;

    if (claimed_by is not null and claimed_by is distinct from target)
      or (former_isin is not null and item.isin is not null and former_isin <> item.isin) then
      conflicts := conflicts + 1;
      continue;
    end if;
    if target is null then
      insert into public.instruments(name, kind, isin, sector)
        values (item.name, item.kind, item.isin, item.sector) returning id into target;
      insert into public.instrument_symbols(instrument_id, symbol, valid_from)
        values (target, item.symbol, snapshot_day);
    else
      update public.instruments set
        isin = coalesce(isin, item.isin), sector = coalesce(item.sector, sector)
      where id = target and (isin is distinct from coalesce(isin, item.isin)
        or sector is distinct from coalesce(item.sector, sector));
    end if;
    if item.isin is not null then
      matches := array_append(matches, item.isin);
    end if;
  end loop;

  -- Provider omissions are not evidence of a delisting.
  insert into private.sync_runs(source, session_date, rows_loaded, status, detail)
    values ('brapi · Catálogo', snapshot_day, jsonb_array_length(listings), 'success',
      'Conflitos de identidade: ' || conflicts);
  return jsonb_build_object('catalog', jsonb_array_length(listings), 'isins', matches,
    'conflicts', conflicts);
end
$$;
revoke all on function public.sync_brapi_catalog(date,jsonb) from public, anon, authenticated;
grant execute on function public.sync_brapi_catalog(date,jsonb) to service_role;
