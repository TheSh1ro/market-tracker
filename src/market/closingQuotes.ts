import type { Asset } from '@/domain'

interface ClosingQuote {
  symbol: string
  session_date: string
  close: number
  change_pct: number | null
}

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
