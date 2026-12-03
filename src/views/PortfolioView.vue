<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CirclePlus, Pencil, Plus, Trash2 } from '@lucide/vue'
import AssetMark from '@/components/AssetMark.vue'
import AssetBadge from '@/components/AssetBadge.vue'
import EntryDialog from '@/components/EntryDialog.vue'
import StatusPanel from '@/components/StatusPanel.vue'
import UiButton from '@/components/UiButton.vue'
import { supabase } from '@/client'
import {
  dateLabel,
  entryLabels,
  isTrade,
  kindLabels,
  money,
  summarize,
  units,
  type EntryInput,
  type EntryKind,
  type Position,
} from '@/domain'
import { useMarket } from '@/stores/market'
import { useAuth } from '@/stores/auth'
import { capitalAgoraSource, capitalAgoraUrl } from '@/market/closingQuotes'
import type { Tables } from '@/database.types'

const auth = useAuth()
const market = useMarket()
const entries = ref<Tables<'portfolio_entries'>[]>([])
const positions = ref<Position[]>([])
const dialog = ref<InstanceType<typeof EntryDialog>>()
const loading = ref(true)
const error = ref(false)
const wallet = computed(() => summarize(positions.value, market.assets))
const byId = computed(() => new Map(market.assets.map((asset) => [asset.id, asset])))
const metrics = computed(
  () =>
    [
      [
        'Valor de mercado',
        wallet.value.missing === wallet.value.rows.length && wallet.value.missing
          ? null
          : wallet.value.value,
      ],
      ['Custo das posições', wallet.value.cost],
      [
        'Ganho/perda em aberto',
        wallet.value.missing === wallet.value.rows.length && wallet.value.missing
          ? null
          : wallet.value.gain,
      ],
      ['Resultado realizado', wallet.value.realized],
      ['Proventos recebidos', wallet.value.income],
    ] as const,
)

let generation = 0
async function load() {
  const ticket = ++generation
  const user = auth.user?.id
  if (!supabase || !user) {
    entries.value = []
    positions.value = []
    return
  }
  loading.value = true
  error.value = false
  try {
    const ledger: Tables<'portfolio_entries'>[] = []
    const summary = supabase.rpc('portfolio_positions')
    const [totals] = await Promise.all([summary, market.load()])
    if (totals.error || market.error) throw totals.error ?? new Error()
    for (let start = 0; ; start += 1000) {
      const history = await supabase
        .from('portfolio_entries')
        .select('*')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(start, start + 999)
      if (history.error) throw history.error
      ledger.push(...history.data)
      if (history.data.length < 1000) break
    }
    if (ticket !== generation || auth.user?.id !== user) return
    entries.value = ledger
    positions.value = totals.data
  } catch {
    if (ticket === generation) error.value = true
  } finally {
    if (ticket === generation) loading.value = false
  }
}
watch(
  () => auth.user?.id,
  () => {
    entries.value = []
    positions.value = []
    void load()
  },
  { immediate: true },
)

function edit(item: Tables<'portfolio_entries'>, remove = false) {
  const existing: EntryInput = {
    id: item.id,
    assetId: item.instrument_id,
    kind: item.entry_type as EntryKind,
    date: item.entry_date,
    quantity: item.quantity?.toString() ?? '',
    price: item.unit_price?.toString() ?? '',
    fees: item.fees.toString(),
    income: item.cash_amount?.toString() ?? '',
  }
  void dialog.value?.open(existing.kind, existing, remove)
}
</script>
<template>
  <section>
    <div class="section-heading portfolio-title">
      <div>
        <h1>Minha carteira</h1>
        <p class="muted">Posições, operações e proventos.</p>
      </div>
      <div class="actions">
        <UiButton
          variant="secondary"
          :disabled="!market.assets.length"
          @click="dialog?.open('opening')"
          ><Plus :size="17" /> Cadastrar posição atual</UiButton
        >
        <UiButton :disabled="!market.assets.length" @click="dialog?.open('buy')"
          ><CirclePlus :size="17" /> Adicionar lançamento</UiButton
        >
      </div>
    </div>
    <StatusPanel v-if="loading" tone="loading" message="Carregando sua carteira…" />
    <StatusPanel v-else-if="error" tone="error" message="Não foi possível carregar sua carteira.">
      <UiButton variant="secondary" @click="load">Tentar novamente</UiButton>
    </StatusPanel>
    <template v-else>
      <p v-if="wallet.missing" class="notice">
        Cotações disponíveis para {{ wallet.rows.length - wallet.missing }} de
        {{ wallet.rows.length }} posições. O valor de mercado, a alocação e o ganho em aberto
        consideram as posições com cotação.
      </p>
      <div class="metric-grid">
        <div v-for="[label, value] in metrics" :key="label" class="panel metric">
          <span>{{ label }}</span
          ><strong>{{ money(value) }}</strong>
        </div>
      </div>
      <div v-if="wallet.allocation.size" class="panel allocation">
        <h2>Distribuição por classe</h2>
        <ul>
          <li v-for="[kind, value] in wallet.allocation" :key="kind">
            <span>{{ kindLabels[kind] }}</span
            ><progress :aria-label="kindLabels[kind]" :value="value" :max="wallet.value" /><span>{{
              (value / wallet.value).toLocaleString('pt-BR', {
                style: 'percent',
                maximumFractionDigits: 1,
              })
            }}</span>
          </li>
        </ul>
      </div>
      <section class="panel wallet-section">
        <div class="title-panel"><h2>Posições</h2></div>
        <StatusPanel
          v-if="!wallet.rows.length"
          :message="
            market.assets.length
              ? 'Sua carteira ainda não tem posições abertas.'
              : 'Os lançamentos estarão disponíveis assim que o catálogo de ativos estiver pronto.'
          "
        />
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Ativo</th>
                <th>Classe</th>
                <th class="num">Quantidade</th>
                <th class="num">Preço médio</th>
                <th class="num">Fechamento</th>
                <th class="num">Valor atual</th>
                <th class="num">Ganho/perda</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in wallet.rows" :key="row.asset.id">
                <td>
                  <RouterLink :to="'/mercado/' + row.asset.symbol" class="asset-link"
                    ><AssetMark :asset="row.asset" /><strong>{{
                      row.asset.symbol
                    }}</strong></RouterLink
                  >
                </td>
                <td><AssetBadge :kind="row.asset.kind" /></td>
                <td class="num">{{ units(row.quantity) }}</td>
                <td class="num">{{ money(row.average) }}</td>
                <td class="num quote">
                  {{ money(row.asset.close)
                  }}<small v-if="row.asset.session_date">{{
                    dateLabel(row.asset.session_date)
                  }}</small>
                </td>
                <td class="num">{{ money(row.value) }}</td>
                <td class="num">{{ money(row.gain) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="panel wallet-section">
        <div class="title-panel"><h2>Lançamentos</h2></div>
        <StatusPanel v-if="!entries.length" message="Nenhum lançamento registrado." />
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Ativo</th>
                <th>Tipo</th>
                <th class="num">Quantidade</th>
                <th class="num">Preço unitário / provento</th>
                <th class="num">Taxas</th>
                <th class="row-actions"><span class="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in entries" :key="item.id">
                <td>{{ dateLabel(item.entry_date) }}</td>
                <td>{{ byId.get(item.instrument_id)?.symbol ?? '—' }}</td>
                <td>{{ entryLabels[item.entry_type as EntryKind] }}</td>
                <td class="num">{{ item.quantity === null ? '—' : units(item.quantity) }}</td>
                <td class="num">{{ money(item.unit_price ?? item.cash_amount) }}</td>
                <td class="num">
                  {{ isTrade(item.entry_type as EntryKind) ? money(item.fees) : '—' }}
                </td>
                <td class="row-actions">
                  <button
                    class="icon-button"
                    type="button"
                    aria-label="Editar lançamento"
                    @click="edit(item)"
                  >
                    <Pencil :size="16" /></button
                  ><button
                    class="icon-button"
                    type="button"
                    aria-label="Excluir lançamento"
                    @click="edit(item, true)"
                  >
                    <Trash2 :size="16" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <p
      v-if="wallet.rows.some((row) => row.asset.source === capitalAgoraSource)"
      class="chart-credit"
    >
      Fechamentos da B3 via
      <a :href="capitalAgoraUrl" target="_blank" rel="noopener noreferrer">Capital Agora</a>.
    </p>
    <EntryDialog ref="dialog" :assets="market.assets" @saved="load" />
  </section>
</template>
