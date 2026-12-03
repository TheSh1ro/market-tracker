import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'

const datasets = {
  dfp: 'https://dados.cvm.gov.br/dataset/cia_aberta-doc-dfp',
  itr: 'https://dados.cvm.gov.br/dataset/cia_aberta-doc-itr',
  fii: 'https://dados.cvm.gov.br/dataset/fii-doc-inf_mensal',
}
export const fundKey = (value) => String(value ?? '').replace(/\D/g, '')
const normalize = (value) =>
  String(value ?? '')
    .trim()
    .replace(',', '.')
function numeric(value) {
  const text = normalize(value)
  return /^-?\d+(\.\d+)?$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : null
}
function csv(data) {
  return parse(new TextDecoder('windows-1252').decode(data), {
    columns: true,
    bom: true,
    delimiter: ';',
    skip_empty_lines: true,
    relax_quotes: true,
  })
}
async function archive(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) })
  if (!response.ok) throw new Error('Falha ao baixar informe CVM (' + response.status + '): ' + url)
  return unzipSync(new Uint8Array(await response.arrayBuffer()))
}
export function companyRows(files, kind, issuerIds) {
  const rows = new Map()
  for (const report of ['DRE', 'BPP']) {
    const file = Object.entries(files).find(([name]) => name.includes('_' + report + '_con_'))
    if (!file) throw new Error('Relatório consolidado ausente: ' + report)
    const metrics = report === 'DRE' ? { 3.01: 'revenue', 3.11: 'net_income' } : { 2.03: 'equity' }
    for (const row of csv(file[1])) {
      const issuer = issuerIds.get(String(Number(row.CD_CVM)))
      const metric = metrics[row.CD_CONTA]
      if (!issuer || !metric || !row.DT_FIM_EXERC || row.ORDEM_EXERC !== 'ÚLTIMO') continue
      if (kind === 'itr' && report === 'DRE') {
        const start = new Date(row.DT_INI_EXERC + 'T00:00Z')
        const end = new Date(row.DT_FIM_EXERC + 'T00:00Z')
        const days = (end.valueOf() - start.valueOf()) / 86400000
        if (!Number.isFinite(days) || days > 100 || days < 75) continue
      }
      const value = numeric(row.VL_CONTA)
      const scale = { UNIDADE: 1, MIL: 1000, MILHAO: 1000000 }[row.ESCALA_MOEDA]
      if (value === null || !scale || row.MOEDA !== 'REAL') continue
      const key = [issuer, metric, row.DT_FIM_EXERC].join(':')
      const version = Number(row.VERSAO)
      if (!rows.has(key) || version > rows.get(key).version) {
        rows.set(key, {
          version,
          observation: {
            issuer_id: issuer,
            instrument_id: null,
            metric,
            period_end: row.DT_FIM_EXERC,
            period_type: kind === 'itr' ? 'quarterly' : 'annual',
            value: value * scale,
            source: 'CVM',
            source_url: datasets[kind],
          },
        })
      }
    }
  }
  return [...rows.values()].map((row) => row.observation)
}
export function fundRows(files, instrumentIds) {
  const file = Object.entries(files).find(([name]) => /_complemento_/i.test(name))
  if (!file) throw new Error('Informe mensal geral de FIIs ausente.')
  const rows = new Map()
  for (const row of csv(file[1])) {
    const instrument = instrumentIds.get(fundKey(row.CNPJ_Fundo_Classe ?? row.CNPJ_Fundo))
    const periodEnd = row.Data_Referencia
    if (!instrument || !periodEnd) continue
    for (const [column, metric] of [
      ['Patrimonio_Liquido', 'equity'],
      ['Valor_Patrimonial_Cotas', 'book_value_per_share'],
    ]) {
      const value = numeric(row[column])
      if (value === null) continue
      const key = [instrument, metric, periodEnd].join(':')
      const revision = Number(row.Versao ?? 0)
      if (!rows.has(key) || revision >= rows.get(key).revision) {
        rows.set(key, {
          revision,
          observation: {
            issuer_id: null,
            instrument_id: instrument,
            metric,
            period_end: periodEnd,
            period_type: 'monthly',
            value,
            source: 'CVM',
            source_url: datasets.fii,
          },
        })
      }
    }
  }
  return [...rows.values()].map((row) => row.observation)
}
export async function collectCvm(kind, year, ids) {
  const path =
    kind === 'fii'
      ? 'FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_'
      : 'CIA_ABERTA/DOC/' + kind.toUpperCase() + '/DADOS/' + kind + '_cia_aberta_'
  const files = await archive('https://dados.cvm.gov.br/dados/' + path + year + '.zip')
  return kind === 'fii' ? fundRows(files, ids) : companyRows(files, kind, ids)
}
