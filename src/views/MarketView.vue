<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ChartNoAxesCombined, List, Star } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import AssetBadge from '@/components/AssetBadge.vue'
import AssetMark from '@/components/AssetMark.vue'
import AssetSearch from '@/components/AssetSearch.vue'
import PriceChart from '@/components/PriceChart.vue'
import StatusPanel from '@/components/StatusPanel.vue'
import TradingChart from '@/components/TradingChart.vue'
import UiButton from '@/components/UiButton.vue'
import { useAuth } from '@/stores/auth'
import { capitalAgoraSource, capitalAgoraUrl } from '@/market/closingQuotes'
import { useMarket } from '@/stores/market'
import { supabase } from '@/client'
import { dateLabel, money, pct, quotePrice, type Asset, type AssetKind } from '@/domain'
import { filterAssets, fundamentals, history, type Bar, type Fundamental } from '@/market/api'

const market = useMarket()
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const query = ref('')
const category = ref<AssetKind | 'all'>('stock')
const sector = ref('')
const order = ref<'ticker' | 'volume' | 'gain' | 'loss'>('volume')
const tab = ref<'all' | 'pinned'>('all')
const searching = computed(() => Boolean(query.value.trim()))
const visibleCount = ref(20)
const chartMode = ref<'intraday' | 'daily'>('intraday')
const bars = ref<Bar[]>([])
const indicators = ref<Fundamental[]>([])
const loadingDetails = ref(false)
const detailsError = ref(false)
const indicatorNames: Record<string, string> = {
  revenue: 'Receita',
  net_income: 'Lucro líquido',
  equity: 'Patrimônio líquido',
  book_value_per_share: 'Valor patrimonial por cota',
}
const indicatorHelp: Record<string, string> = {
  revenue: 'Valor obtido pela atividade do emissor no período.',
  net_income: 'Resultado após custos, despesas e impostos.',
  equity: 'Valor contábil dos ativos menos as obrigações.',
  book_value_per_share: 'Patrimônio líquido dividido pelo número de cotas.',
}
const categories: [AssetKind | 'all', string][] = [
  ['stock', 'Ações'],
  ['all', 'Todos'],
  ['unit', 'Units'],
  ['fii', 'FIIs'],
  ['fiagro', 'FIAGROs'],
  ['fund', 'Outros fundos'],
  ['etf', 'ETFs'],
  ['bdr', 'BDRs'],
]
const tabs = [
  { id: 'all', label: 'Ativos', icon: List },
  { id: 'pinned', label: 'Fixados', icon: Star },
] as const
const detail = computed(() =>
  market.assets.find((asset) => asset.symbol === String(route.params.symbol).toUpperCase()),
)
const hasSymbol = computed(() => Boolean(route.params.symbol))
const latest = computed(() =>
  market.assets.reduce<string | null>(
    (value, asset) =>
      asset.session_date && (!value || asset.session_date > value) ? asset.session_date : value,
    null,
  ),
)
const compactMoney = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
})

function isCurrent(asset: Asset) {
  return latest.value !== null && asset.session_date === latest.value
}

function compareByVolume(a: Asset, b: Asset) {
  return (b.volume ?? 0) - (a.volume ?? 0) || a.symbol.localeCompare(b.symbol)
}

const tradedStocks = computed(() =>
  market.assets
    .filter(
      (asset) =>
        asset.active &&
        asset.kind === 'stock' &&
        isCurrent(asset) &&
        asset.close !== null &&
        (asset.volume ?? 0) > 0,
    )
    .sort(compareByVolume),
)
const movementUniverse = 50
const rankings = computed(() => {
  const liquid = tradedStocks.value.slice(0, movementUniverse)
  return [
    { key: 'volume', label: 'Mais negociadas', assets: liquid.slice(0, 3) },
    {
      key: 'gain',
      label: 'Maiores altas',
      assets: liquid
        .filter((asset) => (asset.change_pct ?? 0) > 0)
        .sort((a, b) => (b.change_pct ?? 0) - (a.change_pct ?? 0) || compareByVolume(a, b))
        .slice(0, 3),
    },
    {
      key: 'loss',
      label: 'Maiores quedas',
      assets: liquid
        .filter((asset) => (asset.change_pct ?? 0) < 0)
        .sort((a, b) => (a.change_pct ?? 0) - (b.change_pct ?? 0) || compareByVolume(a, b))
        .slice(0, 3),
    },
  ].filter((ranking) => ranking.assets.length)
})

const pool = computed(() =>
  market.assets.filter(
    (asset) =>
      (category.value === 'all' || asset.kind === category.value) &&
      (tab.value === 'pinned' ? market.pinned.includes(asset.id) : asset.active),
  ),
)
const sectors = computed(() =>
  [...new Set(pool.value.flatMap((asset) => (asset.sector ? [asset.sector] : [])))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  ),
)
const results = computed(() => {
  const assets = filterAssets(pool.value, query.value, 'all').filter(
    (asset) => !sector.value || asset.sector === sector.value,
  )
  if (order.value === 'ticker') return assets
  const metric = order.value === 'volume' ? 'volume' : 'change_pct'
  const direction = order.value === 'loss' ? 1 : -1
  return assets.sort((a, b) => {
    const left = isCurrent(a) ? a[metric] : null
    const right = isCurrent(b) ? b[metric] : null
    if (left === null) return right === null ? 0 : 1
    if (right === null) return -1
    return direction * (left - right)
  })
})

watch([searching, tab], () => {
  const browsing = !searching.value && tab.value === 'all'
  category.value = browsing ? 'stock' : 'all'
  order.value = browsing ? 'volume' : 'ticker'
  sector.value = ''
})
watch(category, () => {
  sector.value = ''
})
watch([query, category, tab, sector, order], () => {
  visibleCount.value = 20
})
onMounted(() => market.load())

async function pin(asset: Asset) {
  if (!auth.user) {
    await router.push({ name: 'login', query: { voltar: '/mercado/' + asset.symbol + '?fixar=1' } })
    return
  }
  await market.setPinned(asset.id, !market.pinned.includes(asset.id))
}
watch(
  [detail, () => route.query.fixar, () => auth.user?.id],
  async ([asset, fixar, user]) => {
    if (asset && fixar === '1' && user) {
      await market.setPinned(asset.id, true)
      await router.replace('/mercado/' + asset.symbol)
    }
  },
  { immediate: true },
)
watch(
  detail,
  async (asset, _previous, onCleanup) => {
    let current = true
    onCleanup(() => {
      current = false
    })
    bars.value = []
    indicators.value = []
    detailsError.value = false
    chartMode.value = 'intraday'
    if (!asset) return
    loadingDetails.value = true
    const [prices, metrics] = await Promise.allSettled([history(asset), fundamentals(asset)])
    if (!current) return
    if (prices.status === 'fulfilled') {
      bars.value = prices.value
      if (prices.value.length > 1) chartMode.value = 'daily'
    }
    if (metrics.status === 'fulfilled') indicators.value = metrics.value
    detailsError.value = prices.status === 'rejected' || metrics.status === 'rejected'
    loadingDetails.value = false
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="!hasSymbol" class="market-view">
    <section class="market-overview">
      <div>
        <span class="eyebrow">B3 · BRASIL</span>
        <h1>Mercado brasileiro</h1>
      </div>
      <AssetSearch v-model="query" placeholder="Buscar por nome ou ticker" />
    </section>

    <p v-if="!supabase" class="notice demo-notice">
      <strong>Demonstração</strong> Os valores desta tela são ilustrativos.
    </p>

    <section
      v-if="rankings.length && !searching && tab === 'all' && category === 'stock'"
      class="stock-rankings"
      aria-labelledby="stock-rankings-title"
    >
      <div class="rankings-heading">
        <h2 id="stock-rankings-title">Destaques das ações</h2>
        <p>Pregão de {{ dateLabel(latest) }}</p>
      </div>
      <div class="ranking-grid">
        <section v-for="ranking in rankings" :key="ranking.key" class="ranking-group">
          <h3>{{ ranking.label }}</h3>
          <p>
            {{
              ranking.key === 'volume'
                ? 'Por volume financeiro'
                : 'Entre as ' + movementUniverse + ' mais negociadas'
            }}
          </p>
          <ol>
            <li v-for="(asset, index) in ranking.assets" :key="asset.id">
              <RouterLink :to="'/mercado/' + asset.symbol" class="ranking-row">
                <span class="ranking-position">{{ index + 1 }}</span>
                <AssetMark :asset="asset" />
                <span class="ranking-identity"
                  ><strong>{{ asset.symbol }}</strong
                  ><small :title="asset.name">{{ asset.name }}</small></span
                >
                <strong class="ranking-value" :data-metric="ranking.key">
                  {{
                    ranking.key === 'volume'
                      ? compactMoney.format(asset.volume ?? 0)
                      : pct(asset.change_pct)
                  }}
                </strong>
              </RouterLink>
            </li>
          </ol>
        </section>
      </div>
    </section>

    <section class="market-section">
      <div class="section-heading market-heading">
        <div>
          <h2>
            {{
              searching
                ? 'Resultados da busca'
                : tab === 'pinned'
                  ? 'Ativos fixados'
                  : category === 'stock'
                    ? 'Ações da B3'
                    : 'Ativos da B3'
            }}
          </h2>
          <p v-if="latest" class="muted">Último pregão com cotações: {{ dateLabel(latest) }}</p>
          <p v-else-if="market.assets.length" class="muted">
            Fechamentos ainda indisponíveis. Consulte o gráfico na ficha do ativo.
          </p>
        </div>
      </div>
      <div class="panel market-panel">
        <div class="market-controls">
          <div class="tabs" aria-label="Listas de ativos">
            <button
              v-for="item in tabs"
              :key="item.id"
              type="button"
              :aria-pressed="tab === item.id"
              @click="tab = item.id"
            >
              <component :is="item.icon" :size="16" />{{ item.label }}
            </button>
          </div>
          <div class="segments category-filter" aria-label="Filtrar por classe">
            <button
              v-for="[key, label] in categories"
              :key="key"
              type="button"
              :aria-pressed="category === key"
              @click="category = key"
            >
              {{ label }}
            </button>
          </div>
        </div>
        <div class="market-filters">
          <label v-if="sectors.length">
            Setor
            <select v-model="sector">
              <option value="">Todos os setores</option>
              <option v-for="item in sectors" :key="item">{{ item }}</option>
            </select>
          </label>
          <label>
            Ordenar por
            <select v-model="order">
              <option value="ticker">{{ query.trim() ? 'Relevância' : 'Ticker' }}</option>
              <option value="volume">Maior volume financeiro</option>
              <option value="gain">Maiores altas</option>
              <option value="loss">Maiores quedas</option>
            </select>
          </label>
        </div>
        <p v-if="market.pinError" class="notice error" role="alert">
          Não foi possível atualizar os ativos fixados.
        </p>
        <StatusPanel
          v-if="market.loading && !market.assets.length"
          tone="loading"
          message="Carregando o mercado…"
        />
        <StatusPanel
          v-else-if="market.error && !market.assets.length"
          tone="error"
          message="Não foi possível carregar os ativos."
        >
          <UiButton variant="secondary" @click="market.load(true)">Tentar novamente</UiButton>
        </StatusPanel>
        <StatusPanel
          v-else-if="tab === 'pinned' && !auth.user"
          message="Entre para acompanhar seus ativos fixados."
        >
          <UiButton to="/login">Entrar com Google</UiButton>
        </StatusPanel>
        <StatusPanel
          v-else-if="!results.length"
          :message="
            query.trim()
              ? 'Nenhum ativo encontrado.'
              : tab === 'pinned'
                ? 'Nenhum ativo fixado nesta lista.'
                : !market.assets.length
                  ? 'O catálogo de mercado ainda não está disponível.'
                  : 'Nenhum ativo nesta seleção.'
          "
        />
        <template v-else>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Ativo</th>
                  <th>Classe</th>
                  <th class="num">Fechamento</th>
                  <th class="num">Variação</th>
                  <th class="num volume">Volume (R$)</th>
                  <th class="row-actions"><span class="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="asset in results.slice(0, visibleCount)"
                  :key="asset.id"
                  class="asset-row"
                  @click="router.push('/mercado/' + asset.symbol)"
                >
                  <td>
                    <RouterLink :to="'/mercado/' + asset.symbol" class="asset-link" @click.stop
                      ><AssetMark :asset="asset" /><span
                        ><strong>{{ asset.symbol }}</strong
                        ><small>{{ asset.name }}</small></span
                      ></RouterLink
                    >
                  </td>
                  <td><AssetBadge :kind="asset.kind" /></td>
                  <td class="num quote">
                    <strong>{{ quotePrice(asset.close) }}</strong
                    ><small v-if="asset.session_date && !asset.is_latest_session">{{
                      dateLabel(asset.session_date)
                    }}</small>
                  </td>
                  <td class="num">
                    <span
                      class="change"
                      :class="{
                        positive: (asset.change_pct ?? 0) > 0,
                        negative: (asset.change_pct ?? 0) < 0,
                      }"
                      >{{ pct(asset.change_pct) }}</span
                    >
                  </td>
                  <td class="num volume muted">
                    {{ money(asset.volume) }}
                  </td>
                  <td class="row-actions">
                    <button
                      class="icon-button star"
                      type="button"
                      :aria-label="
                        (market.pinned.includes(asset.id) ? 'Desafixar ' : 'Fixar ') + asset.symbol
                      "
                      :aria-pressed="market.pinned.includes(asset.id)"
                      :disabled="market.pinBusy.includes(asset.id)"
                      @click.stop="pin(asset)"
                    >
                      <Star :size="18" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="table-foot">
            <span>{{ Math.min(visibleCount, results.length) }} de {{ results.length }} ativos</span
            ><UiButton
              v-if="visibleCount < results.length"
              variant="secondary"
              @click="visibleCount += 20"
              >Mostrar mais</UiButton
            >
          </div>
        </template>
      </div>
      <p
        v-if="market.assets.some((asset) => asset.source === capitalAgoraSource)"
        class="chart-credit"
      >
        Fechamentos da B3 via
        <a :href="capitalAgoraUrl" target="_blank" rel="noopener noreferrer">Capital Agora</a>.
      </p>
    </section>
  </div>
  <div v-else class="detail-view">
    <RouterLink to="/mercado" class="back-link"><ArrowLeft :size="16" /> Mercado</RouterLink>
    <StatusPanel v-if="market.loading && !detail" tone="loading" message="Carregando ativo…" />
    <StatusPanel
      v-else-if="!detail"
      :tone="market.error ? 'error' : 'empty'"
      :message="market.error ? 'Não foi possível carregar o ativo.' : 'Ativo não encontrado.'"
    >
      <UiButton v-if="market.error" variant="secondary" @click="market.load(true)"
        >Tentar novamente</UiButton
      >
    </StatusPanel>
    <template v-else>
      <section class="panel detail-intro">
        <div class="detail-identity">
          <AssetMark :asset="detail" />
          <div>
            <h1>{{ detail.symbol }}</h1>
            <p>
              {{ detail.name }} <AssetBadge :kind="detail.kind" /><template v-if="!detail.active">
                · Fora de negociação</template
              >
            </p>
          </div>
        </div>
        <div class="detail-quote">
          <strong>{{ quotePrice(detail.close) }}</strong
          ><span
            class="change"
            :class="{
              positive: (detail.change_pct ?? 0) > 0,
              negative: (detail.change_pct ?? 0) < 0,
            }"
            >{{ pct(detail.change_pct) }}</span
          ><small
            >{{
              detail.session_date
                ? 'Fechamento de ' + dateLabel(detail.session_date)
                : 'Fechamento indisponível'
            }}<template v-if="detail.source === capitalAgoraSource">
              · B3 via
              <a :href="capitalAgoraUrl" target="_blank" rel="noopener noreferrer"
                >Capital Agora</a
              ></template
            ><template v-else-if="detail.source"> · {{ detail.source }}</template></small
          >
        </div>
        <UiButton
          variant="secondary"
          :aria-pressed="market.pinned.includes(detail.id)"
          :disabled="market.pinBusy.includes(detail.id)"
          @click="pin(detail)"
          ><Star :size="18" />
          {{ market.pinned.includes(detail.id) ? 'Desafixar' : 'Fixar ativo' }}</UiButton
        >
      </section>
      <p v-if="market.pinError" class="notice error" role="alert">
        Não foi possível atualizar o ativo fixado.
      </p>
      <p v-if="!supabase" class="notice demo-notice">
        <strong>Demonstração</strong> A cotação acima é ilustrativa. O gráfico do TradingView usa
        dados da B3.
      </p>
      <section class="panel detail-panel">
        <div class="section-heading">
          <h2><ChartNoAxesCombined :size="20" /> Histórico de preços</h2>
          <div class="segments">
            <button
              type="button"
              :aria-pressed="chartMode === 'intraday'"
              @click="chartMode = 'intraday'"
            >
              Intradiário</button
            ><button
              type="button"
              :aria-pressed="chartMode === 'daily'"
              @click="chartMode = 'daily'"
            >
              Fechamentos
            </button>
          </div>
        </div>
        <TradingChart :symbol="detail.symbol" :enabled="chartMode === 'intraday'" />
        <StatusPanel
          v-if="chartMode === 'daily' && loadingDetails"
          tone="loading"
          message="Carregando fechamentos…"
        />
        <template v-else-if="chartMode === 'daily'">
          <PriceChart :bars="bars" />
          <p v-if="bars.length && detail.source === 'B3 · COTAHIST'" class="chart-credit">
            Fechamentos sem ajuste por proventos.
          </p>
        </template>
      </section>
      <section class="panel detail-panel">
        <h2>Dados do ativo</h2>
        <dl class="quote-facts">
          <div>
            <dt>Classe</dt>
            <dd><AssetBadge :kind="detail.kind" /></dd>
          </div>
          <div>
            <dt>Volume informado</dt>
            <dd>{{ money(detail.volume) }}</dd>
          </div>
          <div v-if="detail.sector">
            <dt>Setor</dt>
            <dd>{{ detail.sector }}</dd>
          </div>
          <div v-if="detail.benchmark">
            <dt>Referência</dt>
            <dd>{{ detail.benchmark }}</dd>
          </div>
        </dl>
        <h3 v-if="['stock', 'unit', 'fii'].includes(detail.kind)">Fundamentos</h3>
        <StatusPanel
          v-if="detailsError"
          tone="error"
          message="Parte dos dados do ativo está temporariamente indisponível."
        />
        <StatusPanel v-else-if="loadingDetails" tone="loading" message="Carregando indicadores…" />
        <p
          v-else-if="!indicators.length && ['stock', 'unit', 'fii'].includes(detail.kind)"
          class="muted"
        >
          Ainda não há informes disponíveis para este ativo.
        </p>
        <div v-if="indicators.length" class="table-scroll">
          <table class="data-table fundamentals">
            <thead>
              <tr>
                <th>Indicador</th>
                <th>Período</th>
                <th class="num">Valor</th>
                <th>Fonte</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in indicators"
                :key="item.metric + item.period_end + item.period_type"
              >
                <td>
                  {{ indicatorNames[item.metric] }}<small>{{ indicatorHelp[item.metric] }}</small>
                </td>
                <td>
                  {{ dateLabel(item.period_end)
                  }}<small>{{
                    { annual: 'Anual', quarterly: 'Trimestral', monthly: 'Mensal' }[
                      item.period_type
                    ]
                  }}</small>
                </td>
                <td class="num">{{ money(item.value) }}</td>
                <td>
                  <a
                    v-if="item.source_url?.startsWith('https://')"
                    :href="item.source_url"
                    target="_blank"
                    rel="noopener noreferrer"
                    >{{ item.source }}</a
                  ><span v-else>{{ item.source }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
