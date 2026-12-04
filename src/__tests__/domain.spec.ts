import { describe, expect, it } from 'vitest'
import {
  entryPreview,
  parseDecimal,
  safeReturn,
  summarize,
  validateEntry,
  type EntryKind,
} from '@/domain'
import { demoAssets } from '@/market/demo'

describe('Formulário da carteira', () => {
  it('aceita vírgula decimal e preserva precisão', () => {
    expect(parseDecimal('10,12345678', 8)).toBe('10.12345678')
    expect(() => parseDecimal('1.000,25', 2)).toThrow('Informe um número válido')
  })
  it('envia somente os valores aplicáveis ao provento', () => {
    expect(
      validateEntry({
        id: '1',
        assetId: '2',
        kind: 'jcp',
        date: '2026-01-01',
        quantity: '10',
        price: '70',
        fees: '4',
        income: '12,25',
      }),
    ).toMatchObject({ units: null, price: null, charges: '0', income_value: '12.25' })
  })
  it('calcula valor, preço médio e ganho em aberto', () => {
    const result = summarize(
      [{ instrument_id: 'VALE3', quantity: '10', cost: '500', realized: '35', income: '25' }],
      demoAssets,
    )
    expect(result.rows[0]?.average).toBe(50)
    expect(result.value).toBeCloseTo(642.7)
    expect(result.gain).toBeCloseTo(142.7)
    expect([result.realized, result.income]).toEqual([35, 25])
  })
  it.each([
    ['opening', 300],
    ['buy', 302],
    ['sell', 298],
    ['dividend', 5.25],
    ['jcp', 5.25],
    ['distribution', 5.25],
  ] satisfies [EntryKind, number][])('antecipa o total de %s', (kind, expected) => {
    expect(
      entryPreview({
        id: '',
        assetId: '',
        kind,
        date: '',
        quantity: '10',
        price: '30,00',
        fees: '2',
        income: '5,25',
      }),
    ).toBe(expected)
  })
  it('rejeita redirecionamento externo', () => {
    expect(safeReturn('//evil.example')).toBe('/mercado')
    expect(safeReturn('/mercado/PETR4?fixar=1')).toBe('/mercado/PETR4?fixar=1')
  })
})
