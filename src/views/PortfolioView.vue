<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronDown, ChevronRight, CirclePlus, X } from '@lucide/vue'
import AssetMark from '@/components/AssetMark.vue'
import AssetPicker from '@/components/AssetPicker.vue'
import EntryDialog from '@/components/EntryDialog.vue'
import PortfolioLedger from '@/components/PortfolioLedger.vue'
import PortfolioIncome from '@/components/PortfolioIncome.vue'
import PortfolioHistory from '@/components/PortfolioHistory.vue'
import StatusPanel from '@/components/StatusPanel.vue'
import UiButton from '@/components/UiButton.vue'
import {
  dateLabel,
  entryLabels,
  kindLabels,
  money,
  pct,
  positionMetrics,
  quotePrice,
  summarize,
  today,
  units,
  weightLabel,
  type AssetKind,
  type EntryInput,
  type EntryKind,
  type Position,
} from '@/domain'
import { useMarket } from '@/stores/market'
import { useAuth } from '@/stores/auth'
import { capitalAgoraSource, capitalAgoraUrl } from '@/market/closingQuotes'
import {
  blankFilters,
  readPositions,
  type LedgerFilters,
  type PortfolioEntry,
} from '@/market/portfolio'

const auth = useAuth()
const market = useMarket()
const positions = ref<Position[]>([])
const dialog = ref<InstanceType<typeof EntryDialog>>()
const detail = ref<HTMLDialogElement>()
const activeId = ref('')
const loading = ref(true)
const error = ref(false)
const revision = ref(0)
const refresh = ref(0)

const views = {
  positions: 'Posições',
  ledger: 'Lançamentos',
  income: 'Proventos',
  history: 'Evolução patrimonial',
}
const view = ref<keyof typeof views>('positions')
const ledgerHeading = ref<HTMLElement>()
const filters = ref({ ...blankFilters })
const detailFilters = computed(() => ({ ...blankFilters, assetId: activeId.value }))
const byId = computed(() => new Map(market.assets.map((asset) => [asset.id, asset])))
const activeAsset = computed(() => byId.value.get(activeId.value))
const activePosition = computed(() => {
  if (!activeId.value) return null
  return positionMetrics(
    positions.value.find((position) => position.instrument_id === activeId.value) ?? {
      instrument_id: activeId.value,
      quantity: '0',
      cost: '0',
      realized: '0',
      income: '0',
    },
    activeAsset.value,
  )
})

const wallet = computed(() => summarize(positions.value, market.assets))
const covered = computed(() => wallet.value.rows.length - wallet.value.missing)
const partial = computed(() => covered.value > 0 && wallet.value.missing > 0)
const unpriced = computed(() => wallet.value.rows.length > 0 && covered.value === 0)
const metrics = computed(
  () =>
    [
      ['Custo das posições', wallet.value.cost],
      ['Ganho/perda em aberto', unpriced.value ? null : wallet.value.gain],
      ['Resultado realizado', wallet.value.realized],
    ] as const,
)

type GroupKind = AssetKind | 'unknown'
const groups = computed(() => {
  const grouped = new Map<GroupKind, typeof wallet.value.rows>()
  for (const row of wallet.value.rows) {
    const kind = row.asset?.kind ?? 'unknown'
    const rows = grouped.get(kind) ?? []
    rows.push(row)
    grouped.set(kind, rows)
  }
  return [...grouped]
    .map(([kind, rows]) => {
      const missing = rows.filter((row) => row.value === null).length
      return {
        kind,
        label: kind === 'unknown' ? 'Outros ativos' : kindLabels[kind],
        rows: rows.sort(
          (a, b) =>
            (b.value ?? -1) - (a.value ?? -1) ||
            (a.asset?.symbol ?? a.id).localeCompare(b.asset?.symbol ?? b.id),
        ),
        value: kind === 'unknown' ? null : (wallet.value.allocation.get(kind) ?? null),
        missing,
      }
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.label.localeCompare(b.label))
})
const opened = ref(new Set<GroupKind>())
let initialized = false
watch(groups, (next) => {
  const first = next[0]
  if (!initialized && first) {
    opened.value.add(first.kind)
    initialized = true
  }
})

function toggle(kind: GroupKind) {
  if (opened.value.has(kind)) opened.value.delete(kind)
  else opened.value.add(kind)
}

function weight(value: number | null) {
  return weightLabel(value !== null && wallet.value.value > 0 ? value / wallet.value.value : null)
}

watch(
  () => auth.user?.id,
  () => {
    positions.value = []
    opened.value.clear()
    initialized = false
    filters.value = { ...blankFilters }
    detail.value?.close()
    view.value = 'positions'
  },
  { flush: 'sync' },
)

watch(
  [() => auth.user?.id, refresh],
  async ([user], _previous, onCleanup) => {
    const request = new AbortController()
    onCleanup(() => request.abort())
    if (!user) return
    loading.value = true
    error.value = false
    try {
      const [totals] = await Promise.all([readPositions(request.signal), market.load()])
      if (request.signal.aborted) return
      positions.value = totals
    } catch {
      if (!request.signal.aborted) error.value = true
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

const pickerAvailable = computed(() => market.assets.some((asset) => asset.active))
const hasPositions = computed(() => positions.value.length > 0)

async function showPosition(instrumentId: string) {
  activeId.value = instrumentId
  await nextTick()
  detail.value?.showModal()
}

function closePosition() {
  activeId.value = ''
  if (document.activeElement === document.body)
    document.getElementById('wallet-' + view.value)?.focus()
}

async function showLedger(next: Partial<LedgerFilters>) {
  filters.value = { ...blankFilters, ...next }
  view.value = 'ledger'
  await nextTick()
  ledgerHeading.value?.focus()
}

function edit(item: PortfolioEntry, remove = false) {
  const existing: EntryInput = {
    id: item.id,
    assetId: item.instrument_id,
    kind: item.entry_type as EntryKind,
    date: item.entry_date,
    quantity: item.quantity?.toString() ?? '',
    price: item.unit_price?.toString() ?? '',
    fees: item.fees.toString(),
    income: item.cash_amount?.toString() ?? '',
  }
  void dialog.value?.open(existing.kind, existing, remove)
}

function saved() {
  refresh.value++
  revision.value++
}
</script>

<template>
  <section>
    <div class="section-heading portfolio-title">
      <h1>Minha carteira</h1>
      <UiButton
        v-if="hasPositions || view !== 'positions'"
        :disabled="!pickerAvailable"
        @click="dialog?.open('buy')"
      >
        <CirclePlus :size="17" /> Adicionar lançamento
      </UiButton>
    </div>

    <nav class="wallet-nav" aria-label="Seções da carteira">
      <button
        v-for="(label, key) in views"
        :id="'wallet-' + key"
        :key="key"
        class="wallet-tab"
        type="button"
        :aria-label="label"
        :aria-current="view === key ? 'true' : undefined"
        @click="view = key"
      >
        {{ key === 'history' ? 'Evolução' : label }}
      </button>
    </nav>
    <div v-if="market.error" class="notice wallet-catalog-error" role="alert">
      O catálogo de ativos está indisponível.
      <UiButton variant="secondary" @click="market.load(true)">Tentar carregar catálogo</UiButton>
    </div>

    <template v-if="view === 'positions'">
      <StatusPanel
        v-if="error"
        tone="error"
        message="Não foi possível atualizar o resumo da carteira."
      >
        <UiButton variant="secondary" @click="refresh++">Tentar novamente</UiButton>
      </StatusPanel>
      <StatusPanel
        v-if="loading && !hasPositions"
        tone="loading"
        message="Carregando sua carteira…"
      />
      <section v-else-if="!hasPositions && !error" class="wallet-empty">
        <h2>Adicionar primeiro lançamento</h2>
        <p class="muted">Registre uma compra ou informe uma posição que você já tinha.</p>
        <div class="wallet-actions">
          <UiButton :disabled="!pickerAvailable" @click="dialog?.open('buy')"
            ><CirclePlus :size="17" /> Registrar compra</UiButton
          >
          <UiButton
            variant="secondary"
            :disabled="!pickerAvailable"
            @click="dialog?.open('opening')"
            >Informar posição inicial</UiButton
          >
        </div>
      </section>
      <template v-else-if="hasPositions">
        <dl class="metric-grid" aria-label="Resumo financeiro" :aria-busy="loading">
          <div class="panel metric">
            <dt>{{ partial ? 'Subtotal cotado' : 'Valor de mercado' }}</dt>
            <dd>
              <strong>{{ money(unpriced ? null : wallet.value) }}</strong>
            </dd>
            <small v-if="wallet.missing" class="muted"
              >{{ covered }} de {{ wallet.rows.length }} posições cotadas</small
            >
          </div>
          <div v-for="[label, value] in metrics" :key="label" class="panel metric">
            <dt>{{ label }}</dt>
            <dd>
              <strong>{{ money(value) }}</strong>
            </dd>
            <small v-if="partial && label === 'Ganho/perda em aberto'" class="muted"
              >Nas posições cotadas</small
            >
          </div>
          <div class="panel metric">
            <dt>Proventos recebidos</dt>
            <dd>
              <button
                type="button"
                class="text-action"
                aria-label="Ver todos os lançamentos de proventos"
                @click="showLedger({ kind: 'income' })"
              >
                <strong>{{ money(wallet.income) }}</strong>
              </button>
            </dd>
          </div>
        </dl>
        <section aria-labelledby="positions-heading">
          <h2 id="positions-heading">Posições abertas</h2>
          <StatusPanel v-if="!groups.length" message="Sua carteira está sem posições abertas.">
            <UiButton variant="secondary" @click="showLedger({})">Ver lançamentos</UiButton>
          </StatusPanel>
          <section v-for="group in groups" :key="group.kind" class="position-group">
            <h3>
              <button
                type="button"
                class="position-group-heading"
                :aria-expanded="opened.has(group.kind)"
                :aria-controls="'positions-' + group.kind"
                @click="toggle(group.kind)"
              >
                <ChevronDown v-if="opened.has(group.kind)" :size="17" aria-hidden="true" />
                <ChevronRight v-else :size="17" aria-hidden="true" />
                <span
                  ><strong>{{ group.label }}</strong
                  ><small
                    >{{ group.rows.length }}
                    {{ group.rows.length === 1 ? 'ativo' : 'ativos' }}</small
                  ></span
                >
                <span class="group-value"
                  ><strong>{{ money(group.value) }}</strong
                  ><small v-if="group.missing && group.value !== null">Subtotal cotado</small></span
                >
                <span class="group-weight" aria-label="Peso na carteira">{{
                  weight(group.value)
                }}</span>
              </button>
            </h3>
            <div
              v-show="opened.has(group.kind)"
              :id="'positions-' + group.kind"
              class="table-scroll"
            >
              <table class="data-table position-table">
                <thead>
                  <tr>
                    <th scope="col">Ativo</th>
                    <th scope="col" class="num position-extra">Quantidade</th>
                    <th scope="col" class="num position-extra">Preço médio</th>
                    <th scope="col" class="num position-extra">Fechamento</th>
                    <th scope="col" class="num">Valor atual</th>
                    <th scope="col" class="num">Ganho/perda</th>
                    <th scope="col" class="num position-extra">Peso</th>
                    <th scope="col" class="position-extra"><span class="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in group.rows" :key="row.id">
                    <td>
                      <div class="asset-link position-asset">
                        <AssetMark v-if="row.asset" :asset="row.asset" />
                        <div>
                          <strong>{{ row.asset?.symbol ?? 'Ativo' }}</strong>
                          <button
                            type="button"
                            class="text-action position-mobile"
                            :aria-label="'Ver posição de ' + (row.asset?.symbol ?? 'ativo')"
                            @click="showPosition(row.id)"
                          >
                            Ver posição
                          </button>
                        </div>
                      </div>
                    </td>
                    <td class="num position-extra">{{ units(row.quantity) }}</td>
                    <td class="num position-extra">{{ quotePrice(row.average) }}</td>
                    <td class="num quote position-extra">
                      {{ quotePrice(row.asset?.close ?? null) }}
                      <small v-if="row.asset?.session_date">{{
                        dateLabel(row.asset.session_date)
                      }}</small>
                    </td>
                    <td class="num">{{ money(row.value) }}</td>
                    <td
                      class="num quote"
                      :class="{ positive: (row.gain ?? 0) > 0, negative: (row.gain ?? 0) < 0 }"
                    >
                      {{ money(row.gain)
                      }}<small v-if="row.gainPercent !== null">{{ pct(row.gainPercent) }}</small>
                    </td>
                    <td class="num position-extra">{{ weight(row.value) }}</td>
                    <td class="position-extra">
                      <button
                        class="text-action"
                        type="button"
                        :aria-label="'Ver posição de ' + (row.asset?.symbol ?? 'ativo')"
                        @click="showPosition(row.id)"
                      >
                        Ver posição
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </section>
        <p
          v-if="wallet.rows.some((row) => row.asset?.source === capitalAgoraSource)"
          class="chart-credit"
        >
          Fechamentos da B3 via
          <a :href="capitalAgoraUrl" target="_blank" rel="noopener noreferrer">Capital Agora</a>.
        </p>
      </template>
    </template>

    <section v-else-if="view === 'ledger'" aria-labelledby="ledger-heading">
      <h2 id="ledger-heading" ref="ledgerHeading" tabindex="-1">Lançamentos</h2>
      <div class="wallet-filters">
        <AssetPicker v-model="filters.assetId" :assets="market.assets" label="Ativo" />
        <label
          >Tipo
          <select v-model="filters.kind">
            <option value="">Todos os tipos</option>
            <option value="income">Todos os proventos</option>
            <option v-for="(label, key) in entryLabels" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <label>De <input v-model="filters.from" type="date" :max="today()" /></label>
        <label>Até <input v-model="filters.through" type="date" :max="today()" /></label>
        <UiButton
          variant="secondary"
          :disabled="!Object.values(filters).some(Boolean)"
          @click="filters = { ...blankFilters }"
          >Limpar filtros</UiButton
        >
      </div>
      <PortfolioLedger
        :filters="filters"
        :assets="market.assets"
        :revision="revision"
        @edit="edit"
        @position="showPosition"
      />
    </section>
    <PortfolioIncome
      v-else-if="view === 'income'"
      :assets="market.assets"
      :revision="revision"
      @drilldown="showLedger"
    />
    <PortfolioHistory v-else :revision="revision" />

    <dialog
      ref="detail"
      class="position-dialog"
      aria-labelledby="position-title"
      @close="closePosition"
    >
      <template v-if="activePosition">
        <header class="section-heading position-dialog-heading">
          <div class="asset-link">
            <AssetMark v-if="activeAsset" :asset="activeAsset" />
            <div>
              <h2 id="position-title">{{ activeAsset?.symbol ?? 'Posição' }}</h2>
              <p v-if="activeAsset" class="muted">{{ activeAsset.name }}</p>
            </div>
          </div>
          <button
            class="icon-button"
            type="button"
            aria-label="Fechar posição"
            autofocus
            @click="detail?.close()"
          >
            <X :size="19" />
          </button>
        </header>
        <div class="position-dialog-body">
          <dl class="position-metrics">
            <div>
              <dt>Quantidade</dt>
              <dd>{{ units(activePosition.quantity) }}</dd>
            </div>
            <div>
              <dt>Custo da posição</dt>
              <dd>{{ money(activePosition.cost) }}</dd>
            </div>
            <div>
              <dt>Preço médio</dt>
              <dd>{{ quotePrice(activePosition.average) }}</dd>
            </div>
            <div>
              <dt>Fechamento</dt>
              <dd>
                {{ quotePrice(activeAsset?.close ?? null)
                }}<small v-if="activeAsset?.session_date">{{
                  dateLabel(activeAsset.session_date)
                }}</small>
              </dd>
            </div>
            <div>
              <dt>Valor atual</dt>
              <dd>{{ money(activePosition.value) }}</dd>
            </div>
            <div>
              <dt>Peso na carteira</dt>
              <dd>{{ weight(activePosition.value) }}</dd>
            </div>
            <div>
              <dt>Ganho/perda em aberto</dt>
              <dd>
                {{ money(activePosition.gain)
                }}<small v-if="activePosition.gainPercent !== null">{{
                  pct(activePosition.gainPercent)
                }}</small>
              </dd>
            </div>
            <div>
              <dt>Resultado realizado</dt>
              <dd>{{ money(activePosition.realized) }}</dd>
            </div>
            <div>
              <dt>Proventos recebidos</dt>
              <dd>{{ money(activePosition.income) }}</dd>
            </div>
          </dl>
          <div class="wallet-actions">
            <UiButton v-if="activeAsset" @click="dialog?.open('buy', undefined, false, activeId)"
              ><CirclePlus :size="17" /> Adicionar lançamento</UiButton
            >
            <UiButton
              v-if="activeAsset"
              :to="'/mercado/' + activeAsset.symbol"
              variant="secondary"
              @click="detail?.close()"
              >Ver no mercado</UiButton
            >
          </div>
          <h3>Lançamentos do ativo</h3>
          <PortfolioLedger
            :filters="detailFilters"
            :assets="market.assets"
            :revision="revision"
            scoped
            @edit="edit"
          />
        </div>
      </template>
    </dialog>
    <EntryDialog :key="auth.user?.id" ref="dialog" :assets="market.assets" @saved="saved" />
  </section>
</template>
