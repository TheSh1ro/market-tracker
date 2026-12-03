<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { dateLabel, pct, quotePrice } from '@/domain'
import type { Bar } from '@/market/api'

const props = defineProps<{ bars: Bar[] }>()
const period = ref(63)
const active = ref<number | null>(null)
const anchor = ref<number | null>(null)
const dragging = ref(false)
const svg = ref<SVGSVGElement>()
const width = ref(1000)
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = Math.max(280, entry.contentRect.width)
  })
  if (svg.value) observer.observe(svg.value)
})
onBeforeUnmount(() => observer?.disconnect())
const bars = computed(() => props.bars.slice(-period.value))
watch(bars, () => {
  active.value = null
  anchor.value = null
  dragging.value = false
})
const min = computed(() => Math.min(...bars.value.map((bar) => bar.close)))
const max = computed(() => Math.max(...bars.value.map((bar) => bar.close)))
const span = computed(() => max.value - min.value || Math.max(max.value * 0.02, 0.00000001))
const floor = computed(() => Math.max(0, min.value - span.value * 0.12))
const ceiling = computed(() => max.value + span.value * 0.12)
const right = computed(() => width.value - 78)
const points = computed(() =>
  bars.value.map((bar, index) => ({
    x: 12 + (index * (right.value - 12)) / Math.max(bars.value.length - 1, 1),
    y: 355 - ((bar.close - floor.value) * 325) / (ceiling.value - floor.value),
  })),
)
const line = computed(() => points.value.map((point) => `${point.x},${point.y}`).join(' '))
const selectedIndex = computed(() => active.value ?? bars.value.length - 1)
const selected = computed(() => bars.value[selectedIndex.value])
const start = computed(() => (anchor.value === null ? undefined : bars.value[anchor.value]))
const variation = computed(() =>
  start.value && selected.value && start.value.close !== 0
    ? (selected.value.close / start.value.close - 1) * 100
    : null,
)
const ticks = computed(() =>
  Array.from({ length: 5 }, (_, i) => ({
    y: 30 + (i * 325) / 4,
    value: ceiling.value - (i * (ceiling.value - floor.value)) / 4,
  })),
)
function pointer(event: PointerEvent) {
  const rect = (event.currentTarget as SVGElement).getBoundingClientRect()
  const x = ((event.clientX - rect.left) * width.value) / rect.width
  active.value = Math.round(
    Math.min(1, Math.max(0, (x - 12) / (right.value - 12))) * (bars.value.length - 1),
  )
}
function down(event: PointerEvent) {
  if (event.button !== 0) return
  pointer(event)
  anchor.value = active.value
  dragging.value = true
  ;(event.currentTarget as SVGElement).setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (dragging.value || anchor.value === null) pointer(event)
}
function up(event: PointerEvent) {
  if (!dragging.value) return
  pointer(event)
  dragging.value = false
  ;(event.currentTarget as SVGElement).releasePointerCapture(event.pointerId)
}
function clear() {
  anchor.value = null
  active.value = null
  dragging.value = false
}
function keyboard(event: KeyboardEvent) {
  if (['ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Escape', 'Home', 'End'].includes(event.key))
    event.preventDefault()
  if (event.key === 'Escape') return clear()
  if (event.key === 'Enter' || event.key === ' ') {
    anchor.value = selectedIndex.value
    return
  }
  if (event.key === 'Home') active.value = 0
  if (event.key === 'End') active.value = bars.value.length - 1
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (event.shiftKey && anchor.value === null) anchor.value = selectedIndex.value
    active.value = Math.max(
      0,
      Math.min(bars.value.length - 1, selectedIndex.value + (event.key === 'ArrowLeft' ? -1 : 1)),
    )
  }
}
</script>
<template>
  <div v-if="bars.length" class="daily-chart">
    <div class="section-heading">
      <div class="chart-readout" aria-live="polite">
        <strong>{{ quotePrice(selected?.close ?? null) }}</strong>
        <small>{{ dateLabel(selected?.session_date ?? null) }}</small>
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
    <div class="chart-selection-slot">
      <div v-if="start && selected" class="section-heading chart-selection" role="status">
        <span
          ><small
            >{{ dateLabel(start.session_date) }} → {{ dateLabel(selected.session_date) }}</small
          >
          <strong
            class="change"
            :class="{ positive: (variation ?? 0) >= 0, negative: (variation ?? 0) < 0 }"
            >{{ pct(variation) }}</strong
          >
          <small>{{ quotePrice(start.close) }} → {{ quotePrice(selected.close) }}</small></span
        >
        <button type="button" class="icon-button" aria-label="Limpar comparação" @click="clear">
          ×
        </button>
      </div>
    </div>
    <svg
      ref="svg"
      :viewBox="`0 0 ${width} 400`"
      preserveAspectRatio="none"
      role="img"
      tabindex="0"
      aria-label="Evolução dos preços de fechamento"
      aria-describedby="chart-help"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="clear"
      @pointerleave="anchor === null && (active = null)"
      @keydown="keyboard"
    >
      <g v-for="tick in ticks" :key="tick.y">
        <line
          x1="12"
          :x2="right"
          :y1="tick.y"
          :y2="tick.y"
          class="chart-grid"
          stroke-dasharray="3 5"
        />
        <text :x="right + 12" :y="tick.y + 4" class="chart-axis">
          {{
            tick.value.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: Math.abs(tick.value) < 0.01 ? 8 : 2,
            })
          }}
        </text>
      </g>
      <rect
        v-if="anchor !== null && points[anchor] && points[selectedIndex]"
        :x="Math.min(points[anchor]!.x, points[selectedIndex]!.x)"
        y="15"
        :width="Math.abs(points[anchor]!.x - points[selectedIndex]!.x)"
        height="340"
        class="chart-range"
      />
      <polyline :points="line" fill="none" class="chart-line" vector-effect="non-scaling-stroke" />
      <line
        v-if="anchor !== null && points[anchor]"
        :x1="points[anchor]!.x"
        :x2="points[anchor]!.x"
        y1="15"
        y2="355"
        class="chart-crosshair"
      />
      <template v-if="points[selectedIndex]">
        <line
          :x1="points[selectedIndex]!.x"
          :x2="points[selectedIndex]!.x"
          y1="15"
          y2="355"
          class="chart-crosshair"
        />
        <circle
          :cx="points[selectedIndex]!.x"
          :cy="points[selectedIndex]!.y"
          r="4"
          class="chart-point"
        />
      </template>
      <text x="12" y="390" class="chart-axis">{{ dateLabel(bars[0]?.session_date ?? null) }}</text>
      <text :x="right" y="390" text-anchor="end" class="chart-axis">
        {{ dateLabel(bars.at(-1)?.session_date ?? null) }}
      </text>
    </svg>
    <p id="chart-help" class="chart-instruction">
      Arraste entre dois pontos para comparar a variação. No teclado: ← → navegam, Enter marca o
      início, Esc limpa.
    </p>
  </div>
  <p v-else class="muted">
    Série de fechamentos ainda indisponível. Consulte o gráfico intradiário.
  </p>
</template>
