<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowLeft,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  List,
  Star,
} from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import AssetBadge from '@/components/AssetBadge.vue'
import AssetMark from '@/components/AssetMark.vue'
import AssetSearch from '@/components/AssetSearch.vue'
import PriceChart from '@/components/PriceChart.vue'
import StatusPanel from '@/components/StatusPanel.vue'
import TradingChart from '@/components/TradingChart.vue'
import UiButton from '@/components/UiButton.vue'
import WeeklySparkline from '@/components/WeeklySparkline.vue'
import { useAuth } from '@/stores/auth'
import { capitalAgoraSource, capitalAgoraUrl } from '@/market/closingQuotes'
import { useMarket } from '@/stores/market'
import { supabase } from '@/client'
import { dateLabel, money, pct, quotePrice, type Asset, type AssetKind } from '@/domain'
import {
  filterAssets,
  fundamentals,
  history,
  recentHistory,
  type Bar,
  type Fundamental,
} from '@/market/api'
import {
  marketRow,
  marketSnapshot,
  offsetDay,
  quoteRefreshMs,
  type MarketSnapshot,
} from '@/market/marketQuotes'

const market = useMarket()
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const query = ref('')
const category = ref<AssetKind | 'all'>('stock')
const sector = ref('')
type SortKey = 'ticker' | 'price' | 'changeHour' | 'changeDay' | 'changeWeek' | 'volume'
type Direction = 'asc' | 'desc'
const order = ref<'relevance' | `${SortKey}:${Direction}`>('volume:desc')
const weekStatus = ref<'loading' | 'error' | null>(null)
const tab = ref<'all' | 'pinned'>('all')
const searching = computed(() => Boolean(query.value.trim()))
const pinnedPreviewLimit = 6
const showAllPinned = ref(false)
const visibleCount = ref(20)
const chartMode = ref<'intraday' | 'daily'>('intraday')
const bars = ref<Bar[]>([])
const indicators = ref<Fundamental[]>([])
const loadingDetails = ref(false)
const detailsError = ref(false)
const snapshot = shallowRef<MarketSnapshot>()
const series = shallowRef(new Map<string, Bar[]>())
let seriesDay: string | null = null
let refreshTimer: ReturnType<typeof setInterval> | undefined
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
const categories: Record<AssetKind | 'all', string> = {
  stock: 'Ações',
  all: 'Todos',
  unit: 'Units',
  fii: 'FIIs',
  fiagro: 'FIAGROs',
  fund: 'Outros fundos',
  etf: 'ETFs',
  bdr: 'BDRs',
}
const tabs = [
  { id: 'all', label: 'Ativos', icon: List },
  { id: 'pinned', label: 'Fixados', icon: Star },
] as const
const periods = [
  {
    key: 'changeHour',
    label: '1h',
    title: 'Variação em cerca de uma hora quando há dados intradiários',
  },
  { key: 'changeDay', label: '24h', title: 'Variação em relação ao fechamento do pregão anterior' },
  {
    key: 'changeWeek',
    label: '7d',
    title: 'Variação em relação ao último fechamento disponível até sete dias antes',
  },
] as const
const sortableColumns = [
  { key: 'price', label: 'Preço', title: 'Preço', className: 'quote-last' },
  ...periods.map((period) => ({ ...period, className: 'quote-change' })),
  {
    key: 'volume',
    label: 'Volume (R$)',
    title: 'Volume financeiro no último pregão com cotações',
    className: 'quote-volume',
  },
] as const

function sortDirection(key: SortKey) {
  if (order.value === `${key}:asc`) return 'ascending'
  if (order.value === `${key}:desc`) return 'descending'
}

function toggleSort(key: SortKey) {
  if (key === 'ticker') {
    order.value = order.value === 'ticker:asc' ? 'ticker:desc' : 'ticker:asc'
    return
  }
  order.value = `${key}:${order.value === `${key}:desc` ? 'asc' : 'desc'}`
}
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

const tradedAssets = computed(() =>
  market.assets.filter(
    (asset) => asset.active && isCurrent(asset) && asset.close !== null && (asset.volume ?? 0) > 0,
  ),
)

const rankingSelection = computed(() => {
  const kind = category.value
  const candidates =
    kind === 'all' ? tradedAssets.value : tradedAssets.value.filter((asset) => asset.kind === kind)
  if (!candidates.length && kind !== 'stock') {
    const stocks = tradedAssets.value.filter((asset) => asset.kind === 'stock')
    if (stocks.length) return { kind: 'stock' as const, assets: stocks.sort(compareByVolume) }
  }
  return { kind, assets: [...candidates].sort(compareByVolume) }
})
const rankingTitle = computed(() => {
  const { kind } = rankingSelection.value
  if (kind === 'stock') return 'Destaques das ações'
  if (kind === 'all') return 'Destaques do mercado'
  return 'Destaques · ' + categories[kind]
})

const breadth = computed(() => {
  let up = 0
  let flat = 0
  let down = 0
  for (const { change_pct } of rankingSelection.value.assets) {
    if (change_pct === null) continue
    if (change_pct > 0) up++
    else if (change_pct < 0) down++
    else flat++
  }
  const total = up + flat + down
  return total ? { up, flat, down, shareUp: Math.round((100 * up) / total) } : null
})
const movementUniverse = 50
const rankingLimit = 5
const rankings = computed(() => {
  const { kind, assets } = rankingSelection.value
  const liquid = assets.slice(0, movementUniverse)
  return [
    {
      key: 'volume',
      label: kind === 'stock' ? 'Mais negociadas' : 'Mais negociados',
      assets: liquid.slice(0, rankingLimit),
    },
    {
      key: 'gain',
      label: 'Maiores altas',
      assets: liquid
        .filter((asset) => (asset.change_pct ?? 0) > 0)
        .sort((a, b) => (b.change_pct ?? 0) - (a.change_pct ?? 0) || compareByVolume(a, b))
        .slice(0, rankingLimit),
    },
    {
      key: 'loss',
      label: 'Maiores quedas',
      assets: liquid
        .filter((asset) => (asset.change_pct ?? 0) < 0)
        .sort((a, b) => (a.change_pct ?? 0) - (b.change_pct ?? 0) || compareByVolume(a, b))
        .slice(0, rankingLimit),
    },
  ].filter((ranking) => ranking.assets.length)
})

const pinnedAssets = computed(() => {
  if (!market.pinned.length) return []
  const assetsById = new Map(market.assets.map((asset) => [asset.id, asset]))
  return market.pinned.flatMap((id) => assetsById.get(id) ?? [])
})
const showPinnedPreview = computed(
  () =>
    Boolean(auth.user) && !searching.value && tab.value === 'all' && pinnedAssets.value.length > 0,
)
const pinnedPreview = computed(() => {
  if (!showPinnedPreview.value) return []
  const assets = showAllPinned.value
    ? pinnedAssets.value
    : pinnedAssets.value.slice(0, pinnedPreviewLimit)
  return assets.map((asset) => marketRow(asset, latest.value, snapshot.value, []))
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
const results = computed(() =>
  filterAssets(pool.value, query.value, 'all').filter(
    (asset) => !sector.value || asset.sector === sector.value,
  ),
)
const sortedRows = computed(() => {
  const items = results.value.map((asset) =>
    marketRow(asset, latest.value, snapshot.value, series.value.get(asset.id) ?? []),
  )
  if (order.value === 'relevance') return items
  const [key, direction] = order.value.split(':') as [SortKey, Direction]
  if (key === 'ticker') {
    return items.sort((a, b) =>
      direction === 'asc'
        ? a.asset.symbol.localeCompare(b.asset.symbol)
        : b.asset.symbol.localeCompare(a.asset.symbol),
    )
  }
  const value = (row: (typeof items)[number]) =>
    key === 'volume' ? (isCurrent(row.asset) ? row.asset.volume : null) : row[key]
  return items.sort((a, b) => {
    const left = value(a)
    const right = value(b)
    if (left === null) return right === null ? 0 : 1
    if (right === null) return -1
    return direction === 'asc' ? left - right : right - left
  })
})
const rows = computed(() => sortedRows.value.slice(0, visibleCount.value))
const historyAssets = computed(() =>
  order.value.startsWith('changeWeek:')
    ? results.value.filter((asset) => asset.close !== null)
    : rows.value.map((row) => row.asset),
)
const hasDelayedQuotes = computed(
  () => rows.value.some((row) => row.quote) || pinnedPreview.value.some((row) => row.quote),
)

watch(
  () => auth.user?.id,
  () => {
    showAllPinned.value = false
  },
)

watch([searching, tab], () => {
  const browsing = !searching.value && tab.value === 'all'
  category.value = browsing ? 'stock' : 'all'
  order.value = browsing ? 'volume:desc' : searching.value ? 'relevance' : 'ticker:asc'
  sector.value = ''
})
watch(category, () => {
  sector.value = ''
})
watch([query, category, tab, sector, order], () => {
  visibleCount.value = 20
})
async function refreshMarket() {
  if (hasSymbol.value || document.hidden) return
  void market.load()
  if (supabase) snapshot.value = await marketSnapshot()
}

onMounted(() => {
  if (hasSymbol.value) void market.load()
  else void refreshMarket()
  refreshTimer = setInterval(refreshMarket, quoteRefreshMs)
  document.addEventListener('visibilitychange', refreshMarket)
})
onBeforeUnmount(() => {
  clearInterval(refreshTimer)
  document.removeEventListener('visibilitychange', refreshMarket)
})
watch(hasSymbol, (showingDetail) => {
  if (!showingDetail) void refreshMarket()
})

watch([historyAssets, latest, hasSymbol], async ([assets, day, showingDetail], _old, onCleanup) => {
  weekStatus.value = null
  if (showingDetail || !day || !supabase) return
  if (seriesDay !== day) {
    seriesDay = day
    series.value = new Map()
  }
  const ids = assets.filter((asset) => !series.value.has(asset.id)).map((asset) => asset.id)
  if (!ids.length) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  const sortingWeek = order.value.startsWith('changeWeek:')
  if (sortingWeek) weekStatus.value = 'loading'
  try {
    const groups = new Map<string, Bar[]>(ids.map((id) => [id, []]))
    const batches = []
    for (let start = 0; start < ids.length; start += 70) batches.push(ids.slice(start, start + 70))
    for (let start = 0; start < batches.length; start += 5) {
      const prices = await Promise.all(
        batches
          .slice(start, start + 5)
          .map((ids) => recentHistory(ids, offsetDay(day, -11), day, controller.signal)),
      )
      if (controller.signal.aborted) return
      for (const batch of prices) {
        for (const price of batch) groups.get(price.instrument_id)?.push(price)
      }
    }
    series.value = new Map([...series.value, ...groups])
    weekStatus.value = null
  } catch {
    if (sortingWeek && !controller.signal.aborted) weekStatus.value = 'error'
  }
})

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

    <section v-if="showPinnedPreview" class="pinned-preview" aria-labelledby="pinned-preview-title">
      <div class="pinned-preview-heading">
        <h2 id="pinned-preview-title"><Star :size="18" aria-hidden="true" /> Ativos fixados</h2>
        <UiButton
          v-if="pinnedAssets.length > pinnedPreviewLimit"
          variant="ghost"
          :aria-expanded="showAllPinned"
          aria-controls="pinned-preview-list"
          @click="showAllPinned = !showAllPinned"
        >
          {{ showAllPinned ? 'Mostrar menos' : 'Ver todos (' + pinnedAssets.length + ')' }}
        </UiButton>
      </div>
      <ul id="pinned-preview-list" class="pinned-preview-list" role="list">
        <li v-for="row in pinnedPreview" :key="row.asset.id">
          <RouterLink :to="'/mercado/' + row.asset.symbol" class="pinned-preview-card">
            <AssetMark :asset="row.asset" />
            <span class="pinned-preview-identity">
              <strong>{{ row.asset.symbol }}</strong>
              <small :title="row.asset.name">{{ row.asset.name }}</small>
            </span>
            <span class="pinned-preview-quote">
              <span>
                <strong>{{ quotePrice(row.price) }}</strong>
                <small v-if="row.reference" :title="row.reference.title">{{
                  row.reference.label
                }}</small>
              </span>
              <span
                class="pinned-preview-movement"
                :class="{
                  positive: (row.changeDay ?? 0) > 0,
                  negative: (row.changeDay ?? 0) < 0,
                  muted: row.changeDay === null,
                }"
                title="Variação em relação ao fechamento do pregão anterior"
              >
                <strong>{{ pct(row.changeDay) }}</strong>
                <small>24h</small>
              </span>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>

    <section v-if="latest && !searching && tab === 'all'" aria-labelledby="market-rankings-title">
      <div class="rankings-heading">
        <div>
          <h2 id="market-rankings-title">{{ rankingTitle }}</h2>
          <p v-if="rankingSelection.kind !== category">
            Sem dados para o ranking de {{ categories[category] }} neste pregão.
          </p>
        </div>
        <p>Pregão de {{ dateLabel(latest) }}</p>
      </div>
      <section v-if="breadth" class="market-breadth" aria-labelledby="breadth-title">
        <div class="breadth-summary">
          <h3 id="breadth-title">
            {{
              rankingSelection.kind === 'all' || rankingSelection.kind === 'stock'
                ? 'Amplitude do mercado'
                : 'Amplitude da categoria'
            }}
          </h3>
          <p class="breadth-readout">
            <strong>{{ breadth.shareUp }}%</strong> em alta
          </p>
        </div>
        <div class="breadth-bar" aria-hidden="true">
          <span v-if="breadth.up" class="positive" :style="{ flexGrow: breadth.up }"></span>
          <span v-if="breadth.flat" :style="{ flexGrow: breadth.flat }"></span>
          <span v-if="breadth.down" class="negative" :style="{ flexGrow: breadth.down }"></span>
        </div>
        <p class="breadth-counts">
          <span class="positive">{{ breadth.up }} {{ breadth.up === 1 ? 'alta' : 'altas' }}</span>
          <span class="muted"
            >{{ breadth.flat }} {{ breadth.flat === 1 ? 'estável' : 'estáveis' }}</span
          >
          <span class="negative"
            >{{ breadth.down }} {{ breadth.down === 1 ? 'queda' : 'quedas' }}</span
          >
        </p>
      </section>
      <div v-if="rankings.length" class="ranking-grid">
        <section v-for="ranking in rankings" :key="ranking.key" class="ranking-group">
          <h3>{{ ranking.label }}</h3>
          <p>
            {{
              ranking.key === 'volume'
                ? 'Por volume financeiro'
                : rankingSelection.assets.length > movementUniverse
                  ? 'Entre os ' + movementUniverse + ' ativos mais negociados'
                  : 'Por variação no pregão'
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
      <p v-else class="muted">Sem dados para o ranking deste pregão.</p>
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
          <p v-if="latest" class="muted">Fechamento B3 de {{ dateLabel(latest) }}</p>
          <p v-else-if="market.assets.length" class="muted">
            Fechamentos ainda indisponíveis. Consulte o gráfico na ficha do ativo.
          </p>
        </div>
        <p v-if="hasDelayedQuotes" class="market-quote-source muted">
          Últimos preços via
          <a href="https://brapi.dev/" target="_blank" rel="noopener noreferrer">brapi</a> · com
          atraso. Horário da cotação, da atualização da fonte ou da consulta, em Brasília.
        </p>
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
          <div class="category-filter" role="group" aria-label="Filtrar por classe">
            <button
              v-for="(label, key) in categories"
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
              <option v-if="searching" value="relevance">Relevância</option>
              <optgroup label="Ticker">
                <option value="ticker:asc">A–Z</option>
                <option value="ticker:desc">Z–A</option>
              </optgroup>
              <optgroup v-for="column in sortableColumns" :key="column.key" :label="column.label">
                <option :value="column.key + ':desc'">
                  {{
                    column.key === 'volume'
                      ? 'Maior volume financeiro'
                      : column.label + ' decrescente'
                  }}
                </option>
                <option :value="column.key + ':asc'">
                  {{
                    column.key === 'volume'
                      ? 'Menor volume financeiro'
                      : column.label + ' crescente'
                  }}
                </option>
              </optgroup>
            </select>
          </label>
        </div>
        <p v-if="weekStatus" class="notice" role="status">
          {{
            weekStatus === 'loading'
              ? 'Carregando os dados de 7 dias para ordenar a lista…'
              : 'Não foi possível carregar todos os dados de 7 dias. Selecione a ordenação novamente para tentar de novo.'
          }}
        </p>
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
          <div class="table-scroll" role="region" aria-label="Cotações dos ativos" tabindex="0">
            <table class="data-table quote-table">
              <thead>
                <tr>
                  <th scope="col" class="quote-asset" :aria-sort="sortDirection('ticker')">
                    <button class="quote-sort" type="button" @click="toggleSort('ticker')">
                      Ticker
                      <component
                        :is="
                          sortDirection('ticker') === 'ascending'
                            ? ChevronUp
                            : sortDirection('ticker') === 'descending'
                              ? ChevronDown
                              : ChevronsUpDown
                        "
                        :size="12"
                        aria-hidden="true"
                      />
                    </button>
                  </th>
                  <th scope="col" class="quote-kind">Classe</th>
                  <th
                    v-for="column in sortableColumns"
                    :key="column.key"
                    scope="col"
                    class="num"
                    :class="column.className"
                    :aria-sort="sortDirection(column.key)"
                  >
                    <button
                      class="quote-sort"
                      type="button"
                      :title="column.title"
                      @click="toggleSort(column.key)"
                    >
                      {{ column.label }}
                      <component
                        :is="
                          sortDirection(column.key) === 'ascending'
                            ? ChevronUp
                            : sortDirection(column.key) === 'descending'
                              ? ChevronDown
                              : ChevronsUpDown
                        "
                        :size="12"
                        aria-hidden="true"
                      />
                    </button>
                  </th>
                  <th scope="col" class="num quote-spark">Gráfico 7d</th>
                  <th scope="col" class="row-actions" aria-label="Favoritos"></th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.asset.id"
                  class="asset-row"
                  @click="router.push('/mercado/' + row.asset.symbol)"
                >
                  <td class="quote-asset">
                    <RouterLink :to="'/mercado/' + row.asset.symbol" class="asset-link" @click.stop
                      ><AssetMark :asset="row.asset" /><span
                        ><strong>{{ row.asset.symbol }}</strong
                        ><small :title="row.asset.name">{{ row.asset.name }}</small></span
                      ></RouterLink
                    >
                  </td>
                  <td class="quote-kind"><AssetBadge :kind="row.asset.kind" /></td>
                  <td class="num quote">
                    <strong>{{ quotePrice(row.price) }}</strong>
                    <small v-if="row.reference" :title="row.reference.title">
                      {{ row.reference.label }}
                    </small>
                  </td>
                  <td v-for="period in periods" :key="period.key" class="num">
                    <span
                      class="change"
                      :class="{
                        positive: (row[period.key] ?? 0) > 0,
                        negative: (row[period.key] ?? 0) < 0,
                        muted: row[period.key] === null,
                      }"
                      :title="
                        row[period.key] === null
                          ? 'Dados insuficientes para o período'
                          : period.title
                      "
                      >{{ pct(row[period.key]) }}</span
                    >
                  </td>
                  <td class="num quote-volume muted">
                    {{ money(isCurrent(row.asset) ? row.asset.volume : null) }}
                  </td>
                  <td class="num quote-spark"><WeeklySparkline :bars="row.recent" /></td>
                  <td class="row-actions">
                    <button
                      class="icon-button star"
                      type="button"
                      :aria-label="
                        (market.pinned.includes(row.asset.id) ? 'Desafixar ' : 'Fixar ') +
                        row.asset.symbol
                      "
                      :aria-pressed="market.pinned.includes(row.asset.id)"
                      :disabled="market.pinBusy.includes(row.asset.id)"
                      @click.stop="pin(row.asset)"
                    >
                      <Star :size="18" />
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="table-foot">
            <span>{{ rows.length }} de {{ results.length }} ativos</span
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

<style scoped>
.pinned-preview {
  margin-bottom: 28px;
}
.pinned-preview-heading,
.pinned-preview-heading h2 {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pinned-preview-heading {
  justify-content: space-between;
  min-height: 32px;
  margin-bottom: 10px;
}
.pinned-preview-heading svg {
  color: var(--accent);
  flex-shrink: 0;
}
.pinned-preview-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 212px), 1fr));
  gap: 10px;
  padding: 0;
  margin: 0;
  list-style: none;
}
.pinned-preview-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  height: 100%;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-raised);
  color: var(--text);
  text-decoration: none;
}
.pinned-preview-card:hover {
  background: var(--surface-hover);
}
.pinned-preview-card:hover .pinned-preview-identity strong {
  text-decoration: underline;
}
.pinned-preview-card small {
  display: block;
  color: var(--muted);
  font-size: 0.72rem;
}
.pinned-preview-identity small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pinned-preview-quote {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.pinned-preview-movement {
  text-align: right;
}
.pinned-preview-movement.positive {
  color: var(--positive);
}
.pinned-preview-movement.negative {
  color: var(--negative);
}
@media (max-width: 540px) {
  .pinned-preview-list {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 165px), 1fr));
  }
}
</style>
