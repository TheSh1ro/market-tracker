import { z } from 'zod'
import type { Asset } from '@/domain'

export const closingQuoteSchema = z.object({
  symbol: z.string().regex(/^[A-Z0-9]{1,16}$/),
  session_date: z.iso.date(),
  close: z.number().positive(),
  change_pct: z.number().nullable(),
})
export type ClosingQuote = z.infer<typeof closingQuoteSchema>
export const closingQuotesSchema = z.array(closingQuoteSchema)
export const capitalAgoraSource = 'B3 · Capital Agora'
export const capitalAgoraUrl = 'https://capitalagora.com.br/api'

export function applyClosingQuotes(assets: Asset[], quotes: ClosingQuote[]) {
  const bySymbol = new Map(quotes.map((quote) => [quote.symbol, quote]))
  const merged = assets.map((asset) => {
    const quote = bySymbol.get(asset.symbol)
    if (
      !asset.active ||
      !quote ||
      (asset.session_date && asset.session_date >= quote.session_date)
    ) {
      return asset
    }
    return { ...asset, ...quote, source: capitalAgoraSource, volume: null }
  })
  const latest = merged.reduce(
    (date, asset) => (asset.session_date && asset.session_date > date ? asset.session_date : date),
    '',
  )
  return merged.map((asset) => ({
    ...asset,
    is_latest_session: latest !== '' && asset.session_date === latest,
  }))
}
