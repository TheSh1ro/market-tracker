<script setup lang="ts">
import { RouterLink } from 'vue-router'
defineProps<{
  to?: string
  variant?: 'primary' | 'secondary' | 'ghost'
  type?: 'button' | 'submit'
}>()
</script>
<template>
  <RouterLink v-if="to" :to="to" class="button" :data-variant="variant ?? 'primary'"
    ><slot
  /></RouterLink>
  <button v-else :type="type ?? 'button'" class="button" :data-variant="variant ?? 'primary'">
    <slot />
  </button>
</template>
