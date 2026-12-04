<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { filterAssets } from '@/market/api'
import { kindLabels, type Asset } from '@/domain'

const props = defineProps<{ assets: Asset[]; label: string; required?: boolean }>()
const selectedId = defineModel<string>({ required: true })
const id = useId()
const query = ref('')
const expanded = ref(false)
const index = ref(-1)
const selected = computed(() => props.assets.find((asset) => asset.id === selectedId.value))
const options = computed(() =>
  filterAssets(props.assets, selected.value ? '' : query.value, 'all').slice(0, 10),
)
const activeId = computed(() => (index.value < 0 ? undefined : id + '-' + index.value))

watch(
  selected,
  (asset) => {
    if (asset) query.value = asset.symbol
  },
  { immediate: true },
)
watch(selectedId, (value) => {
  if (!value && !expanded.value) query.value = ''
})

function change(event: Event) {
  query.value = (event.target as HTMLInputElement).value
  expanded.value = true
  selectedId.value = ''
  index.value = -1
}

function close() {
  expanded.value = false
  index.value = -1
}

function choose(asset: Asset) {
  query.value = asset.symbol
  selectedId.value = asset.id
  close()
}

function keydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    expanded.value = true
    const last = options.value.length - 1
    index.value =
      event.key === 'ArrowDown'
        ? Math.min(index.value + 1, last)
        : index.value < 0
          ? last
          : Math.max(0, index.value - 1)
    void nextTick(() => {
      const active = activeId.value && document.getElementById(activeId.value)
      if (active) active.scrollIntoView({ block: 'nearest' })
    })
  } else if (event.key === 'Enter' && expanded.value) {
    const asset = options.value[index.value] ?? (!selected.value ? options.value[0] : undefined)
    if (!asset) return
    event.preventDefault()
    choose(asset)
  } else if (event.key === 'Escape' && expanded.value) {
    event.preventDefault()
    close()
  }
}
</script>

<template>
  <div class="asset-picker">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      :value="query"
      role="combobox"
      aria-autocomplete="list"
      :aria-controls="id + '-options'"
      :aria-expanded="expanded"
      :aria-activedescendant="expanded ? activeId : undefined"
      :aria-required="required"
      autocomplete="off"
      placeholder="Buscar por ticker ou nome"
      @input="change"
      @focus="expanded = !selected"
      @click="expanded = true"
      @blur="close"
      @keydown="keydown"
    />
    <ul
      v-show="expanded"
      :id="id + '-options'"
      class="asset-options"
      role="listbox"
      :aria-label="label"
    >
      <li
        v-for="(asset, optionIndex) in options"
        :id="id + '-' + optionIndex"
        :key="asset.id"
        role="option"
        :aria-selected="index === optionIndex"
        @pointerdown.prevent
        @click="choose(asset)"
      >
        <strong>{{ asset.symbol }}</strong>
        <span>{{ asset.name }}</span>
        <small>{{ kindLabels[asset.kind] }}</small>
      </li>
      <li v-if="!options.length" role="presentation" class="muted">Nenhum ativo encontrado.</li>
    </ul>
  </div>
</template>
