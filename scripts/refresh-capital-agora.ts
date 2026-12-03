import { readFile, writeFile } from 'node:fs/promises'
import { z } from 'zod'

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

if (import.meta.main) {
  const file = new URL('../src/market/capital-agora-snapshot.json', import.meta.url)
  const prior = JSON.parse(await readFile(file, 'utf8')) as Awaited<
    ReturnType<typeof fetchCapitalClosing>
  >[]
  const rows = await Promise.all(symbols.map((symbol) => fetchCapitalClosing(symbol)))
  const previousBySymbol = new Map(prior.map((quote) => [quote.symbol, quote]))
  const latest = rows.map((row) => {
    const previous = previousBySymbol.get(row.symbol)
    return previous && previous.session_date > row.session_date ? previous : row
  })
  await writeFile(file, JSON.stringify(latest, null, 2) + '\n')
  console.log(latest.map((row) => row.symbol + ' · ' + row.session_date).join('\n'))
}
