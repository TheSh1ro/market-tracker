import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { listAssets } from '@/market/api'
import { supabase } from '@/client'
import { useAuth } from './auth'
import type { Asset } from '@/domain'

export const useMarket = defineStore('market', () => {
  const assets = ref<Asset[]>([])
  const loading = ref(false)
  const error = ref(false)
  const pinned = ref<string[]>([])
  const pinError = ref(false)
  const pinBusy = ref<string[]>([])
  const auth = useAuth()
  let fetched = 0
  let pending: Promise<void> | undefined

  async function load(force = false) {
    if (pending) return pending
    if (!force && Date.now() - fetched < 60_000) return
    loading.value = true
    error.value = false
    pending = listAssets()
      .then((result) => {
        assets.value = result
        fetched = Date.now()
      })
      .catch(() => {
        error.value = true
      })
      .finally(() => {
        loading.value = false
        pending = undefined
      })
    return pending
  }

  watch(
    () => auth.user?.id,
    async (userId, _previous, onCleanup) => {
      let current = true
      onCleanup(() => {
        current = false
      })
      pinned.value = []
      pinError.value = false
      if (!userId || !supabase) return
      const { data, error } = await supabase
        .from('watchlist_items')
        .select('instrument_id')
        .order('created_at')
      if (!current) return
      pinError.value = Boolean(error)
      pinned.value = data?.map((row) => row.instrument_id) ?? []
    },
    { immediate: true },
  )

  async function setPinned(id: string, value: boolean) {
    const owner = auth.user?.id
    if (!owner || !supabase || pinBusy.value.includes(id)) return
    pinBusy.value.push(id)
    pinError.value = false
    try {
      const { error } = value
        ? await supabase
            .from('watchlist_items')
            .upsert({ user_id: owner, instrument_id: id }, { ignoreDuplicates: true })
        : await supabase
            .from('watchlist_items')
            .delete()
            .eq('user_id', owner)
            .eq('instrument_id', id)
      if (auth.user?.id !== owner) return
      if (error) {
        pinError.value = true
        return
      }
      pinned.value = value
        ? [...new Set([...pinned.value, id])]
        : pinned.value.filter((item) => item !== id)
    } finally {
      pinBusy.value = pinBusy.value.filter((item) => item !== id)
    }
  }
  return { assets, loading, error, pinned, pinError, pinBusy, load, setPinned }
})
