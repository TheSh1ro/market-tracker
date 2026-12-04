import { z } from 'zod'

export const assetKinds = ['stock', 'unit', 'fii', 'fiagro', 'etf', 'bdr', 'fund'] as const
export type AssetKind = (typeof assetKinds)[number]
export const kindLabels: Record<AssetKind, string> = {
  stock: 'Ação',
  unit: 'Unit',
  fii: 'FII',
  fiagro: 'FIAGRO',
  fund: 'Fundo listado',
  etf: 'ETF',
  bdr: 'BDR',
}
export interface Asset {
  id: string
  issuer_id: string | null
  symbol: string
  name: string
  kind: AssetKind
  active: boolean
  close: number | null
  change_pct: number | null
  volume: number | null
  session_date: string | null
  source: string | null
  is_latest_session: boolean | null
  benchmark: string | null
  sector?: string | null
}

export const entryLabels = {
  opening: 'Posição inicial',
  buy: 'Compra',
  sell: 'Venda',
  dividend: 'Dividendo',
  jcp: 'Juros sobre capital próprio',
  distribution: 'Rendimento',
} as const
export type EntryKind = keyof typeof entryLabels
export const isTrade = (kind: EntryKind) => kind === 'opening' || kind === 'buy' || kind === 'sell'
export const incomeKinds = ['dividend', 'jcp', 'distribution'] as const
export interface EntryInput {
  id: string
  assetId: string
  kind: EntryKind
  date: string
  quantity: string
  price: string
  fees: string
  income: string
}
export interface Position {
  instrument_id: string
  quantity: string
  cost: string
  realized: string
  income: string
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 8 })
const percent = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
})
const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const weightFormat = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 })
export const money = (value: number | null) => (value === null ? '—' : brl.format(value))
const fractionalQuote = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 8,
})
export const quotePrice = (value: number | null) =>
  value !== null && value > 0 && value < 0.01 ? fractionalQuote.format(value) : money(value)

export const units = (value: number | string) => number.format(Number(value))
export const pct = (value: number | null) => (value === null ? '—' : percent.format(value) + '%')
export const dateLabel = (value: string | null) =>
  value ? day.format(new Date(value + 'T12:00:00Z')) : '—'
export const monthLabel = (value: string) =>
  month.format(new Date(value.slice(0, 7) + '-01T12:00:00Z'))
export const weightLabel = (value: number | null) =>
  value === null ? '—' : weightFormat.format(value)
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())

export function parseDecimal(value: string, scale: number, required = true) {
  const text = value.trim()
  if (!text && !required) return '0'
  const normalized = text.replace(',', '.')
  if (!new RegExp('^\\d{1,14}(?:\\.\\d{1,' + scale + '})?$').test(normalized)) {
    throw new Error('Informe um número válido, sem separador de milhares.')
  }
  return normalized
}

export function validateEntry(entry: EntryInput) {
  if (!entry.assetId) throw new Error('Selecione o ativo.')
  if (!z.iso.date().safeParse(entry.date).success || entry.date > today()) {
    throw new Error('Informe uma data de lançamento até hoje.')
  }
  const trade = isTrade(entry.kind)
  const quantity = trade ? parseDecimal(entry.quantity, 8) : null
  const price = trade ? parseDecimal(entry.price, 8) : null
  const income = trade ? null : parseDecimal(entry.income, 2)
  const fees = trade && entry.kind !== 'opening' ? parseDecimal(entry.fees, 2, false) : '0'
  if ([quantity, price, income].some((value) => value !== null && Number(value) <= 0)) {
    throw new Error('Quantidade e valores obrigatórios devem ser maiores que zero.')
  }
  return {
    entry_id: entry.id,
    asset_id: entry.assetId,
    kind: entry.kind,
    trade_date: entry.date,
    units: quantity,
    price,
    charges: fees,
    income_value: income,
  }
}

export function entryTotal(
  kind: EntryKind,
  quantity: number,
  price: number,
  fees: number,
  income: number,
) {
  if (!isTrade(kind)) return income
  const gross = quantity * price
  if (kind === 'opening') return gross
  return kind === 'buy' ? gross + fees : gross - fees
}

export function entryPreview(entry: EntryInput) {
  try {
    const trade = isTrade(entry.kind)
    const quantity = trade ? Number(parseDecimal(entry.quantity, 8)) : 0
    const price = trade ? Number(parseDecimal(entry.price, 8)) : 0
    const fees = trade && entry.kind !== 'opening' ? Number(parseDecimal(entry.fees, 2, false)) : 0
    const income = trade ? 0 : Number(parseDecimal(entry.income, 2))
    if (trade ? quantity <= 0 || price <= 0 : income <= 0) return null
    const total = entryTotal(entry.kind, quantity, price, fees, income)
    return total >= 0 ? total : null
  } catch {
    return null
  }
}

export function positionMetrics(position: Position, asset?: Asset) {
  const quantity = Number(position.quantity)
  const cost = Number(position.cost)
  const value = quantity === 0 ? 0 : asset?.close == null ? null : quantity * asset.close
  const gain = value === null ? null : value - cost
  return {
    quantity,
    cost,
    average: quantity > 0 ? cost / quantity : null,
    value,
    gain,
    gainPercent: gain !== null && cost > 0 ? (gain / cost) * 100 : null,
    realized: Number(position.realized),
    income: Number(position.income),
  }
}

export function summarize(positions: Position[], assets: Asset[]) {
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  const open = positions.filter((position) => Number(position.quantity) > 0)
  const rows = open.map((position) => {
    const asset = byId.get(position.instrument_id)
    return { id: position.instrument_id, asset, ...positionMetrics(position, asset) }
  })
  const sum = <T>(items: T[], select: (item: T) => number) =>
    items.reduce((total, item) => total + select(item), 0)
  const priced = rows.filter((row) => row.value !== null)
  const allocation = new Map<AssetKind, number>()
  for (const row of priced) {
    if (row.asset)
      allocation.set(row.asset.kind, (allocation.get(row.asset.kind) ?? 0) + (row.value ?? 0))
  }
  return {
    rows,
    allocation,
    missing: rows.length - priced.length,
    value: sum(priced, (row) => row.value ?? 0),
    cost: sum(positions, (row) => Number(row.cost)),
    gain: sum(priced, (row) => row.gain ?? 0),
    realized: sum(positions, (row) => Number(row.realized)),
    income: sum(positions, (row) => Number(row.income)),
  }
}

export function safeReturn(value: string | null | undefined) {
  return value && /^\/(?:carteira|mercado(?:\/[A-Z0-9]+)?)(?:\?fixar=1)?$/.test(value)
    ? value
    : '/mercado'
}
