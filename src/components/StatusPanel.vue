<script setup lang="ts">
import { CircleAlert, Inbox, LoaderCircle } from '@lucide/vue'
defineProps<{ tone?: 'error' | 'loading' | 'empty'; message: string }>()
</script>
<template>
  <div class="status-panel" :role="tone === 'error' ? 'alert' : 'status'">
    <LoaderCircle v-if="tone === 'loading'" class="spin" :size="23" />
    <CircleAlert v-else-if="tone === 'error'" :size="23" />
    <Inbox v-else :size="23" />
    <p>{{ message }}</p>
    <slot />
  </div>
</template>
