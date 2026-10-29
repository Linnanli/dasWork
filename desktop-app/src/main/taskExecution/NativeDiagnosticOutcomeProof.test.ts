import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  nativeDiagnosticOutcomePayload,
  nativeDiagnosticOutcomeSchema
} from './NativeDiagnosticOutcomeProof'

const golden = JSON.parse(
  readFileSync(
    new URL(
      '../../../../management/testing/fixtures/native-diagnostic-outcome-v1.json',
      import.meta.url
    ),
    'utf8'
  )
)
describe('Main and Java terminal diagnostic proof', () => {
  it('matches the shared independently generated canonical digest, including nulls and the tool continuation', () => {
    const payload = nativeDiagnosticOutcomePayload(golden.outcome)
    expect(createHash('sha256').update(payload).digest('hex')).toBe(golden.payloadSha256)
    expect(payload.toString().split('\n')).toHaveLength(105)
  })
  it('rejects added qualification, incomplete success, a replayed request and reordered cases', () => {
    expect(() =>
      nativeDiagnosticOutcomeSchema.parse({ ...golden.outcome, productionQualified: true })
    ).toThrow()
    expect(() =>
      nativeDiagnosticOutcomeSchema.parse({ ...golden.outcome, runtimeClosed: false })
    ).toThrow()
    const repeated = structuredClone(golden.outcome)
    repeated.cases[6].holdId = repeated.cases[0].holdId
    expect(() => nativeDiagnosticOutcomeSchema.parse(repeated)).toThrow()
    const reordered = structuredClone(golden.outcome)
    ;[reordered.cases[0], reordered.cases[1]] = [reordered.cases[1], reordered.cases[0]]
    expect(() => nativeDiagnosticOutcomeSchema.parse(reordered)).toThrow()
  })
})
