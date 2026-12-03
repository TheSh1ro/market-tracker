import { readFile } from 'node:fs/promises'
import { parse } from 'csv-parse/sync'
import { unzipSync } from 'fflate'
import { z } from 'zod'

export const isoDay = z.iso.date()
export const marketDay = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())

const isinSchema = z.string().regex(/^BR[A-Z0-9]{9}[0-9]$/)
export const listingSchema = z.object({
  symbol: z.string().regex(/^[A-Z0-9]{1,16}$/),
  isin: isinSchema,
  kind: z.enum(['stock', 'unit', 'fii', 'fiagro', 'etf', 'bdr', 'fund']),
  name: z.string().trim().min(1).max(200),
  sector: z.string().trim().min(1).max(150).optional(),
  cvm_id: z
    .string()
    .regex(/^\d{1,6}$|^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/)
    .optional(),
})

function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export async function readSource(path) {
  if (!path.startsWith('https://')) return readFile(path)
  const response = await fetch(path, { signal: AbortSignal.timeout(90_000) })
  if (!response.ok) throw new Error('Falha ao baixar arquivo: HTTP ' + response.status)
  return new Uint8Array(await response.arrayBuffer())
}

function kindOf(row) {
  if (row.SgmtNm !== 'CASH' || row.MktNm !== 'EQUITY-CASH') return
  switch (row.SctyCtgyNm) {
    case 'SHARES':
      if (/^(ES|EP)/.test(row.CFICd)) return 'stock'
      return
    case 'UNIT':
      return 'unit'
    case 'BDR':
      return 'bdr'
    case 'ETF EQUITIES':
    case 'ETF FOREIGN INDEX':
      return 'etf'
    case 'FUNDS': {
      const name = (row.CrpnNm + ' ' + row.AsstDesc).normalize('NFD').replace(/\p{Diacritic}/gu, '')
      if (/\bFIAGRO\b/i.test(name)) return 'fiagro'
      if (/\bFII\b|\bINV(?:ESTIMENTO)?\.?\s+IMOB/i.test(name)) return 'fii'
      return 'fund'
    }
  }
}

export function parseCatalog(bytes) {
  const text = decode(bytes).trimStart()
  if (text.startsWith('{')) {
    return z
      .object({
        session: isoDay,
        listings: z.array(listingSchema).min(100),
      })
      .parse(JSON.parse(text))
  }
  const [status, ...lines] = text.split(/\r?\n/)
  if (status.trim() !== 'Status do Arquivo: Final') throw new Error('Cadastro B3 sem status Final.')
  const rows = parse(lines.join('\n'), {
    columns: true,
    delimiter: ';',
    trim: true,
    skip_empty_lines: true,
  })
  if (!rows.length) throw new Error('Cadastro B3 vazio.')
  for (const name of [
    'RptDt',
    'TckrSymb',
    'SgmtNm',
    'MktNm',
    'SctyCtgyNm',
    'CFICd',
    'CrpnNm',
    'AsstDesc',
    'ISIN',
    'TradgStartDt',
    'TradgEndDt',
  ]) {
    if (!(name in rows[0])) throw new Error('Coluna do cadastro B3 ausente: ' + name)
  }
  const session = isoDay.parse(rows[0].RptDt)
  const listings = []
  for (const row of rows) {
    if (row.RptDt !== session) throw new Error('Cadastro contém datas diferentes.')
    const kind = kindOf(row)
    if (!kind || row.TradgStartDt > session || (row.TradgEndDt && row.TradgEndDt < session))
      continue
    listings.push(
      listingSchema.parse({
        symbol: row.TckrSymb,
        isin: row.ISIN,
        name: row.CrpnNm || row.AsstDesc || row.TckrSymb,
        kind,
      }),
    )
  }
  if (listings.length < 100) throw new Error('Cadastro B3 abaixo do mínimo esperado.')
  return { session, listings }
}

function numeric(line, start, end) {
  const value = line.slice(start, end)
  if (!/^\d+$/.test(value)) throw new Error('Campo numérico inválido no COTAHIST.')
  return Number(value)
}

export function parseCotahist(bytes, universe, since = '') {
  const content =
    bytes[0] === 80 && bytes[1] === 75
      ? Object.entries(unzipSync(new Uint8Array(bytes)))
          .filter(([name]) => /\.txt$/i.test(name))
          .map(([, file]) => file)
      : [bytes]
  if (content.length !== 1) throw new Error('O arquivo deve conter uma única série COTAHIST.')
  const data = Buffer.from(content[0].buffer, content[0].byteOffset, content[0].byteLength)
  const firstEnd = data.indexOf(10)
  let endOfFile = data.length
  while (endOfFile && (data[endOfFile - 1] === 10 || data[endOfFile - 1] === 13)) endOfFile--
  const trailerOffset = data.lastIndexOf(10, endOfFile - 1)
  const header = data.toString('latin1', 0, firstEnd)
  const trailer = data.toString('latin1', trailerOffset + 1, endOfFile)
  if (!header.startsWith('00COTAHIST.') || !trailer.startsWith('99COTAHIST.')) {
    throw new Error('Cabeçalho ou rodapé inválido no COTAHIST.')
  }
  const prices = new Map()
  const expected = numeric(trailer, 31, 42)
  let lineCount = 0
  for (let offset = firstEnd + 1; offset <= trailerOffset;) {
    const end = data.indexOf(10, offset)
    const start = offset
    offset = end + 1
    lineCount++
    const length = end - start - Number(data[end - 1] === 13)
    if (length < 27 || data[start] !== 48 || data[start + 1] !== 49)
      throw new Error('Registro COTAHIST inválido.')
    if (data[start + 24] !== 48 || data[start + 25] !== 49 || data[start + 26] !== 48) continue
    if (length !== 245) throw new Error('Registro à vista COTAHIST fora do layout.')
    const rawDay = data.toString('latin1', start + 2, start + 10)
    const date = rawDay.slice(0, 4) + '-' + rawDay.slice(4, 6) + '-' + rawDay.slice(6, 8)
    if (date < since) continue
    const line = data.toString('latin1', start, start + length)
    const isin = line.slice(230, 242).trim()
    const symbol = line.slice(12, 24).trim()
    if (!/^BR[A-Z0-9]{9}[0-9]$/.test(isin)) continue
    if (typeof universe === 'function' ? !universe(symbol) : !universe.has(isin)) continue
    isoDay.parse(date)
    const factor = numeric(line, 210, 217)
    const close = numeric(line, 108, 121) / 100 / factor
    const volume = numeric(line, 170, 188) / 100
    if (!factor || close <= 0 || volume <= 0) continue
    const batch = prices.get(date) ?? new Map()
    if (batch.has(isin)) throw new Error('ISIN repetido no pregão ' + date + ': ' + isin)
    batch.set(isin, { isin, symbol, close, volume, distribution: line.slice(242, 245) })
    prices.set(date, batch)
  }
  if (lineCount !== expected) throw new Error('Contagem de registros inválida no COTAHIST.')
  return prices
}
