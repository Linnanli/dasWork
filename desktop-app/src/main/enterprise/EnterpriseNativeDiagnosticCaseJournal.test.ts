import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EnterpriseNativeDiagnosticCaseJournal } from './EnterpriseNativeDiagnosticCaseJournal'
import { EnterpriseNativeDiagnosticConfirmation } from './EnterpriseNativeDiagnosticConfirmation'
import type { EnterpriseExecutionIdentity } from './EnterpriseExecutionIdentity'
import type { NativeDiagnosticHold } from './EnterpriseNativeDiagnosticHoldProof'
import type { NativeDiagnosticCaseConfirmation } from './EnterpriseNativeDiagnosticCaseProof'

const secrets = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string
let journal: EnterpriseNativeDiagnosticCaseJournal
let operationId: string
let sessionRef: string
let executionInstanceId: string
let hold: NativeDiagnosticHold
let receipt: NativeDiagnosticCaseConfirmation
const signatureHash = 'a'.repeat(64)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-journal-'))
  journal = new EnterpriseNativeDiagnosticCaseJournal(root, secrets)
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

describe('durable diagnostic original case journal', () => {
  it('serializes concurrent reservations from separate Main journal instances', async () => {
    const other = new EnterpriseNativeDiagnosticCaseJournal(root, secrets)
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
    const reloaded = new EnterpriseNativeDiagnosticCaseJournal(root, secrets)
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

  it('keeps the original hold and signature hash across process restart; recovery only reads', async () => {
    await reserve()
    await journal.bindTurn(operationId, 'chinese', 'turn-1')
    await journal.recordHold(operationId, 'chinese', hold)
    await journal.recordSignatureHash(operationId, 'chinese', hold, signatureHash)
    await journal.markUnknown(operationId, 'chinese')
    const reloaded = new EnterpriseNativeDiagnosticCaseJournal(root, secrets)
    const read = vi.fn().mockResolvedValue(receipt)
    const confirm = vi.fn()
    const identity = {
      readNativeDiagnosticCaseConfirmation: read,
      confirmNativeDiagnosticCase: confirm
    } as unknown as EnterpriseExecutionIdentity
    const recovered = await new EnterpriseNativeDiagnosticConfirmation(reloaded, identity).recover(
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
    const reloaded = new EnterpriseNativeDiagnosticCaseJournal(root, secrets)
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
      new EnterpriseNativeDiagnosticCaseJournal(root, secrets).read(operationId, 'chinese')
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
    } as unknown as EnterpriseExecutionIdentity
    const bridge = new EnterpriseNativeDiagnosticConfirmation(journal, identity)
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
    } as unknown as EnterpriseExecutionIdentity
    const bridge = new EnterpriseNativeDiagnosticConfirmation(journal, identity)
    await expect(
      bridge.confirm(operationId, 'chinese', new AbortController().signal, () => {})
    ).rejects.toThrow('POST result lost')
    expect((await journal.read(operationId, 'chinese'))?.state).toBe('UNKNOWN')
    const restarted = new EnterpriseNativeDiagnosticConfirmation(
      new EnterpriseNativeDiagnosticCaseJournal(root, secrets),
      identity
    )
    expect((await restarted.recover(operationId, 'chinese')).state).toBe('CONFIRMED')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(hold.id)
  })
})
