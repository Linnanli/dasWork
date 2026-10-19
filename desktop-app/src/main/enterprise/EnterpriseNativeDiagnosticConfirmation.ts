import type { EnterpriseExecutionIdentity } from './EnterpriseExecutionIdentity'
import type {
  EnterpriseNativeDiagnosticCaseJournal,
  NativeDiagnosticCaseEntry
} from './EnterpriseNativeDiagnosticCaseJournal'
import { nativeDiagnosticCaseConfirmationSchema } from './EnterpriseNativeDiagnosticCaseProof'
import { nativeDiagnosticHoldSchema } from './EnterpriseNativeDiagnosticHoldProof'
import { setTimeout as delay } from 'node:timers/promises'

/** Main bridge from one durable turn identity to one signed case observation. No dispatch is provided. */
export class EnterpriseNativeDiagnosticConfirmation {
  constructor(
    private readonly journal: EnterpriseNativeDiagnosticCaseJournal,
    private readonly identity: EnterpriseExecutionIdentity
  ) {}

  async confirm(
    operationId: string,
    caseId: NativeDiagnosticCaseEntry['caseId'],
    signal: AbortSignal,
    requireCurrent: () => void
  ): Promise<NativeDiagnosticCaseEntry> {
    const original = await this.journal.read(operationId, caseId)
    if (!original || original.state !== 'STARTED' || !original.nativeTurnId)
      throw new Error('Original diagnostic case turn unavailable')
    const current = (): void => {
      requireCurrent()
      if (signal.aborted || Date.parse(original.expiresAt) <= Date.now())
        throw new Error('Original diagnostic case authority expired')
    }
    current()
    let hold
    do {
      current()
      hold = await this.identity.findNativeDiagnosticHold(
        {
          operationId,
          nativeThreadId: original.nativeThreadId,
          nativeTurnId: original.nativeTurnId
        },
        signal
      )
      current()
      if (!hold) await delay(100, undefined, { signal })
    } while (!hold)
    const held = await this.journal.recordHold(operationId, caseId, hold)
    try {
      const receipt = await this.identity.confirmNativeDiagnosticCase(hold, caseId, {
        signal,
        requireCurrent: current,
        beforeSign: async (observed, signedCase) => {
          current()
          if (
            signedCase !== caseId ||
            JSON.stringify(nativeDiagnosticHoldSchema.parse(observed)) !== JSON.stringify(held.hold)
          )
            throw new Error('Original diagnostic observation changed')
          const latest = await this.journal.read(operationId, caseId)
          if (!latest || latest.state !== 'HELD' || latest.hold?.id !== held.hold?.id)
            throw new Error('Original diagnostic case journal unavailable')
        },
        beforePost: async (signatureHash) => {
          current()
          await this.journal.recordSignatureHash(operationId, caseId, hold, signatureHash)
        }
      })
      current()
      return await this.journal.recordReceipt(operationId, caseId, receipt)
    } catch (error) {
      await this.journal.markUnknown(operationId, caseId).catch(() => undefined)
      throw error
    }
  }

  /** Recovery performs only a GET for the original hold; it cannot re-sign or start another turn. */
  async recover(
    operationId: string,
    caseId: NativeDiagnosticCaseEntry['caseId']
  ): Promise<NativeDiagnosticCaseEntry> {
    const original = await this.journal.read(operationId, caseId)
    if (!original) throw new Error('Original diagnostic case unavailable')
    if (original.state === 'CONFIRMED') return original
    if (!original.hold || !original.signatureHash)
      throw new Error('Original diagnostic confirmation was not posted')
    const receipt = nativeDiagnosticCaseConfirmationSchema.parse(
      await this.identity.readNativeDiagnosticCaseConfirmation(original.hold.id)
    )
    return this.journal.recordReceipt(operationId, caseId, receipt)
  }
}
