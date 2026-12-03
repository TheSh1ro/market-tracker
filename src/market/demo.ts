import type { Asset, AssetKind } from '@/domain'

const rows: [string, string, AssetKind, number, number][] = [
  ['VALE3', 'Vale', 'stock', 64.27, 3.48],
  ['PETR4', 'Petrobras', 'stock', 38.42, 2.65],
  ['WEGE3', 'WEG', 'stock', 46.18, 2.31],
  ['ITUB4', 'Itaú Unibanco', 'stock', 36.85, 1.72],
  ['HGLG11', 'Pátria Log', 'fii', 162.54, 1.23],
  ['BOVA11', 'iShares Ibovespa', 'etf', 136.38, 1.12],
  ['XPML11', 'XP Malls', 'fii', 104.12, 0.92],
  ['AAPL34', 'Apple', 'bdr', 58.61, 0.84],
  ['BBAS3', 'Banco do Brasil', 'stock', 24.2, -1.34],
  ['TAEE11', 'Taesa', 'unit', 35.17, -0.26],
  ['IVVB11', 'iShares S&P 500', 'etf', 360.14, -0.48],
]
export const demoAssets: Asset[] = rows.map(([symbol, name, kind, close, change_pct], index) => ({
  id: symbol,
  issuer_id: null,
  symbol,
  name,
  kind,
  close,
  change_pct,
  active: true,
  session_date: '2026-11-30',
  source: 'Demonstração',
  volume: Math.round(4_300_000 / (index + 1)),
  is_latest_session: true,
  benchmark: symbol === 'BOVA11' ? 'Ibovespa' : null,
}))
