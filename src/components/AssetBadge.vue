<script setup lang="ts">
import { kindLabels, type AssetKind } from '@/domain'
defineProps<{ kind: AssetKind }>()
</script>
<template>
  <span class="tag">{{ kindLabels[kind] }}</span>
</template>
