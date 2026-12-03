<script setup lang="ts">
import { Search, X } from '@lucide/vue'
defineProps<{ label?: string; placeholder?: string }>()
const model = defineModel<string>({ required: true })
</script>
<template>
  <label class="search">
    <Search :size="19" aria-hidden="true" />
    <input
      v-model="model"
      type="search"
      :aria-label="label ?? 'Buscar ativo'"
      :placeholder="placeholder ?? 'Busque por código ou nome do ativo'"
      autocomplete="off"
    />
    <button
      v-if="model"
      class="icon-button"
      type="button"
      aria-label="Limpar busca"
      @click="model = ''"
    >
      <X :size="17" />
    </button>
  </label>
</template>
