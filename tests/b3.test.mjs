import { expect, it } from 'vitest'
import { parseCotahist } from '../scripts/b3.mjs'

it('imports cash equities from COTAHIST while validating the trailer count', () => {
  const detail = [
    '012026120202TEST3       010',
    ' '.repeat(81),
    '0000000012345',
    ' '.repeat(49),
    '000000000001500000',
    ' '.repeat(22),
    '0000001',
    ' '.repeat(13),
    'BRTESTACNOR6',
    '101',
  ].join('')
  const otherMarket = detail.slice(0, 24) + '017' + detail.slice(27) + 'X'
  const header = '00COTAHIST.'.padEnd(245)
  const trailer = (count) => '99COTAHIST.'.padEnd(31) + String(count).padStart(11, '0')
  const makeFile = (count) =>
    Buffer.from([header, detail, otherMarket, trailer(count), ''].join('\r\n'))
  const data = parseCotahist(makeFile(2), (symbol) => symbol === 'TEST3')
  expect(data.get('2026-12-02')?.get('BRTESTACNOR6')).toMatchObject({
    symbol: 'TEST3',
    close: 123.45,
    volume: 15000,
    distribution: '101',
  })
  expect(() => parseCotahist(makeFile(3), () => true)).toThrow('Contagem de registros')
})
