import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase =
  url && key
    ? createClient<Database>(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
    : null

export async function googleEnabled() {
  if (!url || !key) return false
  const response = await fetch(new URL('/auth/v1/settings', url), {
    headers: { apikey: key },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Falha ao consultar login.')
  const settings = await response.json()
  return settings.external?.google === true
}
