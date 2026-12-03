<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
const props = defineProps<{ symbol: string; enabled: boolean }>()
const host = ref<HTMLElement>()
const failed = ref(false)
const theme = ref(document.documentElement.dataset.theme)
let themeObserver: MutationObserver | undefined
onMounted(() => {
  themeObserver = new MutationObserver(() => {
    theme.value = document.documentElement.dataset.theme
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
})
let timeout: ReturnType<typeof setTimeout> | undefined
let observer: MutationObserver | undefined

function cleanup() {
  clearTimeout(timeout)
  observer?.disconnect()
}
watch(
  () => [props.symbol, props.enabled, theme.value],
  async (_value, _previous, onCleanup) => {
    cleanup()
    failed.value = false
    let current = true
    onCleanup(() => {
      current = false
      cleanup()
    })
    if (!props.enabled) return
    await nextTick()
    if (!host.value || !current) return
    const element = host.value
    element.replaceChildren()
    const body = document.createElement('div')
    body.className = 'tradingview-widget-container__widget'
    const script = document.createElement('script')
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js'
    script.async = true
    script.textContent = JSON.stringify({
      symbol: 'BMFBOVESPA:' + props.symbol,
      interval: '15',
      timezone: 'America/Sao_Paulo',
      theme: theme.value === 'dark' ? 'dark' : 'light',
      style: '3',
      locale: 'br',
      allow_symbol_change: false,
      hide_side_toolbar: false,
      autosize: true,
      width: '100%',
      height: '100%',
    })
    script.onerror = () => {
      if (current) failed.value = true
    }
    observer = new MutationObserver(() => {
      if (element.querySelector('iframe')) cleanup()
    })
    observer.observe(element, { childList: true, subtree: true })
    timeout = setTimeout(() => {
      if (current) failed.value = true
    }, 12000)
    element.append(body, script)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  cleanup()
  themeObserver?.disconnect()
})
</script>
<template>
  <template v-if="enabled">
    <div v-show="!failed" ref="host" class="tradingview-widget-container trading-chart"></div>
    <p v-if="failed" class="notice" role="status">
      Gráfico intradiário indisponível. Consulte os fechamentos abaixo.
    </p>
    <p class="chart-instruction">
      Para comparar dois pontos, selecione Medir (régua na lateral) e arraste no gráfico.
    </p>
    <p class="chart-credit">
      <a
        :href="'https://br.tradingview.com/symbols/BMFBOVESPA-' + symbol + '/'"
        target="_blank"
        rel="noopener noreferrer"
        >{{ symbol }} no TradingView</a
      >
      · cotação da B3 com atraso aproximado de 15 min.
    </p>
  </template>
</template>
