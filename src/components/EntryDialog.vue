<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { X } from '@lucide/vue'
import type { Asset, EntryInput, EntryKind } from '@/domain'
import { entryLabels, isTrade, today, validateEntry } from '@/domain'
import { supabase } from '@/client'
import AssetSearch from './AssetSearch.vue'
import UiButton from './UiButton.vue'
import { filterAssets } from '@/market/api'

const props = defineProps<{ assets: Asset[] }>()
const emit = defineEmits<{ saved: [] }>()
const dialog = ref<HTMLDialogElement>()
const form = ref<EntryInput>()
const editing = ref(false)
const removing = ref(false)
const saving = ref(false)
const error = ref('')
const search = ref('')
const options = computed(() =>
  filterAssets(
    props.assets.filter((asset) => asset.active || asset.id === form.value?.assetId),
    search.value,
    'all',
  ).slice(0, 60),
)
const selected = computed(() => props.assets.find((asset) => asset.id === form.value?.assetId))

async function open(kind: EntryKind, existing?: EntryInput, remove = false) {
  form.value = existing
    ? { ...existing }
    : {
        id: crypto.randomUUID(),
        assetId: '',
        kind,
        date: today(),
        quantity: '',
        price: '',
        fees: '',
        income: '',
      }
  search.value = ''
  error.value = ''
  editing.value = Boolean(existing)
  removing.value = remove
  await nextTick()
  dialog.value?.showModal()
}

async function save() {
  if (!form.value || !supabase || saving.value) return
  saving.value = true
  error.value = ''
  try {
    let args
    try {
      args = validateEntry(form.value)
    } catch (cause) {
      if (!removing.value) throw cause
    }
    const { error: failure } = await supabase.rpc(
      'save_portfolio_entry',
      (removing.value
        ? {
            entry_id: form.value.id,
            asset_id: form.value.assetId,
            kind: form.value.kind,
            trade_date: form.value.date,
            units: null,
            price: null,
            charges: null,
            income_value: null,
            remove_entry: true,
          }
        : args) as NonNullable<Parameters<typeof supabase.rpc<'save_portfolio_entry'>>[1]>,
    )
    if (failure) {
      if (failure.code === '23505' && failure.message.includes('entries_one_opening'))
        throw new Error('Este ativo já tem uma posição inicial.')
      if (failure.code === '23514' && !failure.message.includes('constraint'))
        throw new Error(failure.message)
      throw new Error('Verifique os dados do lançamento e tente novamente.')
    }
    dialog.value?.close()
    emit('saved')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Não foi possível salvar o lançamento.'
  } finally {
    saving.value = false
  }
}

defineExpose({ open })
</script>
<template>
  <dialog ref="dialog" aria-labelledby="entry-title" @cancel="saving && $event.preventDefault()">
    <div class="section-heading">
      <h2 id="entry-title">
        {{
          removing
            ? 'Excluir lançamento'
            : editing
              ? 'Editar lançamento'
              : form?.kind === 'opening'
                ? 'Adicionar lançamento'
                : 'Adicionar lançamento'
        }}
      </h2>
      <button
        type="button"
        class="icon-button"
        aria-label="Fechar"
        :disabled="saving"
        @click="dialog?.close()"
      >
        <X :size="19" />
      </button>
    </div>
    <form v-if="form" class="entry-form" @submit.prevent="save">
      <div class="entry-body">
        <p v-if="removing" class="muted">
          Excluir {{ entryLabels[form.kind].toLowerCase() }} de {{ selected?.symbol }}? Os saldos
          serão recalculados.
        </p>
        <template v-else>
          <AssetSearch
            v-model="search"
            label="Filtrar ativos do lançamento"
            placeholder="Filtrar por nome ou código"
          />
          <label
            >Ativo<select v-model="form.assetId" required>
              <option value="" disabled>Selecione o ativo</option>
              <option
                v-if="selected && !options.some((asset) => asset.id === selected?.id)"
                :value="selected.id"
              >
                {{ selected.symbol }} · {{ selected.name }}
              </option>
              <option v-for="asset in options" :key="asset.id" :value="asset.id">
                {{ asset.symbol }} · {{ asset.name }}
              </option>
            </select></label
          >
          <label
            >Tipo<select v-model="form.kind">
              <option v-for="(label, key) in entryLabels" :key="key" :value="key">
                {{ label }}
              </option>
            </select></label
          >
          <p class="entry-help">
            {{
              form.kind === 'opening'
                ? 'Já tinha este ativo? Informe o saldo e o preço médio antes de começar o histórico.'
                : form.kind === 'buy'
                  ? 'Registre uma compra para somar à sua posição.'
                  : form.kind === 'sell'
                    ? 'Registre uma venda para reduzir sua posição.'
                    : 'Registre o valor líquido do provento recebido.'
            }}
          </p>
          <label>Data<input v-model="form.date" type="date" :max="today()" required /></label>
          <template v-if="isTrade(form.kind)">
            <div class="entry-fields">
              <label
                >Quantidade<input
                  v-model="form.quantity"
                  inputmode="decimal"
                  placeholder="0"
                  required
              /></label>
              <label
                >{{ form.kind === 'opening' ? 'Preço médio (R$)' : 'Preço por unidade (R$)'
                }}<input v-model="form.price" inputmode="decimal" placeholder="0,00" required
              /></label>
            </div>
            <label v-if="form.kind !== 'opening'"
              >Taxas da operação (R$)<input
                v-model="form.fees"
                inputmode="decimal"
                placeholder="0,00"
            /></label>
            <small v-else>Informe a quantidade que já possui e o preço médio nessa data.</small>
          </template>
          <label v-else
            >Valor líquido recebido (R$)<input
              v-model="form.income"
              inputmode="decimal"
              placeholder="0,00"
              required
          /></label>
        </template>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      </div>
      <div class="entry-actions">
        <UiButton variant="secondary" :disabled="saving" @click="dialog?.close()"
          >Cancelar</UiButton
        >
        <UiButton type="submit" :disabled="saving">{{
          saving ? 'Salvando…' : removing ? 'Excluir lançamento' : 'Salvar lançamento'
        }}</UiButton>
      </div>
    </form>
  </dialog>
</template>
