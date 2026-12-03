import { expect, test } from '@playwright/test'

const user = {
  id: '6f091562-f05a-47f6-8efa-61701d155281',
  aud: 'authenticated',
  email: 'test@example.com',
}
const asset = {
  id: 'a83da039-e974-4101-bbf0-ca0aa2e9377a',
  symbol: 'PETR4',
  name: 'Petrobras',
  kind: 'stock',
  close: 120,
  change_pct: 4,
  volume: 5000,
  session_date: '2026-11-20',
  source: 'Fixture',
  is_latest_session: true,
  active: true,
}
async function fixtures(page, signedIn = false) {
  let pinned = false
  let entries = []
  if (signedIn) {
    await page.addInitScript((account) => {
      localStorage.setItem(
        'sb-market-tracker-test-auth-token',
        JSON.stringify({
          user: account,
          access_token: 'test-token',
          refresh_token: 'test-refresh',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        }),
      )
    }, user)
  }
  await page.route('**/api/quotes', (route) => route.fulfill({ json: [] }))
  await page.route('**/s3.tradingview.com/**', (route) => route.abort())
  await page.route('https://market-tracker-test.supabase.co/**', async (route) => {
    const request = route.request()
    const endpoint = new URL(request.url()).pathname.split('/').at(-1)
    let data = []
    if (endpoint === 'settings') data = { external: { google: true } }
    if (endpoint === 'market_assets') data = [asset]
    if (endpoint === 'daily_prices') data = [{ session_date: '2026-11-20', close: 120 }]
    if (endpoint === 'watchlist_items') {
      if (request.method() === 'POST') pinned = true
      if (request.method() === 'DELETE') pinned = false
      data = pinned ? [{ instrument_id: asset.id }] : []
    }
    if (endpoint === 'portfolio_entries') data = entries
    if (endpoint === 'save_portfolio_entry') {
      const input = request.postDataJSON()
      entries = entries.filter((item) => item.id !== input.entry_id)
      if (!input.remove_entry)
        entries.unshift({
          id: input.entry_id,
          instrument_id: asset.id,
          entry_type: input.kind,
          entry_date: input.trade_date,
          quantity: input.units,
          unit_price: input.price,
          fees: input.charges,
          cash_amount: input.income_value,
        })
      data = input.entry_id
    }
    if (endpoint === 'portfolio_positions' && entries.length) {
      const qty = entries.reduce(
        (sum, item) => sum + Number(item.quantity ?? 0) * (item.entry_type === 'sell' ? -1 : 1),
        0,
      )
      const dividends = entries.reduce((sum, item) => sum + Number(item.cash_amount ?? 0), 0)
      data = [
        {
          instrument_id: asset.id,
          quantity: String(qty),
          cost: String(qty * 100),
          realized: '0',
          income: String(dividends),
        },
      ]
    }
    await route.fulfill({ json: data })
  })
}

test('visitante pesquisa, abre histórico e encontra o login ao fixar', async ({ page }) => {
  await fixtures(page)
  await page.goto('/mercado')
  await page.getByRole('searchbox', { name: 'Buscar ativo' }).fill('Petrobras')
  await page.getByRole('link', { name: 'PETR4 Petrobras', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'PETR4' })).toBeVisible()
  await page.getByRole('button', { name: 'Fechamentos' }).click()
  await expect(page.getByRole('img', { name: 'Evolução dos preços de fechamento' })).toBeVisible()
  await page.getByRole('button', { name: 'Fixar ativo' }).click()
  await expect(page).toHaveURL(/\/login\?voltar=/)
  await expect(page.getByRole('button', { name: 'Continuar com Google' })).toBeEnabled()
})

test('conta fixa ativo e registra posição, venda e provento', async ({ page }) => {
  await fixtures(page, true)
  await page.goto('/mercado')
  await page.getByRole('button', { name: 'Fixar PETR4' }).click()
  await expect(page.getByRole('button', { name: 'Desafixar PETR4' })).toBeVisible()
  await page.getByRole('button', { name: 'Fixados' }).click()
  await expect(page.getByRole('link', { name: 'PETR4 Petrobras', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Minha carteira' }).click()
  await page.getByRole('button', { name: 'Cadastrar posição atual' }).click()
  const form = page.getByRole('dialog')
  await form.getByRole('combobox', { name: 'Ativo', exact: true }).selectOption(asset.id)
  await form.getByLabel('Quantidade').fill('10')
  await form.getByLabel('Preço médio (R$)').fill('100')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(page.getByRole('cell', { name: 'Posição inicial' })).toBeVisible()
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await form.getByRole('combobox', { name: 'Ativo', exact: true }).selectOption(asset.id)
  await form.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('sell')
  await form.getByLabel('Quantidade').fill('5')
  await form.getByLabel('Preço por unidade (R$)').fill('120')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(page.getByRole('cell', { name: 'Venda' })).toBeVisible()
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await form.getByRole('combobox', { name: 'Ativo', exact: true }).selectOption(asset.id)
  await form.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('dividend')
  await form.getByLabel('Valor líquido recebido (R$)').fill('25,01')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(page.getByRole('cell', { name: 'Dividendo' })).toBeVisible()
  await expect(page.getByText('Proventos recebidos').locator('..')).toContainText('25,01')
})

test('tema escuro persiste após recarregar', async ({ page }) => {
  await fixtures(page)
  await page.goto('/mercado')
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})
