import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import { NativeDiagnosticConfirmation } from './NativeDiagnosticConfirmation'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeDiagnosticHold } from './NativeDiagnosticHoldProof'
import type { NativeDiagnosticCaseConfirmation } from './NativeDiagnosticCaseProof'
import type { NativeDiagnosticKeyClaimIntent } from './NativeDiagnosticKeyClaim'
import {
  initialNativeDiagnosticCases,
  type NativeDiagnosticSuiteRun
} from './NativeDiagnosticSuiteState'

const secrets = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string
let journal: NativeDiagnosticCaseJournal
let operationId: string
let sessionRef: string
let executionInstanceId: string
let hold: NativeDiagnosticHold
let receipt: NativeDiagnosticCaseConfirmation
const signatureHash = 'a'.repeat(64)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-journal-'))
  journal = new NativeDiagnosticCaseJournal(root, secrets)
  operationId = randomUUID()
  sessionRef = randomUUID()
  executionInstanceId = randomUUID()
  const observedAt = new Date(Date.now() - 1000).toISOString()
  const expiresAt = new Date(Date.now() + 8000).toISOString()
  hold = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1',
    id: randomUUID(),
    operationId,
    serviceId: 'diagnostic-service',
    gatewayId: 'diagnostic-gateway',
    logicalRequestId: randomUUID(),
    authenticatedKeyFingerprint: '5'.repeat(64),
    nativeThreadId: 'thread-1',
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
    caseId: 'chinese',
    holdId: hold.id,
    executionInstanceId,
    signatureHash,
    confirmedAt: new Date().toISOString()
  }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})
const reserve = async (): Promise<void> => {
  await journal.reserve({
    operationId,
    caseId: 'chinese',
    nativeThreadId: 'thread-1',
    serviceId: hold.serviceId,
    gatewayId: hold.gatewayId,
    authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
    executionInstanceId,
    sessionRef,
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  })
}

function originalSuite(): NativeDiagnosticSuiteRun {
  const now = Date.now()
  return {
    schemaVersion: 1,
    config: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId,
      checkId: randomUUID(),
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: randomUUID(),
      subjectId: '42',
      sessionRef,
      executionInstanceId,
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      inferenceBaseUrl: 'https://gateway.example.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    expiresAt: new Date(now + 120_000).toISOString(),
    startedAt: new Date(now).toISOString(),
    completedAt: null,
    nativeThreadId: null,
    state: 'RUNNING',
    failureStage: null,
    runtimeClosed: false,
    upstreamSendCount: null,
    providerStopped: 'UNKNOWN',
    costState: 'NOT_EVALUATED',
    runtimeQualified: false,
    productionQualified: false,
    cases: initialNativeDiagnosticCases()
  }
}

describe('durable original diagnostic suite journal', () => {
  it('reserves only one suite across competing Main instances', async () => {
    const run = originalSuite(),
      other = new NativeDiagnosticCaseJournal(root, secrets)
    const results = await Promise.allSettled([
      journal.reserveSuite(run),
      other.reserveSuite({ ...run, config: { ...run.config, checkId: randomUUID() } })
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await other.readSuite(operationId)).toEqual(run)
  })
  it('enforces fixed case order and retains terminal failures without replacement', async () => {
    const run = originalSuite()
    await journal.reserveSuite(run)
    await expect(
      journal.recordSuiteCase(operationId, {
        ...run.cases[1],
        state: 'RUNNING',
        startedAt: run.startedAt
      })
    ).rejects.toThrow('in order')
    const running = { ...run.cases[0], state: 'RUNNING' as const, startedAt: run.startedAt }
    await journal.recordSuiteCase(operationId, running)
    const failed = {
      ...running,
      state: 'FAILED' as const,
      reason: 'NATIVE_FAILED' as const,
      completedAt: new Date().toISOString()
    }
    await journal.recordSuiteCase(operationId, failed)
    await expect(journal.recordSuiteCase(operationId, running)).rejects.toThrow(
      'cannot be replaced'
    )
    const finished = await journal.finishSuite(operationId, 'FAILED', 'SUITE', true)
    expect(finished.cases[0]).toEqual(failed)
    expect(finished.cases.slice(1).every((item) => item.state === 'NOT_RUN')).toBe(true)
    await expect(journal.finishSuite(operationId, 'UNKNOWN', 'CLOSE', false)).rejects.toThrow(
      'unavailable'
    )
    expect(await journal.readSuite(operationId)).toEqual(finished)
  })
  it('rejects a fabricated successful case without the original confirmed request', async () => {
    const run = originalSuite()
    await journal.reserveSuite(run)
    await journal.bindSuiteThread(operationId, hold.nativeThreadId)
    const running = { ...run.cases[0], state: 'RUNNING' as const, startedAt: run.startedAt }
    await journal.recordSuiteCase(operationId, running)
    await expect(
      journal.recordSuiteCase(operationId, {
        ...running,
        state: 'PASSED',
        reason: 'EXACT_RESPONSE_MATCH',
        nativeTurnId: hold.nativeTurnId,
        holdId: hold.id,
        logicalRequestId: hold.logicalRequestId,
        confirmationId: receipt.id,
        completedAt: new Date().toISOString()
      })
    ).rejects.toThrow()
    expect((await journal.readSuite(operationId))!.cases[0]).toEqual(running)
  })
  it('accepts a late original confirmation without rewriting an unknown suite outcome', async () => {
    const run = originalSuite()
    await journal.reserveSuite(run)
    await journal.bindSuiteThread(operationId, hold.nativeThreadId)
    await journal.reserve({
      operationId,
      caseId: 'connection',
      nativeThreadId: hold.nativeThreadId,
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      executionInstanceId,
      sessionRef,
      expiresAt: run.expiresAt
    })
    await journal.bindTurn(operationId, 'connection', hold.nativeTurnId)
    await journal.recordHold(operationId, 'connection', hold)
    await journal.recordSignatureHash(operationId, 'connection', hold, signatureHash)
    const running = { ...run.cases[0], state: 'RUNNING' as const, startedAt: run.startedAt }
    await journal.recordSuiteCase(operationId, running)
    await journal.recordSuiteCase(operationId, {
      ...running,
      state: 'UNKNOWN',
      reason: 'ORIGINAL_OUTCOME_UNKNOWN',
      nativeTurnId: hold.nativeTurnId,
      holdId: hold.id,
      logicalRequestId: hold.logicalRequestId,
      completedAt: new Date().toISOString()
    })
    const finished = await journal.finishSuite(operationId, 'UNKNOWN', 'SUITE', true)
    await journal.recordReceipt(operationId, 'connection', { ...receipt, caseId: 'connection' })
    expect((await journal.read(operationId, 'connection'))!.state).toBe('CONFIRMED')
    expect(await journal.readSuite(operationId)).toEqual(finished)
  })
})

describe('durable diagnostic original case journal', () => {
  const keyClaim = (): NativeDiagnosticKeyClaimIntent => ({
    delivery: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
      operationId,
      checkId: randomUUID(),
      fingerprint: '5'.repeat(64),
      expiresAt: new Date(Date.now() + 25_000).toISOString(),
      nativeExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      state: 'AVAILABLE'
    },
    executionInstanceId,
    sessionRef,
    claimNonce: randomUUID()
  })
  it('retains the one-attempt Key marker across journal restart and case updates', async () => {
    const original = keyClaim()
    await journal.reserveKeyClaim(original)
    await reserve()
    const reloaded = new NativeDiagnosticCaseJournal(root, secrets)
    expect(await reloaded.readKeyClaim(operationId)).toEqual(original)
    expect(await reloaded.read(operationId, 'chinese')).toMatchObject({ state: 'RESERVED' })
    await expect(reloaded.reserveKeyClaim(original)).rejects.toThrow('already attempted')
  })
  it('serializes competing Key markers and never replaces the first nonce', async () => {
    const original = keyClaim(),
      other = { ...original, claimNonce: randomUUID() }
    const second = new NativeDiagnosticCaseJournal(root, secrets)
    const results = await Promise.allSettled([
      journal.reserveKeyClaim(original),
      second.reserveKeyClaim(other)
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(await journal.readKeyClaim(operationId)).toEqual(original)
  })
  it('missing encrypted journal after a Key marker cannot reset the claim', async () => {
    const original = keyClaim()
    await journal.reserveKeyClaim(original)
    await unlink(join(root, 'enterprise', 'native-diagnostic-cases.json'))
    await expect(
      new NativeDiagnosticCaseJournal(root, secrets).reserveKeyClaim(original)
    ).rejects.toThrow('journal missing')
  })
  it('serializes concurrent reservations from separate Main journal instances', async () => {
    const other = new NativeDiagnosticCaseJournal(root, secrets)
    const original = {
      operationId,
      nativeThreadId: 'thread-1',
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      executionInstanceId,
      sessionRef,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }
    await Promise.all([
      journal.reserve({ ...original, caseId: 'chinese' }),
      other.reserve({ ...original, caseId: 'tools_request' })
    ])
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('RESERVED')
    expect((await other.read(operationId, 'tools_request'))?.state).toBe('RESERVED')
    await expect(other.reserve({ ...original, caseId: 'chinese' })).rejects.toThrow(
      'already reserved'
    )
  })

  it('persists the reservation before a turn and refuses a second turn after restart', async () => {
    await reserve()
    const reloaded = new NativeDiagnosticCaseJournal(root, secrets)
    expect((await reloaded.read(operationId, 'chinese'))?.state).toBe('RESERVED')
    await reloaded.bindTurn(operationId, 'chinese', 'turn-1')
    await expect(
      journal.reserve({
        operationId,
        caseId: 'chinese',
        nativeThreadId: 'thread-1',
        serviceId: hold.serviceId,
        gatewayId: hold.gatewayId,
        authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
        executionInstanceId,
        sessionRef,
        expiresAt: new Date(Date.now() + 60_000).toISOString()
      })
    ).rejects.toThrow('already reserved')
    await expect(reloaded.bindTurn(operationId, 'chinese', 'turn-2')).rejects.toThrow()
    expect((await journal.read(operationId, 'chinese'))?.nativeTurnId).toBe('turn-1')
  })

  it('allows only the tool request/result pair to share one original turn with distinct requests', async () => {
    const context = {
      operationId,
      nativeThreadId: 'thread-1',
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      executionInstanceId,
      sessionRef,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }
    for (const caseId of ['tools_request', 'tools_result', 'chinese'] as const)
      await journal.reserve({ ...context, caseId })
    await journal.bindTurn(operationId, 'tools_request', 'turn-1')
    await journal.bindTurn(operationId, 'tools_result', 'turn-1')
    await expect(journal.bindTurn(operationId, 'chinese', 'turn-1')).rejects.toThrow()
    await journal.recordHold(operationId, 'tools_request', hold)
    await expect(
      journal.recordHold(operationId, 'tools_result', { ...hold, id: randomUUID() })
    ).rejects.toThrow()
    await journal.recordHold(operationId, 'tools_result', {
      ...hold,
      id: randomUUID(),
      logicalRequestId: randomUUID()
    })
    expect(
      (await new NativeDiagnosticCaseJournal(root, secrets).read(operationId, 'tools_result'))
        ?.nativeTurnId
    ).toBe('turn-1')
  })

  it('rejects a tool result without its original request or with a different owner context', async () => {
    const context = {
      operationId,
      nativeThreadId: 'thread-1',
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      executionInstanceId,
      sessionRef,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    }
    await journal.reserve({ ...context, caseId: 'tools_result' })
    await expect(journal.bindTurn(operationId, 'tools_result', 'turn-1')).rejects.toThrow()
    await journal.reserve({
      ...context,
      caseId: 'tools_request',
      executionInstanceId: randomUUID()
    })
    await journal.bindTurn(operationId, 'tools_request', 'turn-1')
    await expect(journal.bindTurn(operationId, 'tools_result', 'turn-1')).rejects.toThrow()
  })

  it('keeps the original hold and signature hash across process restart; recovery only reads', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    await journal.recordHold(operationId, 'chinese', hold)
    await journal.recordSignatureHash(operationId, 'chinese', hold, signatureHash)
    await journal.markUnknown(operationId, 'chinese')
    const reloaded = new NativeDiagnosticCaseJournal(root, secrets)
    const read = vi.fn().mockResolvedValue(receipt)
    const confirm = vi.fn()
    const identity = {
      readNativeDiagnosticCaseConfirmation: read,
      confirmNativeDiagnosticCase: confirm
    } as unknown as ExecutionIdentity
    const recovered = await new NativeDiagnosticConfirmation(reloaded, identity).recover(
      operationId,
      'chinese'
    )
    expect(recovered.state).toBe('CONFIRMED')
    expect(recovered.receipt).toEqual(receipt)
    expect(read).toHaveBeenCalledWith(hold.id)
    expect(confirm).not.toHaveBeenCalled()
    await expect(
      reloaded.recordReceipt(operationId, 'chinese', { ...receipt, signatureHash: 'b'.repeat(64) })
    ).rejects.toThrow()
    await expect(
      reloaded.recordHold(operationId, 'chinese', { ...hold, id: randomUUID() })
    ).rejects.toThrow()
  })

  it('rejects a substituted turn and a missing journal rather than allowing another signature', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    await expect(
      journal.recordHold(operationId, 'chinese', { ...hold, nativeTurnId: 'turn-2' })
    ).rejects.toThrow()
    await expect(
      journal.recordHold(operationId, 'chinese', {
        ...hold,
        authenticatedKeyFingerprint: '7'.repeat(64)
      })
    ).rejects.toThrow()
    await unlink(join(root, 'enterprise', 'native-diagnostic-cases.json'))
    const reloaded = new NativeDiagnosticCaseJournal(root, secrets)
    await expect(reloaded.read(operationId, 'chinese')).rejects.toThrow('journal missing')
  })

  it('cannot attribute one actual turn to two paid cases or accept a changed marker', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    await journal.reserve({
      operationId,
      caseId: 'tools_request',
      nativeThreadId: 'thread-1',
      serviceId: hold.serviceId,
      gatewayId: hold.gatewayId,
      authenticatedKeyFingerprint: hold.authenticatedKeyFingerprint,
      executionInstanceId,
      sessionRef,
      expiresAt: new Date(Date.now() + 60_000).toISOString()
    })
    await expect(journal.bindTurn(operationId, 'tools_request', 'turn-1')).rejects.toThrow()
    expect((await journal.read(operationId, 'tools_request'))?.state).toBe('RESERVED')
    await writeFile(join(root, 'enterprise', 'native-diagnostic-cases.marker'), 'changed')
    await expect(
      new NativeDiagnosticCaseJournal(root, secrets).read(operationId, 'chinese')
    ).rejects.toThrow('marker unavailable')
  })

  it('binds a started turn to one signing attempt and stores hash before POST', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    const discover = vi.fn().mockResolvedValue(hold)
    const confirm = vi.fn().mockImplementation(async (_hold, _caseId, persistence) => {
      await persistence.beforeSign(hold, 'chinese')
      await persistence.beforePost(signatureHash)
      expect((await journal.read(operationId, 'chinese'))?.state).toBe('SIGNED')
      return receipt
    })
    const identity = {
      findNativeDiagnosticHold: discover,
      confirmNativeDiagnosticCase: confirm
    } as unknown as ExecutionIdentity
    const bridge = new NativeDiagnosticConfirmation(journal, identity)
    const result = await bridge.confirm(
      operationId,
      'chinese',
      new AbortController().signal,
      () => {}
    )
    expect(result.state).toBe('CONFIRMED')
    expect(result.receipt).toEqual(receipt)
    await expect(
      bridge.confirm(operationId, 'chinese', new AbortController().signal, () => {})
    ).rejects.toThrow('turn unavailable')
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('retains an unknown POST and recovers only the original confirmation', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    const confirm = vi.fn().mockImplementation(async (_hold, _caseId, persistence) => {
      await persistence.beforeSign(hold, 'chinese')
      await persistence.beforePost(signatureHash)
      throw new Error('POST result lost')
    })
    const read = vi.fn().mockResolvedValue(receipt)
    const identity = {
      findNativeDiagnosticHold: vi.fn().mockResolvedValue(hold),
      confirmNativeDiagnosticCase: confirm,
      readNativeDiagnosticCaseConfirmation: read
    } as unknown as ExecutionIdentity
    const bridge = new NativeDiagnosticConfirmation(journal, identity)
    await expect(
      bridge.confirm(operationId, 'chinese', new AbortController().signal, () => {})
    ).rejects.toThrow('POST result lost')
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
    const restarted = new NativeDiagnosticConfirmation(
      new NativeDiagnosticCaseJournal(root, secrets),
      identity
    )
    expect((await restarted.recover(operationId, 'chinese')).state).toBe('CONFIRMED')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(hold.id)
  })
})
