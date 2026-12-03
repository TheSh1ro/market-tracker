import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

const price = z
  .object({
    symbol: z.string().regex(/^[A-Z0-9]{1,16}$/),
    close: z.number().positive(),
    previous_close: z.number().positive().nullable(),
    volume: z.number().nonnegative(),
    adjusted: z.boolean().optional(),
  })
  .strict()
const batch = z
  .object({ source: z.string().min(1), session: z.iso.date(), prices: z.array(price).min(1) })
  .strict()

const filename = process.argv[2]
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
if (!filename || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error(
    'Informe o arquivo JSON, SUPABASE_URL e SUPABASE_SECRET_KEY no ambiente do servidor.',
  )
}
const client = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
const payload = batch.parse(JSON.parse(await readFile(filename, 'utf8')))
const { data, error } = await client.rpc('ingest_daily_prices', {
  feed_source: payload.source,
  session_day: payload.session,
  prices: payload.prices,
})
if (error) throw new Error(error.message)
console.log('Cotações publicadas no pregão ' + payload.session + ': ' + data)
