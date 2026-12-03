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
  session_date: '2026-12-01',
  source: 'Fixture',
  is_latest_session: true,
  active: true,
}
async function fixtures(page, signedIn = false, assets = [asset], quotes = {}) {
  let pinned = false
  let entries = []
  await page.route('https://brapi.dev/api/quote/**', (route) => {
    const list = route.request().url().includes('/list?')
    return route.fulfill({
      headers: list && quotes.listModifiedAt ? { 'Last-Modified': quotes.listModifiedAt } : {},
      json: list
        ? { stocks: quotes.listed ?? [], hasNextPage: false }
        : { results: quotes.timed ?? [] },
    })
  })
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
  await page.route('**/s3.tradingview.com/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `(() => { const host = document.currentScript?.parentElement; if (!host) return;
      host.style.height = '100%';
      const frame = document.createElement('iframe');
      frame.title = 'advanced chart TradingView widget';
      frame.style.height = '100%';
      host.append(frame); })();`,
    }),
  )
  await page.route('https://market-tracker-test.supabase.co/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const endpoint = url.pathname.split('/').at(-1)
    let data = []
    if (endpoint === 'settings') data = { external: { google: true } }
    if (endpoint === 'market_assets') data = assets
    if (endpoint === 'daily_prices') {
      data = url.searchParams.get('select').startsWith('instrument_id')
        ? (quotes.recent ?? [])
        : [
            { session_date: '2026-12-01', close: 120 },
            { session_date: '2026-11-30', close: 110 },
            { session_date: '2026-11-27', close: 100 },
          ]
    }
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

test('exibe cotações com atraso, janelas com dados e amplitude e reserva o espaço da scrollbar', async ({
  page,
}, testInfo) => {
  const day = '2026-12-02'
  const updated = '2026-12-03T17:34:00Z'
  const vale = { ...asset, id: 'vale', symbol: 'VALE3', name: 'Vale', close: 100, change_pct: -4 }
  const other = { ...asset, id: 'bbas', symbol: 'BBAS3', name: 'Banco do Brasil', change_pct: 0 }
  await page.clock.setFixedTime(new Date(updated))
  await fixtures(
    page,
    false,
    [asset, vale, other].map((item) => ({ ...item, session_date: day })),
    {
      listModifiedAt: 'Thu, 03 Dec 2026 17:29:00 GMT',
      listed: [
        { stock: 'VALE3', close: 103, change: 3, volume: 1500 },
        { stock: 'BBAS3', close: 55, change: 2, volume: 1500 },
      ],
      timed: [
        {
          symbol: 'PETR4',
          regularMarketPrice: 126,
          regularMarketChangePercent: 5,
          regularMarketTime: updated,
          historicalDataPrice: [{ date: Date.parse('2026-12-03T16:15:00Z') / 1000, close: 124 }],
        },
      ],
      recent: [
        { instrument_id: asset.id, session_date: '2026-11-26', close: 112 },
        { instrument_id: asset.id, session_date: '2026-11-30', close: 116 },
        { instrument_id: asset.id, session_date: day, close: 120 },
      ],
    },
  )
  const batched = page.waitForRequest(
    (request) =>
      request.url().includes('daily_prices') &&
      new URL(request.url()).searchParams.get('instrument_id')?.startsWith('in.'),
  )
  await page.goto('/mercado')
  const table = page.getByRole('table')
  for (const label of ['Preço', '1h', '24h', '7d', 'Gráfico 7d']) {
    await expect(table.getByRole('columnheader', { name: label, exact: true })).toBeVisible()
  }
  const petro = table.getByRole('row', { name: /PETR4/ })
  const valeRow = table.getByRole('row', { name: /VALE3/ })
  const otherRow = table.getByRole('row', { name: /BBAS3/ })
  await expect(petro).toContainText(/R\$\s126,00/)
  await expect(petro).toContainText('+1,61%')
  await expect(petro).toContainText('+5,00%')
  await expect(petro).toContainText('+12,50%')
  await expect(petro.getByRole('img', { name: 'Evolução do preço em 7 dias' })).toHaveCount(1)
  await expect(valeRow).toContainText(/R\$\s103,00/)
  await expect(valeRow.getByText('14:29', { exact: true })).toHaveAttribute(
    'title',
    'Atualização da lista da brapi em 03/12/2026 às 14:29 (Brasília)',
  )
  await expect(petro.getByText('14:34', { exact: true })).toBeVisible()
  await expect(valeRow.locator('.change').first()).toHaveText('—')
  await expect(otherRow).toContainText(/R\$\s120,00/)
  await expect(otherRow.getByText('Fech. 02/12', { exact: true })).toBeVisible()
  await expect(page.getByText('33% em alta')).toBeVisible()
  await expect(page.getByText('1 estável')).toBeVisible()
  expect(new URL((await batched).url()).searchParams.get('instrument_id')).toContain('vale')
  const overflow = await page.evaluate(() => {
    const page = document.querySelector('.page-scroll')
    const table = document.querySelector('.table-scroll')
    return {
      gutter: getComputedStyle(page).scrollbarGutter,
      headerWidth: document.querySelector('.header').getBoundingClientRect().width,
      viewportWidth: document.documentElement.clientWidth,
      page: page.scrollWidth - page.clientWidth,
      table: table.scrollWidth - table.clientWidth,
    }
  })
  expect(overflow.gutter).toBe('stable')
  expect(overflow.headerWidth).toBe(overflow.viewportWidth)
  expect(overflow.page).toBeLessThanOrEqual(0)
  if (testInfo.project.name === 'mobile') expect(overflow.table).toBeGreaterThan(0)
  else expect(overflow.table).toBe(0)

  const order = page.getByRole('combobox', { name: 'Ordenar por' })
  const price = table.getByRole('columnheader', { name: 'Preço', exact: true })
  await price.getByRole('button').click()
  await expect(order).toHaveValue('price:desc')
  await expect(price).toHaveAttribute('aria-sort', 'descending')
  await expect(table.locator('th[aria-sort]')).toHaveCount(1)
  await expect(table.getByRole('row').nth(1)).toContainText('PETR4')
  await price.getByRole('button').click()
  await expect(order).toHaveValue('price:asc')
  await expect(table.getByRole('row').nth(1)).toContainText('VALE3')
  await order.selectOption('changeWeek:asc')
  await expect(table.getByRole('columnheader', { name: '7d', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await expect(table.locator('th[aria-sort]')).toHaveCount(1)
  await expect(table.getByRole('row').nth(1)).toContainText('PETR4')
  const ticker = table.getByRole('columnheader', { name: 'Ticker', exact: true })
  await ticker.getByRole('button').click()
  await expect(order).toHaveValue('ticker:asc')
  await expect(table.getByRole('row').nth(1)).toContainText('BBAS3')
  await ticker.getByRole('button').click()
  await expect(order).toHaveValue('ticker:desc')
  await expect(table.getByRole('row').nth(1)).toContainText('VALE3')
  await order.selectOption('ticker:asc')
  await expect(ticker).toHaveAttribute('aria-sort', 'ascending')
  await expect(table.locator('th[aria-sort]')).toHaveCount(1)
})

test('conta fixa ativo e registra posição, venda e provento', async ({ page }) => {
  await fixtures(page, true)
  await page.goto('/mercado')
  await page.getByRole('button', { name: 'Fixar PETR4' }).click()
  await expect(page.getByRole('button', { name: 'Desafixar PETR4' })).toBeVisible()
  await expect(page).toHaveURL(/\/mercado$/)
  await page.getByRole('button', { name: 'Fixados' }).click()
  await expect(page.getByRole('link', { name: 'PETR4 Petrobras', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Minha carteira' }).click()
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Tipo', exact: true })
    .selectOption('opening')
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

test('linha abre o ativo e gráfico compara dois pontos em ambas as direções', async ({ page }) => {
  await fixtures(page)
  await page.goto('/mercado')
  await page.getByRole('cell', { name: /R\$\s120,00/ }).click()
  await expect(page).toHaveURL(/mercado\/PETR4$/)
  const chart = page.getByRole('img', { name: 'Evolução dos preços de fechamento' })
  await expect(chart).toBeVisible()
  await chart.scrollIntoViewIfNeeded()
  const bounds = await chart.boundingBox()
  const start = { x: bounds.x + 12, y: bounds.y + 180 }
  const end = { x: bounds.x + bounds.width - 78, y: bounds.y + 80 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 12 })
  await page.mouse.up()
  await expect(page.getByRole('status')).toContainText('+20,00%')
  const next = await chart.boundingBox()
  const nextEnd = { x: next.x + next.width - 78, y: next.y + 80 }
  const nextStart = { x: next.x + 12, y: next.y + 180 }
  await page.mouse.move(nextEnd.x, nextEnd.y)
  await page.mouse.down()
  await page.mouse.move(nextStart.x, nextStart.y, { steps: 12 })
  await page.mouse.up()
  await expect(page.getByRole('status')).toContainText('-16,67%')
  await page.getByRole('button', { name: 'Limpar comparação' }).click()
  await chart.focus()
  await chart.press('Home')
  await chart.press('Enter')
  await chart.press('End')
  await expect(page.getByRole('status')).toContainText('+20,00%')
  await chart.press('Escape')
  await expect(page.getByRole('button', { name: 'Limpar comparação' })).toHaveCount(0)
})

test('modal mantém busca em uma linha e ações acessíveis', async ({ page }) => {
  await fixtures(page, true)
  await page.goto('/carteira')
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  const dialog = page.getByRole('dialog')
  const search = dialog.getByRole('searchbox')
  const bounds = await search.boundingBox()
  const wrapper = await search.locator('..').boundingBox()
  expect(wrapper.height).toBeLessThan(60)
  expect(bounds.width).toBeGreaterThan(wrapper.width / 2)
  await search.fill('Petrobras')
  await dialog.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('opening')
  await expect(dialog.getByText('Já tinha este ativo?', { exact: false })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Salvar lançamento' })).toBeInViewport()
  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(dialog).not.toBeVisible()
})

test('widget mantém altura útil mesmo com estilo injetado pelo provedor', async ({
  page,
}, testInfo) => {
  await fixtures(page)
  await page.goto('/mercado/PETR4')
  await expect(page.getByRole('img', { name: 'Evolução dos preços de fechamento' })).toBeVisible()
  await page.getByRole('button', { name: 'Intradiário', exact: true }).click()
  const frame = page.locator('.trading-chart iframe')
  await expect(frame).toBeVisible()
  const bounds = await frame.boundingBox()
  expect(bounds.height).toBeGreaterThanOrEqual(testInfo.project.name === 'mobile' ? 440 : 540)
})

test('logo indisponível usa sigla sem imagem quebrada', async ({ page }) => {
  await fixtures(page)
  await page.route('https://icons.brapi.dev/**', (route) => route.abort())
  await page.goto('/mercado')
  const mark = page
    .getByRole('link', { name: 'PETR4 Petrobras', exact: true })
    .locator('.asset-mark')
  await expect(mark).toHaveText('PE')
  await expect(mark.locator('img')).toHaveCount(0)
})

test('Mercado abre nas ações mais negociadas e a busca encontra outras classes', async ({
  page,
}) => {
  const item = (symbol, fields) => ({ ...asset, id: symbol, symbol, name: symbol, ...fields })
  const liquid = Array.from({ length: 48 }, (_, i) =>
    item('LIQ' + (i + 10), { volume: 1500, change_pct: i < 12 ? i - 6 : 0, close: 10 }),
  )
  await fixtures(page, false, [
    item('AAA3', { close: null, volume: null, change_pct: null, session_date: null }),
    item('ABEV3', { close: 12, volume: 10, change_pct: 80 }),
    item('BOVA11', { kind: 'etf', close: 0.003, volume: 50000, change_pct: 90 }),
    item('STALE3', {
      session_date: '2026-11-30',
      is_latest_session: false,
      volume: 50000,
      change_pct: 100,
    }),
    item('VALE3', { close: 54, volume: 4000, change_pct: -6 }),
    asset,
    ...liquid,
  ])
  await page.goto('/mercado')
  await expect(page.getByRole('button', { name: 'Ações', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const table = page.getByRole('table')
  await expect(table.getByRole('row').nth(1)).toContainText('PETR4')
  await expect(table.getByRole('row').nth(2)).toContainText('VALE3')
  await expect(table).not.toContainText('BOVA11')
  const rankings = page.getByRole('region', { name: 'Destaques das ações' })
  await expect(rankings.getByRole('heading', { name: 'Mais negociadas' })).toBeVisible()
  for (const list of await rankings.getByRole('list').all()) {
    await expect(list.getByRole('listitem')).toHaveCount(5)
  }
  await expect(rankings.getByRole('list').nth(1)).toContainText('PETR4')
  await expect(rankings.getByRole('list').nth(2)).toContainText('VALE3')
  await expect(rankings).not.toContainText(/ABEV3|STALE3|BOVA11/)

  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  const allRankings = page.getByRole('region', { name: 'Destaques do mercado' })
  await expect(allRankings).toContainText('BOVA11')
  await expect(allRankings).toContainText('PETR4')

  await page.getByRole('button', { name: 'ETFs', exact: true }).click()
  const etfRankings = page.getByRole('region', { name: 'Destaques · ETFs' })
  await expect(etfRankings).toContainText('BOVA11')
  await expect(etfRankings).toContainText('100% em alta')
  await expect(etfRankings).not.toContainText('PETR4')
  await expect(table.getByRole('row').nth(1)).toContainText('BOVA11')

  await page.getByRole('button', { name: 'FIIs', exact: true }).click()
  await expect(rankings).toContainText('Sem dados para o ranking de FIIs neste pregão.')
  await expect(rankings).toContainText('PETR4')

  const search = page.getByRole('searchbox', { name: 'Buscar ativo' })
  await search.fill('BOVA11')
  await expect(table.getByRole('row').nth(1)).toContainText('BOVA11')
  await expect(table.getByRole('row').nth(1)).toContainText(/R\$\s?0,003/)
  await expect(rankings).toHaveCount(0)
  await search.clear()
  await expect(table.getByRole('row').nth(1)).toContainText('PETR4')
})
