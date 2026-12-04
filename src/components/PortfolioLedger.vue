<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Pencil, Trash2 } from '@lucide/vue'
import {
  dateLabel,
  entryLabels,
  entryTotal,
  isTrade,
  money,
  quotePrice,
  units,
  type Asset,
  type EntryKind,
} from '@/domain'
import { readLedger, type LedgerFilters, type PortfolioEntry } from '@/market/portfolio'
import StatusPanel from './StatusPanel.vue'
import UiButton from './UiButton.vue'

const props = defineProps<{
  filters: LedgerFilters
  assets: Asset[]
  revision: number
  scoped?: boolean
}>()
const emit = defineEmits<{
  edit: [item: PortfolioEntry, remove?: boolean]
  position: [instrumentId: string]
}>()

const pageSize = 20
const page = ref(0)
const count = ref(0)
const entries = ref<PortfolioEntry[]>([])
const loading = ref(true)
const error = ref(false)
const retry = ref(0)
const pages = computed(() => Math.max(1, Math.ceil(count.value / pageSize)))
const byId = computed(() => new Map(props.assets.map((asset) => [asset.id, asset])))
const invalidPeriod = computed(() =>
  Boolean(
    props.filters.from && props.filters.through && props.filters.from > props.filters.through,
  ),
)
const filterKey = computed(() => JSON.stringify(props.filters))

watch(
  filterKey,
  () => {
    page.value = 0
  },
  { flush: 'sync' },
)
watch(
  [filterKey, page, () => props.revision, retry],
  async ([key], previous, onCleanup) => {
    const request = new AbortController()
    onCleanup(() => request.abort())
    if (key !== previous?.[0]) {
      entries.value = []
      count.value = 0
    }
    loading.value = !invalidPeriod.value
    error.value = false
    if (invalidPeriod.value) return
    try {
      const result = await readLedger(props.filters, page.value, pageSize, request.signal)
      if (request.signal.aborted) return
      count.value = result.count
      if (page.value >= pages.value) {
        page.value = pages.value - 1
        return
      }
      entries.value = result.entries
    } catch {
      if (!request.signal.aborted) error.value = true
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

function label(item: PortfolioEntry) {
  return entryLabels[item.entry_type as EntryKind]
}

function total(item: PortfolioEntry) {
  return entryTotal(
    item.entry_type as EntryKind,
    Number(item.quantity),
    Number(item.unit_price),
    Number(item.fees),
    Number(item.cash_amount),
  )
}
</script>

<template>
  <StatusPanel
    v-if="invalidPeriod"
    tone="error"
    message="A data final deve ser igual ou posterior à data inicial."
  />
  <StatusPanel
    v-else-if="loading && !entries.length"
    tone="loading"
    message="Carregando lançamentos…"
  />
  <StatusPanel v-else-if="error" tone="error" message="Não foi possível carregar os lançamentos.">
    <UiButton variant="secondary" @click="retry++">Tentar novamente</UiButton>
  </StatusPanel>
  <StatusPanel v-else-if="!entries.length" message="Nenhum lançamento para este filtro." />
  <template v-else>
    <div
      class="table-scroll"
      tabindex="0"
      role="region"
      aria-label="Tabela de lançamentos"
      :aria-busy="loading"
    >
      <table class="data-table ledger-table">
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th v-if="!scoped" scope="col">Ativo</th>
            <th scope="col">Tipo</th>
            <th scope="col" class="num ledger-extra">Quantidade</th>
            <th scope="col" class="num ledger-extra">Preço unitário</th>
            <th scope="col" class="num ledger-extra">Taxas</th>
            <th scope="col" class="num">Total</th>
            <th scope="col" class="row-actions"><span class="sr-only">Ações</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in entries" :key="item.id">
            <td>{{ dateLabel(item.entry_date) }}</td>
            <td v-if="!scoped">
              <button
                class="text-action ledger-ticker"
                type="button"
                :aria-label="
                  'Ver posição de ' +
                  (byId.get(item.instrument_id)?.symbol ?? 'ativo do lançamento')
                "
                @click="emit('position', item.instrument_id)"
              >
                {{ byId.get(item.instrument_id)?.symbol ?? 'Ativo' }}
              </button>
            </td>
            <td>
              {{ label(item) }}
              <small v-if="item.quantity !== null" class="ledger-mobile muted">
                {{ units(item.quantity) }} × {{ quotePrice(Number(item.unit_price)) }}
                <span v-if="Number(item.fees)"> · {{ money(Number(item.fees)) }} em taxas</span>
              </small>
            </td>
            <td class="num ledger-extra">
              {{ item.quantity === null ? '—' : units(item.quantity) }}
            </td>
            <td class="num ledger-extra">
              {{ quotePrice(item.unit_price === null ? null : Number(item.unit_price)) }}
            </td>
            <td class="num ledger-extra">
              {{ isTrade(item.entry_type as EntryKind) ? money(Number(item.fees)) : '—' }}
            </td>
            <td class="num">{{ money(total(item)) }}</td>
            <td class="row-actions">
              <button
                class="icon-button"
                type="button"
                aria-label="Editar lançamento"
                @click="emit('edit', item)"
              >
                <Pencil :size="16" />
              </button>
              <button
                class="icon-button"
                type="button"
                aria-label="Excluir lançamento"
                @click="emit('edit', item, true)"
              >
                <Trash2 :size="16" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <nav v-if="pages > 1" class="ledger-pagination" aria-label="Paginação dos lançamentos">
      <UiButton variant="secondary" :disabled="page === 0" @click="page--">Anterior</UiButton>
      <span aria-live="polite">Página {{ page + 1 }} de {{ pages }}</span>
      <UiButton variant="secondary" :disabled="page + 1 >= pages" @click="page++">Próxima</UiButton>
    </nav>
  </template>
</template>
