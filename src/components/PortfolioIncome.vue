<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { monthLabel, money, today, type Asset } from '@/domain'
import {
  lastDayOfMonth,
  readIncome,
  shiftMonth,
  type IncomeSummary,
  type LedgerFilters,
} from '@/market/portfolio'
import StatusPanel from './StatusPanel.vue'
import UiButton from './UiButton.vue'

const props = defineProps<{ assets: Asset[]; revision: number }>()
const emit = defineEmits<{ drilldown: [filters: Partial<LedgerFilters>] }>()
const data = ref<IncomeSummary>()
const loading = ref(true)
const error = ref(false)
const retry = ref(0)
const through = today()
const from = shiftMonth(through, -11)
const byId = computed(() => new Map(props.assets.map((asset) => [asset.id, asset])))
const months = computed(() => {
  const amounts = new Map(data.value?.months.map((row) => [row.month, row.amount]))
  return Array.from({ length: 12 }, (_, index) => {
    const month = shiftMonth(from, index)
    return { month, amount: amounts.get(month) ?? 0 }
  })
})
const max = computed(() => Math.max(1, ...months.value.map((row) => row.amount)))

watch(
  [() => props.revision, retry],
  async (_current, _previous, onCleanup) => {
    const request = new AbortController()
    onCleanup(() => request.abort())
    loading.value = true
    error.value = false
    try {
      const result = await readIncome(from, through, request.signal)
      if (!request.signal.aborted) data.value = result
    } catch {
      if (!request.signal.aborted) error.value = true
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

function showMonth(month: string) {
  emit('drilldown', {
    kind: 'income',
    from: month,
    through: [lastDayOfMonth(month), through].sort()[0],
  })
}
</script>

<template>
  <section aria-labelledby="income-heading">
    <h2 id="income-heading">Proventos</h2>
    <StatusPanel v-if="loading" tone="loading" message="Carregando proventos…" />
    <StatusPanel v-else-if="error" tone="error" message="Não foi possível carregar os proventos.">
      <UiButton variant="secondary" @click="retry++">Tentar novamente</UiButton>
    </StatusPanel>
    <template v-else-if="data">
      <div class="income-totals">
        <button type="button" class="income-total" @click="emit('drilldown', { kind: 'income' })">
          <span>Proventos recebidos</span><strong>{{ money(data.total) }}</strong>
        </button>
        <button
          type="button"
          class="income-total"
          @click="emit('drilldown', { kind: 'income', from, through })"
        >
          <span>Últimos 12 meses</span><strong>{{ money(data.recent) }}</strong>
        </button>
      </div>
      <div class="income-breakdown">
        <section>
          <h3>Distribuição mensal</h3>
          <ul class="income-list">
            <li v-for="row in months" :key="row.month">
              <button type="button" class="income-row" @click="showMonth(row.month)">
                <span>{{ monthLabel(row.month) }}</span>
                <span class="series-bars" aria-hidden="true"
                  ><span :style="{ width: (row.amount / max) * 100 + '%' }"></span
                ></span>
                <strong>{{ money(row.amount) }}</strong>
              </button>
            </li>
          </ul>
        </section>
        <section>
          <h3>Por ativo</h3>
          <p v-if="!data.assets.length" class="muted">Nenhum provento registrado.</p>
          <ul v-else class="income-list">
            <li v-for="row in data.assets" :key="row.instrument_id">
              <button
                type="button"
                class="income-row"
                @click="emit('drilldown', { kind: 'income', assetId: row.instrument_id })"
              >
                <span>{{ byId.get(row.instrument_id)?.symbol ?? 'Ativo' }}</span>
                <strong>{{ money(row.amount) }}</strong>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </section>
</template>
