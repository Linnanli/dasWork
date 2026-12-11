import { readFile } from 'node:fs/promises'

import { expect, it } from 'vitest'

import { EXCEL_LIMITS } from './model'
import { convertXlsx } from './xlsx'

it('keeps the cached total and reports the chart in a legacy workbook preview', async () => {
  const fixture = new URL(
    '../../../../../../../primary-runtime/fixtures/officecli/complex-existing.xlsx',
    import.meta.url
  )
  const original = await readFile(fixture)
  const bytes = new Uint8Array(original)
  const preview = await convertXlsx(bytes, EXCEL_LIMITS)
  const total = preview.sheets[0].celldata?.find((cell) => cell.r === 3 && cell.c === 1)?.v

  expect(total).toMatchObject({ f: '=SUM(B2:B3)', v: 25, m: '25' })
  expect(preview.unsupportedFeatures).toContain('charts')
  expect(Buffer.from(bytes)).toEqual(original)
})
