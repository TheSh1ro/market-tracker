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
async function fixtures(page, signedIn = false, assets = [asset], quotes = {}, portfolio = {}) {
  const pinned = new Set()
  let entries = portfolio.entries ?? []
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
    const headers = {}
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
      if (request.method() === 'POST') pinned.add(request.postDataJSON().instrument_id)
      if (request.method() === 'DELETE')
        pinned.delete(url.searchParams.get('instrument_id').slice(3))
      data = Array.from(pinned, (instrument_id) => ({ instrument_id }))
    }
    if (endpoint === 'portfolio_entries') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 1000)
      const id = url.searchParams.get('instrument_id')?.slice(3)
      const type = url.searchParams.get('entry_type')
      const matches = entries.filter(
        (item) =>
          (!id || item.instrument_id === id) &&
          (!type ||
            (type.startsWith('eq.')
              ? type.slice(3) === item.entry_type
              : type.includes(item.entry_type))) &&
          url.searchParams
            .getAll('entry_date')
            .every((filter) =>
              filter.startsWith('gte.')
                ? item.entry_date >= filter.slice(4)
                : item.entry_date <= filter.slice(4),
            ),
      )
      data = matches
        .toSorted((a, b) => b.entry_date.localeCompare(a.entry_date))
        .slice(offset, offset + limit)
      headers['content-range'] = data.length
        ? offset + '-' + (offset + data.length - 1) + '/' + matches.length
        : '*/' + matches.length
      headers['access-control-expose-headers'] = 'content-range'
      portfolio.onLedger?.({ offset, limit, id, type })
    }
    if (endpoint === 'save_portfolio_entry') {
      const input = request.postDataJSON()
      const created = entries.find((item) => item.id === input.entry_id)?.created_at ?? Date.now()
      entries = entries.filter((item) => item.id !== input.entry_id)
      if (!input.remove_entry)
        entries.unshift({
          id: input.entry_id,
          instrument_id: input.asset_id,
          entry_type: input.kind,
          entry_date: input.trade_date,
          created_at: created,
          quantity: input.units === null ? null : Number(input.units),
          unit_price: input.price === null ? null : Number(input.price),
          fees: Number(input.charges),
          cash_amount: input.income_value === null ? null : Number(input.income_value),
        })
      data = input.entry_id
    }
    if (endpoint === 'portfolio_positions')
      data =
        portfolio.positions ??
        Object.entries(Object.groupBy(entries, (item) => item.instrument_id)).map(
          ([instrument_id, items]) => {
            let quantity = 0
            let cost = 0
            let realized = 0
            let income = 0
            for (const item of items.toSorted(
              (a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at - b.created_at,
            )) {
              if (item.cash_amount !== null) income += item.cash_amount
              else if (item.entry_type === 'sell') {
                const basis = (cost * item.quantity) / quantity
                quantity -= item.quantity
                cost -= basis
                realized += item.quantity * item.unit_price - item.fees - basis
              } else {
                quantity += item.quantity
                cost += item.quantity * item.unit_price + item.fees
              }
            }
            return {
              instrument_id,
              quantity: String(quantity),
              cost: String(cost),
              realized: String(realized),
              income: String(income),
            }
          },
        )
    if (endpoint === 'portfolio_income')
      data = portfolio.income ?? { total: 0, recent: 0, months: [], assets: [] }
    if (endpoint === 'portfolio_history') data = portfolio.history ?? []
    await route.fulfill({ json: data, headers })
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

test('conta fixa e desafixa um ativo pelo mercado', async ({ page }) => {
  await fixtures(page, true)
  await page.goto('/mercado')
  const preview = page.getByRole('region', { name: 'Ativos fixados', exact: true })
  await expect(preview).toHaveCount(0)
  await page.getByRole('button', { name: 'Fixar PETR4' }).click()
  await expect(page.getByRole('button', { name: 'Desafixar PETR4' })).toBeVisible()
  await expect(preview.getByRole('link', { name: /PETR4/ })).toBeVisible()
  await expect(page).toHaveURL(/\/mercado$/)
  await page.getByRole('button', { name: 'Fixados' }).click()
  await expect(page.getByRole('link', { name: 'PETR4 Petrobras', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Desafixar PETR4' }).click()
  await expect(page.getByRole('link', { name: 'PETR4 Petrobras', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ativos', exact: true }).click()
  await expect(preview).toHaveCount(0)
})

test('abertura do site destaca fixados de todas as classes antes dos rankings', async ({
  page,
}) => {
  const funds = Array.from({ length: 7 }, (_, index) => ({
    ...asset,
    id: `a83da039-e974-4101-bbf0-ca0aa2e9378${index}`,
    symbol: `FII${index}11`,
    name: `Fundo de Teste ${index}`,
    kind: 'fii',
    change_pct: -2,
  }))
  await fixtures(page, true, [asset, ...funds])
  await page.route('**/rest/v1/watchlist_items?*', (route) =>
    route.fulfill({ json: funds.map((fund) => ({ instrument_id: fund.id })) }),
  )
  await page.goto('/')
  await expect(page).toHaveURL(/\/mercado$/)
  const preview = page.getByRole('region', { name: 'Ativos fixados', exact: true })
  const rankings = page.getByRole('region', { name: 'Destaques das ações' })
  const fund = preview.getByRole('link', { name: /FII011/ })
  await expect(fund).toBeInViewport()
  await expect(fund).toContainText('R$ 120,00')
  await expect(fund).toContainText('-2,00%')
  await expect(rankings).toBeVisible()
  expect((await preview.boundingBox()).y).toBeLessThan((await rankings.boundingBox()).y)
  await expect(preview.getByRole('link')).toHaveCount(6)
  await preview.getByRole('button', { name: 'Ver todos (7)' }).click()
  await expect(preview.getByRole('link')).toHaveCount(7)
  await preview.getByRole('button', { name: 'Mostrar menos' }).click()
  await expect(preview.getByRole('link')).toHaveCount(6)
  await page.reload()
  await expect(fund).toBeVisible()
  await fund.click()
  await expect(page).toHaveURL(/\/mercado\/FII011$/)
})

test('registra a primeira compra e confere posição, edição retroativa e venda total', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'))
  const other = {
    ...asset,
    id: 'a83da039-e974-4101-bbf0-ca0aa2e9377b',
    symbol: 'FIXT11',
    name: 'Fundo de Teste',
    kind: 'fii',
    close: null,
    session_date: null,
  }
  const ledgerCalls = []
  await fixtures(
    page,
    true,
    [{ ...asset, close: 32 }, other],
    {},
    { onLedger: (call) => ledgerCalls.push(call) },
  )
  await page.goto('/carteira')
  await expect(page.getByRole('heading', { name: 'Adicionar primeiro lançamento' })).toBeVisible()
  expect(ledgerCalls).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Informar posição inicial' })).toBeEnabled()

  await page.getByRole('button', { name: 'Registrar compra' }).click()
  const form = page.getByRole('dialog', { name: 'Adicionar lançamento' })
  const picker = form.getByRole('combobox', { name: 'Ativo', exact: true })
  await picker.fill('Petrobras')
  await expect(form.getByRole('option', { name: /PETR4 Petrobras Ação/ })).toBeVisible()
  await picker.press('ArrowDown')
  await picker.press('Enter')
  await expect(picker).toHaveValue('PETR4')
  await form.getByLabel('Data').fill('2026-11-01')
  await form.getByLabel('Quantidade').fill('10')
  await form.getByLabel('Preço por unidade').fill('30')
  await form.getByLabel('Taxas da operação').fill('2')
  await expect(form.getByRole('status')).toContainText('302,00')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()

  const summary = page.getByRole('definition').first()
  await expect(summary).toContainText('320,00')
  const group = page.getByRole('button', { name: /^Ação 1 ativo/ })
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  const trigger = page.getByRole('button', { name: 'Ver posição de PETR4' })
  await trigger.press('Enter')
  const position = page.getByRole('dialog', { name: 'PETR4' })
  await expect(position.getByText('Preço médio').locator('..')).toContainText('30,20')
  await expect(position.getByText('Ganho/perda em aberto').locator('..')).toContainText('18,00')
  await expect(position.getByText('Ganho/perda em aberto').locator('..')).toContainText('5,96%')
  await expect(position.getByText('Fechamento').locator('..')).toContainText('01/12/2026')
  await expect(position.getByRole('link', { name: 'Ver no mercado' })).toHaveAttribute(
    'href',
    '/mercado/PETR4',
  )

  async function add(kind, day, quantity, price, fees = '') {
    await position.getByRole('button', { name: 'Adicionar lançamento' }).click()
    await expect(picker).toHaveValue('PETR4')
    await form.getByLabel('Tipo').selectOption(kind)
    await form.getByLabel('Data').fill(day)
    await form.getByLabel('Quantidade').fill(quantity)
    await form.getByLabel('Preço por unidade').fill(price)
    await form.getByLabel('Taxas da operação').fill(fees)
  }

  await add('buy', '2026-11-02', '1', '30')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(position.getByRole('row', { name: /02\/11\/2026.*Compra/ })).toBeVisible()
  await position
    .getByRole('row', { name: /02\/11\/2026.*Compra/ })
    .getByRole('button', { name: 'Editar lançamento' })
    .click()
  const edit = page.getByRole('dialog', { name: 'Editar lançamento' })
  await edit.getByLabel('Data').fill('2026-10-31')
  await edit.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(position.getByRole('row', { name: /31\/10\/2026.*Compra/ })).toBeVisible()
  await position
    .getByRole('row', { name: /31\/10\/2026.*Compra/ })
    .getByRole('button', { name: 'Excluir lançamento' })
    .click()
  await page
    .getByRole('dialog', { name: 'Excluir lançamento' })
    .getByRole('button', { name: 'Excluir lançamento' })
    .click()
  await expect(position.getByRole('row', { name: /31\/10\/2026.*Compra/ })).toHaveCount(0)

  await add('sell', '2026-11-03', '4', '35', '1')
  await expect(form.getByRole('status')).toContainText('139,00')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(position.getByText('Custo da posição').locator('..')).toContainText('181,20')
  await expect(position.getByText('Resultado realizado').locator('..')).toContainText('18,20')
  await position.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await form.getByLabel('Tipo').selectOption('dividend')
  await form.getByLabel('Data').fill('2026-11-04')
  await form.getByLabel('Valor líquido recebido').fill('5')
  await expect(form.getByRole('status')).toContainText('5,00')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(position.getByRole('row', { name: /Dividendo.*5,00/ })).toBeVisible()
  await position.getByRole('button', { name: 'Fechar posição' }).press('Escape')
  await expect(position).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await picker.fill('FIXT11')
  await form.getByRole('option', { name: /FIXT11/ }).click()
  await form.getByLabel('Tipo').selectOption('opening')
  await form.getByLabel('Quantidade').fill('2')
  await form.getByLabel('Preço médio').fill('50')
  await expect(form.getByRole('status')).toContainText('100,00')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(page.getByText('Subtotal cotado', { exact: true })).toBeVisible()
  await expect(page.getByText('1 de 2 posições cotadas')).toBeVisible()
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  const fii = page.getByRole('button', { name: /^FII 1 ativo/ })
  await fii.press('Space')
  await page.getByRole('button', { name: 'Ver posição de FIXT11' }).click()
  const fund = page.getByRole('dialog', { name: 'FIXT11' })
  await expect(fund.getByText('Custo da posição').locator('..')).toContainText('100,00')
  await expect(fund.getByText('Valor atual').locator('..')).toContainText('—')
  await fund.getByRole('button', { name: 'Fechar posição' }).click()

  await trigger.click()
  await add('sell', '2026-11-05', '6', '40')
  await form.getByRole('button', { name: 'Salvar lançamento' }).click()
  await expect(position.getByText('Resultado realizado').locator('..')).toContainText('77,00')
  await position.getByRole('button', { name: 'Fechar posição' }).click()
  await expect(page.getByText('0 de 1 posições cotadas')).toBeVisible()
  await page.reload()
  await expect(page.getByText('0 de 1 posições cotadas')).toBeVisible()
  await expect(page.getByText('Resultado realizado').locator('..')).toContainText('77,00')
  await expect(page.getByText('Proventos recebidos').locator('..')).toContainText('5,00')
  await page.getByRole('button', { name: 'Ver todos os lançamentos de proventos' }).click()
  await expect(page.getByRole('combobox', { name: 'Tipo', exact: true })).toHaveValue('income')
  await page.getByRole('button', { name: 'Ver posição de PETR4' }).click()
  await expect(position.getByRole('row', { name: /Venda.*240,00/ })).toBeVisible()
  await expect(position.getByText('Quantidade').first().locator('..')).toContainText('0')
})

test('pagina mais de mil lançamentos sem bloquear o resumo e abre os filtros de proventos', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'))
  const entry = {
    instrument_id: asset.id,
    entry_type: 'dividend',
    entry_date: '2026-11-29',
    quantity: null,
    unit_price: null,
    fees: 0,
    cash_amount: 5,
  }
  const entries = Array.from({ length: 1004 }, (_, id) => ({ ...entry, id: String(id) }))
  entries.push({ ...entry, id: 'old', entry_date: '2026-08-01' })
  const calls = []
  await fixtures(
    page,
    true,
    [asset],
    {},
    {
      entries,
      onLedger: (call) => calls.push(call),
      positions: [
        { instrument_id: asset.id, quantity: '0', cost: '0', realized: '18.20', income: '5025' },
      ],
      income: {
        total: 5025,
        recent: 5025,
        months: [{ month: '2026-08-01', amount: 5 }],
        assets: [{ instrument_id: asset.id, amount: 5025 }],
      },
      history: [
        {
          month: '2026-11-01',
          cost: 302,
          market_value: 320,
          open_positions: 2,
          priced_positions: 1,
          stale_positions: 1,
        },
      ],
    },
  )
  await page.goto('/carteira')
  await expect(page.getByText('Sua carteira está sem posições abertas.')).toBeVisible()
  await expect(page.getByText('Resultado realizado').locator('..')).toContainText('18,20')
  expect(calls).toHaveLength(0)
  await page.getByRole('button', { name: 'Ver lançamentos', exact: true }).click()
  await expect(page.getByText('Página 1 de 51')).toBeVisible()
  await page.getByRole('button', { name: 'Próxima' }).click()
  await expect(page.getByText('Página 2 de 51')).toBeVisible()
  await expect.poll(() => calls.map((call) => call.offset)).toContain(20)
  expect(calls.every((call) => call.limit === 20)).toBe(true)
  await page.getByRole('button', { name: 'Ver posição de PETR4' }).first().click()
  const position = page.getByRole('dialog', { name: 'PETR4' })
  await expect(position.getByText('Página 1 de 51')).toBeVisible()
  await expect.poll(() => calls.some((call) => call.id === asset.id)).toBe(true)
  await position.getByRole('button', { name: 'Fechar posição' }).click()

  await page.getByRole('button', { name: 'Proventos', exact: true }).click()
  await page.getByRole('button', { name: /ago.*5,00/i }).click()
  await expect(page.getByLabel('De', { exact: true })).toHaveValue('2026-08-01')
  await expect(page.getByLabel('Até', { exact: true })).toHaveValue('2026-08-31')
  await expect(page.getByRole('row', { name: /01\/08\/2026.*Dividendo/ })).toBeVisible()
  await page.getByRole('button', { name: 'Proventos', exact: true }).click()
  await page.getByRole('button', { name: /PETR4.*5\.025,00/ }).click()
  await expect(page.getByRole('combobox', { name: 'Ativo', exact: true })).toHaveValue('PETR4')

  await page.getByRole('button', { name: 'Evolução patrimonial', exact: true }).click()
  await expect(page.getByRole('row', { name: /320,00.*Parcial.*1 de 2 cotadas/ })).toBeVisible()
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
  await page.getByRole('button', { name: 'Informar posição inicial' }).click()
  const dialog = page.getByRole('dialog')
  const search = dialog.getByRole('combobox', { name: 'Ativo', exact: true })
  const bounds = await search.boundingBox()
  const picker = search.locator('..')
  const wrapper = await picker.boundingBox()
  expect(bounds.height).toBeLessThan(48)
  expect(bounds.width).toBeGreaterThan(wrapper.width / 2)
  await search.fill('Petrobras')
  await expect(dialog.getByRole('option', { name: /PETR4 Petrobras Ação/ })).toBeVisible()
  expect((await picker.boundingBox()).height).toBe(wrapper.height)
  await expect(dialog.getByRole('combobox', { name: 'Tipo', exact: true })).toHaveValue('opening')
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
