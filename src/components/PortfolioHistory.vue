<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { money, monthLabel, today } from '@/domain'
import { readHistory, shiftMonth, type HistoricalMonth } from '@/market/portfolio'
import StatusPanel from './StatusPanel.vue'
import UiButton from './UiButton.vue'

const props = defineProps<{ revision: number }>()
const latest = shiftMonth(today(), -1).slice(0, 7)
const endMonth = ref(latest)
const rows = ref<HistoricalMonth[]>([])
const loading = ref(true)
const error = ref(false)
const retry = ref(0)
const max = computed(() =>
  Math.max(1, ...rows.value.map((row) => Math.max(row.cost, row.market_value ?? 0))),
)
const validPeriod = computed(
  () =>
    /^\d{4}-(0[1-9]|1[0-2])$/.test(endMonth.value) &&
    endMonth.value >= '0001-01' &&
    endMonth.value <= latest,
)

watch(
  [() => props.revision, endMonth, retry],
  async (_current, _previous, onCleanup) => {
    const request = new AbortController()
    onCleanup(() => request.abort())
    if (!validPeriod.value) return
    loading.value = true
    error.value = false
    try {
      const result = await readHistory(endMonth.value + '-01', request.signal)
      if (!request.signal.aborted) rows.value = result
    } catch {
      if (!request.signal.aborted) error.value = true
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

function coverage(row: HistoricalMonth) {
  if (!row.open_positions) return 'Sem posições abertas'
  const count = row.priced_positions + ' de ' + row.open_positions + ' cotadas'
  return row.priced_positions < row.open_positions ? 'Parcial · ' + count : count
}
</script>

<template>
  <section aria-labelledby="history-heading">
    <h2 id="history-heading">Evolução patrimonial</h2>
    <div class="wallet-filters">
      <label
        >Último mês do período
        <input v-model="endMonth" type="month" min="0001-01" :max="latest" placeholder="AAAA-MM"
      /></label>
      <p class="muted">
        Até 12 meses completos, com o custo e o valor de mercado no fim de cada mês.
      </p>
    </div>
    <StatusPanel v-if="!validPeriod" message="Selecione um mês completo." />
    <StatusPanel v-else-if="loading" tone="loading" message="Carregando evolução patrimonial…" />
    <StatusPanel
      v-else-if="error"
      tone="error"
      message="Não foi possível carregar a evolução patrimonial."
    >
      <UiButton variant="secondary" @click="retry++">Tentar novamente</UiButton>
    </StatusPanel>
    <StatusPanel v-else-if="!rows.length" message="Nenhuma posição registrada até este período." />
    <template v-else>
      <div
        class="table-scroll"
        tabindex="0"
        role="region"
        aria-label="Tabela de evolução patrimonial"
      >
        <table class="data-table history-table">
          <thead>
            <tr>
              <th scope="col">Mês</th>
              <th scope="col" class="num">
                <span class="series-key cost-key" aria-hidden="true"></span> Custo
              </th>
              <th scope="col" class="num">
                <span class="series-key" aria-hidden="true"></span> Valor de mercado
              </th>
              <th scope="col" class="history-bars-cell">
                <span class="sr-only">Séries de custo e valor de mercado</span>
              </th>
              <th scope="col">Cobertura</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.month">
              <th scope="row">
                <time :datetime="row.month.slice(0, 7)" :title="monthLabel(row.month)">
                  {{ row.month.slice(5, 7) }}/{{ row.month.slice(0, 4) }}
                </time>
              </th>
              <td class="num">
                {{ money(row.cost) }}
                <span class="series-bars history-mobile-bars" aria-hidden="true">
                  <span class="cost-bar" :style="{ width: (row.cost / max) * 100 + '%' }"></span>
                </span>
              </td>
              <td class="num">
                {{ money(row.market_value) }}
                <span class="series-bars history-mobile-bars" aria-hidden="true">
                  <span :style="{ width: ((row.market_value ?? 0) / max) * 100 + '%' }"></span>
                </span>
              </td>
              <td class="history-bars-cell">
                <span class="series-bars" aria-hidden="true">
                  <span class="cost-bar" :style="{ width: (row.cost / max) * 100 + '%' }"></span>
                  <span :style="{ width: ((row.market_value ?? 0) / max) * 100 + '%' }"></span>
                </span>
              </td>
              <td class="history-coverage">
                {{ coverage(row) }}
                <small v-if="row.stale_positions"
                  >{{ row.stale_positions }} com fechamento anterior ao mês</small
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="rows.some((row) => row.priced_positions < row.open_positions)" class="chart-credit">
        Em meses com cobertura parcial, o valor de mercado soma as posições com fechamento
        disponível.
      </p>
    </template>
  </section>
</template>
