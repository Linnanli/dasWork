import type {
  NativeDiagnosticCaseJournal,
  NativeDiagnosticCaseEntry,
  NativeDiagnosticCaseOriginal
} from './NativeDiagnosticCaseJournal'
import { NativeDiagnosticConfirmation } from './NativeDiagnosticConfirmation'

export type NativeDiagnosticTurnCallbacks = {
  signal: AbortSignal
  /** The ID must come from this original app-server connection's turn callback. */
  onKnownTurn(nativeThreadId: string, nativeTurnId: string): Promise<void>
  /** Called synchronously on an actual terminal notification, before waiting for cleanup. */
  onTerminal(): void
  /** Actual successful shared-registry tool execution, before its result is returned to native. */
  onToolResult?(): Promise<void>
}

/**
 * Main-side ordering for one diagnostic case. The caller owns the original app-server connection,
 * diagnostic Key channel and fixed suite input; this class cannot create or replay a turn.
 */
export class NativeDiagnosticCaseExecutor {
  constructor(
    private readonly journal: NativeDiagnosticCaseJournal,
    private readonly confirmation: NativeDiagnosticConfirmation
  ) {}

  async run<T extends { id: string; status: string }>(
    original: NativeDiagnosticCaseOriginal,
    signal: AbortSignal,
    requireCurrent: () => void,
    startTurn: (callbacks: NativeDiagnosticTurnCallbacks) => Promise<T>
  ): Promise<{ caseEntry: NativeDiagnosticCaseEntry; turn: T }> {
    if (original.caseId === 'tools_request' || original.caseId === 'tools_result')
      throw new Error('Diagnostic tool cases require one original round trip')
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

  /** Two one-send cases share one native turn; only the actual tool callback starts result confirmation. */
  async runToolRoundTrip<T extends { id: string; status: string }>(
    original: Omit<NativeDiagnosticCaseOriginal, 'caseId'>,
    signal: AbortSignal,
    requireCurrent: () => void,
    startTurn: (callbacks: NativeDiagnosticTurnCallbacks) => Promise<T>
  ): Promise<{ request: NativeDiagnosticCaseEntry; result: NativeDiagnosticCaseEntry; turn: T }> {
    requireCurrent()
    if (signal.aborted) throw new Error('Original diagnostic tool authority unavailable')
    for (const caseId of ['tools_request', 'tools_result'] as const)
      await this.journal.reserve({ ...original, caseId })
    const stop = new AbortController()
    const combined = AbortSignal.any([
      signal,
      stop.signal,
      AbortSignal.timeout(
        Math.max(1, Math.min(Date.parse(original.expiresAt) - Date.now(), 2_147_483_647))
      )
    ])
    let knownTurn: string | undefined
    let terminal = false,
      toolResult = false
    let requestMonitor: Promise<void> | undefined, resultMonitor: Promise<void> | undefined
    let monitorFailure: unknown
    const current = (): void => {
      requireCurrent()
      if (combined.aborted || terminal || Date.parse(original.expiresAt) <= Date.now())
        throw new Error('Original diagnostic tool authority unavailable')
    }
    const confirm = (caseId: 'tools_request' | 'tools_result'): Promise<void> =>
      this.confirmation
        .confirm(original.operationId, caseId, combined, current)
        .then(() => undefined)
        .catch((error: unknown) => {
          monitorFailure =
            error instanceof Error ? error : new Error('Diagnostic confirmation failed')
          stop.abort()
        })
    try {
      current()
      const turn = await startTurn({
        signal: combined,
        onKnownTurn: async (threadId, turnId) => {
          current()
          if (knownTurn || threadId !== original.nativeThreadId)
            throw new Error('Original diagnostic tool turn changed')
          knownTurn = turnId
          await this.journal.bindTurn(original.operationId, 'tools_request', turnId)
          await this.journal.bindTurn(original.operationId, 'tools_result', turnId)
          current()
          requestMonitor = confirm('tools_request')
        },
        onToolResult: async () => {
          current()
          if (!knownTurn || !requestMonitor || toolResult)
            throw new Error('Original diagnostic tool result unavailable')
          toolResult = true
          await requestMonitor
          current()
          const request = await this.journal.read(original.operationId, 'tools_request')
          if (monitorFailure || request?.state !== 'CONFIRMED' || !request.receipt)
            throw new Error('Original diagnostic tool request unconfirmed')
          resultMonitor = confirm('tools_result')
        },
        onTerminal: () => {
          terminal = true
          stop.abort()
        }
      })
      if (!terminal) stop.abort()
      await Promise.all([requestMonitor, resultMonitor])
      if (monitorFailure) throw monitorFailure
      if (
        !knownTurn ||
        !terminal ||
        !toolResult ||
        !resultMonitor ||
        turn.id !== knownTurn ||
        turn.status !== 'completed'
      )
        throw new Error('Original diagnostic tool round trip did not complete')
      const request = await this.journal.read(original.operationId, 'tools_request')
      const result = await this.journal.read(original.operationId, 'tools_result')
      if (
        request?.state !== 'CONFIRMED' ||
        result?.state !== 'CONFIRMED' ||
        !request.receipt ||
        !result.receipt ||
        request.hold?.id === result.hold?.id
      )
        throw new Error('Original diagnostic tool confirmations unavailable')
      return { request, result, turn }
    } catch (error) {
      stop.abort()
      await Promise.all([requestMonitor, resultMonitor])
      for (const caseId of ['tools_request', 'tools_result'] as const)
        await this.journal.markUnknown(original.operationId, caseId).catch(() => undefined)
      throw error
    }
  }
}
