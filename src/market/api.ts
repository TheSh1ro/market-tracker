import { supabase } from '@/client'
import { assetKinds, type Asset, type AssetKind } from '@/domain'
import { demoAssets } from './demo'
import { applyClosingQuotes } from './closingQuotes'
import closingSnapshot from './capital-agora-snapshot.json'

export interface Bar {
  session_date: string
  close: number
}
export interface Fundamental {
  metric: string
  value: number
  period_end: string
  period_type: string
  source: string
  source_url: string | null
}

export function filterAssets(assets: Asset[], query: string, kind: AssetKind | 'all') {
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
  const needle = normalize(query.trim())
  const matches = assets.filter(
    (asset) =>
      (kind === 'all' || asset.kind === kind) &&
      (!needle || normalize(asset.symbol + ' ' + asset.name).includes(needle)),
  )
  if (!needle) return matches
  const rank = (asset: Asset) => {
    const ticker = normalize(asset.symbol)
    if (ticker === needle) return 0
    if (ticker.startsWith(needle)) return 1
    return 2
  }
  return matches.sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol))
}

export async function listAssets() {
  if (!supabase) return demoAssets
  const result: Asset[] = []
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase
      .from('market_assets')
      .select('*')
      .order('symbol')
      .range(start, start + 999)
    if (error) throw error
    for (const row of data) {
      if (
        !row.id ||
        !row.symbol ||
        !row.name ||
        !row.kind ||
        !assetKinds.includes(row.kind as AssetKind)
      )
        continue
      result.push({
        ...row,
        id: row.id,
        symbol: row.symbol,
        name: row.name,
        kind: row.kind as AssetKind,
        active: row.active ?? true,
      })
    }
    if (data.length < 1000) return applyClosingQuotes(result, closingSnapshot)
  }
}

export async function history(asset: Asset): Promise<Bar[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('daily_prices')
    .select('session_date,close')
    .eq('instrument_id', asset.id)
    .order('session_date', { ascending: false })
    .limit(252)
  if (error) throw error
  return data.reverse()
}

export async function recentHistory(
  ids: string[],
  from: string,
  through: string,
  signal: AbortSignal,
) {
  if (!supabase || !ids.length) return []
  const { data, error } = await supabase
    .from('daily_prices')
    .select('instrument_id,session_date,close')
    .in('instrument_id', ids)
    .gte('session_date', from)
    .lte('session_date', through)
    .order('session_date')
    .abortSignal(signal)
  if (error) throw error
  return data
}

export async function fundamentals(asset: Asset): Promise<Fundamental[]> {
  if (!supabase) return []
  const query = supabase
    .from('fundamental_observations')
    .select('metric,value,period_end,period_type,source,source_url')
  const result =
    asset.issuer_id && (asset.kind === 'stock' || asset.kind === 'unit')
      ? await query
          .eq('issuer_id', asset.issuer_id)
          .order('period_end', { ascending: false })
          .limit(36)
      : await query
          .eq('instrument_id', asset.id)
          .order('period_end', { ascending: false })
          .limit(36)
  if (result.error) throw result.error
  return result.data
}
