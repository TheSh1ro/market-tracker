<script setup lang="ts">
import type { Asset } from '@/domain'
defineProps<{ asset: Pick<Asset, 'symbol' | 'kind'> }>()
</script>
<template>
  <span class="asset-mark" :data-kind="asset.kind" aria-hidden="true">{{
    asset.symbol.slice(0, 2)
  }}</span>
</template>
