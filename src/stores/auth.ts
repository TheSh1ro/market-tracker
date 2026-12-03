import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/client'
import { safeReturn } from '@/domain'

export const useAuth = defineStore('auth', () => {
  const user = ref<User | null>(null)
  let initialization: Promise<void> | undefined
  function init() {
    return (initialization ??= (async () => {
      if (!supabase) return
      const { data } = await supabase.auth.getSession()
      user.value = data.session?.user ?? null
      supabase.auth.onAuthStateChange((_event, session) => {
        user.value = session?.user ?? null
      })
    })())
  }

  async function signIn(returnTo: string) {
    if (!supabase) throw new Error('Login indisponível neste ambiente.')
    sessionStorage.setItem('market-oauth-return', safeReturn(returnTo))
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: new URL('/auth/callback', location.origin).href },
    })
    if (error) throw error
  }

  async function exchange(code: string) {
    if (!supabase) throw new Error('Login indisponível neste ambiente.')
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) throw error
    const target = safeReturn(sessionStorage.getItem('market-oauth-return'))
    sessionStorage.removeItem('market-oauth-return')
    return target
  }

  async function signOut() {
    const { error } = await (supabase?.auth.signOut({ scope: 'local' }) ?? { error: null })
    if (error) throw error
  }

  return { user, init, signIn, signOut, exchange }
})
