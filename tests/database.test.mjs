// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const alice = '00000000-0000-4000-8000-000000000001'
const bob = '00000000-0000-4000-8000-000000000002'
const asset = '00000000-0000-4000-8000-000000000003'
const analyst = '00000000-0000-4000-8000-000000000004'
const historical = '00000000-0000-4000-8000-000000000005'
const unquoted = '00000000-0000-4000-8000-000000000006'
const ledger = (id) => '00000000-0000-4000-8000-0000000000' + id
const as = async (user) => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user])
  await db.exec('set role authenticated')
}
const entry = (
  id,
  kind,
  day,
  quantity,
  price,
  cash = null,
  remove = false,
  charges = '0',
  instrument = asset,
) =>
  db.query('select public.save_portfolio_entry($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    ledger(id),
    instrument,
    kind,
    day,
    quantity,
    price,
    charges,
    cash,
    remove,
  ])

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261203140958_market_and_portfolio.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261203164804_sync_b3_catalog.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261203170222_sync_free_catalog.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/20261204040726_portfolio_tracking.sql', import.meta.url),
      'utf8',
    ),
  )
  await db.query('insert into auth.users values ($1),($2)', [alice, bob])
  await db.query("insert into public.instruments(id,name,kind) values ($1,'Empresa','stock')", [
    asset,
  ])
  await db.query(
    "insert into public.instrument_symbols(instrument_id,symbol,valid_from) values ($1,'TEST3','2020-01-01')",
    [asset],
  )
}, 30000)
afterAll(async () => {
  await db.close()
})

describe('Banco de dados', () => {
  it('publica um pregão completo, rejeita lote parcial e permite consulta pública', async () => {
    await db.exec('set role service_role')
    const valid = JSON.stringify([
      { symbol: 'TEST3', close: 120, previous_close: 100, volume: 1000 },
    ])
    await db.query("select public.ingest_daily_prices('Fixture','2026-11-20',$1)", [valid])
    await expect(
      db.query("select public.ingest_daily_prices('Fixture','2026-11-20',$1)", [
        JSON.stringify([{ symbol: 'OUTRO3', close: 25, previous_close: 20, volume: 1000 }]),
      ]),
    ).rejects.toThrow('códigos sem associação')
    await db.exec('reset role; set role anon')
    expect(
      (await db.query('select symbol, close, change_pct from public.market_assets')).rows,
    ).toEqual([{ symbol: 'TEST3', close: '120.00000000', change_pct: '20.0000' }])
    await expect(db.query('select * from public.portfolio_positions()')).rejects.toThrow(
      'permission denied',
    )
    await db.exec('reset role')
  })

  it('recalcula preço médio, venda, proventos e edição retroativa com isolamento', async () => {
    await as(alice)
    await entry(11, 'buy', '2026-11-01', '10', '100')
    await entry(12, 'buy', '2026-11-02', '10', '110')
    await entry(13, 'sell', '2026-11-03', '5', '120')
    await entry(14, 'dividend', '2026-11-04', null, null, '30.01')
    await entry(14, 'dividend', '2026-11-04', null, null, '30.01')
    await db.query('insert into public.watchlist_items(instrument_id) values ($1)', [asset])
    const first = (await db.query('select * from public.portfolio_positions()')).rows[0]
    expect([first.quantity, first.cost, first.realized, first.income].map(Number)).toEqual([
      15, 1575, 75, 30.01,
    ])
    await expect(entry(13, 'sell', '2026-11-03', '21', '120')).rejects.toThrow('supera a posição')
    await expect(
      entry(11, 'buy', '2026-11-01', '10', '100', null, true).then(() =>
        entry(12, 'buy', '2026-11-02', '10', '110', null, true),
      ),
    ).rejects.toThrow('supera a posição')
    await as(bob)
    expect((await db.query('select * from public.portfolio_positions()')).rows).toEqual([])
    expect((await db.query('select * from public.watchlist_items')).rows).toEqual([])
    expect((await db.query('select * from public.portfolio_entries')).rows).toEqual([])
    await expect(entry(13, 'buy', '2026-11-03', '1', '120')).rejects.toThrow('indisponível')
  })

  it('ajusta a quantidade em desdobramento e preserva o custo', async () => {
    await db.exec('reset role')
    await db.query("insert into public.corporate_actions values ($1,'2026-11-15',2,1,'Fixture')", [
      asset,
    ])
    await as(alice)
    const result = (await db.query('select * from public.portfolio_positions()')).rows[0]
    expect(Number(result.quantity)).toBe(10)
    expect(Number(result.cost)).toBe(550)
  })

  it('concilia taxas, histórico mensal, cobertura e proventos da conta', async () => {
    await db.exec('reset role')
    await db.query('insert into auth.users values ($1)', [analyst])
    await db.query(
      "insert into public.instruments(id,name,kind) values ($1,'Cotado','stock'),($2,'Sem cotação','fii')",
      [historical, unquoted],
    )
    await db.query(
      "insert into public.daily_prices(instrument_id,session_date,close,volume,source) values ($1,'2026-08-31',32,0,'Fixture'),($1,'2026-10-01',80,0,'Fixture')",
      [historical],
    )
    await as(analyst)
    await entry(51, 'buy', '2026-07-02', '10', '30', null, false, '2', historical)
    let current = (await db.query('select * from public.portfolio_positions()')).rows[0]
    expect([current.quantity, current.cost].map(Number)).toEqual([10, 302])
    await entry(52, 'sell', '2026-09-03', '4', '35', null, false, '1', historical)
    await entry(53, 'dividend', '2026-09-04', null, null, '5', false, '0', historical)
    await entry(54, 'opening', '2026-08-01', '2', '50', null, false, '0', unquoted)
    current = (
      await db.query('select * from public.portfolio_positions() where instrument_id = $1', [
        historical,
      ])
    ).rows[0]
    expect([current.quantity, current.cost, current.realized, current.income].map(Number)).toEqual([
      6, 181.2, 18.2, 5,
    ])

    const history = (await db.query("select * from public.portfolio_history('2026-10-01')")).rows
    const values = history.map(
      ({ cost, market_value, open_positions, priced_positions, stale_positions }) => [
        Number(cost),
        market_value === null ? null : Number(market_value),
        open_positions,
        priced_positions,
        stale_positions,
      ],
    )
    expect(values).toEqual([
      [302, null, 1, 0, 0],
      [402, 320, 2, 1, 0],
      [281.2, 192, 2, 1, 1],
      [281.2, 480, 2, 1, 0],
    ])
    expect(
      (await db.query("select public.portfolio_income('2026-09-01','2026-09-30') as income"))
        .rows[0].income,
    ).toEqual({
      total: 5,
      recent: 5,
      months: [{ month: '2026-09-01', amount: 5 }],
      assets: [{ instrument_id: historical, amount: 5 }],
    })
    expect(
      (await db.query("select public.portfolio_income('2026-08-01','2026-08-31') as income"))
        .rows[0].income.recent,
    ).toBe(0)

    await entry(55, 'sell', '2026-11-01', '6', '40', null, false, '0', historical)
    current = (
      await db.query('select * from public.portfolio_positions() where instrument_id = $1', [
        historical,
      ])
    ).rows[0]
    expect([current.quantity, current.cost, current.realized, current.income].map(Number)).toEqual([
      0, 0, 77, 5,
    ])
    await entry(55, 'sell', '2026-11-01', null, null, null, true, '0', historical)
    await db.exec('reset role')
    await db.query("insert into public.corporate_actions values ($1,'2026-09-30',2,1,'Fixture')", [
      historical,
    ])
    await as(analyst)
    const september = (
      await db.query(
        "select market_value from public.portfolio_history('2026-10-01') where month = '2026-09-01'",
      )
    ).rows[0]
    expect(Number(september.market_value)).toBeCloseTo(192)
    await as(bob)
    expect((await db.query("select * from public.portfolio_history('2026-10-01')")).rows).toEqual(
      [],
    )
    expect(
      (await db.query("select public.portfolio_income('2026-01-01','2026-10-31') as income"))
        .rows[0].income.total,
    ).toBe(0)
    await db.exec('reset role; set role anon')
    await expect(db.query("select * from public.portfolio_history('2026-10-01')")).rejects.toThrow(
      /permission denied/,
    )
    await expect(
      db.query("select public.portfolio_income('2026-01-01','2026-10-31')"),
    ).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
  })
})

it('sincroniza catálogo preservando a identidade e rejeita lote incompleto ou ticker ambíguo', async () => {
  await db.exec('reset role')
  const initial = Array.from({ length: 102 }, (_, index) => ({
    symbol: index === 0 ? 'TEST3' : 'CAT' + index,
    isin: 'BR' + String(index).padStart(10, '0'),
    kind: 'stock',
    name: 'Companhia ' + index,
  }))
  const sync = (day, rows) =>
    db.query('select public.sync_b3_catalog($1,$2) as result', [day, JSON.stringify(rows)])
  await db.exec('set role anon')
  await expect(sync('2025-04-01', initial)).rejects.toThrow(/permission denied/)
  await db.exec('reset role; set role service_role')
  await sync('2025-04-01', initial)
  const revised = initial
    .slice(0, -1)
    .map((row, index) => (index === 0 ? { ...row, symbol: 'NOVO3', sector: 'Energia' } : row))
  const change = await sync('2025-04-02', revised)
  expect(change.rows[0].result).toEqual({ listed: 101, archived: 1 })
  await sync('2025-04-02', revised)
  await expect(sync('2025-04-03', revised.slice(0, 30))).rejects.toThrow('Cadastro incompleto')
  await expect(
    sync(
      '2025-04-03',
      revised.map((row, index) => (index === 0 ? { ...row, isin: 'BR0000000500' } : row)),
    ),
  ).rejects.toThrow('ISIN divergente')
  await db.exec('reset role; set role anon')
  const { rows } = await db.query(
    "select id, symbol, active, sector from public.market_assets where symbol in ('NOVO3', 'CAT101') order by symbol",
  )
  expect(rows[0]).toMatchObject({ symbol: 'CAT101', active: false })
  expect(rows[1]).toEqual({ id: asset, symbol: 'NOVO3', active: true, sector: 'Energia' })

  await db.exec('reset role; set role service_role')
  const quotes = revised.slice(0, 20).map(({ isin }) => ({
    isin,
    close: 100,
    volume: 150000,
    distribution: '100',
  }))
  const prices = (date, batch) =>
    db.query('select public.sync_b3_prices($1,$2)', [date, JSON.stringify(batch)])
  await prices('2025-03-31', quotes)
  await prices(
    '2025-04-01',
    quotes.map((row, i) => ({
      ...row,
      close: 105,
      distribution: i === 1 ? '101' : row.distribution,
    })),
  )
  const history = await db.query(`select d.close::int, d.previous_close::int, i.isin
    from public.daily_prices d join public.instruments i on i.id = d.instrument_id
    where d.session_date = '2025-04-01' and i.isin in ('BR0000000000','BR0000000001') order by i.isin`)
  expect(history.rows.map(({ previous_close }) => previous_close)).toEqual([100, null])
  await db.exec('reset role')
})

it('expande o catálogo sem inventar ISIN nem substituir identidades existentes', async () => {
  const batch = Array.from({ length: 101 }, (_, i) => ({
    symbol: 'FREE' + i,
    name: 'Ativo ' + i,
    kind: 'stock',
    isin: i === 0 ? 'BR0000000000' : undefined,
  }))
  const sync = (rows) =>
    db.query('select public.sync_brapi_catalog($1,$2) as result', [
      '2025-05-01',
      JSON.stringify(rows),
    ])
  await db.exec('reset role; set role anon')
  await expect(sync(batch)).rejects.toThrow(/permission denied/)
  await db.exec('reset role; set role service_role')
  const { rows } = await sync(batch)
  expect(rows[0].result).toEqual({ catalog: 101, isins: [], conflicts: 1 })
  await sync(batch)
  await db.exec('reset role; set role anon')
  const view = await db.query(
    "select symbol, active, close from public.market_assets where symbol in ('NOVO3', 'FREE0', 'FREE1') order by symbol",
  )
  expect(view.rows).toMatchObject([
    { symbol: 'FREE1', active: true, close: null },
    { symbol: 'NOVO3', active: true },
  ])
  await db.exec('reset role')
})
