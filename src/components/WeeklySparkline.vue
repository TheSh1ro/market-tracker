<script setup lang="ts">
import { computed } from 'vue'
import type { Bar } from '@/market/api'

const props = defineProps<{ bars: Bar[] }>()
const chart = computed(() => {
  const first = props.bars[0]
  const last = props.bars.at(-1)
  if (!first || !last || first === last) return null
  const start = Date.parse(first.session_date)
  const duration = Date.parse(last.session_date) - start
  if (duration <= 0) return null
  const prices = props.bars.map((bar) => bar.close)
  const high = Math.max(...prices)
  const range = high - Math.min(...prices)
  return {
    tone: last.close > first.close ? 'positive' : last.close < first.close ? 'negative' : 'muted',
    points: props.bars
      .map((bar) => {
        const x = 2 + (108 * (Date.parse(bar.session_date) - start)) / duration
        const y = range ? 3 + (26 * (high - bar.close)) / range : 16
        return x + ',' + y
      })
      .join(' '),
  }
})
</script>

<template>
  <svg
    v-if="chart"
    class="weekly-sparkline"
    :class="chart.tone"
    viewBox="0 0 112 32"
    role="img"
    aria-label="Evolução do preço em 7 dias"
  >
    <polyline
      :points="chart.points"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linejoin="round"
      stroke-linecap="round"
    />
  </svg>
  <span v-else class="muted">—</span>
</template>
