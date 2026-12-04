import { supabase } from '@/client'
import { incomeKinds, type EntryKind } from '@/domain'
import type { Database, Tables } from '@/database.types'

export type PortfolioEntry = Tables<'portfolio_entries'>
export type IncomeSummary = Database['public']['Functions']['portfolio_income']['Returns']
export type HistoricalMonth =
  Database['public']['Functions']['portfolio_history']['Returns'][number]
export type LedgerKind = EntryKind | 'income' | ''
export interface LedgerFilters {
  assetId: string
  kind: LedgerKind
  from: string
  through: string
}

export const blankFilters: LedgerFilters = { assetId: '', kind: '', from: '', through: '' }

export function shiftMonth(month: string, offset: number) {
  const date = new Date(month.slice(0, 7) + '-01T12:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 10)
}

export function lastDayOfMonth(month: string) {
  const date = new Date(shiftMonth(month, 1) + 'T12:00:00Z')
  date.setUTCDate(0)
  return date.toISOString().slice(0, 10)
}

export async function readPositions(signal: AbortSignal) {
  if (!supabase) throw new Error('Carteira indisponível.')
  const results = []
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase
      .rpc('portfolio_positions')
      .order('instrument_id')
      .range(start, start + 999)
      .abortSignal(signal)
    if (error) throw error
    results.push(...data)
    if (data.length < 1000) return results
  }
}

export async function readLedger(
  filters: LedgerFilters,
  page: number,
  pageSize: number,
  signal: AbortSignal,
) {
  if (!supabase) throw new Error('Lançamentos indisponíveis.')
  const query = supabase.from('portfolio_entries').select('*', { count: 'exact' })
  if (filters.assetId) query.eq('instrument_id', filters.assetId)
  if (filters.kind === 'income') query.in('entry_type', incomeKinds)
  else if (filters.kind) query.eq('entry_type', filters.kind)
  if (filters.from) query.gte('entry_date', filters.from)
  if (filters.through) query.lte('entry_date', filters.through)

  const result = await query
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1)
    .abortSignal(signal)
  if (page && result.status === 416) return { entries: [], count: result.count ?? 0 }
  if (result.error) throw result.error
  return { entries: result.data, count: result.count ?? result.data.length }
}

export async function readIncome(from: string, through: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Proventos indisponíveis.')
  const { data, error } = await supabase
    .rpc('portfolio_income', { period_start: from, period_end: through })
    .abortSignal(signal)
  if (error) throw error
  return data
}

export async function readHistory(endMonth: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Evolução patrimonial indisponível.')
  const { data, error } = await supabase
    .rpc('portfolio_history', { end_month: endMonth })
    .abortSignal(signal)
  if (error) throw error
  return data
}
