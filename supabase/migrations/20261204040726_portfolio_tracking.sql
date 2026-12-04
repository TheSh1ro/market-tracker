create index entries_portfolio_history
  on public.portfolio_entries (portfolio_id, entry_date desc, created_at desc, id desc);

-- Reuse the same ledger replay for both current totals and historical snapshots.
create function private.position_timeline(target_portfolio uuid, target_instrument uuid, checkpoints date[])
returns table(as_of date, quantity numeric, cost numeric, realized numeric, income numeric)
language plpgsql stable security invoker set search_path = '' as $$
declare
  movement record;
  last_day date := (select max(d) from unnest(checkpoints) as d);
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
      and e.entry_date <= last_day
    union all
    select a.effective_on, 0, null, null, 'split', null, null, null, null,
      a.split_numerator / a.split_denominator
    from public.corporate_actions a
    where a.instrument_id = target_instrument and a.effective_on <= last_day
    union all
    select d, 3, null, null, 'snapshot', null, null, null, null, null
    from (select distinct unnest(checkpoints) as d) dates
    order by day, priority, created_at, id
  loop
    case movement.kind
      when 'snapshot' then
        as_of := movement.day;
        return next;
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
end
$$;

create or replace function private.position_totals(target_portfolio uuid, target_instrument uuid)
returns table(quantity numeric, cost numeric, realized numeric, income numeric)
language sql stable set search_path = '' as $$
  select t.quantity, t.cost, t.realized, t.income
  from private.position_timeline(
    target_portfolio, target_instrument, array[(now() at time zone 'America/Sao_Paulo')::date]
  ) t
$$;

create function public.portfolio_income(period_start date, period_end date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with credits as materialized (
    select entry_date, instrument_id, cash_amount
    from public.portfolios p
    join public.portfolio_entries e on e.portfolio_id = p.id
    where p.user_id = (select auth.uid())
      and e.entry_type in ('dividend', 'jcp', 'distribution')
  ), monthly as (
    select date_trunc('month', entry_date)::date as month, sum(cash_amount) as amount
    from credits where entry_date between period_start and period_end
    group by 1
  ), by_asset as (
    select instrument_id, sum(cash_amount) as amount
    from credits group by instrument_id
  )
  select jsonb_build_object(
    'total', coalesce((select sum(amount) from by_asset), 0),
    'recent', coalesce((select sum(amount) from monthly), 0),
    'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from monthly m), '[]'::jsonb),
    'assets', coalesce((select jsonb_agg(to_jsonb(a) order by a.amount desc, a.instrument_id) from by_asset a), '[]'::jsonb)
  )
$$;

create function public.portfolio_history(end_month date)
returns table(month date, cost numeric, market_value numeric, open_positions integer,
  priced_positions integer, stale_positions integer)
language sql stable security invoker set search_path = '' as $$
  with requested as (
    select least(date_trunc('month', end_month)::date,
      (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')::date) as last_month
    where end_month is not null
  ), instruments as materialized (
    select e.portfolio_id, e.instrument_id, min(e.entry_date) as first_trade
    from requested r
    join public.portfolios p on p.user_id = (select auth.uid())
    join public.portfolio_entries e on e.portfolio_id = p.id
    where e.entry_type in ('opening', 'buy', 'sell')
      and e.entry_date < r.last_month + interval '1 month'
    group by e.portfolio_id, e.instrument_id
  ), dates as materialized (
    select m::date as month, (m + interval '1 month - 1 day')::date as month_end
    from requested r
    cross join lateral generate_series(r.last_month - interval '11 months', r.last_month, interval '1 month') m
    where m >= (select date_trunc('month', min(first_trade)) from instruments)
  ), positions as (
    select i.instrument_id, t.as_of, t.quantity, t.cost
    from instruments i
    cross join lateral private.position_timeline(i.portfolio_id, i.instrument_id,
      array(select month_end from dates where month_end >= i.first_trade order by month_end)) t
    where t.quantity > 0
  )
  select d.month, coalesce(sum(p.cost), 0),
    case when count(p.instrument_id) = 0 then 0 else sum(p.quantity * q.close / s.ratio) end,
    count(p.instrument_id)::integer, count(q.close)::integer,
    count(q.close) filter (where q.session_date < d.month)::integer
  from dates d
  left join positions p on p.as_of = d.month_end
  left join lateral (
    select dp.close, dp.session_date from public.daily_prices dp
    where dp.instrument_id = p.instrument_id and dp.session_date <= d.month_end
    order by dp.session_date desc limit 1
  ) q on true
  -- Express a carried-forward close on the same split basis as the month-end quantity.
  left join lateral (
    select coalesce(exp(sum(ln(a.split_numerator / a.split_denominator))), 1) as ratio
    from public.corporate_actions a
    where a.instrument_id = p.instrument_id
      and a.effective_on > q.session_date and a.effective_on <= d.month_end
  ) s on true
  group by d.month
  order by d.month
$$;

revoke all on function private.position_timeline(uuid,uuid,date[]) from public, anon;
revoke all on function public.portfolio_income(date,date), public.portfolio_history(date) from public, anon;
grant execute on function private.position_timeline(uuid,uuid,date[]),
  public.portfolio_income(date,date), public.portfolio_history(date) to authenticated;
