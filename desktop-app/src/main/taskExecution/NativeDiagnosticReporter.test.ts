// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import { NativeDiagnosticReporter } from './NativeDiagnosticReporter'
import {
  initialNativeDiagnosticCases,
  type NativeDiagnosticSuiteRun
} from './NativeDiagnosticSuiteState'
import {
  nativeDiagnosticOutcome,
  nativeDiagnosticOutcomeHash,
  type NativeDiagnosticResultReceipt
} from './NativeDiagnosticOutcomeProof'
import type { ExecutionIdentity, NativeDiagnosticResultPersistence } from './ExecutionIdentity'

const secrets = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string, journal: NativeDiagnosticCaseJournal, run: NativeDiagnosticSuiteRun
let receipt: NativeDiagnosticResultReceipt | undefined
let identity: Pick<ExecutionIdentity, 'submitNativeDiagnosticResult' | 'readNativeDiagnosticResult'>
let reporter: NativeDiagnosticReporter
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'diagnostic-result-report-'))
  journal = new NativeDiagnosticCaseJournal(root, secrets)
  const now = Date.now(),
    start = new Date(now).toISOString(),
    operationId = randomUUID()
  const original: NativeDiagnosticSuiteRun = {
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
      sessionRef: randomUUID(),
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: 'b'.repeat(64),
      serviceId: 'fixture',
      gatewayId: 'fixture',
      inferenceBaseUrl: 'https://gateway.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: start,
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    expiresAt: new Date(now + 60_000).toISOString(),
    startedAt: start,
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
  await journal.reserveSuite(original)
  run = await journal.finishSuite(operationId, 'FAILED', 'SETUP', true)
  receipt = undefined
  identity = {
    submitNativeDiagnosticResult: vi.fn(
      async (value: NativeDiagnosticSuiteRun, persistence: NativeDiagnosticResultPersistence) => {
        expect((await journal.readSuiteSubmission(operationId))?.signatureHash).toBeNull()
        persistence.requireCurrent()
        await persistence.beforeSign(nativeDiagnosticOutcome(value))
        await persistence.beforePost('c'.repeat(64))
        receipt = {
          schemaVersion: 1,
          profile: 'NATIVE_DIAGNOSTIC_SUITE_OUTCOME_V1',
          id: randomUUID(),
          operationId,
          checkId: run.config.checkId,
          executionInstanceId: run.config.executionInstanceId,
          payloadSha256: nativeDiagnosticOutcomeHash(run),
          signatureHash: 'c'.repeat(64),
          receivedAt: new Date().toISOString()
        }
        return receipt
      }
    ),
    readNativeDiagnosticResult: vi.fn(async () => {
      if (!receipt) throw new Error('Original receipt unavailable')
      return receipt
    })
  }
  reporter = new NativeDiagnosticReporter(journal, identity)
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('durable one-attempt diagnostic reporting', () => {
  it('persists intent before signing and receipt after submission, without changing the terminal suite', async () => {
    const submitted = await reporter.submit(run.config.operationId, () => undefined)
    expect(submitted.receipt).toEqual(receipt)
    expect(
      await new NativeDiagnosticCaseJournal(root, secrets).readSuiteSubmission(
        run.config.operationId
      )
    ).toEqual(submitted)
    expect(await journal.readSuite(run.config.operationId)).toEqual(run)
    await reporter.submit(run.config.operationId, () => undefined)
    expect(identity.submitNativeDiagnosticResult).toHaveBeenCalledTimes(1)
    expect(identity.readNativeDiagnosticResult).not.toHaveBeenCalled()
  })
  it('recovers a lost response through GET after restart, with no second signature or submission', async () => {
    const submit = identity.submitNativeDiagnosticResult
    identity.submitNativeDiagnosticResult = vi.fn(
      async (value: NativeDiagnosticSuiteRun, persistence: NativeDiagnosticResultPersistence) => {
        await submit(value, persistence)
        throw new Error('reply lost')
      }
    )
    await expect(reporter.submit(run.config.operationId, () => undefined)).rejects.toThrow(
      'reply lost'
    )
    const restarted = new NativeDiagnosticReporter(
      new NativeDiagnosticCaseJournal(root, secrets),
      identity
    )
    expect((await restarted.submit(run.config.operationId, () => undefined)).receipt).toEqual(
      receipt
    )
    expect(identity.submitNativeDiagnosticResult).toHaveBeenCalledTimes(1)
    expect(identity.readNativeDiagnosticResult).toHaveBeenCalledTimes(1)
  })
  it('never retries after a crash before signing, and refresh without an intent never submits', async () => {
    expect(await reporter.recover(run.config.operationId, () => undefined)).toBeNull()
    await journal.reserveSuiteSubmission(run.config.operationId)
    expect((await reporter.submit(run.config.operationId, () => undefined)).receipt).toBeNull()
    expect(identity.submitNativeDiagnosticResult).not.toHaveBeenCalled()
    expect(identity.readNativeDiagnosticResult).toHaveBeenCalledTimes(1)
  })
  it('serializes concurrent submissions from separate journal instances', async () => {
    const other = new NativeDiagnosticReporter(
      new NativeDiagnosticCaseJournal(root, secrets),
      identity
    )
    await Promise.all([
      reporter.submit(run.config.operationId, () => undefined),
      other.submit(run.config.operationId, () => undefined)
    ])
    expect(identity.submitNativeDiagnosticResult).toHaveBeenCalledTimes(1)
    expect((await reporter.recover(run.config.operationId, () => undefined))?.receipt).toEqual(
      receipt
    )
  })
  it('rejects a receipt for another check and retains the signed original for read-only recovery', async () => {
    await reporter.submit(run.config.operationId, () => undefined)
    await expect(
      journal.recordSuiteReceipt(run.config.operationId, { ...receipt!, checkId: randomUUID() })
    ).rejects.toThrow()
    await expect(
      journal.recordSuiteSignature(run.config.operationId, 'd'.repeat(64))
    ).rejects.toThrow()
    expect((await journal.readSuiteSubmission(run.config.operationId))?.receipt).toEqual(receipt)
  })
  it('account revocation and a missing encrypted journal cannot reset the original intent', async () => {
    const revoked = (): void => {
      throw new Error('account revoked')
    }
    await expect(reporter.submit(run.config.operationId, revoked)).rejects.toThrow(
      'account revoked'
    )
    expect(identity.submitNativeDiagnosticResult).not.toHaveBeenCalled()
    await journal.reserveSuiteSubmission(run.config.operationId)
    await unlink(join(root, 'enterprise', 'native-diagnostic-cases.json'))
    await expect(reporter.submit(run.config.operationId, () => undefined)).rejects.toThrow(
      'journal missing'
    )
    expect(identity.submitNativeDiagnosticResult).not.toHaveBeenCalled()
  })
})
