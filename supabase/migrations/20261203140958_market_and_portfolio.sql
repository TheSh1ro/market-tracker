create schema private;
revoke all on schema private from public;

create table public.issuers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cvm_id text unique
);
create table public.instruments (
  id uuid primary key default gen_random_uuid(),
  issuer_id uuid references public.issuers,
  name text not null,
  kind text not null check (kind in ('stock','unit','fii','etf','bdr')),
  exchange text not null default 'BVMF',
  currency text not null default 'BRL',
  isin text,
  benchmark text,
  active boolean not null default true,
  unique (exchange, isin)
);
create table public.instrument_symbols (
  instrument_id uuid not null references public.instruments,
  symbol text not null check (symbol ~ '^[A-Z0-9]{1,16}$'),
  valid_from date not null,
  valid_to date check (valid_to > valid_from),
  primary key (instrument_id, valid_from)
);
create unique index instrument_current_symbol on public.instrument_symbols(symbol) where valid_to is null;
create unique index instrument_current_listing on public.instrument_symbols(instrument_id) where valid_to is null;

create table public.daily_prices (
  instrument_id uuid not null references public.instruments,
  session_date date not null,
  close numeric(22,8) not null check (close > 0),
  previous_close numeric(22,8) check (previous_close > 0),
  volume numeric(26,4) not null check (volume >= 0),
  source text not null,
  collected_at timestamptz not null default now(),
  primary key (instrument_id, session_date)
);
create index daily_prices_session on public.daily_prices(session_date desc);
create table public.fundamental_observations (
  id bigint generated always as identity primary key,
  issuer_id uuid references public.issuers,
  instrument_id uuid references public.instruments,
  metric text not null check (metric in ('revenue','net_income','equity','book_value_per_share')),
  period_end date not null,
  period_type text not null check (period_type in ('annual','quarterly','monthly')),
  value numeric(26,8) not null,
  source text not null,
  source_url text,
  collected_at timestamptz not null default now(),
  check (num_nonnulls(issuer_id, instrument_id) = 1),
  unique nulls not distinct (issuer_id, instrument_id, metric, period_end, period_type)
);
create index fundamentals_issuer on public.fundamental_observations(issuer_id, period_end desc);
create index fundamentals_instrument on public.fundamental_observations(instrument_id, period_end desc);
create table public.corporate_actions (
  instrument_id uuid not null references public.instruments,
  effective_on date not null,
  split_numerator numeric(18,8) not null check (split_numerator > 0),
  split_denominator numeric(18,8) not null check (split_denominator > 0),
  source text not null,
  primary key (instrument_id, effective_on)
);
create table private.sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  session_date date not null,
  rows_loaded int not null default 0,
  status text not null check (status in ('success','error')),
  detail text,
  collected_at timestamptz not null default now()
);

create table public.portfolios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade unique,
  created_at timestamptz not null default now()
);
create table public.portfolio_entries (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios on delete cascade,
  instrument_id uuid not null references public.instruments,
  entry_type text not null check (entry_type in ('opening','buy','sell','dividend','jcp','distribution')),
  entry_date date not null,
  quantity numeric(22,8) check (quantity > 0),
  unit_price numeric(22,8) check (unit_price > 0),
  cash_amount numeric(22,2) check (cash_amount > 0),
  fees numeric(22,2) not null default 0 check (fees >= 0),
  created_at timestamptz not null default now(),
  check (
    (entry_type in ('opening','buy','sell') and quantity is not null and unit_price is not null and cash_amount is null)
    or (entry_type in ('dividend','jcp','distribution') and cash_amount is not null and quantity is null and unit_price is null and fees = 0)
  ),
  check (entry_type <> 'opening' or fees = 0),
  check (entry_type <> 'sell' or fees <= quantity * unit_price)
);
create index entries_portfolio_instrument on public.portfolio_entries(portfolio_id,instrument_id,entry_date,created_at,id);
create unique index entries_one_opening on public.portfolio_entries(portfolio_id,instrument_id) where entry_type = 'opening';
create table public.watchlist_items (
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  instrument_id uuid not null references public.instruments,
  created_at timestamptz not null default now(),
  primary key (user_id,instrument_id)
);

alter table public.issuers enable row level security;
alter table public.instruments enable row level security;
alter table public.instrument_symbols enable row level security;
alter table public.daily_prices enable row level security;
alter table public.fundamental_observations enable row level security;
alter table public.corporate_actions enable row level security;
alter table public.portfolios enable row level security;
alter table public.portfolio_entries enable row level security;
alter table public.watchlist_items enable row level security;
alter table private.sync_runs enable row level security;

revoke all on public.issuers, public.instruments, public.instrument_symbols, public.daily_prices,
  public.fundamental_observations, public.corporate_actions, public.portfolios, public.portfolio_entries,
  public.watchlist_items from anon, authenticated;
grant select on public.issuers, public.instruments, public.instrument_symbols, public.daily_prices,
  public.fundamental_observations, public.corporate_actions to anon, authenticated;
grant select on public.portfolios, public.portfolio_entries to authenticated;
grant select, insert, delete on public.watchlist_items to authenticated;
grant all on public.issuers, public.instruments, public.instrument_symbols, public.daily_prices,
  public.fundamental_observations, public.corporate_actions to service_role;
create policy issuer_read on public.issuers for select to anon, authenticated using (true);
create policy instruments_read on public.instruments for select to anon, authenticated using (true);
create policy symbols_read on public.instrument_symbols for select to anon, authenticated using (true);
create policy prices_read on public.daily_prices for select to anon, authenticated using (true);
create policy fundamentals_read on public.fundamental_observations for select to anon, authenticated using (true);
create policy actions_read on public.corporate_actions for select to anon, authenticated using (true);
create policy portfolios_owner on public.portfolios for select to authenticated using (user_id = (select auth.uid()));
create policy entries_owner on public.portfolio_entries for select to authenticated using (
  portfolio_id in (select id from public.portfolios where user_id = (select auth.uid()))
);
create policy watchlist_owner on public.watchlist_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create view public.market_assets with (security_invoker = true) as
select i.id, i.issuer_id, i.name, s.symbol, i.kind, i.currency, i.active, i.benchmark,
       q.session_date, q.close, q.volume, q.source,
       round((q.close / q.previous_close - 1) * 100, 4) as change_pct,
       (q.session_date = (select max(session_date) from public.daily_prices)) as is_latest_session
from public.instruments i
join public.instrument_symbols s on i.id = s.instrument_id and s.valid_to is null
left join lateral (
  select * from public.daily_prices p where p.instrument_id = i.id order by session_date desc limit 1
) q on true;
grant select on public.market_assets to anon, authenticated;

create function private.position_totals(target_portfolio uuid, target_instrument uuid)
returns table(quantity numeric, cost numeric, realized numeric, income numeric)
language plpgsql stable set search_path = '' as $$
declare
  movement record;
  has_trade boolean := false;
  sold_cost numeric;
begin
  quantity := 0;
  cost := 0;
  realized := 0;
  income := 0;
  for movement in
    select e.entry_date as day, case when e.entry_type = 'opening' then 1 else 2 end as priority,
      e.created_at, e.id, e.entry_type as kind, e.quantity as units, e.unit_price as price,
      e.fees, e.cash_amount as cash, null::numeric as ratio
    from public.portfolio_entries e
    where e.portfolio_id = target_portfolio and e.instrument_id = target_instrument
    union all
    select a.effective_on, 0, null, null, 'split', null, null, null, null,
      a.split_numerator / a.split_denominator
    from public.corporate_actions a where a.instrument_id = target_instrument
      and a.effective_on <= (now() at time zone 'America/Sao_Paulo')::date
    order by day, priority, created_at, id
  loop
    case movement.kind
      when 'split' then
        quantity := round(quantity * movement.ratio, 8);
      when 'opening' then
        if has_trade then
          raise exception 'A posição inicial deve anteceder as compras e vendas.' using errcode = '23514';
        end if;
        has_trade := true;
        quantity := movement.units;
        cost := movement.units * movement.price;
      when 'buy' then
        has_trade := true;
        quantity := quantity + movement.units;
        cost := cost + movement.units * movement.price + movement.fees;
      when 'sell' then
        if movement.units > quantity then
          raise exception 'A quantidade vendida supera a posição disponível na data.' using errcode = '23514';
        end if;
        has_trade := true;
        sold_cost := case when movement.units = quantity then cost else round(cost * movement.units / quantity, 16) end;
        quantity := quantity - movement.units;
        cost := cost - sold_cost;
        realized := realized + movement.units * movement.price - movement.fees - sold_cost;
      else
        income := income + movement.cash;
    end case;
  end loop;
  return next;
end
$$;

-- Public wrappers run as the caller. Privileged implementations are outside the Data API schema.
create function private.save_entry(entry_id uuid, asset_id uuid, kind text, trade_date date,
  units text, price text, charges text, income_value text, remove_entry boolean)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  target_portfolio uuid;
  old_asset uuid;
begin
  if owner_id is null or entry_id is null then
    raise exception 'Sessão ou lançamento inválido.' using errcode = '42501';
  end if;
  insert into public.portfolios(user_id) values (owner_id) on conflict (user_id) do nothing;
  select id into target_portfolio from public.portfolios where user_id = owner_id for update;
  select instrument_id into old_asset from public.portfolio_entries where id = entry_id and portfolio_id = target_portfolio;

  if remove_entry then
    delete from public.portfolio_entries where id = entry_id and portfolio_id = target_portfolio;
  else
    if trade_date is null or trade_date > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'Informe uma data de lançamento até hoje.' using errcode = '23514';
    end if;
    insert into public.portfolio_entries (id,portfolio_id,instrument_id,entry_type,entry_date,quantity,unit_price,fees,cash_amount)
      values (entry_id,target_portfolio,asset_id,kind,trade_date,units::numeric,price::numeric,coalesce(charges::numeric,0),income_value::numeric)
      on conflict (id) do update set instrument_id = excluded.instrument_id, entry_type = excluded.entry_type,
        entry_date = excluded.entry_date, quantity = excluded.quantity, unit_price = excluded.unit_price,
        fees = excluded.fees, cash_amount = excluded.cash_amount
      where portfolio_entries.portfolio_id = target_portfolio;
    if not found then
      raise exception 'Lançamento indisponível.' using errcode = '42501';
    end if;
    perform private.position_totals(target_portfolio, asset_id);
  end if;
  if old_asset is not null and (remove_entry or old_asset is distinct from asset_id) then
    perform private.position_totals(target_portfolio, old_asset);
  end if;
  return entry_id;
end
$$;

create function public.save_portfolio_entry(entry_id uuid, asset_id uuid, kind text, trade_date date,
  units text, price text, charges text, income_value text, remove_entry boolean default false)
returns uuid language sql volatile security invoker set search_path = '' as $$
  select private.save_entry(entry_id,asset_id,kind,trade_date,units,price,charges,income_value,remove_entry)
$$;

create function private.get_positions()
returns table(instrument_id uuid, quantity text, cost text, realized text, income text)
language sql stable security definer set search_path = '' as $$
  select a.instrument_id, v.quantity::text, v.cost::text, v.realized::text, v.income::text
  from public.portfolios p
  cross join lateral (
    select distinct e.instrument_id from public.portfolio_entries e where e.portfolio_id = p.id
  ) a
  cross join lateral private.position_totals(p.id, a.instrument_id) v
  where p.user_id = (select auth.uid())
$$;
create function public.portfolio_positions()
returns table(instrument_id uuid, quantity text, cost text, realized text, income text)
language sql stable security invoker set search_path = '' as $$
  select * from private.get_positions()
$$;

revoke all on function private.position_totals(uuid,uuid) from public;
revoke all on function private.save_entry(uuid,uuid,text,date,text,text,text,text,boolean), private.get_positions() from public;
revoke all on function public.save_portfolio_entry(uuid,uuid,text,date,text,text,text,text,boolean), public.portfolio_positions() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.save_entry(uuid,uuid,text,date,text,text,text,text,boolean), private.get_positions(),
  public.save_portfolio_entry(uuid,uuid,text,date,text,text,text,text,boolean), public.portfolio_positions() to authenticated;

create function public.ingest_daily_prices(feed_source text, session_day date, prices jsonb)
returns int language plpgsql volatile security invoker set search_path = '' as $$
declare
  imported int;
begin
  if feed_source is null or trim(feed_source) = '' or session_day is null
    or session_day > (now() at time zone 'America/Sao_Paulo')::date
    or jsonb_typeof(prices) is distinct from 'array' or jsonb_array_length(prices) = 0 then
    raise exception 'Lote de cotações inválido.';
  end if;
  perform pg_advisory_xact_lock(670129340);
  -- A complete replacement on reimport also removes values withdrawn by the source.
  delete from public.daily_prices where session_date = session_day and source = feed_source;
  insert into public.daily_prices(instrument_id, session_date, close, previous_close, volume, source)
  select s.instrument_id, session_day, p.close,
    case when exists (
      select 1 from public.corporate_actions a where a.instrument_id = s.instrument_id and a.effective_on = session_day
    ) and not coalesce(p.adjusted, false) then null else p.previous_close end,
    p.volume, feed_source
  from jsonb_to_recordset(prices) as p(symbol text, close numeric, previous_close numeric, volume numeric, adjusted boolean)
  join public.instrument_symbols s on s.symbol = p.symbol and s.valid_from <= session_day
    and (s.valid_to is null or session_day < s.valid_to)
  on conflict (instrument_id,session_date) do update set close = excluded.close,
    previous_close = excluded.previous_close, volume = excluded.volume, source = excluded.source, collected_at = now();
  get diagnostics imported = row_count;
  if imported <> jsonb_array_length(prices) then
    raise exception 'O lote contém códigos sem associação para o pregão.';
  end if;
  insert into private.sync_runs(source, session_date, rows_loaded, status)
    values (feed_source, session_day, imported, 'success');
  return imported;
end
$$;
grant usage on schema private to service_role;
grant insert on private.sync_runs to service_role;
revoke all on function public.ingest_daily_prices(text,date,jsonb) from public, anon, authenticated;
grant execute on function public.ingest_daily_prices(text,date,jsonb) to service_role;
