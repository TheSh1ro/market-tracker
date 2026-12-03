import { describe, expect, it } from 'vitest'
import { applyClosingQuotes, capitalAgoraSource } from '@/market/closingQuotes'
import { demoAssets } from '@/market/demo'
import { fetchCapitalClosing } from '../../scripts/refresh-capital-agora'

describe('Fechamentos da Capital Agora', () => {
  it('usa a data e a variação fornecidas pela fonte', async () => {
    const quote = await fetchCapitalClosing('PETR4', async () =>
      Response.json({
        ticker: 'PETR4',
        data: '2026-11-27',
        preco: 42.14,
        variacoes: { dia: -2.43 },
        volume_medio_30: 20,
      }),
    )
    expect(quote).toEqual({
      symbol: 'PETR4',
      session_date: '2026-11-27',
      close: 42.14,
      change_pct: -2.43,
    })
  })

  it('rejeita um símbolo divergente do solicitado', async () => {
    await expect(
      fetchCapitalClosing('PETR4', async () =>
        Response.json({
          ticker: 'PETR3',
          data: '2026-11-27',
          preco: 42.14,
          variacoes: { dia: null },
        }),
      ),
    ).rejects.toThrow('Cotação inválida para PETR4')
  })

  it('preserva o fechamento mais novo e não atribui volume à fonte que não o publica', () => {
    const quotes = [
      { symbol: 'PETR4', session_date: '2026-12-01', close: 42.14, change_pct: -2.43 },
    ]
    const merged = applyClosingQuotes(demoAssets, quotes)
    expect(merged.find((row) => row.symbol === 'PETR4')).toMatchObject({
      source: capitalAgoraSource,
      volume: null,
      is_latest_session: true,
    })
    expect(merged.find((row) => row.symbol === 'VALE3')).toMatchObject({ is_latest_session: false })
    expect(
      applyClosingQuotes(merged, [{ ...quotes[0]!, session_date: '2026-11-27', close: 1 }]),
    ).toEqual(merged)
  })
})
