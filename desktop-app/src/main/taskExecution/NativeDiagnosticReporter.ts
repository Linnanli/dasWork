import type { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import type { ExecutionIdentity } from './ExecutionIdentity'
import {
  nativeDiagnosticOutcome,
  nativeDiagnosticOutcomeHash,
  type NativeDiagnosticSubmission
} from './NativeDiagnosticOutcomeProof'

/** One signed result submission after owned runtime closure; every recovery is an original-receipt GET. */
export class NativeDiagnosticReporter {
  constructor(
    private readonly journal: NativeDiagnosticCaseJournal,
    private readonly identity: Pick<
      ExecutionIdentity,
      'submitNativeDiagnosticResult' | 'readNativeDiagnosticResult'
    >
  ) {}

  async submit(
    operationId: string,
    requireCurrent: () => void
  ): Promise<NativeDiagnosticSubmission> {
    requireCurrent()
    const run = await this.journal.readSuite(operationId)
    if (!run || run.state === 'RUNNING')
      throw new Error('Original terminal diagnostic result unavailable')
    requireCurrent()
    if (!(await this.journal.reserveSuiteSubmission(operationId))) {
      const original = await this.recover(operationId, requireCurrent)
      if (!original) throw new Error('Original diagnostic result intent unavailable')
      return original
    }
    const payloadHash = nativeDiagnosticOutcomeHash(run)
    const receipt = await this.identity.submitNativeDiagnosticResult(run, {
      requireCurrent,
      beforeSign: async (value) => {
        requireCurrent()
        const original = await this.journal.readSuiteSubmission(operationId)
        if (
          !original ||
          original.signatureHash ||
          original.receipt ||
          original.payloadSha256 !== payloadHash ||
          JSON.stringify(value) !== JSON.stringify(nativeDiagnosticOutcome(run))
        )
          throw new Error('Original diagnostic result intent changed')
      },
      beforePost: async (signatureHash) => {
        requireCurrent()
        await this.journal.recordSuiteSignature(operationId, signatureHash)
      }
    })
    requireCurrent()
    return this.journal.recordSuiteReceipt(operationId, receipt)
  }

  async recover(
    operationId: string,
    requireCurrent: () => void
  ): Promise<NativeDiagnosticSubmission | null> {
    requireCurrent()
    const original = await this.journal.readSuiteSubmission(operationId)
    if (!original || original.receipt) return original
    try {
      const receipt = await this.identity.readNativeDiagnosticResult(operationId)
      requireCurrent()
      return await this.journal.recordSuiteReceipt(operationId, receipt)
    } catch {
      requireCurrent()
      return original
    }
  }
}
