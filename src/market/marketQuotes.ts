import type { Asset } from '@/domain'
import type { Bar } from './api'

const baseUrl = 'https://brapi.dev/api/quote'
const intervalMs = 15 * 60_000
const hourMs = 60 * 60_000
const dayMs = 24 * hourMs
export const quoteRefreshMs = intervalMs
const sessionDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
const tradeTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
})

interface Listing {
  stock: string
  close: number | null
  change: number | null
  volume: number | null
}

interface Intraday {
  symbol: string
  regularMarketPrice: number
  regularMarketTime: string
  regularMarketChangePercent: number | null
  historicalDataPrice?: { date: number; close: number | null }[]
}

interface Quote {
  price: number
  day: string
  time?: string
  listReference?: { at: number; source: boolean }
  changeDay: number | null
  changeHour: number | null
}

export interface MarketSnapshot {
  listed: Map<string, Quote>
  timed: Map<string, Quote>
  observedAt: number
}

async function fetchQuote(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error('Cotação temporariamente indisponível')
  return response
}

async function listQuotes() {
  const quotes = new Map<string, Quote>()
  for (let page = 1; ; page++) {
    const response = await fetchQuote(
      baseUrl + '/list?limit=2000&sortBy=name&sortOrder=asc&page=' + page,
    )
    const data: { stocks: Listing[]; hasNextPage: boolean; requestedAt?: string } =
      await response.json()
    const modifiedAt = Date.parse(response.headers.get('Last-Modified') ?? data.requestedAt ?? '')
    const source = Number.isFinite(modifiedAt)
    const at = source ? modifiedAt : Date.now()
    const day = sessionDate.format(at)
    for (const row of data.stocks) {
      if (positive(row.close) && positive(row.volume)) {
        quotes.set(row.stock, {
          price: row.close,
          day,
          listReference: { at, source },
          changeDay: numeric(row.change),
          changeHour: null,
        })
      }
    }
    if (!data.hasNextPage) return quotes
  }
}

async function timedQuotes() {
  // These four tickers have a public intraday feed without an API key.
  const response = await fetchQuote(baseUrl + '/PETR4,VALE3,ITUB4,MGLU3?range=1d&interval=15m')
  const data: { results: Intraday[] } = await response.json()
  const quotes = new Map<string, Quote>()
  for (const row of data.results) {
    const timestamp = Date.parse(row.regularMarketTime)
    if (!positive(row.regularMarketPrice) || !Number.isFinite(timestamp)) continue
    const day = sessionDate.format(timestamp)
    const target = timestamp - hourMs
    const base = row.historicalDataPrice?.find((bar) => {
      const end = bar.date * 1000 + intervalMs
      return (
        Number.isFinite(end) &&
        end <= target &&
        end > target - intervalMs &&
        sessionDate.format(end) === day &&
        positive(bar.close)
      )
    })
    quotes.set(row.symbol, {
      price: row.regularMarketPrice,
      day,
      time: tradeTime.format(timestamp),
      changeDay: numeric(row.regularMarketChangePercent),
      changeHour: positive(base?.close) ? change(row.regularMarketPrice, base.close) : null,
    })
  }
  return quotes
}

let cached: MarketSnapshot | undefined
let refreshing: Promise<MarketSnapshot> | undefined

export async function marketSnapshot(): Promise<MarketSnapshot> {
  const observedAt = Date.now()
  if (cached && observedAt - cached.observedAt < quoteRefreshMs) return cached
  if (refreshing) return refreshing
  refreshing = Promise.allSettled([listQuotes(), timedQuotes()])
    .then(([listed, timed]) => {
      cached = {
        observedAt,
        listed: listed.status === 'fulfilled' ? listed.value : new Map(),
        timed: timed.status === 'fulfilled' ? timed.value : new Map(),
      }
      return cached
    })
    .finally(() => {
      refreshing = undefined
    })
  return refreshing
}

export function offsetDay(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * dayMs).toISOString().slice(0, 10)
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function change(price: number, base: number) {
  return (price / base - 1) * 100
}

function newerQuote(asset: Asset, latest: string | null, snapshot: MarketSnapshot | undefined) {
  if (!asset.active || !snapshot) return undefined
  const timed = snapshot.timed.get(asset.symbol)
  if (
    timed &&
    (!latest || timed.day >= latest) &&
    (!asset.session_date || timed.day > asset.session_date)
  ) {
    return timed
  }
  const listed = snapshot.listed.get(asset.symbol)
  if (!listed || (asset.session_date && listed.day <= asset.session_date)) return undefined
  if (!asset.session_date || asset.close === null) return listed
  const weekday = new Date(listed.day).getUTCDay()
  const sessionStart = Date.parse(listed.day + 'T10:00:00-03:00')
  // The list has no per-asset timestamp. Only replace a dated close if the provider's
  // day change agrees with our most recent closing price (allowing for rounding).
  if (
    asset.session_date === latest &&
    weekday > 0 &&
    weekday < 6 &&
    (listed.listReference?.at ?? snapshot.observedAt) >= sessionStart &&
    positive(asset.close) &&
    listed.changeDay !== null &&
    Math.abs(change(listed.price, asset.close) - listed.changeDay) <= 0.011
  )
    return listed
}

function priceReference(quote: Quote | undefined, closingDay: string | null) {
  const day = quote?.day ?? closingDay
  if (!day) return undefined
  const date = day.split('-').reverse().join('/')
  const shortDate = date.slice(0, 5)
  const currentDay = day === sessionDate.format(Date.now())
  if (quote?.time) {
    return {
      label: currentDay ? quote.time : shortDate + ' ' + quote.time,
      title: 'Cotação de ' + date + ' às ' + quote.time + ' (Brasília)',
    }
  }
  if (quote?.listReference) {
    const { at, source } = quote.listReference
    const time = tradeTime.format(at)
    return {
      label: currentDay ? time : shortDate + ' ' + time,
      title:
        (source ? 'Atualização da lista da brapi em ' : 'Consulta à brapi em ') +
        date +
        ' às ' +
        time +
        ' (Brasília)',
    }
  }
  return { label: 'Fech. ' + shortDate, title: 'Fechamento de ' + date }
}

export function marketRow(
  asset: Asset,
  latest: string | null,
  snapshot: MarketSnapshot | undefined,
  bars: Bar[],
) {
  const quote = newerQuote(asset, latest, snapshot)
  const price = quote?.price ?? asset.close
  const day = quote?.day ?? asset.session_date
  const cutoff = day && offsetDay(day, -7)
  const validBars = bars.filter((bar) => positive(bar.close) && (!day || bar.session_date <= day))
  const base = cutoff && validBars.filter((bar) => bar.session_date <= cutoff).at(-1)
  const recent = cutoff ? validBars.filter((bar) => bar.session_date >= cutoff) : []
  if (day && positive(price) && recent.at(-1)?.session_date !== day) {
    // An untimed list price is only dated in the series when tied to a known B3 close.
    if (!quote || quote.time || (asset.session_date === latest && latest !== null)) {
      recent.push({ session_date: day, close: price })
    }
  }
  return {
    asset,
    price,
    quote,
    reference: priceReference(quote, asset.session_date),
    changeHour: quote?.changeHour ?? null,
    changeDay: quote ? quote.changeDay : asset.change_pct,
    changeWeek:
      cutoff && base && positive(price) && base.session_date >= offsetDay(cutoff, -4)
        ? change(price, base.close)
        : null,
    recent,
  }
}
