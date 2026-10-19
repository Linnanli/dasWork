import type {
  EnterpriseNativeDiagnosticCaseJournal,
  NativeDiagnosticCaseEntry,
  NativeDiagnosticCaseOriginal
} from './EnterpriseNativeDiagnosticCaseJournal'
import { EnterpriseNativeDiagnosticConfirmation } from './EnterpriseNativeDiagnosticConfirmation'

export type NativeDiagnosticTurnCallbacks = {
  signal: AbortSignal
  /** The ID must come from this original app-server connection's turn callback. */
  onKnownTurn(nativeThreadId: string, nativeTurnId: string): Promise<void>
  /** Called synchronously on an actual terminal notification, before waiting for cleanup. */
  onTerminal(): void
}

/**
 * Main-side ordering for one diagnostic case. The caller owns the original app-server connection,
 * diagnostic Key channel and fixed suite input; this class cannot create or replay a turn.
 */
export class EnterpriseNativeDiagnosticCaseExecutor {
  constructor(
    private readonly journal: EnterpriseNativeDiagnosticCaseJournal,
    private readonly confirmation: EnterpriseNativeDiagnosticConfirmation
  ) {}

  async run<T extends { id: string; status: string }>(
    original: NativeDiagnosticCaseOriginal,
    signal: AbortSignal,
    requireCurrent: () => void,
    startTurn: (callbacks: NativeDiagnosticTurnCallbacks) => Promise<T>
  ): Promise<{ caseEntry: NativeDiagnosticCaseEntry; turn: T }> {
    requireCurrent()
    if (signal.aborted) throw new Error('Original diagnostic case authority unavailable')
    // The reservation is durable before any app-server turn/start side effect.
    await this.journal.reserve(original)
    const stop = new AbortController()
    const remaining = Date.parse(original.expiresAt) - Date.now()
    const deadline = AbortSignal.timeout(Math.max(1, Math.min(remaining, 2_147_483_647)))
    const combined = AbortSignal.any([signal, stop.signal, deadline])
    let knownTurn: string | undefined
    let terminal = false
    let monitor: Promise<void> | undefined
    let monitorFailure: unknown
    const current = (): void => {
      requireCurrent()
      if (combined.aborted || terminal || Date.parse(original.expiresAt) <= Date.now())
        throw new Error('Original diagnostic case authority unavailable')
    }
    try {
      current()
      const turn = await startTurn({
        signal: combined,
        onKnownTurn: async (threadId, turnId) => {
          if (knownTurn || threadId !== original.nativeThreadId)
            throw new Error('Original diagnostic turn identity changed')
          knownTurn = turnId
          await this.journal.bindTurn(original.operationId, original.caseId, turnId)
          current()
          monitor = this.confirmation
            .confirm(original.operationId, original.caseId, combined, current)
            .then(() => undefined)
            .catch((error: unknown) => {
              monitorFailure =
                error instanceof Error ? error : new Error('Diagnostic confirmation failed')
              stop.abort()
            })
        },
        onTerminal: () => {
          terminal = true
          stop.abort()
        }
      })
      // A resolved turn without its terminal callback cannot keep an observation monitor alive.
      if (!terminal) stop.abort()
      await monitor
      if (monitorFailure) throw monitorFailure
      if (!knownTurn || !terminal || turn.id !== knownTurn || turn.status !== 'completed')
        throw new Error('Original diagnostic turn did not complete')
      const caseEntry = await this.journal.read(original.operationId, original.caseId)
      if (!caseEntry || caseEntry.state !== 'CONFIRMED' || !caseEntry.receipt)
        throw new Error('Original diagnostic case confirmation unavailable')
      return { caseEntry, turn }
    } catch (error) {
      stop.abort()
      await monitor
      // A committed confirmation remains immutable. Every other attempt stays a tombstone.
      await this.journal.markUnknown(original.operationId, original.caseId).catch(() => undefined)
      throw error
    }
  }
}
