<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { dateLabel, money } from '@/domain'
import type { Bar } from '@/market/api'

const props = defineProps<{ bars: Bar[] }>()
const period = ref(63)
const active = ref<number | null>(null)
const bars = computed(() => props.bars.slice(-period.value))
watch(bars, () => {
  active.value = null
})
const points = computed(() => {
  const values = bars.value.map((bar) => bar.close)
  const min = Math.min(...values)
  const max = Math.max(...values)
  return values.map((value, index) => ({
    x: 12 + (index * 696) / Math.max(values.length - 1, 1),
    y: 185 - ((value - min) * 165) / (max - min || 1),
  }))
})
const line = computed(() => points.value.map((point) => point.x + ',' + point.y).join(' '))
const selected = computed(() =>
  active.value === null ? bars.value.at(-1) : bars.value[active.value],
)
function pointer(event: PointerEvent) {
  const rect = (event.currentTarget as SVGElement).getBoundingClientRect()
  const ratio = Math.min(
    1,
    Math.max(0, (((event.clientX - rect.left) / rect.width) * 720 - 12) / 696),
  )
  active.value = Math.round(ratio * (bars.value.length - 1))
}
</script>
<template>
  <div v-if="bars.length" class="daily-chart">
    <div class="section-heading">
      <div>
        <strong>{{ money(selected?.close ?? null) }}</strong
        ><small> {{ dateLabel(selected?.session_date ?? null) }}</small>
      </div>
      <div class="segments" aria-label="Período do gráfico">
        <button
          v-for="[label, length] in [
            ['1 mês', 21],
            ['3 meses', 63],
            ['1 ano', 252],
          ] as const"
          :key="length"
          type="button"
          :aria-pressed="period === length"
          @click="period = length"
        >
          {{ label }}
        </button>
      </div>
    </div>
    <svg
      viewBox="0 0 720 205"
      role="img"
      aria-label="Evolução dos preços de fechamento"
      @pointermove="pointer"
      @pointerleave="active = null"
    >
      <line
        v-for="height in [20, 75, 130, 185]"
        :key="height"
        x1="12"
        x2="708"
        :y1="height"
        :y2="height"
        class="chart-grid"
      />
      <polyline :points="line" fill="none" class="chart-line" vector-effect="non-scaling-stroke" />
      <circle
        v-if="points[active ?? points.length - 1]"
        :cx="points[active ?? points.length - 1]?.x"
        :cy="points[active ?? points.length - 1]?.y"
        r="4"
        class="chart-point"
      />
    </svg>
    <div class="section-heading muted">
      <small>{{ dateLabel(bars[0]?.session_date ?? null) }}</small
      ><small>{{ dateLabel(bars.at(-1)?.session_date ?? null) }}</small>
    </div>
  </div>
  <p v-else class="muted">Série de fechamentos ainda indisponível.</p>
</template>
