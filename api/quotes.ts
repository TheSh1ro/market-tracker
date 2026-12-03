import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import snapshot from './capital-agora-snapshot.json' with { type: 'json' }

const symbols = [
  'BBAS3',
  'HGLG11',
  'ITUB4',
  'PETR3',
  'PETR4',
  'TAEE11',
  'VALE3',
  'WEGE3',
  'XPML11',
] as const
const capitalResponse = z.object({
  ticker: z.string(),
  data: z.iso.date(),
  preco: z.number().positive(),
  variacoes: z.object({ dia: z.number().nullable() }),
})
const source = 'https://www.capitalagora.com.br/api/ativo/'

export async function fetchCapitalClosing(symbol: string, fetcher = fetch) {
  const response = await fetcher(new URL(encodeURIComponent(symbol), source), {
    signal: AbortSignal.timeout(6500),
  })
  if (!response.ok) throw new Error('Upstream HTTP ' + response.status + ' para ' + symbol)
  const quote = capitalResponse.parse(await response.json())
  const currentDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(),
  )
  if (quote.ticker !== symbol || quote.data > currentDay)
    throw new Error('Cotação inválida para ' + symbol)
  return { symbol, session_date: quote.data, close: quote.preco, change_pct: quote.variacoes.dia }
}

export default async function quotes(request: IncomingMessage, response: ServerResponse) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (request.method !== 'GET') {
    response.statusCode = 405
    response.setHeader('Allow', 'GET')
    response.end(JSON.stringify({ error: 'Método indisponível.' }))
    return
  }
  const settled = await Promise.allSettled(symbols.map((symbol) => fetchCapitalClosing(symbol)))
  const available = settled.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : [],
  )
  if (!available.length) {
    console.warn(
      'Fechamentos Capital Agora',
      settled.map((result) =>
        result.status === 'rejected' ? String(result.reason?.cause ?? result.reason) : 'OK',
      ),
    )
  }
  const current = new Map(available.map((quote) => [quote.symbol, quote]))
  const prices = snapshot.map((confirmed) => {
    const remote = current.get(confirmed.symbol)
    return remote && remote.session_date >= confirmed.session_date ? remote : confirmed
  })
  response.setHeader('Cache-Control', 'public, max-age=300')
  response.setHeader(
    'Vercel-CDN-Cache-Control',
    available.length === symbols.length
      ? 'public, s-maxage=1800, stale-while-revalidate=3600'
      : 'public, s-maxage=300, stale-while-revalidate=1800',
  )
  response.end(JSON.stringify(prices))
}
