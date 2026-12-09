import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import { NativeDiagnosticCaseExecutor } from './NativeDiagnosticCaseExecutor'
import { NativeDiagnosticConfirmation } from './NativeDiagnosticConfirmation'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeDiagnosticHold } from './NativeDiagnosticHoldProof'
import type { NativeDiagnosticCaseConfirmation } from './NativeDiagnosticCaseProof'

const secrets = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string
let journal: NativeDiagnosticCaseJournal
let operationId: string
let original: Parameters<NativeDiagnosticCaseExecutor['run']>[0]
let hold: NativeDiagnosticHold
let receipt: NativeDiagnosticCaseConfirmation

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-executor-'))
  journal = new NativeDiagnosticCaseJournal(root, secrets)
  operationId = randomUUID()
  const executionInstanceId = randomUUID()
  const observedAt = new Date(Date.now() - 1000).toISOString()
  const expiresAt = new Date(Date.now() + 8000).toISOString()
  original = {
    operationId,
    caseId: 'chinese',
    nativeThreadId: 'thread-1',
    serviceId: 'diagnostic-service',
    gatewayId: 'diagnostic-gateway',
    authenticatedKeyFingerprint: '5'.repeat(64),
    executionInstanceId,
    sessionRef: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  }
  hold = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1',
    id: randomUUID(),
    operationId,
    serviceId: original.serviceId,
    gatewayId: original.gatewayId,
    logicalRequestId: randomUUID(),
    authenticatedKeyFingerprint: original.authenticatedKeyFingerprint,
    nativeThreadId: original.nativeThreadId,
    nativeTurnId: 'turn-1',
    requestDigest: '6'.repeat(64),
    observedAt,
    expiresAt
  }
  receipt = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
    id: randomUUID(),
    operationId,
    caseId: original.caseId,
    holdId: hold.id,
    executionInstanceId,
    signatureHash: 'a'.repeat(64),
    confirmedAt: new Date().toISOString()
  }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const executor = (identity: Partial<ExecutionIdentity>): NativeDiagnosticCaseExecutor =>
  new NativeDiagnosticCaseExecutor(
    journal,
    new NativeDiagnosticConfirmation(journal, identity as ExecutionIdentity)
  )

async function until(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for original diagnostic case')
}

const signatureHashFor = (caseId: string): string =>
  (caseId === 'tools_request' ? 'a' : 'b').repeat(64)

describe('Main diagnostic case turn ordering', () => {
  it('confirms two independent requests around the actual tool boundary in one native turn', async () => {
    const second = { ...hold, id: randomUUID(), logicalRequestId: randomUUID() }
    let toolBoundary = false
    const find = vi.fn().mockImplementation(async () => (toolBoundary ? second : hold))
    const confirm = vi.fn().mockImplementation(async (observed, caseId, persistence) => {
      await persistence.beforeSign(observed, caseId)
      await persistence.beforePost(signatureHashFor(caseId))
      return {
        ...receipt,
        id: randomUUID(),
        caseId,
        holdId: observed.id,
        signatureHash: signatureHashFor(caseId)
      }
    })
    const start = vi.fn(async (cb) => {
      expect((await journal.read(operationId, 'tools_request'))?.state).toBe('RESERVED')
      expect((await journal.read(operationId, 'tools_result'))?.state).toBe('RESERVED')
      await cb.onKnownTurn('thread-1', 'turn-1')
      await until(
        async () => (await journal.read(operationId, 'tools_request'))?.state === 'CONFIRMED'
      )
      expect(find.mock.calls.length).toBe(1)
      toolBoundary = true
      await cb.onToolResult()
      await until(
        async () => (await journal.read(operationId, 'tools_result'))?.state === 'CONFIRMED'
      )
      cb.onTerminal()
      return { id: 'turn-1', status: 'completed' }
    })
    const run = executor({ findNativeDiagnosticHold: find, confirmNativeDiagnosticCase: confirm })
    const result = await run.runToolRoundTrip(
      original,
      new AbortController().signal,
      () => {},
      start
    )
    expect(result.request.nativeTurnId).toBe(result.result.nativeTurnId)
    expect(result.request.hold?.id).not.toBe(result.result.hold?.id)
    expect(confirm).toHaveBeenCalledTimes(2)
    await expect(
      run.runToolRoundTrip(original, new AbortController().signal, () => {}, start)
    ).rejects.toThrow('already reserved')
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('does not substitute a completed plain response for a real tool round trip', async () => {
    const confirm = vi.fn().mockImplementation(async (observed, caseId, persistence) => {
      await persistence.beforeSign(observed, caseId)
      await persistence.beforePost(receipt.signatureHash)
      return { ...receipt, caseId }
    })
    await expect(
      executor({
        findNativeDiagnosticHold: vi.fn().mockResolvedValue(hold),
        confirmNativeDiagnosticCase: confirm
      }).runToolRoundTrip(
        original,
        new AbortController().signal,
        () => {},
        async (cb) => {
          await cb.onKnownTurn('thread-1', 'turn-1')
          await until(
            async () => (await journal.read(operationId, 'tools_request'))?.state === 'CONFIRMED'
          )
          cb.onTerminal()
          return { id: 'turn-1', status: 'completed' }
        }
      )
    ).rejects.toThrow('round trip')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect((await journal.read(operationId, 'tools_result'))?.state).toBe('UNKNOWN')
  })

  it('does not start the result monitor if request confirmation fails, and never restarts the turn', async () => {
    const confirm = vi.fn().mockRejectedValue(new Error('confirmation unavailable'))
    const start = vi.fn(async (cb) => {
      await cb.onKnownTurn('thread-1', 'turn-1')
      await cb.onToolResult()
      throw new Error('unexpected continuation')
    })
    const run = executor({
      findNativeDiagnosticHold: vi.fn().mockResolvedValue(hold),
      confirmNativeDiagnosticCase: confirm
    })
    await expect(
      run.runToolRoundTrip(original, new AbortController().signal, () => {}, start)
    ).rejects.toThrow()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect((await journal.read(operationId, 'tools_request'))?.state).toBe('UNKNOWN')
    expect((await journal.read(operationId, 'tools_result'))?.state).toBe('UNKNOWN')
    await expect(
      run.runToolRoundTrip(original, new AbortController().signal, () => {}, start)
    ).rejects.toThrow('already reserved')
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('refuses tool cases through the single-call executor', async () => {
    const start = vi.fn()
    await expect(
      executor({}).run(
        { ...original, caseId: 'tools_request' },
        new AbortController().signal,
        () => {},
        start
      )
    ).rejects.toThrow('round trip')
    expect(start).not.toHaveBeenCalled()
  })
  it('reserves before turn/start, binds the actual callback, then confirms one observed case', async () => {
    const find = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(hold)
    const confirm = vi.fn().mockImplementation(async (_hold, _caseId, persistence) => {
      await persistence.beforeSign(hold, 'chinese')
      await persistence.beforePost(receipt.signatureHash)
      return receipt
    })
    const startTurn = vi.fn().mockImplementation(async (callbacks) => {
      expect((await journal.read(operationId, 'chinese'))?.state).toBe('RESERVED')
      await callbacks.onKnownTurn('thread-1', 'turn-1')
      await until(async () => (await journal.read(operationId, 'chinese'))?.state === 'CONFIRMED')
      callbacks.onTerminal()
      return { id: 'turn-1', status: 'completed' }
    })
    const result = await executor({
      findNativeDiagnosticHold: find,
      confirmNativeDiagnosticCase: confirm
    }).run(original, new AbortController().signal, () => {}, startTurn)
    expect(result.caseEntry.state).toBe('CONFIRMED')
    expect(result.turn.status).toBe('completed')
    expect(find).toHaveBeenCalledTimes(2)
    expect(confirm).toHaveBeenCalledTimes(1)
    await expect(
      executor({}).run(original, new AbortController().signal, () => {}, startTurn)
    ).rejects.toThrow('already reserved')
    expect(startTurn).toHaveBeenCalledTimes(1)
  })

  it('does not sign or retry when the original turn terminates before observation', async () => {
    const find = vi.fn().mockResolvedValue(undefined)
    const confirm = vi.fn()
    const startTurn = vi.fn().mockImplementation(async (callbacks) => {
      await callbacks.onKnownTurn('thread-1', 'turn-1')
      callbacks.onTerminal()
      return { id: 'turn-1', status: 'failed' }
    })
    await expect(
      executor({
        findNativeDiagnosticHold: find,
        confirmNativeDiagnosticCase: confirm
      }).run(original, new AbortController().signal, () => {}, startTurn)
    ).rejects.toThrow()
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
    expect(confirm).not.toHaveBeenCalled()
    await expect(
      executor({}).run(original, new AbortController().signal, () => {}, startTurn)
    ).rejects.toThrow('already reserved')
    expect(startTurn).toHaveBeenCalledTimes(1)
  })

  it('rejects a turn callback from a different thread before signing', async () => {
    const find = vi.fn()
    await expect(
      executor({ findNativeDiagnosticHold: find }).run(
        original,
        new AbortController().signal,
        () => {},
        async (callbacks) => {
          await callbacks.onKnownTurn('other-thread', 'turn-1')
          callbacks.onTerminal()
          return { id: 'turn-1', status: 'completed' }
        }
      )
    ).rejects.toThrow('turn identity changed')
    expect(find).not.toHaveBeenCalled()
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
  })

  it('does not sign an observation returned after the real turn terminal', async () => {
    let returnHold!: (value: NativeDiagnosticHold) => void
    const find = vi
      .fn()
      .mockImplementation(
        () => new Promise<NativeDiagnosticHold>((resolve) => (returnHold = resolve))
      )
    const confirm = vi.fn()
    await expect(
      executor({
        findNativeDiagnosticHold: find,
        confirmNativeDiagnosticCase: confirm
      }).run(
        original,
        new AbortController().signal,
        () => {},
        async (callbacks) => {
          await callbacks.onKnownTurn('thread-1', 'turn-1')
          await until(async () => find.mock.calls.length === 1)
          callbacks.onTerminal()
          returnHold(hold)
          return { id: 'turn-1', status: 'completed' }
        }
      )
    ).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
  })

  it('fails closed when turn/start resolves without a terminal notification', async () => {
    const find = vi.fn().mockResolvedValue(undefined)
    const confirm = vi.fn()
    await expect(
      executor({
        findNativeDiagnosticHold: find,
        confirmNativeDiagnosticCase: confirm
      }).run(
        original,
        new AbortController().signal,
        () => {},
        async (callbacks) => {
          await callbacks.onKnownTurn('thread-1', 'turn-1')
          return { id: 'turn-1', status: 'completed' }
        }
      )
    ).rejects.toThrow()
    expect(confirm).not.toHaveBeenCalled()
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
  })

  it('does not accept a confirmation reply received after the original turn terminated', async () => {
    let returnReceipt!: (value: NativeDiagnosticCaseConfirmation) => void
    const confirm = vi.fn().mockImplementation(async (_hold, _caseId, persistence) => {
      await persistence.beforeSign(hold, 'chinese')
      await persistence.beforePost(receipt.signatureHash)
      return new Promise<NativeDiagnosticCaseConfirmation>((resolve) => (returnReceipt = resolve))
    })
    await expect(
      executor({
        findNativeDiagnosticHold: vi.fn().mockResolvedValue(hold),
        confirmNativeDiagnosticCase: confirm
      }).run(
        original,
        new AbortController().signal,
        () => {},
        async (callbacks) => {
          await callbacks.onKnownTurn('thread-1', 'turn-1')
          await until(async () => (await journal.read(operationId, 'chinese'))?.state === 'SIGNED')
          callbacks.onTerminal()
          returnReceipt(receipt)
          return { id: 'turn-1', status: 'completed' }
        }
      )
    ).rejects.toThrow()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
  })
})
