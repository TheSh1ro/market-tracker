<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Asset } from '@/domain'
const props = defineProps<{ asset: Pick<Asset, 'symbol' | 'kind'> }>()
const failed = ref(false)
watch(
  () => props.asset.symbol,
  () => {
    failed.value = false
  },
)
</script>
<template>
  <span class="asset-mark" :data-kind="asset.kind" aria-hidden="true">
    <img
      v-if="!failed"
      :src="'https://icons.brapi.dev/icons/' + encodeURIComponent(asset.symbol) + '.svg'"
      alt=""
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      @error="failed = true"
    />
    <span v-else>{{ asset.symbol.slice(0, 2) }}</span>
  </span>
</template>
