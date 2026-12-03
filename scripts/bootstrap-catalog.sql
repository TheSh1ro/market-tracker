with listings(symbol, name, kind, cvm_id, benchmark) as (
  values
    ('VALE3','Vale','stock','4170',null),
    ('PETR3','Petrobras','stock','9512',null),
    ('PETR4','Petrobras','stock','9512',null),
    ('WEGE3','WEG','stock','5410',null),
    ('ITUB4','Itaú Unibanco','stock','19348',null),
    ('BBAS3','Banco do Brasil','stock','1023',null),
    ('TAEE11','Taesa','unit','20257',null),
    ('HGLG11','Pátria Log','fii','11.728.688/0001-47',null),
    ('XPML11','XP Malls','fii','28.757.546/0001-00',null),
    ('BOVA11','iShares Ibovespa','etf',null,'Ibovespa'),
    ('IVVB11','iShares S&P 500','etf',null,'S&P 500'),
    ('AAPL34','Apple','bdr',null,'Apple (AAPL)')
), companies as (
  insert into public.issuers(name,cvm_id)
  select distinct name,cvm_id from listings where cvm_id is not null
  on conflict (cvm_id) do update set name = excluded.name
  returning id,cvm_id
), pending as materialized (
  select gen_random_uuid() as id, l.*, c.id as issuer_id
  from listings l left join companies c on c.cvm_id = l.cvm_id
  where not exists (
    select 1 from public.instrument_symbols s where s.symbol = l.symbol and s.valid_to is null
  )
), new_ids as (
  insert into public.instruments(id,issuer_id,name,kind,benchmark)
  select id,issuer_id,name,kind,benchmark from pending returning id
)
insert into public.instrument_symbols(instrument_id,symbol,valid_from)
select p.id,p.symbol,'2020-01-01' from pending p join new_ids n on p.id = n.id;
