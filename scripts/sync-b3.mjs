import { createClient } from '@supabase/supabase-js'
import { isoDay, marketDay, parseCatalog, parseCotahist, readSource } from './b3.mjs'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const catalogOnly = args.includes('--catalog-only')
const sources = args.filter((arg) => !['--dry-run', '--catalog-only'].includes(arg))
const [catalogSource, ...priceSources] = sources
if (!catalogSource || (!priceSources.length && !catalogOnly)) {
  throw new Error(
    'Uso: node scripts/sync-b3.mjs [--dry-run] cadastro.csv cotacoes.zip [mais arquivos]',
  )
}
const snapshot = parseCatalog(await readSource(catalogSource))
const runDay = marketDay()
if (snapshot.session > runDay) throw new Error('Data futura no catálogo.')
const minimumSession = process.env.B3_MIN_SESSION && isoDay.parse(process.env.B3_MIN_SESSION)
if (minimumSession && snapshot.session < minimumSession) {
  throw new Error('O catálogo recebido está abaixo da data mínima esperada.')
}
const universe = new Set(snapshot.listings.map((asset) => asset.isin))
if (
  universe.size !== snapshot.listings.length ||
  new Set(snapshot.listings.map((asset) => asset.symbol)).size !== snapshot.listings.length
) {
  throw new Error('Cadastro contém ticker ou ISIN duplicado.')
}
const series = new Map()
for (const source of priceSources) {
  const prices = parseCotahist(await readSource(source), universe)
  for (const [day, batch] of prices) {
    for (const [isin, row] of batch) {
      const existing = series.get(day)?.get(isin)
      if (
        existing &&
        (existing.close !== row.close ||
          existing.volume !== row.volume ||
          existing.distribution !== row.distribution)
      ) {
        throw new Error('Arquivos de preços divergem em ' + day + ': ' + isin)
      }
    }
    series.set(day, new Map([...(series.get(day) ?? []), ...batch]))
  }
}
const since = process.env.B3_PRICES_SINCE && isoDay.parse(process.env.B3_PRICES_SINCE)
const previous = new Map()
const sessions = []
for (const day of [...series.keys()].sort()) {
  if (day >= runDay) continue
  const batch = series.get(day)
  if (batch.size < 20) throw new Error('Poucos preços correspondentes ao cadastro em ' + day)
  const rows = []
  for (const { distribution, ...row } of batch.values()) {
    const prior = previous.get(row.isin)
    rows.push({
      ...row,
      distribution,
      previous_close: prior?.distribution === distribution ? prior.close : null,
    })
    previous.set(row.isin, { close: row.close, distribution })
  }
  if (!since || day >= since) sessions.push([day, rows])
}
if (priceSources.length && !sessions.length)
  throw new Error('Nenhum pregão completo para importar.')
if (minimumSession && !catalogOnly && (sessions.at(-1)?.[0] ?? '') < minimumSession) {
  throw new Error('A fonte ainda não disponibilizou o pregão esperado.')
}

console.log(
  'Cadastro %s: %d instrumentos, %d pregões, %d preços.',
  snapshot.session,
  snapshot.listings.length,
  sessions.length,
  sessions.reduce((n, [, rows]) => n + rows.length, 0),
)
if (dryRun) process.exit(0)

const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY)
  throw new Error('Configure SUPABASE_URL e SUPABASE_SECRET_KEY.')
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
async function rpc(name, params) {
  const { error, data } = await db.rpc(name, params)
  if (error) throw new Error(name + ': ' + error.message)
  return data
}
const catalog = await rpc('sync_b3_catalog', {
  snapshot_day: snapshot.session,
  listings: snapshot.listings,
})
console.log('Cadastro aplicado:', catalog)
for (const [day, rows] of sessions) {
  const count = await rpc('sync_b3_prices', { session_day: day, prices: rows })
  console.log('%s: %d preços', day, count)
}
