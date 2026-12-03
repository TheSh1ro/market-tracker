import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { listingSchema, marketDay, parseCotahist, readSource } from './b3.mjs'

const pageSize = 2000
const kinds = new Map([
  ['stock', 'stock'],
  ['unit', 'unit'],
  ['fii', 'fii'],
  ['fi-agro', 'fiagro'],
  ['etf', 'etf'],
  ['bdr', 'bdr'],
  ['fund', 'fund'],
  ['fi-infra', 'fund'],
  ['fip', 'fund'],
  ['fidc', 'fund'],
])
const listing = listingSchema.omit({ isin: true })
const pageSchema = z.object({
  currentPage: z.number().int().positive(),
  itemsPerPage: z.number().int().positive(),
  totalCount: z.number().int().min(100),
  totalPages: z.number().int().min(1).max(20),
  hasNextPage: z.boolean(),
  stocks: z.array(
    z.object({
      stock: z.string(),
      name: z.string().nullable(),
      type: z.string(),
      subType: z.string().nullish(),
      sector: z.string().nullish(),
    }),
  ),
})
const archive = 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/'
const runDay = marketDay()
const dryRun = process.argv.includes('--dry-run')
const history = process.argv.includes('--history')
const daysAgo = (n) => {
  const date = new Date(runDay + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() - n)
  return date.toISOString().slice(0, 10)
}

async function loadCatalog() {
  const rows = new Map()
  let expected
  for (let page = 1; ; page++) {
    const url = new URL('https://brapi.dev/api/quote/list')
    url.search = new URLSearchParams({
      limit: String(pageSize),
      page: String(page),
      sortBy: 'name',
      sortOrder: 'asc',
    })
    const result = pageSchema.parse(
      JSON.parse(Buffer.from(await readSource(url.href)).toString('utf8')),
    )
    expected ??= result.totalCount
    if (
      result.currentPage !== page ||
      result.totalCount !== expected ||
      result.totalPages !== Math.ceil(expected / result.itemsPerPage) ||
      result.hasNextPage !== page < result.totalPages
    ) {
      throw new Error('A paginação da brapi mudou durante a coleta.')
    }
    for (const asset of result.stocks) {
      if (rows.has(asset.stock)) throw new Error('Ticker repetido na paginação: ' + asset.stock)
      const kind = kinds.get(asset.subType ?? asset.type)
      if (!kind)
        throw new Error('Classe de ativo não reconhecida: ' + (asset.subType ?? asset.type))
      rows.set(
        asset.stock,
        listing.parse({
          symbol: asset.stock,
          name: asset.name?.trim() || asset.stock,
          kind,
          sector: asset.sector?.trim() || undefined,
        }),
      )
    }
    if (!result.hasNextPage) break
  }
  if (rows.size !== expected) throw new Error('Catálogo brapi incompleto.')
  return rows
}

async function loadDaily(day, symbols) {
  const url = archive + 'COTAHIST_D' + day.split('-').reverse().join('') + '.ZIP'
  const response = await fetch(url, { signal: AbortSignal.timeout(35_000) })
  if (response.status === 404) return
  if (!response.ok) throw new Error('COTAHIST ' + day + ': HTTP ' + response.status)
  const sessions = parseCotahist(new Uint8Array(await response.arrayBuffer()), (symbol) =>
    symbols.has(symbol),
  )
  if (sessions.size !== 1 || !sessions.has(day))
    throw new Error('Arquivo diário com data inesperada: ' + day)
  return sessions.get(day)
}

async function loadPrices(symbols) {
  const days = new Map()
  for (let i = 1; i <= 12; i++) {
    const day = daysAgo(i)
    const weekday = new Date(day + 'T12:00:00Z').getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const batch = await loadDaily(day, symbols)
    if (batch) days.set(day, batch)
  }
  const latest = [...days.keys()].sort().at(-1)
  if (!latest || latest < daysAgo(7))
    throw new Error('Nenhum pregão recente disponível no COTAHIST.')
  if (!history) return days
  const first = daysAgo(385)
  for (let year = Number(first.slice(0, 4)); year <= Number(runDay.slice(0, 4)); year++) {
    const filename = 'COTAHIST_A' + year + '.ZIP'
    const source = process.env.B3_HISTORY_DIRECTORY
      ? join(process.env.B3_HISTORY_DIRECTORY, filename)
      : archive + filename
    const sessions = parseCotahist(await readSource(source), (symbol) => symbols.has(symbol), first)
    for (const [day, batch] of sessions) if (day < runDay && !days.has(day)) days.set(day, batch)
  }
  return days
}

const catalog = await loadCatalog()
const sessions = await loadPrices(catalog)
const ordered = [...sessions.keys()].sort()
const bySymbol = new Map()
const byIsin = new Map()
for (const day of ordered) {
  if (day < daysAgo(35)) continue
  for (const { symbol, isin } of sessions.get(day).values()) {
    bySymbol.set(symbol, isin)
    byIsin.set(isin, symbol)
  }
}
const listings = [...catalog.values()].map((asset) => {
  const isin = bySymbol.get(asset.symbol)
  return byIsin.get(isin) === asset.symbol ? { ...asset, isin } : asset
})
const matched = listings.filter((asset) => asset.isin).length
if (matched < 100) throw new Error('Poucos tickers associados ao COTAHIST.')
console.log(
  'Catálogo: %d ativos, %d ISINs, %d pregões até %s.',
  listings.length,
  matched,
  ordered.length,
  ordered.at(-1),
)
if (dryRun) process.exit(0)

const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error('Configure as credenciais do Supabase.')
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
async function rpc(name, params) {
  const { data, error } = await db.rpc(name, params)
  if (error) throw new Error(name + ': ' + error.message)
  return data
}
const result = await rpc('sync_brapi_catalog', { snapshot_day: runDay, listings })
console.log(
  'Cadastro processado: %d, ISINs confirmados: %d, conflitos preservados: %d.',
  result.catalog,
  result.isins.length,
  result.conflicts,
)
const allowed = new Set(result.isins)
const previous = new Map()
let imported = 0
for (const [index, day] of ordered.entries()) {
  const batch = []
  for (const { symbol, ...row } of sessions.get(day).values()) {
    if (!allowed.has(row.isin) || byIsin.get(row.isin) !== symbol) continue
    const prior = previous.get(row.isin)
    batch.push({
      ...row,
      previous_close: prior?.distribution === row.distribution ? prior.close : null,
    })
    previous.set(row.isin, row)
  }
  if (batch.length < 20) throw new Error('Lote incompleto para o pregão de ' + day)
  imported += await rpc('sync_b3_prices', { session_day: day, prices: batch })
  if (day === ordered.at(-1) || index % 30 === 0) {
    console.log('Pregão %s publicado; %d preços processados.', day, imported)
  }
}
