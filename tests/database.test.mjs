// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const alice = '00000000-0000-4000-8000-000000000001'
const bob = '00000000-0000-4000-8000-000000000002'
const asset = '00000000-0000-4000-8000-000000000003'
const ledger = (id) => '00000000-0000-4000-8000-0000000000' + id
const as = async (user) => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user])
  await db.exec('set role authenticated')
}
const entry = (id, kind, day, quantity, price, cash = null, remove = false) =>
  db.query('select public.save_portfolio_entry($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    ledger(id),
    asset,
    kind,
    day,
    quantity,
    price,
    '0',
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
})
