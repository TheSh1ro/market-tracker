import { createClient } from '@supabase/supabase-js'
import { collectCvm, fundKey } from './cvm.mjs'

const [kind, year] = process.argv.slice(2)
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
if (
  !['dfp', 'itr', 'fii'].includes(kind) ||
  !/^20\d{2}$/.test(year ?? '') ||
  !SUPABASE_URL ||
  !SUPABASE_SECRET_KEY
) {
  throw new Error('Informe dfp, itr ou fii, o ano e as variáveis de servidor do Supabase.')
}
const client = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
const ids = new Map()
for (let start = 0; ; start += 1000) {
  const result =
    kind === 'fii'
      ? await client
          .from('instruments')
          .select('id,issuers(cvm_id)')
          .eq('kind', 'fii')
          .order('id')
          .range(start, start + 999)
      : await client
          .from('issuers')
          .select('id,cvm_id')
          .not('cvm_id', 'is', null)
          .order('id')
          .range(start, start + 999)
  if (result.error) throw new Error(result.error.message)
  for (const item of result.data) {
    const key = kind === 'fii' ? fundKey(item.issuers?.cvm_id) : String(Number(item.cvm_id))
    if ((kind === 'fii' && key.length === 14) || (kind !== 'fii' && key !== 'NaN'))
      ids.set(key, item.id)
  }
  if (result.data.length < 1000) break
}
const rows = await collectCvm(kind, year, ids)
if (!rows.length)
  throw new Error('Nenhuma observação CVM correspondeu aos identificadores cadastrados.')
for (let i = 0; i < rows.length; i += 400) {
  const { error } = await client.from('fundamental_observations').upsert(rows.slice(i, i + 400), {
    onConflict: 'issuer_id,instrument_id,metric,period_end,period_type',
  })
  if (error) throw new Error(error.message)
}
console.log('Observações CVM importadas: ' + rows.length)
