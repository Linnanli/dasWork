import { EnterpriseWorkspaceSelectionService } from './EnterpriseWorkspaceSelection'
import {
  nativeChatContinuationSource,
  requireNativeChatContinuationCapacity
} from './EnterpriseNativeChatContinuation'
import { nativeTextActivitySnapshotSchema } from './EnterpriseNativeActivity'
import {
  generationClosureBodyHash,
  type GenerationClosureIntent,
  type GenerationClosureReceipt
} from './EnterpriseGenerationClosure'
import {
  generationLifecycleBodyHash,
  type GenerationLifecycleIntent,
  type GenerationLifecycleReceipt
} from './EnterpriseGenerationLifecycle'
import type { UIMessageChunk } from 'ai'
import {
  nativeChatTextHash,
  nativeChatStepIds,
  type NativeChatContinuation
} from './EnterpriseNativeChatWorkflow'
import {
  nativeRequestHoldOwnerHash,
  type NativeRequestHold
} from './EnterpriseNativeRequestHoldProof'
import type { NativeCreationTurn } from './EnterpriseNativeCreation'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm, symlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EnterpriseThreadOwnerStore,
  localThreadOwnerSchema,
  type LocalThreadOwner
} from './EnterpriseThreadOwnerStore'
import { EnterpriseNativeThreadHost } from './EnterpriseNativeThreadHost'
import { EnterpriseExecutionIdentity } from './EnterpriseExecutionIdentity'
import { EnterpriseTaskService, type EnterpriseCredentialRecipient } from './EnterpriseTaskService'
import type {
  NativeThreadBootstrapIntent,
  NativeThreadBootstrapConfig
} from './EnterpriseNativeThreadBootstrap'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'
import type { DesktopTaskInput, DesktopTaskReceipt } from './EnterpriseDesktopTaskProof'
import {
  desktopGenerationBodyHash,
  type DesktopGenerationIntent,
  type DesktopGenerationReceipt
} from './EnterpriseDesktopGenerationProof'
import {
  desktopCredentialBodyHash,
  type DesktopCredentialIntent,
  type DesktopCredentialReceipt
} from './EnterpriseDesktopCredentialProof'
import {
  desktopCredentialCleanupBodyHash,
  type DesktopCredentialCleanupIntent,
  type DesktopCredentialCleanupReceipt
} from './EnterpriseDesktopCredentialCleanupProof'

// Unit-only codec. The separate real Electron test requires the actual OS safeStorage backend.
const secrets = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string,
  store: EnterpriseThreadOwnerStore,
  native: EnterpriseNativeThreadHost,
  identity: EnterpriseExecutionIdentity,
  service: EnterpriseTaskService,
  session: PrivateEnterpriseSession
const verifySession = vi.fn<() => Promise<boolean>>()
const currentGenerationSelection = vi.fn<() => Promise<DesktopGenerationIntent['selection']>>()
const deferred = <T>(): { promise: Promise<T>; resolve(value: T): void } => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((finish) => {
    resolve = finish
  })
  return { promise, resolve }
}
const receipt = (input: DesktopTaskInput): DesktopTaskReceipt => ({
  schemaVersion: 1,
  ...input,
  taskId: randomUUID(),
  enterpriseId: session.enterpriseId,
  createdSessionRef: session.sessionRef,
  createdInstanceId: identity.currentProof?.executionInstanceId ?? randomUUID(),
  version: '1',
  state: 'READY',
  runtimeQualified: false
})
const owner = (): LocalThreadOwner => ({
  schemaVersion: 1,
  source: 'MAIN_NATIVE_THREAD_START_V1',
  enterpriseId: session.enterpriseId,
  subjectId: session.user.id,
  operationId: randomUUID(),
  clientTaskId: randomUUID(),
  nativeThreadId: null,
  receipt: null
})
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-owner-unit-'))
  store = new EnterpriseThreadOwnerStore(root, secrets)
  native = new EnterpriseNativeThreadHost(root)
  identity = new EnterpriseExecutionIdentity({ allowLoopback: true })
  session = {
    baseUrl: 'http://127.0.0.1:9',
    token: 'unit-session',
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    user: {
      id: '7',
      login: 'owner',
      name: 'Owner',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    }
  }
  verifySession.mockReset().mockResolvedValue(true)
  currentGenerationSelection.mockReset().mockResolvedValue(null)
  service = new EnterpriseTaskService(store, native, identity, verifySession, {
    currentGenerationSelection
  })
  service.updateSession(session)
  vi.spyOn(identity, 'currentProof', 'get').mockReturnValue({
    schemaVersion: 1,
    executionInstanceId: randomUUID(),
    sessionRef: session.sessionRef,
    enterpriseId: session.enterpriseId,
    keyFingerprint: 'a'.repeat(64),
    proofStatus: 'VERIFIED',
    registeredAt: new Date().toISOString(),
    expiresAt: session.expiresAt,
    runtimeQualified: false
  })
  vi.spyOn(identity, 'prepareNativeThreadBootstrap').mockImplementation(async (input, persist) => {
    const intent: NativeThreadBootstrapIntent = {
      ...input,
      schemaVersion: 1,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      executionInstanceId: identity.currentProof!.executionInstanceId,
      proofKeyFingerprint: identity.currentProof!.keyFingerprint
    }
    await persist(intent)
    return {
      ...intent,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
      authVersion: '1',
      serviceId: 'bootstrap-unit',
      gatewayId: 'bootstrap-gateway-unit',
      inferenceBaseUrl: 'https://inference.fixture.invalid/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      requiresOpenaiAuth: false,
      supportsWebsockets: false,
      requestMaxRetries: 0,
      streamMaxRetries: 0,
      requiresExplicitModelAtTurnStart: true,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 59_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    } satisfies NativeThreadBootstrapConfig
  })
  vi.spyOn(identity, 'recordGenerationLifecycle').mockImplementation(
    async (intent, sessionRef, persist) => {
      await persist(intent)
      return lifecycleReceipt(intent, sessionRef)
    }
  )
  vi.spyOn(identity, 'recordGenerationClosure').mockImplementation(
    async (intent, sessionRef, persist) => {
      await persist(intent)
      return closureReceipt(intent, sessionRef)
    }
  )
  vi.spyOn(identity, 'readGenerationClosure').mockRejectedValue(
    new Error('Original closure unavailable')
  )
  vi.spyOn(identity, 'readGenerationLifecycle').mockRejectedValue(
    new Error('Original lifecycle receipt unavailable')
  )
  vi.spyOn(native, 'start').mockResolvedValue(randomUUID())
  vi.spyOn(native, 'read').mockResolvedValue(undefined)
  vi.spyOn(identity, 'createTask').mockImplementation(async (input) => receipt(input))
  vi.spyOn(identity, 'readTaskOperation').mockRejectedValue(
    new Error('No committed original operation')
  )
  vi.spyOn(identity, 'readCurrentTask').mockImplementation(async (original) => original)
  vi.spyOn(identity, 'readTaskExecutionDeadline').mockImplementation(async (original, prepared) => {
    if (prepared.state !== 'PREPARED') throw new Error('Preparation required')
    const expiresAt = new Date(Date.now() + 60_000).toISOString()
    return {
      original: {
        schemaVersion: 1,
        profile: 'DESKTOP_TASK_EXECUTION_DEADLINE_V1',
        taskId: original.taskId,
        taskVersion: prepared.version,
        generation: prepared.preparation.generation,
        preparationOperationId: prepared.operationId,
        nativeThreadId: original.nativeThreadId,
        enterpriseId: original.enterpriseId,
        sessionRef: prepared.sessionRef,
        executionInstanceId: prepared.executionInstanceId,
        observedAt: new Date().toISOString(),
        expiresAt,
        runtimeQualified: false,
        executionAuthorized: false
      },
      localExpiresAt: expiresAt
    }
  })
  vi.spyOn(identity, 'prepareGeneration').mockImplementation(async (input, persist) => {
    const intent: DesktopGenerationIntent = {
      schemaVersion: 1,
      ...input,
      executionInstanceId: randomUUID()
    }
    await persist(intent)
    return generationReceipt(intent)
  })
  vi.spyOn(identity, 'readGenerationOperation').mockRejectedValue(
    new Error('Original receipt unavailable')
  )
})
function lifecycleReceipt(
  intent: GenerationLifecycleIntent,
  sessionRef = session.sessionRef
): GenerationLifecycleReceipt {
  return {
    ...intent,
    profile: 'DESKTOP_GENERATION_LIFECYCLE_V1',
    enterpriseId: session.enterpriseId,
    sessionRef,
    bodyHash: generationLifecycleBodyHash(intent),
    state: 'ACCEPTED',
    errorCode: null,
    createdAt: new Date().toISOString(),
    fenceRecorded: true,
    nativeResultSource: intent.action === 'STOP' ? null : 'MAIN_REPORT',
    taskClosureState: 'UNCONFIRMED',
    upstreamStopState: 'UNKNOWN',
    costSettlementState: 'UNKNOWN',
    runtimeQualified: false,
    executionAuthorized: false
  }
}
function closureReceipt(
  intent: GenerationClosureIntent,
  sessionRef = session.sessionRef
): GenerationClosureReceipt {
  const scope = Object.fromEntries(
    Object.entries(intent).filter(([key]) => key !== 'activityEvidence')
  ) as Omit<GenerationClosureIntent, 'activityEvidence'>
  const createdAt = new Date().toISOString()
  return {
    ...scope,
    profile: 'DESKTOP_GENERATION_CLOSURE_V1',
    enterpriseId: session.enterpriseId,
    sessionRef,
    bodyHash: generationClosureBodyHash(intent),
    state: 'ACCEPTED',
    errorCode: null,
    createdAt,
    generationClosureState: 'CLOSED',
    taskClosureState: 'CLOSED',
    closedAt: createdAt,
    version: (BigInt(intent.expectedVersion) + 1n).toString(),
    nativeResultSource: 'MAIN_REPORT',
    activitySource: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
    upstreamStopState: 'UNKNOWN',
    costSettlementState: 'UNKNOWN',
    runtimeQualified: false,
    executionAuthorized: false
  }
}
function generationReceipt(intent: DesktopGenerationIntent): DesktopGenerationReceipt {
  return {
    schemaVersion: 1,
    profile: 'DESKTOP_GENERATION_CREATE_V1',
    operationId: intent.operationId,
    taskId: intent.taskId,
    enterpriseId: session.enterpriseId,
    sessionRef: session.sessionRef,
    executionInstanceId: intent.executionInstanceId,
    version: '1',
    expectedVersion: intent.expectedVersion,
    nativeThreadId: intent.nativeThreadId,
    bodyHash: desktopGenerationBodyHash(intent),
    state: 'REJECTED',
    errorCode: 'RUNTIME_NOT_QUALIFIED',
    httpStatus: 409,
    createdAt: new Date().toISOString(),
    runtimeQualified: false,
    executionAuthorized: false
  }
}
async function preparedOwner(withBootstrap = false): Promise<LocalThreadOwner> {
  // Unit-only prepared record. This does not replace trusted qualification or actual native adoption acceptance.
  let original: LocalThreadOwner
  if (withBootstrap) {
    expect((await service.execute('create', { requestId: randomUUID() })).ok).toBe(true)
    original = (await store.read())[0]
  } else {
    const nativeThreadId = randomUUID()
    original = { ...owner(), nativeThreadId }
    original.receipt = receipt({
      operationId: original.operationId,
      clientTaskId: original.clientTaskId,
      nativeThreadId
    })
  }
  const nativeThreadId = original.nativeThreadId!
  const intent: DesktopGenerationIntent = {
    schemaVersion: 1,
    operationId: randomUUID(),
    taskId: original.receipt!.taskId,
    expectedVersion: '1',
    nativeThreadId,
    executionInstanceId: withBootstrap
      ? original.bootstrap!.intent.executionInstanceId
      : randomUUID(),
    contextMode: 'REUSE',
    resumeFromGeneration: null,
    selection: {
      modelId: '1',
      revision: '1',
      priceRevision: '1',
      policyEpoch: '1',
      catalogVersion: '1',
      capabilityDigest: 'a'.repeat(64)
    }
  }
  const prepared: DesktopGenerationReceipt = {
    ...generationReceipt(intent),
    state: 'PREPARED',
    errorCode: null,
    httpStatus: 200,
    version: '2',
    preparation: {
      generation: '1',
      bindingId: randomUUID(),
      credentialId: randomUUID(),
      credentialDeliveryId: randomUUID(),
      credentialState: 'ISSUING',
      lease: {
        id: randomUUID(),
        sequence: '1',
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 300_000).toISOString()
      }
    }
  }
  const local: LocalThreadOwner = {
    ...original,
    generationOperations: [{ intent, sessionRef: session.sessionRef, receipt: prepared }]
  }
  // Use the same timestamp to preserve the exact five minute lease contract.
  if (prepared.state === 'PREPARED')
    prepared.preparation.lease.expiresAt = new Date(
      Date.parse(prepared.preparation.lease.issuedAt) + 300_000
    ).toISOString()
  if (withBootstrap) await store.update(local)
  else await store.add(local)
  vi.spyOn(identity, 'currentProof', 'get').mockReturnValue({
    schemaVersion: 1,
    executionInstanceId: intent.executionInstanceId,
    sessionRef: session.sessionRef,
    enterpriseId: session.enterpriseId,
    keyFingerprint: 'a'.repeat(64),
    proofStatus: 'VERIFIED',
    registeredAt: new Date().toISOString(),
    expiresAt: session.expiresAt,
    runtimeQualified: false
  })
  vi.mocked(identity.readCurrentTask).mockImplementation(async (originalReceipt) => ({
    ...originalReceipt,
    version: '2',
    state: 'READY'
  }))
  vi.spyOn(identity, 'issueCredential').mockImplementation(async (input, persist) => {
    const control: DesktopCredentialIntent = {
      ...input,
      schemaVersion: 1,
      executionInstanceId: intent.executionInstanceId
    }
    await persist(control)
    return credentialReceipt(control)
  })
  vi.spyOn(identity, 'readCredentialOperation').mockRejectedValue(
    new Error('Original credential unknown')
  )
  return local
}
function credentialReceipt(intent: DesktopCredentialIntent): DesktopCredentialReceipt {
  return {
    profile:
      intent.action === 'ISSUE' ? 'DESKTOP_CREDENTIAL_ISSUE_V1' : 'DESKTOP_CREDENTIAL_CLAIM_V1',
    ...intent,
    enterpriseId: session.enterpriseId,
    sessionRef: session.sessionRef,
    version: '2',
    bodyHash: desktopCredentialBodyHash(intent),
    state: 'REJECTED',
    errorCode: 'RUNTIME_NOT_QUALIFIED',
    httpStatus: 409,
    createdAt: new Date().toISOString(),
    executionAuthorized: false
  }
}
async function claimOwner(
  deliveryOverrides: Record<string, unknown> = {},
  withBootstrap = false
): Promise<{
  original: LocalThreadOwner
  accepted(intent: DesktopCredentialIntent): DesktopCredentialReceipt
  recipient: EnterpriseCredentialRecipient
  input: { requestId: string; clientTaskId: string }
}> {
  const preparedOwnerRecord = await preparedOwner(withBootstrap),
    prepared = preparedOwnerRecord.generationOperations![0].receipt!
  if (prepared.state !== 'PREPARED') throw new Error('Unit preparation required')
  const accepted = (intent: DesktopCredentialIntent): DesktopCredentialReceipt => ({
    ...credentialReceipt(intent),
    state: 'ACCEPTED',
    errorCode: null,
    httpStatus: 200,
    credential: {
      id: prepared.preparation.credentialId,
      deliveryId: prepared.preparation.credentialDeliveryId,
      state: 'ACTIVE',
      version: '1',
      cleanupState: 'NOT_REQUESTED'
    }
  })
  vi.mocked(identity.issueCredential).mockImplementation(async (input, persist) => {
    const intent: DesktopCredentialIntent = {
      ...input,
      schemaVersion: 1,
      executionInstanceId: prepared.executionInstanceId
    }
    await persist(intent)
    return accepted(intent)
  })
  expect(
    (
      await service.execute('issueCredential', {
        requestId: randomUUID(),
        clientTaskId: preparedOwnerRecord.clientTaskId
      })
    ).ok
  ).toBe(true)
  const original = (await store.read())[0]
  vi.mocked(identity.readCredentialOperation).mockImplementation(async (intent) => accepted(intent))
  vi.spyOn(identity, 'claimCredential').mockImplementation(
    async (input, _expires, persist, consume) => {
      const intent: DesktopCredentialIntent = {
          ...input,
          schemaVersion: 1,
          executionInstanceId: prepared.executionInstanceId
        },
        receipt = accepted(intent)
      await persist(intent)
      // Component fixture only: no real qualification, gateway or native adoption is represented here.
      const material = Buffer.from('sk-component-fixture-only')
      try {
        await consume(
          {
            schemaVersion: 1,
            operationId: input.operationId,
            fingerprint: createHash('sha256').update(material).digest('hex'),
            expiresAt: prepared.preparation.lease.expiresAt,
            executionAuthorized: false,
            ...deliveryOverrides
          },
          material,
          new AbortController().signal,
          receipt
        )
        return { receipt, delivery: 'CONSUMED' }
      } finally {
        material.fill(0)
      }
    }
  )
  return {
    original,
    accepted,
    input: { requestId: randomUUID(), clientTaskId: original.clientTaskId },
    recipient: {
      assertReady: vi.fn().mockResolvedValue(undefined),
      consume: vi.fn().mockResolvedValue(undefined),
      invalidate: vi.fn().mockResolvedValue(undefined)
    }
  }
}
afterEach(async () => {
  await service.shutdown()
  await identity.shutdown()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})
describe('durable native thread ownership', () => {
  it('persists original bootstrap intent and configuration before native creation, and keeps launch details private', async () => {
    const originalPrepare = vi
      .mocked(identity.prepareNativeThreadBootstrap)
      .getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (input, persist) => {
      expect(await store.read()).toMatchObject([
        { operationId: input.creationOperationId, nativeThreadId: null }
      ])
      return originalPrepare(input, async (intent) => {
        await persist(intent)
        expect((await store.read())[0].bootstrap).toEqual({
          intent,
          receipt: null
        })
      })
    })
    vi.mocked(native.start).mockImplementation(async (input) => {
      expect((await store.read())[0].bootstrap).toEqual(input.bootstrap)
      expect(input.bootstrap.receipt?.providerId).toBe('daswork_enterprise')
      expect(input.signal.aborted).toBe(false)
      input.requireCurrent()
      return randomUUID()
    })
    const input = { requestId: randomUUID() },
      result = await service.execute('create', input)
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain('bootstrap')
    expect(JSON.stringify(result)).not.toContain('inference.fixture.invalid')
    expect(await service.execute('create', input)).toEqual(result)
    expect(identity.prepareNativeThreadBootstrap).toHaveBeenCalledTimes(1)
    expect(native.start).toHaveBeenCalledTimes(1)
  })
  it('retains a lost original bootstrap read without another GET, native start or task registration', async () => {
    const implementation = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (input, persist) => {
      await implementation(input, persist)
      throw new Error('Synthetic lost configuration observation')
    })
    const input = { requestId: randomUUID() }
    expect(await service.execute('create', input)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    expect((await store.read())[0].bootstrap?.receipt).toBe(null)
    expect(await service.execute('create', input)).toMatchObject({
      ok: true,
      tasks: [{ nativeThreadId: null, registration: 'UNCONFIRMED' }]
    })
    expect(identity.prepareNativeThreadBootstrap).toHaveBeenCalledTimes(1)
    expect(native.start).not.toHaveBeenCalled()
    expect(identity.createTask).not.toHaveBeenCalled()
  })
  it.each(['intent', 'config'] as const)(
    'prevents native effects after %s bootstrap persistence fails',
    async (step) => {
      const update = store.update.bind(store)
      vi.spyOn(store, 'update').mockImplementation(async (value) => {
        if (
          (step === 'intent' && value.bootstrap?.receipt === null) ||
          (step === 'config' && value.bootstrap?.receipt)
        )
          throw new Error('Synthetic disk failure')
        await update(value)
      })
      expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
        ok: false,
        code: 'OWNER_UNAVAILABLE'
      })
      expect(native.start).not.toHaveBeenCalled()
      expect(identity.createTask).not.toHaveBeenCalled()
    }
  )
  it('stops the new native cache when recording a known actual thread fails', async () => {
    const update = store.update.bind(store),
      abort = vi.spyOn(native, 'abortCreation')
    vi.spyOn(store, 'update').mockImplementation(async (value) => {
      if (value.nativeThreadId) throw new Error('Synthetic native identity disk failure')
      await update(value)
    })
    expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
      ok: false,
      code: 'OWNER_UNAVAILABLE'
    })
    expect(abort).toHaveBeenCalledTimes(1)
    expect(identity.createTask).not.toHaveBeenCalled()
  })
  it.each([
    'executionInstanceId',
    'keyFingerprint',
    'sessionRef',
    'enterpriseId',
    'expiresAt'
  ] as const)(
    'rechecks current proof %s after configuration persistence before native start',
    async (field) => {
      const update = store.update.bind(store),
        proof = identity.currentProof!
      vi.spyOn(store, 'update').mockImplementation(async (value) => {
        await update(value)
        if (value.bootstrap?.receipt)
          vi.spyOn(identity, 'currentProof', 'get').mockReturnValue({
            ...proof,
            [field]:
              field === 'keyFingerprint'
                ? 'b'.repeat(64)
                : field === 'expiresAt'
                  ? new Date(Date.now() - 1).toISOString()
                  : randomUUID()
          })
      })
      expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
        ok: false,
        code: 'NATIVE_UNAVAILABLE'
      })
      expect(native.start).not.toHaveBeenCalled()
      expect(identity.createTask).not.toHaveBeenCalled()
    }
  )
  it('uses only the original live production recipient for a private Main claim with no recipient injection', async () => {
    const f = await claimOwner({}, true)
    const lookup = vi.spyOn(native, 'recipient').mockResolvedValue(f.recipient)
    expect(await service.claimCredential(f.input)).toMatchObject({
      ok: true,
      credentialControl: {
        materialState: 'CONSUMED',
        executionAuthorized: false
      }
    })
    expect(lookup).toHaveBeenCalledWith(f.original.nativeThreadId, f.original.bootstrap)
    expect(f.recipient.consume).toHaveBeenCalledTimes(1)
  })
  it('legacy ownership cannot manufacture a default recipient or new bootstrap evidence', async () => {
    const f = await claimOwner(),
      lookup = vi.spyOn(native, 'recipient')
    expect(await service.claimCredential(f.input)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect(lookup).not.toHaveBeenCalled()
    expect(identity.claimCredential).not.toHaveBeenCalled()
  })
  it('a missing original live native recipient prevents CLAIM before any signed request', async () => {
    const f = await claimOwner({}, true)
    vi.spyOn(native, 'recipient').mockRejectedValue(new Error('Synthetic stopped original cache'))
    expect(await service.claimCredential(f.input)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect(identity.claimCredential).not.toHaveBeenCalled()
  })

  async function cleanupFixture(): Promise<{
    original: LocalThreadOwner
    input: {
      requestId: string
      clientTaskId: string
      credentialRequestId: string
    }
    committed(): DesktopCredentialCleanupReceipt
  }> {
    const f = await claimOwner(),
      source = f.original.credentialOperations![0]
    if (source.receipt?.state !== 'ACCEPTED') throw new Error('Unit issue source required')
    const credential = source.receipt.credential
    let committed!: DesktopCredentialCleanupReceipt
    vi.spyOn(identity, 'cleanupCredential').mockImplementation(async (input, persist) => {
      const intent: DesktopCredentialCleanupIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      const original = (await store.read())[0].credentialCleanups![0]
      expect(original).toMatchObject({
        intent,
        sessionRef: session.sessionRef,
        receipt: null
      })
      committed = {
        ...intent,
        profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
        enterpriseId: session.enterpriseId,
        sessionRef: session.sessionRef,
        bodyHash: desktopCredentialCleanupBodyHash(intent),
        createdAt: new Date().toISOString(),
        executionAuthorized: false,
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          id: credential.id,
          deliveryId: credential.deliveryId,
          state: 'REVOKED',
          version: '3',
          cleanupState: 'PENDING'
        }
      }
      return committed
    })
    vi.spyOn(identity, 'readCredentialCleanup').mockImplementation(async () => committed)
    return {
      original: f.original,
      input: {
        requestId: randomUUID(),
        clientTaskId: f.original.clientTaskId,
        credentialRequestId: source.intent.operationId
      },
      committed: () => committed
    }
  }
  it('journals original cleanup before signing and queries it on retry without native history or new credential rights', async () => {
    const f = await cleanupFixture()
    vi.mocked(native.read).mockClear()
    vi.mocked(identity.readCurrentTask).mockClear()
    const result = await service.execute('cleanupCredential', f.input)
    expect(result).toMatchObject({
      ok: true,
      credentialCleanupControl: {
        state: 'ACCEPTED',
        gatewayCleanupState: 'PENDING',
        executionAuthorized: false
      }
    })
    expect((await store.read())[0].credentialCleanups![0]).toMatchObject({
      receipt: f.committed(),
      observedCleanupState: 'PENDING'
    })
    expect(await service.execute('cleanupCredential', f.input)).toEqual(result)
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    expect(identity.readCredentialCleanup).toHaveBeenCalledTimes(1)
    expect(native.read).not.toHaveBeenCalled()
    expect(identity.readCurrentTask).not.toHaveBeenCalled()
    expect(JSON.stringify(result)).not.toContain('deliveryId')
    expect(JSON.stringify(result)).not.toContain('sessionRef')
  })
  it('keeps first cleanup immutable while observing confirmation under a fresh legal owner session', async () => {
    const f = await cleanupFixture()
    await service.execute('cleanupCredential', f.input)
    const original = (await store.read())[0].credentialCleanups![0].receipt
    const receipt = f.committed()
    if (receipt.state !== 'ACCEPTED') throw new Error('Unit cleanup required')
    vi.mocked(identity.readCredentialCleanup).mockResolvedValue({
      ...receipt,
      credential: {
        ...receipt.credential,
        version: '4',
        cleanupState: 'CONFIRMED'
      }
    })
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(
      await service.execute('credentialCleanupStatus', {
        requestId: f.input.requestId,
        clientTaskId: f.input.clientTaskId
      })
    ).toMatchObject({
      ok: true,
      credentialCleanupControl: { gatewayCleanupState: 'CONFIRMED' }
    })
    const saved = (await store.read())[0].credentialCleanups![0]
    expect(saved.receipt).toEqual(original)
    expect(saved.observedCleanupState).toBe('CONFIRMED')
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    vi.mocked(identity.readCredentialCleanup).mockResolvedValue(receipt)
    expect(
      await service.execute('credentialCleanupStatus', {
        requestId: f.input.requestId,
        clientTaskId: f.input.clientTaskId
      })
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    expect((await store.read())[0].credentialCleanups![0].observedCleanupState).toBe('CONFIRMED')
  })
  it('recovers cleanup after a lost acknowledgement without consuming another signature', async () => {
    const f = await cleanupFixture(),
      send = vi.mocked(identity.cleanupCredential).getMockImplementation()!
    vi.mocked(identity.cleanupCredential).mockImplementation(async (...args) => {
      await send(...args)
      throw new Error('transport lost')
    })
    expect(await service.execute('cleanupCredential', f.input)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect((await store.read())[0].credentialCleanups![0].receipt).toBeNull()
    expect(await service.execute('cleanupCredential', f.input)).toMatchObject({
      ok: true,
      credentialCleanupControl: { state: 'ACCEPTED' }
    })
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
  })
  it('rejects a foreign or retargeted cleanup and preserves the original encrypted journal', async () => {
    const f = await cleanupFixture()
    expect(
      await service.execute('cleanupCredential', {
        ...f.input,
        credentialRequestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    await service.execute('cleanupCredential', f.input)
    expect(
      await service.execute('cleanupCredential', {
        ...f.input,
        credentialRequestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    const before = (await store.read())[0]
    for (const changed of ['remove', 'source', 'session', 'receipt'] as const) {
      const corrupt = structuredClone(before)
      if (changed === 'remove') corrupt.credentialCleanups = []
      else if (changed === 'source')
        corrupt.credentialCleanups![0].intent.credentialOperationId = randomUUID()
      else if (changed === 'session') corrupt.credentialCleanups![0].sessionRef = randomUUID()
      else corrupt.credentialCleanups![0].receipt = null
      await expect(store.update(corrupt)).rejects.toThrow()
      expect((await store.read())[0]).toEqual(before)
    }
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    expect(
      await service.execute('credentialCleanupStatus', {
        requestId: f.input.requestId,
        clientTaskId: f.input.clientTaskId
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(identity.readCredentialCleanup).not.toHaveBeenCalled()
  })
  it('invalidates an adopted claim before remote cleanup and keeps local cleanup required after gateway confirmation', async () => {
    const f = await claimOwner()
    await service.claimCredential(f.input, f.recipient)
    const source = (await store.read())[0].credentialOperations![0],
      receipt = source.receipt!
    if (receipt.state !== 'ACCEPTED') throw new Error('Unit source required')
    vi.spyOn(identity, 'cleanupCredential').mockImplementation(async (input, persist) => {
      expect(f.recipient.invalidate).toHaveBeenCalledTimes(1)
      expect((await store.read())[0].credentialOperations![1].materialState).toBe(
        'CLEANUP_REQUIRED'
      )
      const intent: DesktopCredentialCleanupIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      return {
        ...intent,
        profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
        enterpriseId: session.enterpriseId,
        sessionRef: session.sessionRef,
        bodyHash: desktopCredentialCleanupBodyHash(intent),
        createdAt: new Date().toISOString(),
        executionAuthorized: false,
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          ...receipt.credential,
          state: 'REVOKED',
          cleanupState: 'CONFIRMED'
        }
      }
    })
    expect(
      await service.execute('cleanupCredential', {
        ...f.input,
        requestId: randomUUID(),
        credentialRequestId: source.intent.operationId
      })
    ).toMatchObject({
      ok: true,
      credentialCleanupControl: {
        gatewayCleanupState: 'CONFIRMED',
        executionAuthorized: false
      }
    })
    expect((await store.read())[0].credentialOperations![1].materialState).toBe('CLEANUP_REQUIRED')
  })
  it('journals original CLAIM before send and CONSUMING before material, with monotonic state and no durable Key', async () => {
    const f = await claimOwner()
    vi.mocked(f.recipient.consume).mockImplementation(async (scope, metadata, material) => {
      const operation = (await store.read())[0].credentialOperations![1]
      expect(scope.operationId).toBe(f.input.requestId)
      expect(operation.materialState).toBe('CONSUMING')
      expect(operation.receipt?.state).toBe('ACCEPTED')
      expect(operation.delivery).toEqual(metadata)
      expect(Object.isFrozen(metadata)).toBe(true)
      expect(operation.delivery?.fingerprint).toBe(
        createHash('sha256').update(material).digest('hex')
      )
      expect(material.length).toBeGreaterThan(0)
      expect(Object.isFrozen(scope)).toBe(true)
    })
    const result = await service.claimCredential(f.input, f.recipient)
    expect(result).toMatchObject({
      ok: true,
      credentialControl: {
        state: 'ACCEPTED',
        materialState: 'CONSUMED',
        executionAuthorized: false
      }
    })
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    const saved = (await store.read())[0],
      claim = saved.credentialOperations![1]
    expect(claim.materialState).toBe('CONSUMED')
    expect(JSON.stringify(saved)).not.toContain('sk-component-fixture-only')
    for (const field of [
      'sessionRef',
      'credentialId',
      'deliveryId',
      'leaseId',
      'bindingId',
      'fingerprint'
    ])
      expect(JSON.stringify(result)).not.toContain(field)
    await expect(
      store.update({
        ...saved,
        credentialOperations: [
          saved.credentialOperations![0],
          { ...claim, materialState: 'UNCONFIRMED' }
        ]
      })
    ).rejects.toThrow('cannot be reset')
    await expect(
      store.update({
        ...saved,
        credentialOperations: [
          saved.credentialOperations![0],
          { ...claim, materialState: undefined }
        ]
      })
    ).rejects.toThrow()
    await expect(store.update({ ...saved, credentialOperations: [claim] })).rejects.toThrow()
    expect(await service.claimCredential(f.input, f.recipient)).toEqual(result)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).toHaveBeenCalledTimes(1)
    expect(f.recipient.assertReady).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['another claim', { operationId: randomUUID() }],
    ['different Key bytes', { fingerprint: '0'.repeat(64) }],
    ['expired Key', { expiresAt: '2000-01-01T00:00:00.000Z' }],
    ['execution authority', { executionAuthorized: true }],
    ['extra secret field', { key: 'sk-rejected-metadata-field' }]
  ])(
    'rejects delivery with %s before recipient handoff and retains cleanup only',
    async (_name, overrides) => {
      const f = await claimOwner(overrides)
      expect(await service.claimCredential(f.input, f.recipient)).toEqual({
        ok: false,
        code: 'CREDENTIAL_UNCONFIRMED'
      })
      const operation = (await store.read())[0].credentialOperations![1]
      expect(operation.materialState).toBe('CLEANUP_REQUIRED')
      expect(operation.delivery).toBeUndefined()
      expect(f.recipient.consume).not.toHaveBeenCalled()
      expect(f.recipient.invalidate).toHaveBeenCalled()
      expect(identity.claimCredential).toHaveBeenCalledTimes(1)
      await service.execute('credentialStatus', f.input)
      expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    }
  )
  it.each(['fingerprint', 'expiresAt', 'operationId', 'remove'] as const)(
    'preserves original delivery evidence when an update tries to change %s',
    async (field) => {
      const f = await claimOwner()
      await service.claimCredential(f.input, f.recipient)
      const saved = (await store.read())[0],
        changed = structuredClone(saved),
        claim = changed.credentialOperations![1]
      if (!claim.delivery) throw new Error('Expected original delivery')
      if (field === 'remove') delete claim.delivery
      else if (field === 'fingerprint') claim.delivery.fingerprint = '0'.repeat(64)
      else if (field === 'operationId') claim.delivery.operationId = randomUUID()
      else
        claim.delivery.expiresAt = new Date(Date.parse(claim.delivery.expiresAt) + 1).toISOString()
      await expect(store.update(changed)).rejects.toThrow('cannot be changed or removed')
      expect((await store.read())[0]).toEqual(saved)
      service.updateSession(null)
      await new Promise((resolve) => setImmediate(resolve))
      // Metadata remains available for cleanup; logout never restores material or execution rights.
      await service.shutdown()
      expect((await store.read())[0].credentialOperations![1]).toMatchObject({
        delivery: saved.credentialOperations![1].delivery,
        materialState: 'CLEANUP_REQUIRED'
      })
    }
  )
  it('expires the recipient at an earlier delivery deadline without extending its original lease', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const expiresAt = new Date(Date.now() + 30_000).toISOString(),
        f = await claimOwner({ expiresAt })
      expect(await service.claimCredential(f.input, f.recipient)).toMatchObject({
        ok: true,
        credentialControl: {
          materialState: 'CONSUMED',
          executionAuthorized: false
        }
      })
      const signal = vi.mocked(f.recipient.consume).mock.calls[0][3]
      expect(f.recipient.invalidate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(30_001)
      expect(signal.aborted).toBe(true)
      expect(f.recipient.invalidate).toHaveBeenCalledTimes(1)
      expect(await service.execute('credentialStatus', f.input)).toMatchObject({
        ok: true,
        credentialControl: { materialState: 'CLEANUP_REQUIRED' }
      })
      const saved = (await store.read())[0],
        prepared = saved.generationOperations![0].receipt!
      expect(
        prepared.state === 'PREPARED' && Date.parse(prepared.preparation.lease.expiresAt)
      ).toBeGreaterThan(Date.now())
      expect(saved.credentialOperations![1].delivery?.expiresAt).toBe(expiresAt)
      expect(identity.claimCredential).toHaveBeenCalledTimes(1)
      expect(f.recipient.consume).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
  it('keeps legacy claims readable but requires cleanup and refuses later delivery backfill', async () => {
    const f = await claimOwner()
    await service.claimCredential(f.input, f.recipient)
    const original = (await store.read())[0].credentialOperations![1].delivery!
    // Unit-only codec simulates a pre-upgrade journal; production update cannot remove this evidence.
    const path = join(root, 'enterprise', 'thread-owners.json'),
      envelope = JSON.parse(await readFile(path, 'utf8')),
      document = JSON.parse(Buffer.from(envelope.encrypted, 'base64').toString())
    delete document.owners[0].credentialOperations[1].delivery
    envelope.encrypted = Buffer.from(JSON.stringify(document)).toString('base64')
    await writeFile(path, JSON.stringify(envelope), { mode: 0o600 })
    const legacy = (await store.read())[0]
    expect(legacy.credentialOperations![1].materialState).toBe('CONSUMED')
    legacy.credentialOperations![1].delivery = original
    await expect(store.update(legacy)).rejects.toThrow('original consuming transition')
    expect(await service.execute('credentialStatus', f.input)).toMatchObject({
      ok: true,
      credentialControl: {
        materialState: 'CLEANUP_REQUIRED',
        executionAuthorized: false
      }
    })
    expect((await store.read())[0].credentialOperations![1].delivery).toBeUndefined()
    expect(f.recipient.invalidate).toHaveBeenCalledTimes(1)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).toHaveBeenCalledTimes(1)
  })
  it('recovers a lost original claim through GET metadata even without native history, never reclaims or consumes', async () => {
    const f = await claimOwner()
    vi.mocked(identity.claimCredential).mockImplementation(async (input, _expires, persist) => {
      await persist({
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      })
      throw new Error('One original CLAIM response lost')
    })
    expect(await service.claimCredential(f.input, f.recipient)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect((await store.read())[0].credentialOperations![1]).toMatchObject({
      materialState: 'CLEANUP_REQUIRED',
      receipt: null
    })
    vi.mocked(native.read).mockRejectedValue(new Error('No rollout found'))
    const readCount = vi.mocked(native.read).mock.calls.length
    expect(await service.execute('credentialStatus', f.input)).toMatchObject({
      ok: true,
      credentialControl: {
        materialState: 'CLEANUP_REQUIRED',
        executionAuthorized: false
      }
    })
    expect(await service.claimCredential(f.input, f.recipient)).toMatchObject({
      ok: true,
      credentialControl: { materialState: 'CLEANUP_REQUIRED' }
    })
    expect(vi.mocked(native.read).mock.calls.length).toBe(readCount)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).not.toHaveBeenCalled()
    expect(
      await service.claimCredential({ ...f.input, requestId: randomUUID() }, f.recipient)
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
  })
  it('requires native recipient readiness before persisting or sending CLAIM', async () => {
    const f = await claimOwner()
    vi.mocked(f.recipient.assertReady).mockRejectedValue(
      new Error('Trusted native channel unavailable')
    )
    expect(await service.claimCredential(f.input, f.recipient)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect(identity.claimCredential).not.toHaveBeenCalled()
    expect((await store.read())[0].credentialOperations).toHaveLength(1)
    expect(f.recipient.consume).not.toHaveBeenCalled()
  })
  it.each(['CONSUMING', 'CONSUMED'] as const)(
    'requires cleanup when the %s journal write fails and never replays material',
    async (state) => {
      const f = await claimOwner(),
        update = store.update.bind(store)
      vi.spyOn(store, 'update').mockImplementation(async (owner) => {
        if (owner.credentialOperations?.some((entry) => entry.materialState === state))
          throw new Error('Durable write unavailable')
        await update(owner)
      })
      expect((await service.claimCredential(f.input, f.recipient)).ok).toBe(false)
      expect((await store.read())[0].credentialOperations![1].materialState).toBe(
        'CLEANUP_REQUIRED'
      )
      expect(f.recipient.invalidate).toHaveBeenCalled()
      expect(f.recipient.consume).toHaveBeenCalledTimes(state === 'CONSUMING' ? 0 : 1)
      expect(await service.execute('credentialStatus', f.input)).toMatchObject({
        ok: true,
        credentialControl: { materialState: 'CLEANUP_REQUIRED' }
      })
      expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    }
  )
  it('expires local recipient authority at the original lease deadline and journals cleanup without granting execution', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const f = await claimOwner()
      expect(await service.claimCredential(f.input, f.recipient)).toMatchObject({
        ok: true,
        credentialControl: {
          materialState: 'CONSUMED',
          executionAuthorized: false
        }
      })
      expect(f.recipient.invalidate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(300_001)
      expect(f.recipient.invalidate).toHaveBeenCalledTimes(1)
      expect(await service.execute('credentialStatus', f.input)).toMatchObject({
        ok: true,
        credentialControl: { materialState: 'CLEANUP_REQUIRED' }
      })
      expect((await store.read())[0].credentialOperations![1].materialState).toBe(
        'CLEANUP_REQUIRED'
      )
      expect(identity.claimCredential).toHaveBeenCalledTimes(1)
      expect(f.recipient.consume).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
  it('preserves the original receipt and requires cleanup after a recipient failure', async () => {
    const f = await claimOwner()
    vi.mocked(f.recipient.consume).mockRejectedValue(new Error('Native recipient failed'))
    expect(await service.claimCredential(f.input, f.recipient)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect((await store.read())[0].credentialOperations![1]).toMatchObject({
      materialState: 'CLEANUP_REQUIRED',
      receipt: { state: 'ACCEPTED' }
    })
    expect(f.recipient.invalidate).toHaveBeenCalled()
    await service.execute('credentialStatus', f.input)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).toHaveBeenCalledTimes(1)
  })
  it('invalidates an in-flight recipient immediately on logout and retains metadata under a fresh owner session', async () => {
    const f = await claimOwner(),
      entered = deferred<AbortSignal>(),
      gate = deferred<void>()
    vi.mocked(f.recipient.consume).mockImplementation(
      async (_scope, _metadata, _material, signal) => {
        entered.resolve(signal)
        await gate.promise
      }
    )
    const request = service.claimCredential(f.input, f.recipient),
      signal = await entered.promise
    service.updateSession(null)
    await new Promise((resolve) => setImmediate(resolve))
    expect(signal.aborted).toBe(true)
    expect(f.recipient.invalidate).toHaveBeenCalled()
    gate.resolve(undefined)
    expect(await request).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(await service.execute('credentialStatus', f.input)).toMatchObject({
      ok: true,
      credentialControl: { materialState: 'CLEANUP_REQUIRED' }
    })
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).toHaveBeenCalledTimes(1)
  })
  it('treats crash-recovered CONSUMING as cleanup required and does not require the old native history', async () => {
    const f = await claimOwner(),
      issue = f.original.credentialOperations![0],
      intent: DesktopCredentialIntent = {
        ...issue.intent,
        operationId: f.input.requestId,
        action: 'CLAIM'
      }
    const pending: LocalThreadOwner = {
      ...f.original,
      credentialOperations: [
        ...f.original.credentialOperations!,
        {
          intent,
          sessionRef: session.sessionRef,
          receipt: null,
          materialState: 'UNCONFIRMED'
        }
      ]
    }
    await store.update(pending)
    pending.credentialOperations![1].receipt = f.accepted(intent)
    pending.credentialOperations![1].materialState = 'CONSUMING'
    pending.credentialOperations![1].delivery = {
      schemaVersion: 1,
      operationId: intent.operationId,
      fingerprint: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      executionAuthorized: false
    }
    await store.update(pending)
    await service.shutdown()
    service = new EnterpriseTaskService(store, native, identity, verifySession)
    service.updateSession(session)
    vi.mocked(native.read).mockClear().mockRejectedValue(new Error('Native process restarted'))
    expect(await service.execute('credentialStatus', f.input)).toMatchObject({
      ok: true,
      credentialControl: { materialState: 'CLEANUP_REQUIRED' }
    })
    expect((await store.read())[0].credentialOperations![1].materialState).toBe('CLEANUP_REQUIRED')
    expect(native.read).not.toHaveBeenCalled()
    expect(identity.claimCredential).not.toHaveBeenCalled()
    expect(f.recipient.consume).not.toHaveBeenCalled()
  })
  it('keeps a rejected original claim NOT_RECEIVED and never repeats it', async () => {
    const f = await claimOwner()
    vi.mocked(identity.claimCredential).mockImplementation(async (input, _expires, persist) => {
      const intent: DesktopCredentialIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      return { receipt: credentialReceipt(intent), delivery: 'UNCONFIRMED' }
    })
    const result = await service.claimCredential(f.input, f.recipient)
    expect(result).toMatchObject({
      ok: true,
      credentialControl: {
        state: 'REJECTED',
        materialState: 'NOT_RECEIVED',
        executionAuthorized: false
      }
    })
    vi.mocked(identity.readCredentialOperation).mockImplementation(async (intent) =>
      credentialReceipt(intent)
    )
    expect(await service.claimCredential(f.input, f.recipient)).toEqual(result)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(f.recipient.consume).not.toHaveBeenCalled()
  })
  it.each([
    'task-state',
    'task-version',
    'issue-revoked',
    'proof-instance',
    'expired-lease',
    'native-unavailable',
    'foreign-owner'
  ])('refuses claim before send when %s invalidates the original source', async (condition) => {
    const f = await claimOwner()
    if (condition === 'task-state')
      vi.mocked(identity.readCurrentTask).mockResolvedValue({
        ...f.original.receipt!,
        state: 'CLOSED',
        version: '2'
      })
    if (condition === 'task-version')
      vi.mocked(identity.readCurrentTask).mockResolvedValue({
        ...f.original.receipt!,
        version: '3'
      })
    if (condition === 'issue-revoked')
      vi.mocked(identity.readCredentialOperation).mockImplementation(async (intent) => {
        const receipt = f.accepted(intent)
        if (receipt.state !== 'ACCEPTED') throw new Error('Unit receipt')
        return {
          ...receipt,
          credential: { ...receipt.credential, state: 'REVOKED' }
        }
      })
    if (condition === 'proof-instance')
      vi.spyOn(identity, 'currentProof', 'get').mockReturnValue({
        ...identity.currentProof!,
        executionInstanceId: randomUUID()
      })
    if (condition === 'expired-lease') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_001)
    if (condition === 'native-unavailable')
      vi.mocked(native.read).mockRejectedValue(new Error('No rollout'))
    if (condition === 'foreign-owner')
      service.updateSession({
        ...session,
        user: { ...session.user, id: '8' }
      })
    expect((await service.claimCredential(f.input, f.recipient)).ok).toBe(false)
    expect(identity.claimCredential).not.toHaveBeenCalled()
    expect(f.recipient.consume).not.toHaveBeenCalled()
    expect((await store.read())[0].credentialOperations).toHaveLength(1)
  })
  it('queries known issue metadata independently of native history and hides unknown or foreign operations', async () => {
    const f = await claimOwner(),
      input = {
        ...f.input,
        requestId: f.original.credentialOperations![0].intent.operationId
      }
    vi.mocked(native.read).mockClear().mockRejectedValue(new Error('No native history'))
    expect(await service.execute('credentialStatus', input)).toMatchObject({
      ok: true,
      credentialControl: { state: 'ACCEPTED', executionAuthorized: false }
    })
    expect(native.read).not.toHaveBeenCalled()
    expect(await service.execute('credentialStatus', f.input)).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    })
    expect(await service.claimCredential(input, f.recipient)).toEqual({
      ok: false,
      code: 'INVALID_REQUEST'
    })
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    expect(await service.execute('credentialStatus', input)).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    })
    expect(identity.claimCredential).not.toHaveBeenCalled()
  })
  it('persists original credential intent and sanitized refusal without repeating issue or exposing preparation metadata', async () => {
    const original = await preparedOwner(),
      input = { requestId: randomUUID(), clientTaskId: original.clientTaskId }
    const result = await service.execute('issueCredential', input)
    expect(result).toMatchObject({
      ok: true,
      credentialControl: {
        operationId: input.requestId,
        state: 'REJECTED',
        reasonCode: 'RUNTIME_NOT_QUALIFIED',
        executionAuthorized: false
      }
    })
    expect(await service.execute('issueCredential', input)).toEqual(result)
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
    const saved = (await store.read())[0],
      operation = saved.credentialOperations![0]
    expect(operation.receipt?.bodyHash).toBe(desktopCredentialBodyHash(operation.intent))
    for (const field of [
      'preparationOperationId',
      'executionInstanceId',
      'sessionRef',
      'credentialId',
      'deliveryId',
      'bodyHash'
    ])
      expect(JSON.stringify(result)).not.toContain(field)
    await expect(store.update({ ...saved, credentialOperations: [] })).rejects.toThrow(
      'Original credential'
    )
    await expect(
      store.update({
        ...saved,
        credentialOperations: [
          {
            ...operation,
            intent: { ...operation.intent, expectedVersion: '3' }
          }
        ]
      })
    ).rejects.toThrow('Original credential')
    await expect(
      store.update({
        ...saved,
        credentialOperations: [
          {
            ...operation,
            receipt: { ...operation.receipt!, sessionRef: randomUUID() }
          }
        ]
      })
    ).rejects.toThrow('Original credential')
  })
  it('keeps an unknown issue intent across logout and recovers only its original metadata with a fresh owner session', async () => {
    const original = await preparedOwner(),
      gate = deferred<DesktopCredentialReceipt>()
    let intent!: DesktopCredentialIntent
    vi.mocked(identity.issueCredential).mockImplementation(async (input, persist) => {
      intent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      return gate.promise
    })
    const input = {
        requestId: randomUUID(),
        clientTaskId: original.clientTaskId
      },
      operation = service.execute('issueCredential', input)
    while (!(await store.read())[0].credentialOperations?.length)
      await new Promise((resolve) => setImmediate(resolve))
    const committed = credentialReceipt(intent)
    service.updateSession(null)
    gate.resolve(committed)
    expect(await operation).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    const fresh = { ...session, sessionRef: randomUUID() }
    service.updateSession(fresh)
    vi.mocked(identity.readCredentialOperation).mockResolvedValue(committed)
    vi.mocked(native.read).mockRejectedValue(new Error('Native history absent after restart'))
    expect(await service.execute('issueCredential', input)).toMatchObject({
      ok: true,
      credentialControl: { state: 'REJECTED', executionAuthorized: false }
    })
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
    expect(identity.readCredentialOperation).toHaveBeenCalledTimes(1)
    expect(
      await service.execute('issueCredential', {
        ...input,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
  })
  it('unknown issue and accepted issue each prevent a replacement while accepted metadata grants no execution', async () => {
    const original = await preparedOwner(),
      input = { requestId: randomUUID(), clientTaskId: original.clientTaskId }
    vi.mocked(identity.issueCredential).mockImplementationOnce(async (raw, persist) => {
      await persist({
        ...raw,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      })
      throw new Error('One original send unknown')
    })
    expect(await service.execute('issueCredential', input)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect(
      await service.execute('issueCredential', {
        ...input,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    const saved = (await store.read())[0],
      intent = saved.credentialOperations![0].intent,
      prepared = saved.generationOperations![0].receipt!
    if (prepared.state !== 'PREPARED') throw new Error('Unit preparation absent')
    const accepted: DesktopCredentialReceipt = {
      ...credentialReceipt(intent),
      state: 'ACCEPTED',
      errorCode: null,
      httpStatus: 200,
      credential: {
        id: prepared.preparation.credentialId,
        deliveryId: prepared.preparation.credentialDeliveryId,
        state: 'ACTIVE',
        version: '3',
        cleanupState: 'NOT_REQUESTED'
      }
    }
    vi.mocked(identity.readCredentialOperation).mockResolvedValue(accepted)
    expect(await service.execute('issueCredential', input)).toMatchObject({
      ok: true,
      credentialControl: { state: 'ACCEPTED', executionAuthorized: false }
    })
    expect(
      await service.execute('issueCredential', {
        ...input,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
  })
  it('requires original prepared owner, current instance, native history and task version before any issue intent', async () => {
    const original = await preparedOwner(),
      input = { requestId: randomUUID(), clientTaskId: original.clientTaskId }
    vi.mocked(native.read).mockRejectedValueOnce(new Error('Native thread absent'))
    expect(await service.execute('issueCredential', input)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    vi.mocked(identity.readCurrentTask).mockResolvedValueOnce({
      ...original.receipt!,
      version: '3'
    })
    expect(await service.execute('issueCredential', input)).toEqual({
      ok: false,
      code: 'CREDENTIAL_UNCONFIRMED'
    })
    expect(
      await service.execute('issueCredential', {
        ...input,
        requestId: original.generationOperations![0].intent.operationId
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    expect(await service.execute('issueCredential', input)).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    })
    expect(identity.issueCredential).not.toHaveBeenCalled()
    expect((await store.read())[0].credentialOperations).toBeUndefined()
  })
  it('keeps prepared ownership metadata private and replays its receipt without a new signature or native turn', async () => {
    // Unit contract only. Actual trusted qualification/native adoption remains a separate acceptance gate.
    currentGenerationSelection.mockResolvedValue({
      modelId: '1',
      revision: '1',
      priceRevision: '1',
      policyEpoch: '1',
      catalogVersion: '1',
      capabilityDigest: 'a'.repeat(64)
    })
    vi.mocked(identity.prepareGeneration).mockImplementation(async (input, beforeSend) => {
      const intent: DesktopGenerationIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: randomUUID()
      }
      await beforeSend(intent)
      return {
        ...generationReceipt(intent),
        state: 'PREPARED',
        errorCode: null,
        httpStatus: 200,
        version: '2',
        preparation: {
          generation: '1',
          bindingId: randomUUID(),
          credentialId: randomUUID(),
          credentialDeliveryId: randomUUID(),
          credentialState: 'ISSUING',
          lease: {
            id: randomUUID(),
            sequence: '1',
            issuedAt: '2026-10-14T06:00:00Z',
            expiresAt: '2026-10-14T06:05:00Z'
          }
        }
      }
    })
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit owner unavailable')
    const input = {
      clientTaskId: created.tasks[0].clientTaskId,
      requestId: randomUUID()
    }
    const result = await service.execute('prepare', input)
    expect(result).toEqual({
      ok: true,
      tasks: created.tasks,
      generationControl: {
        operationId: input.requestId,
        state: 'PREPARED',
        executionAuthorized: false
      }
    })
    const saved = (await store.read())[0]
    expect(saved.generationOperations![0].receipt?.state).toBe('PREPARED')
    expect(JSON.stringify(result)).not.toContain('credential')
    expect(await service.execute('prepare', input)).toEqual(result)
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(native.start).toHaveBeenCalledTimes(1)
  })
  it('persists generation intent and immutable refusal, then recovers it without another native or signed request', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit owner unavailable')
    const input = {
      clientTaskId: created.tasks[0].clientTaskId,
      requestId: randomUUID()
    }
    const result = await service.execute('prepare', input)
    expect(result).toMatchObject({
      ok: true,
      generationControl: {
        operationId: input.requestId,
        state: 'REJECTED',
        reasonCode: 'RUNTIME_NOT_QUALIFIED',
        executionAuthorized: false
      }
    })
    expect(await service.execute('prepare', input)).toEqual(result)
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(native.start).toHaveBeenCalledTimes(1)
    const saved = (await store.read())[0],
      operation = saved.generationOperations![0]
    expect(operation.receipt?.bodyHash).toBe(desktopGenerationBodyHash(operation.intent))
    if (!operation.receipt || operation.receipt.state !== 'REJECTED')
      throw new Error('Expected original refusal')
    const originalReceipt = operation.receipt
    await expect(store.update({ ...saved, generationOperations: [] })).rejects.toThrow(
      'Original generation'
    )
    await expect(
      store.update({
        ...saved,
        generationOperations: [
          {
            ...operation,
            intent: { ...operation.intent, expectedVersion: '2' }
          }
        ]
      })
    ).rejects.toThrow('Original generation')
    await expect(
      store.update({
        ...saved,
        generationOperations: [
          {
            ...operation,
            receipt: {
              ...originalReceipt,
              errorCode: 'MODEL_RESELECT_REQUIRED'
            }
          }
        ]
      })
    ).rejects.toThrow('Original generation')
  })
  it('unavailable native history and failed current catalog prevent all generation control requests', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit owner unavailable')
    vi.mocked(native.read).mockRejectedValueOnce(new Error('Native history absent'))
    expect(
      await service.execute('prepare', {
        clientTaskId: created.tasks[0].clientTaskId,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    currentGenerationSelection.mockRejectedValueOnce(new Error('Catalog unavailable'))
    expect(
      await service.execute('prepare', {
        clientTaskId: created.tasks[0].clientTaskId,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'CATALOG_UNAVAILABLE' })
    expect(identity.readCurrentTask).not.toHaveBeenCalled()
    expect(identity.prepareGeneration).not.toHaveBeenCalled()
    expect(native.start).toHaveBeenCalledTimes(1)
  })
  it('late generation refusal remains with its original owner and is recovered by read only after a new session', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit owner unavailable')
    const input = {
        clientTaskId: created.tasks[0].clientTaskId,
        requestId: randomUUID()
      },
      held = deferred<DesktopGenerationReceipt>()
    let committed!: DesktopGenerationReceipt
    vi.mocked(identity.prepareGeneration).mockImplementationOnce(async (value, persist) => {
      const intent: DesktopGenerationIntent = {
        schemaVersion: 1,
        ...value,
        executionInstanceId: randomUUID()
      }
      await persist(intent)
      committed = generationReceipt(intent)
      return held.promise
    })
    const pending = service.execute('prepare', input)
    await vi.waitFor(() => expect(committed).toBeDefined())
    service.updateSession(null)
    held.resolve(committed)
    expect(await pending).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    expect((await store.read())[0].generationOperations![0].receipt).toBe(null)
    service.updateSession({
      ...session,
      sessionRef: randomUUID(),
      token: 'new-unit-source'
    })
    vi.mocked(identity.readGenerationOperation).mockResolvedValueOnce(committed)
    expect(await service.execute('prepare', input)).toMatchObject({
      ok: true,
      generationControl: {
        operationId: input.requestId,
        executionAuthorized: false
      }
    })
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(identity.readGenerationOperation).toHaveBeenCalledTimes(1)
  })
  it('an unknown original control operation blocks fresh preparation instead of being replaced', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit owner unavailable')
    vi.mocked(identity.prepareGeneration).mockImplementationOnce(async (input, persist) => {
      await persist({
        schemaVersion: 1,
        ...input,
        executionInstanceId: randomUUID()
      })
      throw new Error('Unconfirmed original operation')
    })
    expect(
      await service.execute('prepare', {
        clientTaskId: created.tasks[0].clientTaskId,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'PREPARATION_UNCONFIRMED' })
    expect(
      await service.execute('prepare', {
        clientTaskId: created.tasks[0].clientTaskId,
        requestId: randomUUID()
      })
    ).toEqual({ ok: false, code: 'PREPARATION_UNCONFIRMED' })
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
  })
  it('preserves original task metadata while explicitly reporting unavailable native history without recreating it', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit task not created')
    vi.mocked(native.read).mockRejectedValue(new Error('thread not loaded'))
    expect(
      await service.execute('read', {
        clientTaskId: created.tasks[0].clientTaskId
      })
    ).toEqual({
      ok: true,
      tasks: [{ ...created.tasks[0], nativeHistory: 'UNAVAILABLE' }]
    })
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
  })
  it('persists intent before native start, owner before registration and receipt before delivery', async () => {
    vi.mocked(native.start).mockImplementation(async () => {
      expect(await store.read()).toMatchObject([{ nativeThreadId: null, receipt: null }])
      return randomUUID()
    })
    vi.mocked(identity.createTask).mockImplementation(async (input) => {
      expect(await store.read()).toMatchObject([
        { nativeThreadId: input.nativeThreadId, receipt: null }
      ])
      return receipt(input)
    })
    const result = await service.execute('create', { requestId: randomUUID() })
    expect(result.ok).toBe(true)
    const freshStore = new EnterpriseThreadOwnerStore(root, secrets)
    expect((await freshStore.read())[0].receipt?.taskId).toBe(
      result.ok ? result.tasks[0].taskId : null
    )
  })
  it('never repeats thread/start or signed create for the original operation', async () => {
    const input = { requestId: randomUUID() },
      first = await service.execute('create', input)
    expect(await service.execute('create', input)).toEqual(first)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
  })
  it('keeps the old owner when logout happens while native start is pending', async () => {
    const held = deferred<string>(),
      arrived = deferred<void>()
    vi.mocked(native.start).mockImplementation(() => {
      arrived.resolve()
      return held.promise
    })
    const pending = service.execute('create', { requestId: randomUUID() })
    await arrived.promise
    service.updateSession(null)
    held.resolve(randomUUID())
    expect(await pending).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    expect(await store.read()).toMatchObject([
      { subjectId: '7', nativeThreadId: expect.any(String), receipt: null }
    ])
    expect(identity.createTask).not.toHaveBeenCalled()
    expect(await service.execute('list', {})).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
  })
  it('does not publish a committed late receipt and recovers only by original operation', async () => {
    const held = deferred<DesktopTaskReceipt>(),
      arrived = deferred<DesktopTaskInput>()
    vi.mocked(identity.createTask).mockImplementation((input) => {
      arrived.resolve(input)
      return held.promise
    })
    const pending = service.execute('create', { requestId: randomUUID() })
    const input = await arrived.promise,
      originalReceipt = receipt(input)
    service.updateSession(null)
    held.resolve(originalReceipt)
    expect(await pending).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    service.updateSession({ ...session, sessionRef: randomUUID() })
    vi.mocked(identity.readTaskOperation).mockResolvedValue(originalReceipt)
    const result = await service.execute('read', {
      clientTaskId: input.clientTaskId
    })
    expect(result).toMatchObject({
      ok: true,
      tasks: [{ taskId: originalReceipt.taskId }]
    })
    expect(identity.readTaskOperation).toHaveBeenCalledWith(input)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
  })
  it('rejects a foreign subject before native read or original operation reuse', async () => {
    const input = { requestId: randomUUID() },
      first = await service.execute('create', input)
    if (!first.ok) throw new Error('Unit task not created')
    service.updateSession({
      ...session,
      sessionRef: randomUUID(),
      user: { ...session.user, id: '8' }
    })
    expect(await service.execute('list', {})).toEqual({ ok: true, tasks: [] })
    expect(
      await service.execute('read', {
        clientTaskId: first.tasks[0].clientTaskId
      })
    ).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    })
    expect(await service.execute('create', input)).toEqual({
      ok: false,
      code: 'NOT_FOUND'
    })
    expect(native.read).not.toHaveBeenCalled()
    expect(native.start).toHaveBeenCalledTimes(1)
  })
  it('rechecks the owner after native read before delivering a result', async () => {
    const created = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!created.ok) throw new Error('Unit task not created')
    const held = deferred<void>(),
      arrived = deferred<void>()
    vi.mocked(native.read).mockImplementation(() => {
      arrived.resolve()
      return held.promise
    })
    const read = service.execute('read', {
      clientTaskId: created.tasks[0].clientTaskId
    })
    await arrived.promise
    service.updateSession(null)
    held.resolve()
    expect(await read).toEqual({ ok: false, code: 'AUTH_CHANGED' })
  })
  it('requires current backend session authority before creating or reading local metadata', async () => {
    verifySession.mockResolvedValue(false)
    expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
    expect(await store.read()).toEqual([])
    expect(native.start).not.toHaveBeenCalled()
  })
  it('keeps unknown native creation and never retries its original intent', async () => {
    vi.mocked(native.start).mockRejectedValue(new Error('Unknown start acknowledgement'))
    const input = { requestId: randomUUID() }
    expect(await service.execute('create', input)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    expect(await service.execute('create', input)).toMatchObject({
      ok: true,
      tasks: [{ registration: 'UNCONFIRMED', nativeThreadId: null }]
    })
    expect(native.start).toHaveBeenCalledTimes(1)
  })
  it('does not register or reveal a native thread when owner persistence fails', async () => {
    vi.spyOn(store, 'update').mockRejectedValue(new Error('Real storage write failure boundary'))
    expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
      ok: false,
      code: 'OWNER_UNAVAILABLE'
    })
    expect(identity.createTask).not.toHaveBeenCalled()
  })
  it('rejects limited, disabled and expired sessions', async () => {
    for (const value of [
      { ...session, purpose: 'PASSWORD_CHANGE' as const },
      { ...session, user: { ...session.user, state: 'DISABLED' as const } },
      { ...session, expiresAt: new Date(Date.now() - 1).toISOString() }
    ]) {
      service.updateSession(value)
      expect(await service.execute('list', {})).toEqual({
        ok: false,
        code: 'AUTH_UNAVAILABLE'
      })
    }
    expect(verifySession).not.toHaveBeenCalled()
  })
})
describe('private owner index', () => {
  it('rejects missing ownership when a native home already exists and leaves native files untouched', async () => {
    await store.read()
    await mkdir(join(root, 'enterprise', 'native'))
    const history = join(root, 'enterprise', 'native', 'history.txt')
    await writeFile(history, 'unowned native history')
    expect(await service.execute('list', {})).toEqual({
      ok: false,
      code: 'OWNER_UNAVAILABLE'
    })
    expect(await readFile(history, 'utf8')).toBe('unowned native history')
  })
  it('rejects malformed data and preserves the original file', async () => {
    await store.read()
    const path = join(root, 'enterprise', 'thread-owners.json'),
      corrupt = 'corrupt-owner-index'
    await writeFile(path, corrupt, { mode: 0o600 })
    expect(await service.execute('create', { requestId: randomUUID() })).toEqual({
      ok: false,
      code: 'OWNER_UNAVAILABLE'
    })
    expect(await readFile(path, 'utf8')).toBe(corrupt)
    expect(native.start).not.toHaveBeenCalled()
  })
  it('rejects a symlink and never adopts its contents', async () => {
    await store.read()
    const other = join(root, 'unowned.json')
    await writeFile(other, 'unowned')
    await symlink(other, join(root, 'enterprise', 'thread-owners.json'))
    await expect(store.read()).rejects.toThrow()
    expect(await readFile(other, 'utf8')).toBe('unowned')
  })
  it('cannot move a permanent native thread to another subject or native id', async () => {
    const original = { ...owner(), nativeThreadId: randomUUID() }
    await store.add(original)
    await expect(store.update({ ...original, subjectId: '8' })).rejects.toThrow(
      'cannot be reassigned'
    )
    await expect(store.update({ ...original, nativeThreadId: randomUUID() })).rejects.toThrow(
      'cannot be reassigned'
    )
    expect(await store.read()).toEqual([original])
  })
  it('rejects duplicate native associations and foreign receipts without losing the original', async () => {
    const original = { ...owner(), nativeThreadId: randomUUID() }
    await store.add(original)
    await expect(
      store.add({ ...owner(), nativeThreadId: original.nativeThreadId })
    ).rejects.toThrow()
    await expect(
      store.update({
        ...original,
        receipt: receipt({
          operationId: randomUUID(),
          clientTaskId: original.clientTaskId,
          nativeThreadId: original.nativeThreadId
        })
      })
    ).rejects.toThrow()
    expect(await store.read()).toEqual([original])
  })
})

describe('private Main actual turn and first request orchestration', () => {
  async function ready(): Promise<{
    f: Awaited<ReturnType<typeof claimOwner>>
    original: LocalThreadOwner
    input: { requestId: string; clientTaskId: string; text: string }
  }> {
    const f = await claimOwner({}, true)
    vi.spyOn(native, 'recipient').mockResolvedValue(f.recipient)
    expect((await service.claimCredential(f.input)).ok).toBe(true)
    const original = (await store.read())[0]
    currentGenerationSelection.mockResolvedValue(original.generationOperations![0].intent.selection)
    vi.spyOn(identity, 'findNativeRequestHold').mockResolvedValue(undefined)
    vi.spyOn(identity, 'confirmNativeRequestHold').mockRejectedValue(new Error('No hold'))
    vi.spyOn(native, 'abortCreation').mockResolvedValue(undefined)
    return {
      f,
      original,
      input: {
        requestId: randomUUID(),
        clientTaskId: original.clientTaskId,
        text: 'private test text'
      }
    }
  }
  async function makeHold(nativeTurnId: string, taskVersion = '2'): Promise<NativeRequestHold> {
    const original = (await store.read())[0],
      turn = original.nativeTurns![0]
    const prepared = original.generationOperations![0].receipt!
    if (prepared.state !== 'PREPARED') throw new Error('Preparation required')
    const owner = {
      enterpriseId: original.enterpriseId,
      credentialId: prepared.preparation.credentialId,
      logicalRequestId: randomUUID(),
      taskId: original.receipt!.taskId,
      generation: '1',
      taskVersion,
      authVersion: '1',
      policyEpoch: '1',
      bindingId: prepared.preparation.bindingId,
      leaseId: prepared.preparation.lease.id,
      leaseSequence: '1',
      sessionRef: session.sessionRef,
      executionInstanceId: identity.currentProof!.executionInstanceId,
      processGeneration: null,
      nativeThreadId: original.nativeThreadId!,
      nativeKeyFingerprint: original.credentialOperations![1].delivery!.fingerprint,
      proofKeyFingerprint: identity.currentProof!.keyFingerprint,
      publicKey: Buffer.alloc(44, 1).toString('base64'),
      expiresAt: turn.intent.expiresAt
    }
    return {
      schemaVersion: 1,
      profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
      id: randomUUID(),
      serviceId: original.bootstrap!.receipt!.serviceId,
      gatewayId: original.bootstrap!.receipt!.gatewayId,
      owner,
      ownerHash: nativeRequestHoldOwnerHash(owner),
      nativeTurnId,
      requestDigest: 'b'.repeat(64),
      nonce: 'c'.repeat(64),
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 9000).toISOString(),
      state: 'HELD',
      version: '1',
      confirmationHash: null,
      sendClaimedAt: null
    }
  }
  async function until(check: () => Promise<boolean>): Promise<void> {
    for (let i = 0; i < 100; i++) {
      if (await check()) return
      await new Promise<void>((resolve) => setTimeout(resolve, 10))
    }
    throw new Error('Expected behavior not observed')
  }
  it.each(['before-turn-id', 'without-http', 'pending-hold-read'] as const)(
    'independently aborts at the server task deadline %s and never invents a stopped result',
    async (mode) => {
      const f = await ready(),
        id = randomUUID()
      const readDeadline = vi.mocked(identity.readTaskExecutionDeadline).getMockImplementation()!
      vi.mocked(identity.readTaskExecutionDeadline).mockImplementation(async (...args) => {
        const result = await readDeadline(...args)
        const expiresAt = new Date(Date.now() + 300).toISOString()
        return {
          original: { ...result.original, expiresAt },
          localExpiresAt: expiresAt
        }
      })
      let releaseRead: (() => void) | undefined
      if (mode === 'pending-hold-read')
        vi.mocked(identity.findNativeRequestHold).mockImplementation(
          async () =>
            new Promise<undefined>((resolve) => {
              releaseRead = () => resolve(undefined)
            })
        )
      let aborted = false
      vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
        if (mode !== 'before-turn-id') await input.onKnownTurn(id)
        await new Promise<void>((resolve) => {
          input.signal.addEventListener(
            'abort',
            () => {
              aborted = true
              releaseRead?.()
              resolve()
            },
            { once: true }
          )
        })
        expect(() => input.requireCurrent()).toThrow()
        throw new Error(
          'Original native transport stopped without an authoritative terminal result'
        )
      })
      await expect(service.startNativeTurn(f.input)).rejects.toThrow()
      expect(aborted).toBe(true)
      const turn = (await store.read())[0].nativeTurns![0]
      expect(turn).toMatchObject({
        state: 'UNKNOWN',
        nativeTurnId: mode === 'before-turn-id' ? null : id,
        confirmations: []
      })
      expect(Date.parse(turn.intent.expiresAt)).toBeLessThan(
        Date.parse(f.original.bootstrap!.receipt!.expiresAt)
      )
      expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
      expect(native.abortCreation).toHaveBeenCalled()
      expect(native.turn).toHaveBeenCalledTimes(1)
      await expect(service.startNativeTurn(f.input)).rejects.toThrow()
      expect(native.turn).toHaveBeenCalledTimes(1)
    }
  )
  it('refuses to start native without the original current task deadline', async () => {
    const f = await ready()
    vi.mocked(identity.readTaskExecutionDeadline).mockRejectedValue(new Error('Task clock unknown'))
    const turn = vi.spyOn(native, 'turn')
    await expect(service.startNativeTurn(f.input)).rejects.toThrow('Task clock unknown')
    expect(turn).not.toHaveBeenCalled()
    expect((await store.read())[0].nativeTurns ?? []).toEqual([])
  })
  it('clears its independent deadline after authoritative native completion', async () => {
    const f = await ready(),
      id = randomUUID()
    const readDeadline = vi.mocked(identity.readTaskExecutionDeadline).getMockImplementation()!
    vi.mocked(identity.readTaskExecutionDeadline).mockImplementation(async (...args) => {
      const result = await readDeadline(...args)
      return {
        ...result,
        localExpiresAt: new Date(Date.now() + 250).toISOString()
      }
    })
    let originalSignal: AbortSignal | undefined
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      originalSignal = input.signal
      await input.onKnownTurn(id)
      input.onTerminal()
      return { id, status: 'completed' }
    })
    expect((await service.startNativeTurn(f.input)).state).toBe('COMPLETED')
    await new Promise<void>((resolve) => setTimeout(resolve, 300))
    expect(originalSignal!.aborted).toBe(false)
  })
  it('delivers current original-turn UI chunks after durable identity without persisting message bodies', async () => {
    const f = await ready(),
      id = randomUUID(),
      chunks = vi.fn()
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      expect((await store.read())[0].nativeTurns![0].nativeTurnId).toBe(id)
      input.onEvent!({
        type: 'stream-start',
        warnings: [],
        metadata: { threadId: f.original.nativeThreadId!, turnId: id }
      })
      input.onEvent!({
        type: 'text-delta',
        id: 'answer',
        delta: 'private response body',
        metadata: { turnId: id, providerConfig: 'private configuration' }
      })
      input.onTerminal()
      input.onEvent!({
        type: 'finish',
        finishReason: { unified: 'stop' },
        usage: { inputTokens: {}, outputTokens: {} }
      })
      return { id, status: 'completed' }
    })
    expect(await service.startNativeTurn(f.input, chunks)).toMatchObject({
      nativeTurnId: id,
      state: 'COMPLETED'
    })
    expect(chunks.mock.calls.map(([chunk]) => chunk.type)).toEqual([
      'start',
      'text-delta',
      'finish'
    ])
    expect(JSON.stringify(chunks.mock.calls)).not.toContain('private configuration')
    const journal = JSON.stringify(await store.read())
    expect(journal).not.toContain('private response body')
    expect(journal).not.toContain(f.input.text)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('stops message delivery immediately when the original business owner logs out', async () => {
    const f = await ready(),
      id = randomUUID(),
      chunks = vi.fn()
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      input.onEvent!({
        type: 'text-delta',
        id: 'answer',
        delta: 'before logout'
      })
      service.updateSession(null)
      input.onEvent!({
        type: 'text-delta',
        id: 'answer',
        delta: 'after logout'
      })
      return { id, status: 'completed' }
    })
    await expect(service.startNativeTurn(f.input, chunks)).rejects.toThrow()
    expect(chunks).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(chunks.mock.calls)).not.toContain('after logout')
    expect((await store.read())[0].nativeTurns![0]).toMatchObject({
      nativeTurnId: id,
      state: 'UNKNOWN'
    })
    expect(native.abortCreation).toHaveBeenCalled()
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('withdraws original claim authority when the Main message receiver fails', async () => {
    const f = await ready(),
      id = randomUUID()
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      try {
        input.onEvent!({ type: 'text-delta', id: 'answer', delta: 'answer' })
      } catch (error) {
        expect(input.signal.aborted).toBe(true)
        throw error
      }
      return { id, status: 'completed' }
    })
    await expect(
      service.startNativeTurn(f.input, () => {
        throw new Error('Receiver failed')
      })
    ).rejects.toThrow()
    const original = (await store.read())[0]
    expect(original.nativeTurns![0]).toMatchObject({
      nativeTurnId: id,
      state: 'UNKNOWN'
    })
    expect(
      original.credentialOperations!.find(
        (entry) => entry.intent.operationId === f.f.input.requestId
      )!.materialState
    ).toBe('CLEANUP_REQUIRED')
    expect(native.abortCreation).toHaveBeenCalled()
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('persists original turn before RPC and two original holds before their signatures using current activation version', async () => {
    const f = await ready(),
      id = randomUUID(),
      confirmed: NativeRequestHold[] = []
    let pending: NativeRequestHold | undefined
    vi.mocked(identity.findNativeRequestHold).mockImplementation(async () => {
      const value = pending
      pending = undefined
      return value
    })
    vi.mocked(identity.confirmNativeRequestHold).mockImplementation(async (input, hooks) => {
      const original = confirmed.find((hold) => hold.id === input.holdId)!
      await hooks.beforeSign(original)
      expect((await store.read())[0].nativeTurns![0].confirmations.at(-1)).toEqual({
        original,
        confirmationHash: null,
        outcome: null
      })
      await hooks.beforePost('f'.repeat(64))
      expect((await store.read())[0].nativeTurns![0].confirmations.at(-1)!.confirmationHash).toBe(
        'f'.repeat(64)
      )
      hooks.requireCurrent()
      return {
        ...original,
        state: 'CONFIRMED',
        version: '2',
        confirmationHash: 'f'.repeat(64)
      }
    })
    vi.spyOn(native, 'turn').mockImplementation(async (thread, source, input) => {
      const turn = (await store.read())[0].nativeTurns![0]
      expect(turn).toMatchObject({
        state: 'STARTING',
        nativeTurnId: null,
        intent: {
          operationId: f.input.requestId,
          claimOperationId: f.f.input.requestId
        }
      })
      expect(thread).toBe(f.original.nativeThreadId)
      expect(source).toEqual(f.original.bootstrap)
      expect(input.model).toBe('dw-model-1-r1-p1')
      await input.onKnownTurn(id)
      const first = await makeHold(id)
      confirmed.push(first)
      pending = first
      await until(
        async () =>
          (await store.read())[0].nativeTurns![0].confirmations[0]?.outcome !== null &&
          (await store.read())[0].nativeTurns![0].confirmations[0]?.outcome !== undefined
      )
      vi.mocked(identity.readCurrentTask).mockImplementation(async (original) => ({
        ...original,
        version: '3',
        state: 'RUNNING'
      }))
      const second = await makeHold(id, '3')
      confirmed.push(second)
      pending = second
      await until(async () => !!(await store.read())[0].nativeTurns![0].confirmations[1]?.outcome)
      input.onTerminal()
      return { id, status: 'completed' }
    })
    expect(await service.startNativeTurn(f.input)).toMatchObject({
      state: 'COMPLETED',
      nativeTurnId: id
    })
    expect(identity.confirmNativeRequestHold).toHaveBeenCalledTimes(2)
    expect(native.turn).toHaveBeenCalledTimes(1)
    await expect(service.startNativeTurn(f.input)).rejects.toThrow('already exists')
    await expect(service.startNativeTurn({ ...f.input, requestId: randomUUID() })).rejects.toThrow(
      'already attempted'
    )
    expect(native.turn).toHaveBeenCalledTimes(1)
    const journal = JSON.stringify(await store.read())
    expect(journal).not.toContain(f.input.text)
    expect(journal).not.toContain('sk-component-fixture-only')
    expect(journal).not.toContain('signature')
  })
  it.each(['catalog', 'task', 'claim', 'recipient', 'proof'] as const)(
    'refuses changed %s before turn effects',
    async (mode) => {
      const f = await ready()
      if (mode === 'catalog') currentGenerationSelection.mockResolvedValue(null)
      if (mode === 'task')
        vi.mocked(identity.readCurrentTask).mockImplementation(async (original) => ({
          ...original,
          state: 'CLOSED',
          version: '3'
        }))
      if (mode === 'claim')
        vi.mocked(identity.readCredentialOperation).mockImplementation(async (intent) => ({
          ...f.f.accepted(intent),
          credential: {
            ...(f.f.accepted(intent) as Extract<DesktopCredentialReceipt, { state: 'ACCEPTED' }>)
              .credential,
            cleanupState: 'PENDING'
          }
        }))
      if (mode === 'recipient') vi.mocked(native.recipient).mockResolvedValue({ ...f.f.recipient })
      if (mode === 'proof') vi.spyOn(identity, 'currentProof', 'get').mockReturnValue(undefined)
      const turn = vi.spyOn(native, 'turn')
      await expect(service.startNativeTurn(f.input)).rejects.toThrow()
      expect(turn).not.toHaveBeenCalled()
      expect((await store.read())[0].nativeTurns).toBeUndefined()
    }
  )
  it('withdraws the actual turn immediately on logout while retaining its known ID', async () => {
    const f = await ready(),
      entered = deferred<NativeCreationTurn>(),
      id = randomUUID()
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      entered.resolve(input)
      await new Promise<void>((resolve) => {
        if (input.signal.aborted) resolve()
        else
          input.signal.addEventListener('abort', () => resolve(), {
            once: true
          })
      })
      throw new Error('Cancelled')
    })
    const pending = service.startNativeTurn(f.input),
      rejected = expect(pending).rejects.toThrow()
    const input = await entered.promise
    service.updateSession(null)
    expect(input.signal.aborted).toBe(true)
    await rejected
    expect((await store.read())[0].nativeTurns![0]).toMatchObject({
      state: 'UNKNOWN',
      nativeTurnId: id
    })
    expect(native.abortCreation).toHaveBeenCalledTimes(1)
    expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
  })
  it('leaves an ambiguous original turn UNKNOWN and refuses any replacement', async () => {
    const f = await ready()
    vi.spyOn(native, 'turn').mockRejectedValue(new Error('Lost start acknowledgement'))
    await expect(service.startNativeTurn(f.input)).rejects.toThrow()
    expect((await store.read())[0].nativeTurns![0]).toMatchObject({
      state: 'UNKNOWN',
      nativeTurnId: null
    })
    await expect(service.startNativeTurn({ ...f.input, requestId: randomUUID() })).rejects.toThrow(
      'already attempted'
    )
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('does not start a turn when original intent persistence fails', async () => {
    const f = await ready(),
      turn = vi.spyOn(native, 'turn')
    vi.spyOn(store, 'updateNativeTurn').mockRejectedValue(new Error('Disk'))
    await expect(service.startNativeTurn(f.input)).rejects.toThrow('Disk')
    expect(turn).not.toHaveBeenCalled()
  })
  it.each(['auth', 'fingerprint', 'turn', 'version', 'process', 'expiry'] as const)(
    'denies a hold with changed %s before signing',
    async (mode) => {
      const f = await ready(),
        id = randomUUID()
      vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
        await input.onKnownTurn(id)
        const hold = await makeHold(id)
        if (mode === 'auth') hold.owner.authVersion = '2'
        if (mode === 'fingerprint') hold.owner.nativeKeyFingerprint = 'f'.repeat(64)
        if (mode === 'turn') hold.nativeTurnId = 'foreign-turn'
        if (mode === 'version') hold.owner.taskVersion = '3'
        if (mode === 'process') hold.owner.processGeneration = '1' as never
        if (mode === 'expiry')
          hold.owner.expiresAt = new Date(Date.parse(hold.owner.expiresAt) + 1000).toISOString()
        hold.ownerHash = nativeRequestHoldOwnerHash(hold.owner)
        vi.mocked(identity.findNativeRequestHold).mockResolvedValue(hold)
        await new Promise<void>((resolve) => {
          if (input.signal.aborted) resolve()
          else
            input.signal.addEventListener('abort', () => resolve(), {
              once: true
            })
        })
        throw new Error('Closed')
      })
      await expect(service.startNativeTurn(f.input)).rejects.toThrow()
      expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
      expect((await store.read())[0].nativeTurns![0].state).toBe('UNKNOWN')
    }
  )
  it('recovers a lost confirmation by original GET without signing again or resurrecting its turn', async () => {
    const f = await ready(),
      id = randomUUID()
    let original: NativeRequestHold | undefined
    vi.mocked(identity.confirmNativeRequestHold).mockImplementation(async (_input, hooks) => {
      await hooks.beforeSign(original!)
      await hooks.beforePost('f'.repeat(64))
      throw new Error('Both acknowledgement and original GET lost')
    })
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      original = await makeHold(id)
      vi.mocked(identity.findNativeRequestHold).mockResolvedValue(original)
      await new Promise<void>((resolve) => {
        if (input.signal.aborted) resolve()
        else
          input.signal.addEventListener('abort', () => resolve(), {
            once: true
          })
      })
      throw new Error('Stopped')
    })
    await expect(service.startNativeTurn(f.input)).rejects.toThrow()
    expect((await store.read())[0].credentialOperations![1].materialState).toBe('CLEANUP_REQUIRED')
    vi.spyOn(identity, 'readNativeRequestHold').mockResolvedValue({
      ...original!,
      state: 'CONFIRMED',
      version: '2',
      confirmationHash: 'f'.repeat(64)
    })
    expect(
      await service.readNativeTurn({
        requestId: f.input.requestId,
        clientTaskId: f.input.clientTaskId
      })
    ).toMatchObject({
      state: 'UNKNOWN',
      nativeTurnId: id,
      confirmations: [{ confirmationHash: 'f'.repeat(64), outcome: { state: 'CONFIRMED' } }]
    })
    expect(identity.readNativeRequestHold).toHaveBeenCalledWith(original!.id)
    expect(identity.confirmNativeRequestHold).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('keeps atomic turn observations and credential cleanup together and rejects a stale owner snapshot', async () => {
    const f = await ready(),
      id = randomUUID()
    vi.spyOn(native, 'turn').mockImplementation(async (_thread, _source, input) => {
      await input.onKnownTurn(id)
      input.onTerminal()
      return { id, status: 'completed' }
    })
    await service.startNativeTurn(f.input)
    await expect(store.update(f.original)).rejects.toThrow('atomic update')
    const snapshot = (await store.read())[0]
    snapshot.credentialOperations![1].materialState = 'CLEANUP_REQUIRED'
    await Promise.all([
      store.update(snapshot),
      store.updateNativeTurn(snapshot.operationId, f.input.requestId, (turn) => turn!)
    ])
    const merged = (await store.read())[0]
    expect(merged.nativeTurns![0]).toMatchObject({
      state: 'COMPLETED',
      nativeTurnId: id
    })
    expect(merged.credentialOperations![1].materialState).toBe('CLEANUP_REQUIRED')
  })
})

describe('private Main original employee chat workflow', () => {
  async function workflowFixture(): Promise<{
    recipient: EnterpriseCredentialRecipient
    chunks: ReturnType<typeof vi.fn<(chunk: UIMessageChunk) => void>>
  }> {
    const recipient: EnterpriseCredentialRecipient = {
      assertReady: vi.fn().mockResolvedValue(undefined),
      consume: vi.fn().mockResolvedValue(undefined),
      invalidate: vi.fn().mockResolvedValue(undefined)
    }
    currentGenerationSelection.mockResolvedValue({
      modelId: '1',
      revision: '1',
      priceRevision: '1',
      policyEpoch: '1',
      catalogVersion: '1',
      capabilityDigest: 'a'.repeat(64)
    })
    vi.mocked(identity.prepareGeneration).mockImplementation(async (input, persist) => {
      const intent: DesktopGenerationIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      const issuedAt = new Date().toISOString()
      return {
        ...generationReceipt(intent),
        state: 'PREPARED',
        errorCode: null,
        httpStatus: 200,
        version: '2',
        preparation: {
          generation: '1',
          bindingId: randomUUID(),
          credentialId: randomUUID(),
          credentialDeliveryId: randomUUID(),
          credentialState: 'ISSUING',
          lease: {
            id: randomUUID(),
            sequence: '1',
            issuedAt,
            expiresAt: new Date(Date.parse(issuedAt) + 300_000).toISOString()
          }
        }
      }
    })
    const accepted = async (intent: DesktopCredentialIntent): Promise<DesktopCredentialReceipt> => {
      const prepared = (await store.read())[0].generationOperations!.find(
        (entry) => entry.intent.operationId === intent.preparationOperationId
      )!.receipt!
      if (prepared.state !== 'PREPARED') throw new Error('Unit preparation required')
      return {
        ...credentialReceipt(intent),
        version: prepared.version,
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          id: prepared.preparation.credentialId,
          deliveryId: prepared.preparation.credentialDeliveryId,
          state: 'ACTIVE',
          version: '1',
          cleanupState: 'NOT_REQUESTED'
        }
      }
    }
    vi.spyOn(identity, 'issueCredential').mockImplementation(async (input, persist) => {
      const intent: DesktopCredentialIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      return accepted(intent)
    })
    vi.spyOn(identity, 'readCredentialOperation').mockImplementation(accepted)
    vi.spyOn(identity, 'claimCredential').mockImplementation(
      async (input, _expires, persist, consume) => {
        const intent: DesktopCredentialIntent = {
          ...input,
          schemaVersion: 1,
          executionInstanceId: identity.currentProof!.executionInstanceId
        }
        await persist(intent)
        const receipt = await accepted(intent),
          material = Buffer.from('sk-workflow-component-fixture-only')
        try {
          await consume(
            {
              schemaVersion: 1,
              operationId: input.operationId,
              fingerprint: createHash('sha256').update(material).digest('hex'),
              expiresAt: new Date(Date.now() + 50_000).toISOString(),
              executionAuthorized: false
            },
            material,
            new AbortController().signal,
            receipt
          )
          return { receipt, delivery: 'CONSUMED' }
        } finally {
          material.fill(0)
        }
      }
    )
    vi.mocked(identity.readCurrentTask).mockImplementation(async (original) => {
      const local = (await store.read()).find((entry) => entry.receipt?.taskId === original.taskId)
      return {
        ...original,
        version: local?.generationOperations?.[0].receipt?.version ?? original.version,
        state: 'READY'
      }
    })
    vi.spyOn(native, 'recipient').mockResolvedValue(recipient)
    vi.spyOn(native, 'abortCreation').mockResolvedValue(undefined)
    vi.spyOn(identity, 'findNativeRequestHold').mockResolvedValue(undefined)
    vi.spyOn(native, 'turn').mockImplementation(async (threadId, _bootstrap, input) => {
      const id = randomUUID()
      await input.onKnownTurn(id)
      input.onEvent?.({
        type: 'stream-start',
        warnings: [],
        metadata: { threadId, turnId: id }
      })
      input.onEvent?.({
        type: 'text-delta',
        id: 'answer',
        delta: 'ephemeral workflow answer'
      })
      input.onTerminal()
      input.onEvent?.({
        type: 'finish',
        finishReason: { unified: 'stop' },
        usage: { inputTokens: {}, outputTokens: {} }
      })
      return { id, status: 'completed' }
    })
    return { recipient, chunks: vi.fn<(chunk: UIMessageChunk) => void>() }
  }
  const input = (): { requestId: string; text: string } => ({
    requestId: randomUUID(),
    text: 'employee private text'
  })

  it('persists Main-selected workspace before native creation and never rebinds on replay', async () => {
    const pick = vi.fn(async () => root)
    const workspaces = new EnterpriseWorkspaceSelectionService(pick)
    service = new EnterpriseTaskService(
      store,
      native,
      identity,
      verifySession,
      { currentGenerationSelection },
      workspaces
    )
    service.updateSession(session)
    await workflowFixture()
    const selected = (await service.selectNativeChatWorkspace({
      mode: 'READ_ONLY'
    }))!
    const request = { ...input(), workspaceSelectionId: selected.id }
    const bootstrap = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (raw, persist) => {
      expect((await store.read())[0].workspace).toMatchObject({
        ...selected,
        sessionRef: session.sessionRef
      })
      return bootstrap(raw, persist)
    })
    const result = await service.startNativeChat(request)
    expect(result.workspace).toEqual(selected)
    expect((await service.listNativeChats())[0].workspace).toEqual(selected)
    const reloaded = new EnterpriseThreadOwnerStore(root, secrets)
    expect((await reloaded.read())[0].workspace).toMatchObject(selected)
    expect(await service.startNativeChat(request)).toEqual(result)
    await expect(
      service.startNativeChat({ ...request, workspaceSelectionId: undefined })
    ).rejects.toThrow('INVALID_REQUEST')
    await expect(
      service.startNativeChat({
        ...request,
        workspaceSelectionId: randomUUID()
      })
    ).rejects.toThrow('INVALID_REQUEST')
    const saved = (await store.read())[0]
    await expect(store.update({ ...saved, workspace: undefined })).rejects.toThrow(
      'Permanent owner'
    )
    await expect(
      store.update({
        ...saved,
        workspace: { ...saved.workspace!, mode: 'READ_WRITE' }
      })
    ).rejects.toThrow('Permanent owner')
    expect(pick).toHaveBeenCalledTimes(1)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('clears local workspace consent even when remote session verification is unavailable', async () => {
    service = new EnterpriseTaskService(
      store,
      native,
      identity,
      verifySession,
      { currentGenerationSelection },
      new EnterpriseWorkspaceSelectionService(async () => root)
    )
    service.updateSession(session)
    const choice = (await service.selectNativeChatWorkspace({
      mode: 'READ_ONLY'
    }))!
    verifySession.mockResolvedValue(false)
    expect(await service.selectNativeChatWorkspace({ mode: null })).toBeNull()
    verifySession.mockResolvedValue(true)
    await expect(
      service.startNativeChat({ ...input(), workspaceSelectionId: choice.id })
    ).rejects.toThrow('WORKSPACE_UNAVAILABLE')
    expect(await store.read()).toEqual([])
  })
  it('refuses an unknown workspace id before reserving a task or invoking native', async () => {
    await expect(
      service.startNativeChat({
        ...input(),
        workspaceSelectionId: randomUUID()
      })
    ).rejects.toThrow('WORKSPACE_UNAVAILABLE')
    expect(await store.read()).toEqual([])
    expect(native.start).not.toHaveBeenCalled()
    expect(identity.createTask).not.toHaveBeenCalled()
  })
  it('a session change during the chooser invalidates its result without starting anything', async () => {
    const chosen = deferred<string | null>()
    service = new EnterpriseTaskService(
      store,
      native,
      identity,
      verifySession,
      { currentGenerationSelection },
      new EnterpriseWorkspaceSelectionService(() => chosen.promise)
    )
    service.updateSession(session)
    const selection = service.selectNativeChatWorkspace({ mode: 'READ_WRITE' })
    await new Promise((resolve) => setImmediate(resolve))
    service.updateSession(null)
    chosen.resolve(root)
    await expect(selection).rejects.toThrow('AUTH_CHANGED')
    expect(await store.read()).toEqual([])
    expect(native.start).not.toHaveBeenCalled()
  })
  it('requires a fresh verified business session both before and after choosing', async () => {
    const pick = vi.fn(async () => root)
    service = new EnterpriseTaskService(
      store,
      native,
      identity,
      verifySession,
      { currentGenerationSelection },
      new EnterpriseWorkspaceSelectionService(pick)
    )
    service.updateSession(session)
    verifySession.mockResolvedValueOnce(false)
    await expect(service.selectNativeChatWorkspace({ mode: 'READ_ONLY' })).rejects.toThrow(
      'AUTH_UNAVAILABLE'
    )
    expect(pick).not.toHaveBeenCalled()
    verifySession.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(service.selectNativeChatWorkspace({ mode: 'READ_ONLY' })).rejects.toThrow(
      'AUTH_UNAVAILABLE'
    )
    expect(pick).toHaveBeenCalledTimes(1)
    expect(await store.read()).toEqual([])
  })
  it('reserves the complete original workflow before effects and runs each private step once', async () => {
    const f = await workflowFixture(),
      request = input()
    const bootstrap = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (raw, persist) => {
      const saved = (await store.read())[0]
      expect(saved).toMatchObject({
        operationId: request.requestId,
        nativeThreadId: null,
        receipt: null,
        chatWorkflow: {
          textHash: nativeChatTextHash(request.text),
          sessionRef: session.sessionRef
        }
      })
      expect(
        new Set([request.requestId, ...nativeChatStepIds(saved.chatWorkflow!)])
      ).toHaveProperty('size', 5)
      return bootstrap(raw, persist)
    })
    const result = await service.startNativeChat(request, f.chunks),
      saved = (await store.read())[0],
      plan = saved.chatWorkflow!
    expect(result).toMatchObject({
      requestId: request.requestId,
      phase: 'COMPLETED',
      runtimeQualified: false
    })
    expect(result.nativeTurnId).toBeTruthy()
    expect(saved.generationOperations![0].intent.operationId).toBe(plan.preparationOperationId)
    expect(saved.credentialOperations!.map((entry) => entry.intent.operationId)).toEqual([
      plan.issueOperationId,
      plan.claimOperationId
    ])
    expect(saved.nativeTurns![0].intent.operationId).toBe(plan.turnOperationId)
    expect(f.chunks.mock.calls.map(([chunk]) => chunk.type)).toEqual([
      'start',
      'text-delta',
      'finish'
    ])
    expect(JSON.stringify(saved)).not.toContain(request.text)
    expect(JSON.stringify(saved)).not.toContain('ephemeral workflow answer')
    expect(JSON.stringify(saved)).not.toContain('sk-workflow-component')
    expect(await service.startNativeChat(request, vi.fn())).toEqual(result)
    expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(result)
    for (const call of [
      native.start,
      identity.createTask,
      identity.prepareGeneration,
      identity.issueCredential,
      identity.claimCredential,
      native.turn
    ])
      expect(call).toHaveBeenCalledTimes(1)
  })
  it('observes an in-flight original without consuming another claim or installing a second receiver', async () => {
    const f = await workflowFixture(),
      request = input(),
      entered = deferred<void>(),
      finish = deferred<void>()
    vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
      const id = randomUUID()
      await turn.onKnownTurn(id)
      entered.resolve(undefined)
      await finish.promise
      turn.onTerminal()
      return { id, status: 'completed' }
    })
    const first = service.startNativeChat(request, f.chunks)
    await entered.promise
    const secondReceiver = vi.fn(),
      original = await service.startNativeChat(request, secondReceiver)
    expect(original.phase).toBe('ACTIVE')
    expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(original)
    expect(secondReceiver).not.toHaveBeenCalled()
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
    finish.resolve(undefined)
    expect((await first).phase).toBe('COMPLETED')
  })
  it.each(['bootstrap', 'native-create', 'registration', 'preparation', 'issue', 'claim', 'turn'])(
    'does not advance or replace a workflow after uncertain %s',
    async (stage) => {
      await workflowFixture()
      const request = input()
      if (stage === 'bootstrap') {
        const original = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
        vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (...args) => {
          await original(...args)
          throw new Error('Lost bootstrap response')
        })
      }
      if (stage === 'native-create')
        vi.mocked(native.start).mockRejectedValue(new Error('Lost native create response'))
      if (stage === 'registration')
        vi.mocked(identity.createTask).mockRejectedValue(new Error('Lost registration response'))
      if (stage === 'preparation') {
        const original = vi.mocked(identity.prepareGeneration).getMockImplementation()!
        vi.mocked(identity.prepareGeneration).mockImplementation(async (...args) => {
          await original(...args)
          throw new Error('Lost preparation response')
        })
      }
      if (stage === 'issue') {
        const original = vi.mocked(identity.issueCredential).getMockImplementation()!
        vi.mocked(identity.issueCredential).mockImplementation(async (...args) => {
          await original(...args)
          throw new Error('Lost issue response')
        })
      }
      if (stage === 'claim') {
        const original = vi.mocked(identity.claimCredential).getMockImplementation()!
        vi.mocked(identity.claimCredential).mockImplementation(async (...args) => {
          await original(...args)
          throw new Error('Lost claim response')
        })
      }
      if (stage === 'turn')
        vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
          await turn.onKnownTurn(randomUUID())
          throw new Error('Lost turn terminal')
        })
      const result = await service.startNativeChat(request)
      expect(result.phase).toBe('UNKNOWN')
      expect(result.rejection).toBeNull()
      const calls = [
        identity.prepareNativeThreadBootstrap,
        native.start,
        identity.createTask,
        identity.prepareGeneration,
        identity.issueCredential,
        identity.claimCredential,
        native.turn
      ]
      const counts = calls.map((call) => vi.mocked(call).mock.calls.length)
      expect(await service.startNativeChat(request)).toEqual(result)
      expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(result)
      expect(calls.map((call) => vi.mocked(call).mock.calls.length)).toEqual(counts)
      expect(await store.read()).toHaveLength(1)
      expect(identity.readTaskOperation).not.toHaveBeenCalled()
      expect(identity.readGenerationOperation).not.toHaveBeenCalled()
      if (stage === 'claim' || stage === 'turn')
        expect((await store.read())[0].credentialOperations![1].materialState).toBe(
          'CLEANUP_REQUIRED'
        )
    }
  )
  it('retains original intent across Main restart and a new owner login without resuming it', async () => {
    await workflowFixture()
    const request = input()
    vi.mocked(identity.createTask).mockRejectedValue(new Error('Lost response'))
    const result = await service.startNativeChat(request)
    await service.shutdown()
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(result)
    expect(await service.startNativeChat(request)).toEqual(result)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
    expect(identity.prepareGeneration).not.toHaveBeenCalled()
  })
  it('rejects changed input under the same original request without changing its journal', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    await waitForLifecycle('NATIVE_TERMINAL')
    const before = await store.read()
    await expect(
      service.startNativeChat({ ...request, text: request.text + ' changed' })
    ).rejects.toThrow('INVALID_REQUEST')
    expect(await store.read()).toEqual(before)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('performs no bootstrap or native effect when durable reservation fails', async () => {
    await workflowFixture()
    vi.spyOn(store, 'add').mockRejectedValue(new Error('Disk unavailable'))
    await expect(service.startNativeChat(input())).rejects.toThrow('OWNER_UNAVAILABLE')
    expect(identity.prepareNativeThreadBootstrap).not.toHaveBeenCalled()
    expect(native.start).not.toHaveBeenCalled()
    expect(await store.read()).toEqual([])
  })
  it('withdraws the original workflow on logout before a later step', async () => {
    await workflowFixture()
    const request = input(),
      prepare = vi.mocked(identity.prepareGeneration).getMockImplementation()!
    vi.mocked(identity.prepareGeneration).mockImplementation(async (...args) => {
      const result = await prepare(...args)
      service.updateSession(null)
      return result
    })
    await expect(service.startNativeChat(request)).rejects.toThrow('AUTH_CHANGED')
    expect(identity.issueCredential).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
    expect(native.abortCreation).toHaveBeenCalled()
    service.updateSession(session)
    expect((await service.startNativeChat(request)).phase).toBe('UNKNOWN')
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
  })
  it('hides original workflow metadata from another business owner and unavailable sessions', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    await expect(service.readNativeChat({ requestId: request.requestId })).rejects.toThrow(
      'NOT_FOUND'
    )
    await expect(service.startNativeChat(request)).rejects.toThrow('NOT_FOUND')
    service.updateSession(session)
    verifySession.mockResolvedValue(false)
    await expect(service.readNativeChat({ requestId: request.requestId })).rejects.toThrow(
      'AUTH_UNAVAILABLE'
    )
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('protects reserved step IDs from unrelated owners and public step advancement', async () => {
    await workflowFixture()
    const request = input()
    vi.mocked(identity.createTask).mockRejectedValue(new Error('Lost response'))
    await service.startNativeChat(request)
    const saved = (await store.read())[0],
      plan = saved.chatWorkflow!
    expect(await service.execute('create', { requestId: plan.issueOperationId })).toEqual({
      ok: false,
      code: 'INVALID_REQUEST'
    })
    expect(
      await service.execute('prepare', {
        requestId: plan.preparationOperationId,
        clientTaskId: saved.clientTaskId
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(
      await service.execute('issueCredential', {
        requestId: plan.issueOperationId,
        clientTaskId: saved.clientTaskId
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    await expect(store.add({ ...owner(), operationId: plan.claimOperationId })).rejects.toThrow()
    const other = owner()
    await store.add(other)
    expect(
      await service.execute('prepare', {
        requestId: plan.preparationOperationId,
        clientTaskId: other.clientTaskId
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.prepareGeneration).not.toHaveBeenCalled()
  })
  it('makes original workflow ownership immutable and refuses attaching it after effects', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    const saved = (await store.read())[0]
    await expect(store.update({ ...saved, chatWorkflow: undefined })).rejects.toThrow('workflow')
    await expect(
      store.update({
        ...saved,
        chatWorkflow: { ...saved.chatWorkflow!, textHash: 'b'.repeat(64) }
      })
    ).rejects.toThrow('workflow')
    await expect(
      store.add({
        ...saved,
        operationId: randomUUID(),
        clientTaskId: randomUUID()
      })
    ).rejects.toThrow()
    const plain = owner()
    await store.add(plain)
    await expect(
      store.update({
        ...plain,
        chatWorkflow: { ...saved.chatWorkflow!, requestId: plain.operationId }
      })
    ).rejects.toThrow('workflow')
  })
  async function stopCleanupFixture(): Promise<void> {
    vi.spyOn(identity, 'cleanupCredential').mockImplementation(async (input, persist) => {
      const intent: DesktopCredentialCleanupIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(intent)
      const saved = (await store.read()).find((entry) => entry.receipt?.taskId === input.taskId)!
      expect(saved.chatStop?.cleanupOperationId).toBe(input.operationId)
      expect(input.credentialOperationId).toBe(saved.chatWorkflow!.issueOperationId)
      const preparation = saved.generationOperations![0].receipt!
      if (preparation.state !== 'PREPARED') throw new Error('Unit preparation required')
      return {
        profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
        ...intent,
        enterpriseId: saved.enterpriseId,
        sessionRef: session.sessionRef,
        bodyHash: desktopCredentialCleanupBodyHash(intent),
        createdAt: new Date().toISOString(),
        executionAuthorized: false,
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          id: preparation.preparation.credentialId,
          deliveryId: preparation.preparation.credentialDeliveryId,
          state: 'REVOKED',
          version: '2',
          cleanupState: 'PENDING'
        }
      }
    })
  }
  async function waitForCleanup(requestId: string): Promise<LocalThreadOwner> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const saved = (await store.read()).find((entry) => entry.operationId === requestId)!
      if (saved.credentialCleanups?.[0]?.observedCleanupState) return saved
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('Original cleanup was not retained')
  }
  it('allows status and a durable stop while original bootstrap is waiting, without advancing creation', async () => {
    await workflowFixture()
    const request = input(),
      entered = deferred<void>(),
      release = deferred<void>(),
      bootstrap = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (...args) => {
      const result = await bootstrap(...args)
      entered.resolve(undefined)
      await release.promise
      return result
    })
    const running = service.startNativeChat(request)
    await entered.promise
    expect((await service.readNativeChat({ requestId: request.requestId })).phase).toBe('CREATING')
    const stopped = await service.stopNativeChat({
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    })
    expect(stopped).toMatchObject({
      phase: 'STOP_REQUESTED',
      stop: {
        credentialCleanupState: 'UNCONFIRMED',
        upstreamStopState: 'UNKNOWN'
      }
    })
    expect((await store.read())[0].chatStop).toMatchObject({
      workflowRequestId: request.requestId,
      sessionRef: session.sessionRef
    })
    release.resolve(undefined)
    expect((await running).phase).toBe('STOP_REQUESTED')
    expect(native.start).not.toHaveBeenCalled()
    expect(identity.createTask).not.toHaveBeenCalled()
    expect(identity.prepareGeneration).not.toHaveBeenCalled()
  })
  it('withdraws an active original synchronously, and does not wait for native shutdown to acknowledge the stop request', async () => {
    const f = await workflowFixture()
    await stopCleanupFixture()
    const request = input(),
      entered = deferred<void>(),
      close = deferred<void>()
    let turnSignal!: AbortSignal
    vi.mocked(native.abortCreation).mockReturnValue(close.promise)
    vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
      turnSignal = turn.signal
      await turn.onKnownTurn(randomUUID())
      entered.resolve(undefined)
      return new Promise((_resolve, reject) =>
        turn.signal.addEventListener('abort', () => reject(new Error('Local stop')), { once: true })
      )
    })
    const running = service.startNativeChat(request)
    await entered.promise
    const stopped = await service.stopNativeChat({
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    })
    expect(turnSignal.aborted).toBe(true)
    expect(stopped).toMatchObject({
      phase: 'STOP_REQUESTED',
      stop: { upstreamStopState: 'UNKNOWN' }
    })
    expect(identity.cleanupCredential).not.toHaveBeenCalled()
    close.resolve(undefined)
    await running
    const saved = await waitForCleanup(request.requestId)
    expect(saved.nativeTurns![0].state).toBe('UNKNOWN')
    expect(saved.credentialOperations![1].materialState).toBe('CLEANUP_REQUIRED')
    expect(f.recipient.invalidate).toHaveBeenCalled()
    expect((await service.readNativeChat({ requestId: request.requestId })).stop).toMatchObject({
      credentialCleanupState: 'PENDING',
      upstreamStopState: 'UNKNOWN'
    })
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('fails closed locally if the authorized stop cannot be durably stored, without signing an unsaved cleanup', async () => {
    await workflowFixture()
    await stopCleanupFixture()
    const request = input(),
      entered = deferred<void>()
    let signal!: AbortSignal
    vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
      signal = turn.signal
      await turn.onKnownTurn(randomUUID())
      entered.resolve(undefined)
      return new Promise((_resolve, reject) =>
        turn.signal.addEventListener(
          'abort',
          () => reject(new Error('Stopped after storage fault')),
          { once: true }
        )
      )
    })
    const running = service.startNativeChat(request)
    await entered.promise
    vi.spyOn(store, 'requestNativeChatStop').mockRejectedValue(new Error('Disk unavailable'))
    await expect(
      service.stopNativeChat({
        requestId: randomUUID(),
        workflowRequestId: request.requestId
      })
    ).rejects.toThrow('OWNER_UNAVAILABLE')
    expect(signal.aborted).toBe(true)
    expect((await running).phase).toBe('UNKNOWN')
    expect((await store.read())[0].chatStop).toBeUndefined()
    expect(identity.cleanupCredential).not.toHaveBeenCalled()
  })
  it.each(['preparation', 'issue', 'claim'])(
    'does not advance beyond an in-flight %s after stop',
    async (stage) => {
      await workflowFixture()
      await stopCleanupFixture()
      const request = input(),
        entered = deferred<void>(),
        release = deferred<void>()
      if (stage === 'preparation') {
        const original = vi.mocked(identity.prepareGeneration).getMockImplementation()!
        vi.mocked(identity.prepareGeneration).mockImplementation(async (...args) => {
          const result = await original(...args)
          entered.resolve(undefined)
          await release.promise
          return result
        })
      }
      if (stage === 'issue') {
        const original = vi.mocked(identity.issueCredential).getMockImplementation()!
        vi.mocked(identity.issueCredential).mockImplementation(async (...args) => {
          const result = await original(...args)
          entered.resolve(undefined)
          await release.promise
          return result
        })
      }
      if (stage === 'claim') {
        const original = vi.mocked(identity.claimCredential).getMockImplementation()!
        vi.mocked(identity.claimCredential).mockImplementation(async (...args) => {
          const result = await original(...args)
          entered.resolve(undefined)
          await release.promise
          return result
        })
      }
      const running = service.startNativeChat(request)
      await entered.promise
      await service.stopNativeChat({
        requestId: randomUUID(),
        workflowRequestId: request.requestId
      })
      release.resolve(undefined)
      expect((await running).phase).toBe('STOP_REQUESTED')
      expect(native.turn).not.toHaveBeenCalled()
      if (stage === 'preparation') expect(identity.issueCredential).not.toHaveBeenCalled()
      else {
        if (stage === 'issue') expect(identity.claimCredential).not.toHaveBeenCalled()
        await waitForCleanup(request.requestId)
        expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
      }
    }
  )
  it('permits exactly one cleanup under concurrent duplicate stops and preserves the actual completed native result', async () => {
    await workflowFixture()
    await stopCleanupFixture()
    const request = input()
    await service.startNativeChat(request)
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    const results = await Promise.all([service.stopNativeChat(stop), service.stopNativeChat(stop)])
    expect(results.every((result) => result.phase === 'COMPLETED')).toBe(true)
    const saved = await waitForCleanup(request.requestId)
    expect(saved.chatStop?.requestId).toBe(stop.requestId)
    expect(saved.credentialCleanups).toHaveLength(1)
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    expect((await service.stopNativeChat(stop)).stop).toMatchObject({
      requestId: stop.requestId,
      credentialCleanupState: 'PENDING',
      upstreamStopState: 'UNKNOWN'
    })
    await expect(service.stopNativeChat({ ...stop, requestId: randomUUID() })).rejects.toThrow(
      'INVALID_REQUEST'
    )
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
  })
  it('does not re-sign a lost cleanup response and only explicit original-status recovery updates its cleanup observation', async () => {
    await workflowFixture()
    await stopCleanupFixture()
    const request = input()
    await service.startNativeChat(request)
    const cleanup = vi.mocked(identity.cleanupCredential).getMockImplementation()!
    const sent = deferred<DesktopCredentialCleanupReceipt>()
    vi.mocked(identity.cleanupCredential).mockImplementation(async (...args) => {
      const receipt = await cleanup(...args)
      sent.resolve(receipt)
      throw new Error('Lost cleanup reply')
    })
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    await service.stopNativeChat(stop)
    const receipt = await sent.promise
    await service.execute('list', {})
    expect((await service.stopNativeChat(stop)).stop?.credentialCleanupState).toBe('UNCONFIRMED')
    const saved = (await store.read())[0]
    vi.spyOn(identity, 'readCredentialCleanup').mockResolvedValue(receipt)
    expect(
      await service.execute('credentialCleanupStatus', {
        requestId: saved.chatStop!.cleanupOperationId,
        clientTaskId: saved.clientTaskId
      })
    ).toMatchObject({ ok: true })
    expect((await service.readNativeChat({ requestId: request.requestId })).stop).toMatchObject({
      credentialCleanupState: 'PENDING',
      upstreamStopState: 'UNKNOWN'
    })
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    expect(identity.readCredentialCleanup).toHaveBeenCalledTimes(1)
  })
  it('preserves a durable stop across restart and a later legal owner login without resuming execution or cleanup', async () => {
    await workflowFixture()
    const request = input()
    vi.mocked(identity.createTask).mockRejectedValue(new Error('Lost original registration'))
    await service.startNativeChat(request)
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    const original = await service.stopNativeChat(stop)
    await service.shutdown()
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(await service.stopNativeChat(stop)).toEqual(original)
    expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(original)
    expect(await service.startNativeChat(request)).toEqual(original)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
    expect(identity.prepareGeneration).not.toHaveBeenCalled()
  })
  it('requires current business owner authorization before recording or withdrawing a stop', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    const record = vi.spyOn(store, 'requestNativeChatStop')
    const closeCount = vi.mocked(native.abortCreation).mock.calls.length
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    await expect(service.stopNativeChat(stop)).rejects.toThrow('NOT_FOUND')
    service.updateSession(session)
    verifySession.mockResolvedValue(false)
    await expect(service.stopNativeChat(stop)).rejects.toThrow('AUTH_UNAVAILABLE')
    expect(record).not.toHaveBeenCalled()
    expect(vi.mocked(native.abortCreation).mock.calls.length).toBe(closeCount)
    expect((await store.read())[0].chatStop).toBeUndefined()
  })
  it('retains an atomic stop through a stale control snapshot and refuses generic replacement or cross-owner ID occupation', async () => {
    await workflowFixture()
    const request = input()
    vi.mocked(identity.createTask).mockRejectedValue(new Error('No committed registration'))
    await service.startNativeChat(request)
    const before = (await store.read())[0]
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    await service.stopNativeChat(stop)
    await store.update(before)
    const saved = (await store.read())[0]
    expect(saved.chatStop?.requestId).toBe(stop.requestId)
    await expect(
      store.update({
        ...saved,
        chatStop: { ...saved.chatStop!, requestId: randomUUID() }
      })
    ).rejects.toThrow('atomic')
    await expect(store.add({ ...owner(), operationId: stop.requestId })).rejects.toThrow()
    await expect(
      store.add({
        ...owner(),
        operationId: saved.chatStop!.cleanupOperationId
      })
    ).rejects.toThrow()
    expect(
      await service.execute('create', {
        requestId: saved.chatStop!.cleanupOperationId
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect((await store.read())[0].chatStop).toEqual(saved.chatStop)
  })
  it('acknowledges durable original admission before bootstrap settles and replays it through the original journal', async () => {
    await workflowFixture()
    const request = input(),
      release = deferred<void>(),
      bootstrap = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
    vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementation(async (...args) => {
      const config = await bootstrap(...args)
      await release.promise
      return config
    })
    const admitted = await service.launchNativeChat(request)
    expect(admitted.phase).toBe('CREATING')
    expect((await store.read())[0].chatWorkflow?.requestId).toBe(request.requestId)
    expect(await service.listNativeChats()).toEqual([admitted])
    expect(await service.recoverNativeChat({ requestId: request.requestId })).toEqual({
      ok: true,
      snapshot: admitted,
      replay: { state: 'AVAILABLE', originalText: request.text }
    })
    expect(native.turn).not.toHaveBeenCalled()
    const messages: unknown[] = [],
      terminal = deferred<void>(),
      subscriber = {
        send: (
          message: import('../../shared/enterpriseChatApi').EnterpriseChatPortMessage
        ): void => {
          messages.push(message)
          if (message.type === 'event' && message.envelope.event.type === 'finish')
            terminal.resolve(undefined)
        },
        close: vi.fn()
      }
    const detach = await service.attachNativeChat(
      {
        requestId: request.requestId,
        streamId: randomUUID(),
        afterSequence: 0
      },
      subscriber
    )
    expect(messages).toMatchObject([
      { type: 'ready', requestId: request.requestId, lastSequence: 0 }
    ])
    release.resolve(undefined)
    await terminal.promise
    detach()
    const replay: unknown[] = []
    await service.attachNativeChat(
      {
        requestId: request.requestId,
        streamId: randomUUID(),
        afterSequence: 1
      },
      { send: (message) => replay.push(message), close: vi.fn() }
    )
    expect(JSON.stringify(replay)).toContain('ephemeral workflow answer')
    expect((await service.readNativeChat({ requestId: request.requestId })).phase).toBe('COMPLETED')
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(await store.read())).not.toContain('ephemeral workflow answer')
  })
  it('purges a prior session replay and returns only original metadata after Main restart', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    const send = vi.fn(),
      close = vi.fn()
    await service.attachNativeChat(
      {
        requestId: request.requestId,
        streamId: randomUUID(),
        afterSequence: 0
      },
      { send, close }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(close).toHaveBeenCalledOnce()
    await expect(
      service.attachNativeChat(
        {
          requestId: request.requestId,
          streamId: randomUUID(),
          afterSequence: 0
        },
        { send, close }
      )
    ).rejects.toThrow('STREAM_UNAVAILABLE')
    await service.shutdown()
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession(session)
    await expect(
      service.attachNativeChat(
        {
          requestId: request.requestId,
          streamId: randomUUID(),
          afterSequence: 0
        },
        { send, close }
      )
    ).rejects.toThrow('STREAM_UNAVAILABLE')
    expect((await service.readNativeChat({ requestId: request.requestId })).phase).toBe('COMPLETED')
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(identity.claimCredential).toHaveBeenCalledTimes(1)
  })
  it('refuses foreign owner replay before any original body is delivered', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    expect(await service.listNativeChats()).toEqual([])
    const send = vi.fn()
    await expect(
      service.attachNativeChat(
        {
          requestId: request.requestId,
          streamId: randomUUID(),
          afterSequence: 0
        },
        { send, close: vi.fn() }
      )
    ).rejects.toThrow('NOT_FOUND')
    expect(send).not.toHaveBeenCalled()
  })
  it.each(['PREPARATION', 'ISSUE', 'CLAIM'] as const)(
    'projects only the original committed %s refusal and never starts a model turn',
    async (stage) => {
      await workflowFixture()
      const request = input()
      if (stage === 'PREPARATION')
        vi.mocked(identity.prepareGeneration).mockImplementation(async (raw, persist) => {
          const intent: DesktopGenerationIntent = {
            ...raw,
            schemaVersion: 1,
            executionInstanceId: identity.currentProof!.executionInstanceId
          }
          await persist(intent)
          return {
            ...generationReceipt(intent),
            state: 'REJECTED',
            errorCode: 'TASK_LIMITS_NOT_CONFIGURED',
            httpStatus: 503
          }
        })
      if (stage === 'ISSUE')
        vi.mocked(identity.issueCredential).mockImplementation(async (raw, persist) => {
          const intent: DesktopCredentialIntent = {
            ...raw,
            schemaVersion: 1,
            executionInstanceId: identity.currentProof!.executionInstanceId
          }
          await persist(intent)
          return {
            ...credentialReceipt(intent),
            state: 'REJECTED',
            errorCode: 'MODEL_RESELECT_REQUIRED',
            httpStatus: 409
          }
        })
      if (stage === 'CLAIM')
        vi.mocked(identity.claimCredential).mockImplementation(async (raw, _expires, persist) => {
          const intent: DesktopCredentialIntent = {
            ...raw,
            schemaVersion: 1,
            executionInstanceId: identity.currentProof!.executionInstanceId
          }
          await persist(intent)
          return {
            receipt: {
              ...credentialReceipt(intent),
              state: 'REJECTED',
              errorCode: 'CREDENTIAL_SOURCE_UNAVAILABLE',
              httpStatus: 410
            },
            delivery: 'UNCONFIRMED'
          }
        })
      const result = await service.startNativeChat(request)
      expect(result).toMatchObject({
        phase: 'REJECTED',
        nativeTurnId: null,
        runtimeQualified: false,
        rejection: {
          stage,
          reasonCode:
            stage === 'PREPARATION'
              ? 'TASK_LIMITS_NOT_CONFIGURED'
              : stage === 'ISSUE'
                ? 'MODEL_RESELECT_REQUIRED'
                : 'CREDENTIAL_SOURCE_UNAVAILABLE'
        }
      })
      expect(native.turn).not.toHaveBeenCalled()
      const calls = vi.mocked(identity.prepareGeneration).mock.calls.length
      expect(await service.readNativeChat({ requestId: request.requestId })).toEqual(result)
      expect(await service.startNativeChat(request)).toEqual(result)
      expect(vi.mocked(identity.prepareGeneration).mock.calls.length).toBe(calls)
      const recovery = await service.recoverNativeChat({
        requestId: request.requestId
      })
      expect(recovery.replay).toEqual({
        state: 'AVAILABLE',
        originalText: request.text
      })
      await service.shutdown()
      service = new EnterpriseTaskService(
        new EnterpriseThreadOwnerStore(root, secrets),
        native,
        identity,
        verifySession,
        { currentGenerationSelection }
      )
      service.updateSession(session)
      expect(await service.recoverNativeChat({ requestId: request.requestId })).toEqual({
        ok: true,
        snapshot: result,
        replay: { state: 'UNAVAILABLE' }
      })
      expect(native.turn).not.toHaveBeenCalled()
    }
  )
  it('returns the exact original prompt for window recovery without writing it to disk or repeating any original step', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    const snapshot = await service.readNativeChat({
      requestId: request.requestId
    })
    for (let i = 0; i < 2; i++)
      expect(await service.recoverNativeChat({ requestId: request.requestId })).toEqual({
        ok: true,
        snapshot,
        replay: { state: 'AVAILABLE', originalText: request.text }
      })
    for (const call of [
      native.start,
      identity.prepareGeneration,
      identity.issueCredential,
      identity.claimCredential,
      native.turn
    ])
      expect(call).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(await store.read())).not.toContain(request.text)
    expect(JSON.stringify(await service.listNativeChats())).not.toContain(request.text)
    verifySession.mockResolvedValueOnce(false)
    await expect(service.recoverNativeChat({ requestId: request.requestId })).rejects.toThrow(
      'AUTH_UNAVAILABLE'
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect((await service.recoverNativeChat({ requestId: request.requestId })).replay).toEqual({
      state: 'UNAVAILABLE'
    })
  })
  it('does not disclose the original prompt across a pending owner session change or a foreign business owner', async () => {
    await workflowFixture()
    const request = input()
    await service.startNativeChat(request)
    const checked = deferred<boolean>()
    verifySession.mockReturnValueOnce(checked.promise)
    const pending = service.recoverNativeChat({ requestId: request.requestId })
    service.updateSession({ ...session, sessionRef: randomUUID() })
    checked.resolve(true)
    await expect(pending).rejects.toThrow('AUTH_CHANGED')
    service.updateSession({ ...session, user: { ...session.user, id: '8' } })
    await expect(service.recoverNativeChat({ requestId: request.requestId })).rejects.toThrow(
      'NOT_FOUND'
    )
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('refuses a foreign step receipt and keeps another task rejection separate from the original unknown workflow', async () => {
    await workflowFixture()
    const request = input()
    const prepare = vi.mocked(identity.prepareGeneration).getMockImplementation()!
    vi.mocked(identity.prepareGeneration).mockImplementation(async (...args) => {
      await prepare(...args)
      throw new Error('Original receipt lost')
    })
    expect((await service.startNativeChat(request)).phase).toBe('UNKNOWN')
    const saved = (await store.read())[0],
      intent = {
        ...saved.generationOperations![0].intent,
        operationId: randomUUID()
      }
    await expect(
      store.update({
        ...saved,
        generationOperations: [
          ...saved.generationOperations!,
          {
            intent,
            sessionRef: session.sessionRef,
            receipt: generationReceipt(intent)
          }
        ]
      })
    ).rejects.toThrow('Workflow differs from its original owner or steps')
    expect((await store.read())[0].generationOperations).toHaveLength(1)
    vi.mocked(native.start).mockResolvedValueOnce(randomUUID())
    const otherTask = await service.execute('create', {
      requestId: randomUUID()
    })
    if (!otherTask.ok) throw new Error('Other unit task creation must succeed')
    vi.mocked(identity.prepareGeneration).mockImplementation(async (raw, persist) => {
      const otherIntent: DesktopGenerationIntent = {
        ...raw,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      await persist(otherIntent)
      return {
        ...generationReceipt(otherIntent),
        state: 'REJECTED',
        errorCode: 'TASK_NOT_READY',
        httpStatus: 409
      }
    })
    expect(
      await service.execute('prepare', {
        requestId: randomUUID(),
        clientTaskId: otherTask.tasks[0].clientTaskId
      })
    ).toMatchObject({
      ok: true,
      generationControl: { state: 'REJECTED', reasonCode: 'TASK_NOT_READY' }
    })
    expect(await service.readNativeChat({ requestId: request.requestId })).toMatchObject({
      phase: 'UNKNOWN',
      rejection: null
    })
    expect(native.turn).not.toHaveBeenCalled()
  })
  async function waitForLifecycle(
    action: 'STOP' | 'NATIVE_TERMINAL',
    knownReceipt = true
  ): Promise<LocalThreadOwner> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const saved = (await store.read())[0]
      if (
        saved?.generationLifecycles?.some(
          (entry) => entry.intent.action === action && (!knownReceipt || entry.receipt)
        )
      )
        return saved
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('Original lifecycle was not retained')
  }
  it.each(['completed', 'failed', 'interrupted'] as const)(
    'reports only the persisted actual %s result once with no closure claim',
    async (status) => {
      await workflowFixture()
      vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
        const id = randomUUID()
        await turn.onKnownTurn(id)
        turn.onTerminal()
        return { id, status }
      })
      const request = input()
      await service.startNativeChat(request)
      const saved = await waitForLifecycle('NATIVE_TERMINAL'),
        report = saved.generationLifecycles![0]
      expect(report.intent).toMatchObject({
        action: 'NATIVE_TERMINAL',
        nativeResult: status.toUpperCase(),
        nativeTurnId: saved.nativeTurns![0].nativeTurnId,
        nativeThreadId: saved.nativeThreadId,
        preparationOperationId: saved.chatWorkflow!.preparationOperationId,
        generation: '1'
      })
      expect(report.receipt).toMatchObject({
        fenceRecorded: true,
        nativeResultSource: 'MAIN_REPORT',
        taskClosureState: 'UNCONFIRMED',
        upstreamStopState: 'UNKNOWN',
        costSettlementState: 'UNKNOWN',
        runtimeQualified: false
      })
      await service.readNativeChat({ requestId: request.requestId })
      await service.startNativeChat(request)
      expect(identity.recordGenerationLifecycle).toHaveBeenCalledTimes(1)
      expect(native.turn).toHaveBeenCalledTimes(1)
    }
  )
  it('fences an active generation without waiting for native shutdown or a lifecycle response and never guesses a terminal', async () => {
    await workflowFixture()
    await stopCleanupFixture()
    const request = input(),
      entered = deferred<void>(),
      close = deferred<void>(),
      sent = deferred<void>(),
      reply = deferred<void>()
    vi.mocked(native.abortCreation).mockReturnValue(close.promise)
    vi.mocked(native.turn).mockImplementation(async (_thread, _source, turn) => {
      await turn.onKnownTurn(randomUUID())
      entered.resolve(undefined)
      return new Promise((_resolve, reject) =>
        turn.signal.addEventListener('abort', () => reject(new Error('Stopped locally')), {
          once: true
        })
      )
    })
    vi.mocked(identity.recordGenerationLifecycle).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        expect((await store.read())[0].generationLifecycles![0]).toMatchObject({
          intent,
          sessionRef,
          receipt: null
        })
        sent.resolve(undefined)
        await reply.promise
        return lifecycleReceipt(intent, sessionRef)
      }
    )
    const running = service.startNativeChat(request)
    await entered.promise
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    }
    expect((await service.stopNativeChat(stop)).phase).toBe('STOP_REQUESTED')
    await sent.promise
    expect(identity.cleanupCredential).not.toHaveBeenCalled()
    await service.stopNativeChat(stop)
    expect(identity.recordGenerationLifecycle).toHaveBeenCalledTimes(1)
    reply.resolve(undefined)
    close.resolve(undefined)
    await running
    const saved = await waitForCleanup(request.requestId)
    expect(saved.nativeTurns![0].state).toBe('UNKNOWN')
    expect(saved.generationLifecycles).toHaveLength(1)
    expect(saved.generationLifecycles![0].intent.action).toBe('STOP')
  })
  it('fences a preparation known only after stop without advancing issue or creating a new turn', async () => {
    await workflowFixture()
    const original = vi.mocked(identity.prepareGeneration).getMockImplementation()!,
      entered = deferred<void>(),
      release = deferred<void>()
    vi.mocked(identity.prepareGeneration).mockImplementation(async (...args) => {
      const result = await original(...args)
      entered.resolve(undefined)
      await release.promise
      return result
    })
    const request = input(),
      running = service.startNativeChat(request)
    await entered.promise
    await service.stopNativeChat({
      requestId: randomUUID(),
      workflowRequestId: request.requestId
    })
    expect(identity.recordGenerationLifecycle).not.toHaveBeenCalled()
    release.resolve(undefined)
    await running
    await waitForLifecycle('STOP')
    expect(identity.recordGenerationLifecycle).toHaveBeenCalledTimes(1)
    expect(identity.issueCredential).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
  })
  it('recovers a lost lifecycle acknowledgment by original GET after restart with no new signature', async () => {
    await workflowFixture()
    let committed!: GenerationLifecycleReceipt
    vi.mocked(identity.recordGenerationLifecycle).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        committed = lifecycleReceipt(intent, sessionRef)
        throw new Error('POST and GET acknowledgments lost')
      }
    )
    const request = input()
    await service.startNativeChat(request)
    const original = (await waitForLifecycle('NATIVE_TERMINAL', false)).generationLifecycles![0]
    await service.shutdown()
    vi.mocked(identity.readGenerationLifecycle).mockResolvedValue(committed)
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    await service.readNativeChat({ requestId: request.requestId })
    expect(identity.readGenerationLifecycle).toHaveBeenCalledExactlyOnceWith(
      original.intent,
      original.sessionRef
    )
    expect((await store.read())[0].generationLifecycles![0]).toEqual({
      ...original,
      receipt: committed
    })
    expect(identity.recordGenerationLifecycle).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('preserves atomic lifecycle receipts against stale updates and rejects changed scope and operation collisions', async () => {
    await workflowFixture()
    const pending = deferred<void>(),
      entered = deferred<void>()
    vi.mocked(identity.recordGenerationLifecycle).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        entered.resolve(undefined)
        await pending.promise
        return lifecycleReceipt(intent, sessionRef)
      }
    )
    await service.startNativeChat(input())
    await entered.promise
    const stale = (await store.read())[0]
    pending.resolve(undefined)
    const current = await waitForLifecycle('NATIVE_TERMINAL')
    await store.update(stale)
    expect((await store.read())[0].generationLifecycles).toEqual(current.generationLifecycles)
    const report = current.generationLifecycles![0]
    await expect(
      store.recordGenerationLifecycleReceipt(current.operationId, {
        ...report.receipt!,
        generation: '2'
      })
    ).rejects.toThrow('permanent original intent')
    await expect(
      store.reserveGenerationLifecycle(current.operationId, {
        ...report,
        receipt: null,
        intent: {
          ...report.intent,
          operationId: randomUUID(),
          generation: '2'
        }
      })
    ).rejects.toThrow()
    // A completed original reservation is returned unchanged, never re-signed with a changed body.
    const duplicate = await store.reserveGenerationLifecycle(current.operationId, {
      ...report,
      receipt: null,
      intent: {
        ...report.intent,
        operationId: randomUUID(),
        nativeTurnId: 'other'
      }
    })
    expect(duplicate).toEqual({ entry: report, fresh: false })
    await expect(
      store.update({
        ...current,
        generationLifecycles: [
          {
            ...report,
            intent: { ...report.intent, operationId: randomUUID() }
          }
        ]
      })
    ).rejects.toThrow('atomic update entry')
  })
  async function textClosureFixture(
    status: 'completed' | 'failed' | 'interrupted' = 'completed'
  ): Promise<void> {
    await workflowFixture()
    vi.mocked(native.turn).mockImplementation(async (nativeThreadId, _source, turn) => {
      const id = randomUUID()
      await turn.onKnownTurn(id)
      turn.onTerminal()
      return {
        id,
        status,
        activityEvidence: {
          schemaVersion: 1,
          profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
          nativeThreadId,
          nativeTurnId: id,
          nativeResult: status.toUpperCase() as 'COMPLETED' | 'FAILED' | 'INTERRUPTED',
          itemCount: 2,
          observedItemCount: 1,
          digest: 'a'.repeat(64)
        }
      }
    })
  }
  async function waitForClosure(known = true): Promise<LocalThreadOwner> {
    for (let i = 0; i < 200; i++) {
      const original = (await store.read())[0]
      if (
        original?.generationClosures?.length &&
        (!known || original.generationClosures[0].receipt)
      )
        return original
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('Original closure not retained')
  }
  it.each(['completed', 'failed', 'interrupted'] as const)(
    'closes original text %s only after durable terminal, accepted lifecycle and durable closure intent',
    async (status) => {
      await textClosureFixture(status)
      vi.mocked(identity.recordGenerationClosure).mockImplementation(
        async (intent, sessionRef, persist) => {
          const original = (await store.read())[0]
          expect(original.nativeTurns![0]).toMatchObject({
            state: status.toUpperCase(),
            activityEvidence: intent.activityEvidence
          })
          expect(original.generationLifecycles![0]).toMatchObject({
            intent: { operationId: intent.lifecycleOperationId },
            receipt: { state: 'ACCEPTED' }
          })
          expect(original.generationClosures).toBeUndefined()
          await persist(intent)
          expect((await store.read())[0].generationClosures).toEqual([
            { intent, sessionRef, receipt: null }
          ])
          return closureReceipt(intent, sessionRef)
        }
      )
      const request = input()
      await service.startNativeChat(request)
      const saved = await waitForClosure()
      expect(saved.generationClosures![0].intent.expectedVersion).toBe('2')
      const snapshot = await service.readNativeChat({
        requestId: request.requestId
      })
      expect(snapshot).toMatchObject({
        phase: status.toUpperCase(),
        runtimeQualified: false,
        closure: {
          state: 'CLOSED',
          upstreamStopState: 'UNKNOWN',
          costSettlementState: 'UNKNOWN'
        }
      })
      expect(snapshot.closure!.closedAt).toBe(saved.generationClosures![0].receipt!.closedAt)
      expect(JSON.stringify(snapshot)).not.toMatch(
        /activityEvidence|lifecycleOperationId|signature|sessionRef|bodyHash/
      )
      await service.startNativeChat(request)
      expect(identity.recordGenerationClosure).toHaveBeenCalledTimes(1)
      expect(native.turn).toHaveBeenCalledTimes(1)
    }
  )
  it('binds closure to the current activated original version without requesting new model permission', async () => {
    await textClosureFixture()
    const current = vi.mocked(identity.readCurrentTask).getMockImplementation()!
    vi.mocked(identity.readCurrentTask).mockImplementation(async (source) => {
      const original = (await store.read())[0]
      return original.nativeTurns?.[0]?.state === 'COMPLETED'
        ? { ...source, state: 'RUNNING', version: '3' }
        : current(source)
    })
    await service.startNativeChat(input())
    expect((await waitForClosure()).generationClosures![0].intent.expectedVersion).toBe('3')
  })
  it('recovers only the original closure GET after restart and a fresh owner session', async () => {
    await textClosureFixture()
    let committed!: GenerationClosureReceipt
    vi.mocked(identity.recordGenerationClosure).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        committed = closureReceipt(intent, sessionRef)
        throw new Error('POST and GET responses lost')
      }
    )
    const request = input()
    await service.startNativeChat(request)
    const saved = await waitForClosure(false),
      original = saved.generationClosures![0]
    await service.shutdown()
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    vi.mocked(identity.readGenerationClosure).mockResolvedValue(committed)
    expect((await service.readNativeChat({ requestId: request.requestId })).closure?.state).toBe(
      'CLOSED'
    )
    expect(identity.readGenerationClosure).toHaveBeenCalledExactlyOnceWith(
      original.intent,
      original.sessionRef
    )
    expect(identity.recordGenerationClosure).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('keeps a lost closure unconfirmed and never reserves or signs a replacement', async () => {
    await textClosureFixture()
    vi.mocked(identity.recordGenerationClosure).mockImplementation(
      async (intent, _session, persist) => {
        await persist(intent)
        throw new Error('Original response unavailable')
      }
    )
    const request = input()
    await service.startNativeChat(request)
    const original = (await waitForClosure(false)).generationClosures![0]
    expect((await service.readNativeChat({ requestId: request.requestId })).closure).toMatchObject({
      state: 'UNCONFIRMED',
      closedAt: null
    })
    await service.startNativeChat(request)
    expect((await store.read())[0].generationClosures).toEqual([original])
    expect(identity.recordGenerationClosure).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('does not sign a new closure when a lost lifecycle is recovered through GET', async () => {
    await textClosureFixture()
    let committed!: GenerationLifecycleReceipt
    vi.mocked(identity.recordGenerationLifecycle).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        committed = lifecycleReceipt(intent, sessionRef)
        throw new Error('Original lifecycle reply lost')
      }
    )
    const request = input()
    await service.startNativeChat(request)
    await waitForLifecycle('NATIVE_TERMINAL', false)
    vi.mocked(identity.readGenerationLifecycle).mockResolvedValue(committed)
    const snapshot = await service.readNativeChat({
      requestId: request.requestId
    })
    expect(snapshot.closure).toBeNull()
    expect(identity.recordGenerationClosure).not.toHaveBeenCalled()
  })
  it.each(['no-activity', 'changed-instance', 'changed-version'] as const)(
    'leaves closure unknown for %s original sources',
    async (failure) => {
      if (failure === 'no-activity') await workflowFixture()
      else await textClosureFixture()
      const report = vi.mocked(identity.recordGenerationLifecycle).getMockImplementation()!
      vi.mocked(identity.recordGenerationLifecycle).mockImplementation(async (...args) => {
        const accepted = await report(...args)
        if (failure === 'changed-instance')
          vi.spyOn(identity, 'currentProof', 'get').mockReturnValue({
            ...identity.currentProof!,
            executionInstanceId: randomUUID()
          })
        if (failure === 'changed-version')
          vi.mocked(identity.readCurrentTask).mockImplementation(async (source) => ({
            ...source,
            state: 'RUNNING',
            version: '4'
          }))
        return accepted
      })
      const request = input()
      await service.startNativeChat(request)
      await waitForLifecycle('NATIVE_TERMINAL')
      await service.shutdown()
      expect(identity.recordGenerationClosure).not.toHaveBeenCalled()
      expect((await store.read())[0].generationClosures).toBeUndefined()
    }
  )
  it('preserves rejected closure and original activity against late facts, stale writes and operation reuse', async () => {
    await textClosureFixture()
    const entered = deferred<void>(),
      release = deferred<void>()
    vi.mocked(identity.recordGenerationClosure).mockImplementation(
      async (intent, sessionRef, persist) => {
        await persist(intent)
        entered.resolve(undefined)
        await release.promise
        return {
          ...closureReceipt(intent, sessionRef),
          state: 'REJECTED',
          errorCode: 'CLOSURE_OPERATIONS_UNRESOLVED',
          generationClosureState: 'UNCONFIRMED',
          taskClosureState: 'UNCONFIRMED',
          closedAt: null,
          version: intent.expectedVersion
        }
      }
    )
    const request = input()
    await service.startNativeChat(request)
    await entered.promise
    const stale = (await store.read())[0]
    release.resolve(undefined)
    const saved = await waitForClosure(),
      closure = saved.generationClosures![0]
    await store.update(stale)
    expect((await store.read())[0].generationClosures).toEqual([closure])
    expect((await service.readNativeChat({ requestId: request.requestId })).closure).toMatchObject({
      state: 'REJECTED',
      closedAt: null
    })
    expect(identity.readGenerationClosure).not.toHaveBeenCalled()
    await expect(
      store.recordGenerationClosureReceipt(
        saved.operationId,
        closureReceipt(closure.intent, closure.sessionRef)
      )
    ).rejects.toThrow('cannot be replaced')
    await expect(
      store.update({
        ...saved,
        generationClosures: [
          {
            ...closure,
            intent: { ...closure.intent, operationId: randomUUID() }
          }
        ]
      })
    ).rejects.toThrow('atomic update entry')
    const duplicate = await store.reserveGenerationClosure(saved.operationId, {
      ...closure,
      receipt: null,
      intent: { ...closure.intent, operationId: randomUUID() }
    })
    expect(duplicate).toEqual({ entry: closure, fresh: false })
    const other = (await store.read())[0]
    await expect(
      service.execute('prepare', {
        requestId: closure.intent.operationId,
        clientTaskId: other.clientTaskId
      })
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
    expect(identity.recordGenerationClosure).toHaveBeenCalledTimes(1)
  })
  it('rejects any closure detached from original owner, preparation, session, accepted terminal or complete activity', async () => {
    await textClosureFixture()
    await service.startNativeChat(input())
    const saved = await waitForClosure(),
      original = saved.generationClosures![0],
      base = { ...original, receipt: null }
    for (const change of [
      { taskId: randomUUID() },
      { generation: '2' },
      { expectedVersion: '4' },
      { preparationOperationId: randomUUID() },
      { lifecycleOperationId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { nativeThreadId: 'other' },
      {
        nativeTurnId: 'other',
        activityEvidence: {
          ...original.intent.activityEvidence,
          nativeTurnId: 'other'
        }
      },
      {
        nativeResult: 'FAILED',
        activityEvidence: {
          ...original.intent.activityEvidence,
          nativeResult: 'FAILED'
        }
      },
      {
        activityEvidence: {
          ...original.intent.activityEvidence,
          digest: 'b'.repeat(64)
        }
      },
      {
        activityEvidence: {
          ...original.intent.activityEvidence,
          observedItemCount: 2
        }
      },
      { operationId: saved.chatWorkflow!.claimOperationId }
    ])
      expect(
        localThreadOwnerSchema.safeParse({
          ...saved,
          generationClosures: [{ ...base, intent: { ...original.intent, ...change } }]
        }).success
      ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...saved,
        generationClosures: [{ ...base, sessionRef: randomUUID() }]
      }).success
    ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...saved,
        generationLifecycles: saved.generationLifecycles!.map((entry) => ({
          ...entry,
          receipt: null
        }))
      }).success
    ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...saved,
        generationClosures: [
          base,
          { ...base, intent: { ...base.intent, operationId: randomUUID() } }
        ]
      }).success
    ).toBe(false)
    await expect(
      store.add({ ...owner(), operationId: original.intent.operationId })
    ).rejects.toThrow()
    expect(await store.read()).toHaveLength(1)
  })

  async function multiWorkflowFixture(): Promise<void> {
    await workflowFixture()
    vi.mocked(identity.prepareGeneration).mockImplementation(async (input, persist) => {
      const intent: DesktopGenerationIntent = {
        ...input,
        schemaVersion: 1,
        executionInstanceId: identity.currentProof!.executionInstanceId
      }
      const prior = (await store.read())[0].generationClosures?.at(-1)
      await persist(intent)
      const issuedAt = new Date().toISOString()
      return {
        ...generationReceipt(intent),
        state: 'PREPARED',
        errorCode: null,
        httpStatus: 200,
        version: (BigInt(input.expectedVersion) + 1n).toString(),
        preparation: {
          generation: (BigInt(input.resumeFromGeneration ?? '0') + 1n).toString(),
          ...(input.resumeFromGeneration
            ? { predecessorClosureOperationId: prior!.intent.operationId }
            : {}),
          bindingId: randomUUID(),
          credentialId: randomUUID(),
          credentialDeliveryId: randomUUID(),
          credentialState: 'ISSUING',
          lease: {
            id: randomUUID(),
            sequence: '1',
            issuedAt,
            expiresAt: new Date(Date.parse(issuedAt) + 300_000).toISOString()
          }
        }
      }
    })
    vi.mocked(identity.readCurrentTask).mockImplementation(async (original) => {
      const local = (await store.read()).find((entry) => entry.receipt?.taskId === original.taskId)!
      const prepared = local.generationOperations?.at(-1)?.receipt
      const closure = local.generationClosures?.find(
        (entry) => entry.intent.preparationOperationId === prepared?.operationId
      )?.receipt
      return {
        ...original,
        version:
          closure?.state === 'ACCEPTED' ? closure.version : (prepared?.version ?? original.version),
        state: closure?.state === 'ACCEPTED' ? 'CLOSED' : 'READY'
      }
    })
    vi.spyOn(native, 'resume').mockImplementation(async (options) => {
      options.requireCurrent()
      expect(options.signal.aborted).toBe(false)
      expect(options.prior).toEqual(
        nativeChatContinuationSource(
          (await store.read())[0],
          options.bootstrap.intent.creationOperationId
        ).prior
      )
      return options.nativeThreadId
    })
    vi.mocked(native.turn).mockImplementation(async (nativeThreadId, _source, turn) => {
      const id = randomUUID()
      await turn.onKnownTurn(id)
      const items = [
        { id: randomUUID(), type: 'userMessage' as const },
        { id: randomUUID(), type: 'agentMessage' as const }
      ]
      const observedItems: Array<[string, 'agentMessage']> = [[items[1].id, 'agentMessage']]
      const fields = {
        profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1' as const,
        nativeThreadId,
        nativeTurnId: id,
        nativeResult: 'COMPLETED' as const
      }
      const activity = {
        schemaVersion: 1 as const,
        ...fields,
        itemCount: 2,
        observedItemCount: 1,
        digest: createHash('sha256')
          .update(JSON.stringify({ ...fields, items, observedItems }), 'utf8')
          .digest('hex')
      }
      const activitySnapshot = nativeTextActivitySnapshotSchema.parse({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_TEXT_SNAPSHOT_V1',
        activity,
        items,
        observedItems
      })
      turn.onTerminal()
      return {
        id,
        status: 'completed',
        activityEvidence: activity,
        activitySnapshot
      }
    })
  }
  async function waitForClosures(count: number): Promise<LocalThreadOwner> {
    for (let i = 0; i < 200; i++) {
      const current = (await store.read())[0]
      if (
        current.generationClosures?.filter((entry) => entry.receipt?.state === 'ACCEPTED')
          .length === count
      )
        return current
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('Expected all original closures')
  }
  const followup = (
    workflowRequestId: string
  ): { requestId: string; workflowRequestId: string; text: string } => ({
    requestId: randomUUID(),
    workflowRequestId,
    text: 'explicit next employee input'
  })

  it('executes three workflows on one permanent task and native thread with each original bootstrap/preparation/claim/turn', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    const original = await waitForClosures(1)
    const second = followup(first.requestId)
    expect(await service.continueNativeChat(second)).toMatchObject({
      requestId: second.requestId,
      clientTaskId: original.clientTaskId,
      phase: 'COMPLETED'
    })
    const afterSecond = await waitForClosures(2)
    const third = followup(second.requestId)
    expect(await service.continueNativeChat(third)).toMatchObject({
      requestId: third.requestId,
      clientTaskId: original.clientTaskId,
      phase: 'COMPLETED'
    })
    const saved = await waitForClosures(3)
    expect(await store.read()).toHaveLength(1)
    expect(saved.receipt).toEqual(original.receipt)
    expect(saved.bootstrap).toEqual(original.bootstrap)
    expect(saved.nativeThreadId).toBe(original.nativeThreadId)
    expect(saved.chatWorkflow).toEqual(original.chatWorkflow)
    expect(saved.generationOperations?.[0]).toEqual(original.generationOperations![0])
    expect(saved.nativeTurns?.[0]).toEqual(original.nativeTurns![0])
    expect(saved.chatContinuations?.[0]).toEqual(afterSecond.chatContinuations![0])
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
    for (const fn of [
      identity.prepareNativeThreadBootstrap,
      identity.prepareGeneration,
      identity.issueCredential,
      identity.claimCredential,
      native.turn
    ])
      expect(fn).toHaveBeenCalledTimes(3)
    expect(native.resume).toHaveBeenCalledTimes(2)
    expect(vi.mocked(native.resume).mock.calls.map(([entry]) => entry.prior.length)).toEqual([1, 2])
    expect(
      vi.mocked(native.turn).mock.calls.map(([, source]) => source.intent.creationOperationId)
    ).toEqual([first.requestId, second.requestId, third.requestId])
    expect(saved.nativeTurns?.map((entry) => entry.intent.preparationOperationId)).toEqual(
      saved.generationOperations?.map((entry) => entry.intent.operationId)
    )
    expect(saved.credentialOperations?.map((entry) => entry.materialState)).toEqual([
      undefined,
      'CONSUMED',
      undefined,
      'CONSUMED',
      undefined,
      'CONSUMED'
    ])
    const history = await service.readNativeChatHistory({
      requestId: second.requestId
    })
    expect(history.clientTaskId).toBe(original.clientTaskId)
    expect(history.snapshots.map((entry) => entry.requestId)).toEqual([
      first.requestId,
      second.requestId,
      third.requestId
    ])
    expect(history.snapshots.every((entry) => entry.closure?.state === 'CLOSED')).toBe(true)
    expect(native.turn).toHaveBeenCalledTimes(3)
    expect(native.resume).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(history)).not.toMatch(
      /bootstrap|preparationOperationId|sessionRef|activitySnapshot|digest|sk-workflow/
    )
    const snapshot = await service.readNativeChat({
      requestId: second.requestId
    })
    expect(snapshot).toMatchObject({
      requestId: second.requestId,
      nativeTurnId: saved.nativeTurns![1].nativeTurnId,
      closure: { state: 'CLOSED' }
    })
    expect(await service.listNativeChats()).toEqual([
      await service.readNativeChat({ requestId: third.requestId })
    ])
    expect(JSON.stringify(snapshot)).not.toMatch(
      /bootstrap|preparationOperationId|sessionRef|activitySnapshot|digest|sk-workflow/
    )
  })
  it('acknowledges a durable successor reservation while its native turn is still pending', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    const original = vi.mocked(native.turn).getMockImplementation()!
    vi.mocked(native.turn).mockImplementationOnce(async (...args) => {
      await blocked
      return original(...args)
    })
    const next = followup(first.requestId)
    try {
      const reservation = await service.launchNativeChatContinuation(next)
      expect(reservation).toMatchObject({
        requestId: next.requestId,
        nativeTurnId: null
      })
      expect((await store.read())[0].chatContinuations?.at(-1)?.workflow.requestId).toBe(
        next.requestId
      )
    } finally {
      release()
    }
    await waitForClosures(2)
    await service.launchNativeChatContinuation(next)
    expect(native.turn).toHaveBeenCalledTimes(2)
  })
  it('replays either original or later input as read-only metadata before and after Main restart', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    const second = followup(first.requestId)
    await service.continueNativeChat(second)
    await waitForClosures(2)
    const saved = (await store.read())[0]
    await service.startNativeChat(first)
    await service.continueNativeChat(second)
    await expect(
      service.continueNativeChat({ ...second, text: 'different input' })
    ).rejects.toThrow()
    await expect(
      service.continueNativeChat({
        ...second,
        workflowRequestId: randomUUID()
      })
    ).rejects.toThrow()
    expect((await store.read())[0]).toEqual(saved)
    await service.shutdown()
    const afterShutdown = (await store.read())[0]
    service = new EnterpriseTaskService(
      new EnterpriseThreadOwnerStore(root, secrets),
      native,
      identity,
      verifySession,
      { currentGenerationSelection }
    )
    service.updateSession({ ...session, sessionRef: randomUUID() })
    await service.startNativeChat(first)
    await service.continueNativeChat(second)
    expect((await store.read())[0]).toEqual(afterShutdown)
    expect(native.resume).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(2)
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(2)
  })
  it('reserves only one concurrent successor and never branches from a stale predecessor', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    const a = followup(first.requestId),
      b = followup(first.requestId)
    const results = await Promise.allSettled([
      service.continueNativeChat(a),
      service.continueNativeChat(b)
    ])
    expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected'])
    await waitForClosures(2)
    await expect(service.continueNativeChat(followup(first.requestId))).rejects.toThrow()
    expect((await store.read())[0].chatContinuations).toHaveLength(1)
    expect(native.resume).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(2)
  })
  it('rejects legacy closure without its original durable snapshot before reserving a continuation or bootstrap', async () => {
    const saved = await closedOwnerForContinuation()
    await expect(service.continueNativeChat(followup(saved.operationId))).rejects.toThrow()
    expect((await store.read())[0].chatContinuations).toBeUndefined()
    expect(identity.prepareNativeThreadBootstrap).toHaveBeenCalledTimes(1)
  })
  it.each(['bootstrap', 'resume'] as const)(
    'retains the original %s unknown tombstone and observes replay without another attempt',
    async (failure) => {
      await multiWorkflowFixture()
      const first = input()
      await service.startNativeChat(first)
      await waitForClosures(1)
      if (failure === 'bootstrap') {
        const original = vi.mocked(identity.prepareNativeThreadBootstrap).getMockImplementation()!
        vi.mocked(identity.prepareNativeThreadBootstrap).mockImplementationOnce(
          async (input, persist) => {
            await original(input, persist)
            throw new Error('lost bootstrap acknowledgment')
          }
        )
      } else vi.mocked(native.resume).mockRejectedValueOnce(new Error('unknown original resume'))
      const second = followup(first.requestId)
      expect(await service.continueNativeChat(second)).toMatchObject({
        phase: 'UNKNOWN'
      })
      const saved = (await store.read())[0]
      expect(saved.chatContinuations).toHaveLength(1)
      expect(!!saved.chatContinuations![0].bootstrap?.receipt).toBe(failure !== 'bootstrap')
      await service.continueNativeChat(second)
      await expect(service.continueNativeChat(followup(second.requestId))).rejects.toThrow()
      expect((await store.read())[0]).toEqual(saved)
      expect(identity.prepareNativeThreadBootstrap).toHaveBeenCalledTimes(2)
      expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
      expect(native.turn).toHaveBeenCalledTimes(1)
    }
  )
  it('refuses preparation when the current remote task no longer matches the accepted predecessor', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    vi.mocked(identity.readCurrentTask).mockImplementation(async (source) => ({
      ...source,
      state: 'RUNNING',
      version: '99'
    }))
    expect(await service.continueNativeChat(followup(first.requestId))).toMatchObject({
      phase: 'UNKNOWN'
    })
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
  })
  it('interrupts a resumed workflow on session loss before preparation and never continues it on replay', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    vi.mocked(native.resume).mockImplementationOnce(async (options) => {
      service.updateSession(null)
      options.requireCurrent()
      return options.nativeThreadId
    })
    await expect(service.continueNativeChat(followup(first.requestId))).rejects.toThrow()
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('stops the latest workflow and closes every bootstrap cache under the permanent task', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    const second = followup(first.requestId)
    await service.continueNativeChat(second)
    const saved = await waitForClosures(2)
    await expect(
      service.stopNativeChat({
        requestId: randomUUID(),
        workflowRequestId: first.requestId
      })
    ).rejects.toThrow()
    const stop = {
      requestId: randomUUID(),
      workflowRequestId: second.requestId
    }
    expect(await service.stopNativeChat(stop)).toMatchObject({
      requestId: second.requestId,
      stop: { requestId: stop.requestId }
    })
    expect(
      vi
        .mocked(native.abortCreation)
        .mock.calls.map(([source]) => source.intent.creationOperationId)
    ).toEqual(expect.arrayContaining([first.requestId, second.requestId]))
    await expect(service.continueNativeChat(followup(second.requestId))).rejects.toThrow()
    expect((await store.read())[0].chatContinuations).toHaveLength(1)
    expect((await store.read())[0].receipt).toEqual(saved.receipt)
  })
  it('rejects a resumed foreign native thread before any later preparation or credential request', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    vi.mocked(native.resume).mockResolvedValueOnce(randomUUID())
    expect(await service.continueNativeChat(followup(first.requestId))).toMatchObject({
      phase: 'UNKNOWN'
    })
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(identity.issueCredential).toHaveBeenCalledTimes(1)
    expect(native.abortCreation).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: expect.objectContaining({
          creationOperationId: expect.not.stringMatching(first.requestId)
        })
      })
    )
  })
  it('does not reserve a successor while the original closure acknowledgment remains unknown', async () => {
    await multiWorkflowFixture()
    vi.mocked(identity.recordGenerationClosure).mockImplementation(
      async (intent, _session, persist) => {
        await persist(intent)
        throw new Error('lost acknowledgment')
      }
    )
    const first = input()
    await service.startNativeChat(first)
    await waitForClosure(false)
    await expect(service.continueNativeChat(followup(first.requestId))).rejects.toThrow()
    expect((await store.read())[0].chatContinuations).toBeUndefined()
    expect(identity.prepareNativeThreadBootstrap).toHaveBeenCalledTimes(1)
    expect(native.resume).not.toHaveBeenCalled()
  })
  it('stops an active resumed workflow without reopening any predecessor and retains its actual interrupted result', async () => {
    await multiWorkflowFixture()
    const first = input()
    await service.startNativeChat(first)
    await waitForClosures(1)
    const entered = deferred<void>()
    vi.mocked(native.turn).mockImplementationOnce(async (_thread, _source, turn) => {
      const id = randomUUID()
      await turn.onKnownTurn(id)
      entered.resolve(undefined)
      await new Promise<void>((resolve) => {
        if (turn.signal.aborted) resolve()
        else
          turn.signal.addEventListener('abort', () => resolve(), {
            once: true
          })
      })
      turn.onTerminal()
      return { id, status: 'interrupted' }
    })
    const second = followup(first.requestId),
      running = service.continueNativeChat(second)
    await entered.promise
    const stopped = await service.stopNativeChat({
      requestId: randomUUID(),
      workflowRequestId: second.requestId
    })
    expect(stopped.stop).not.toBeNull()
    await running
    const saved = (await store.read())[0]
    expect(saved.nativeTurns).toHaveLength(2)
    expect(saved.nativeTurns![0].state).toBe('COMPLETED')
    expect(saved.nativeTurns![1].state).toBe('INTERRUPTED')
    expect(saved.chatStop!.workflowRequestId).toBe(second.requestId)
    expect(
      vi
        .mocked(native.abortCreation)
        .mock.calls.map(([source]) => source.intent.creationOperationId)
    ).toEqual(expect.arrayContaining([first.requestId, second.requestId]))
    expect(native.turn).toHaveBeenCalledTimes(2)
  })
  it.each([
    ['generationOperations', 128],
    ['credentialOperations', 127],
    ['credentialCleanups', 128],
    ['nativeTurns', 128],
    ['generationLifecycles', 255],
    ['generationClosures', 128],
    ['chatContinuations', 63]
  ] as const)(
    'preflights %s count capacity before admitting another pure-text workflow',
    async (field, count) => {
      const saved = await closedOwnerForContinuation()
      const current = {
        ...saved,
        [field]: Array.from({ length: count }, () =>
          field === 'chatContinuations' ? continuationFor(saved) : {}
        )
      } as LocalThreadOwner
      expect(() => requireNativeChatContinuationCapacity(current)).toThrow('OWNER_UNAVAILABLE')
      expect(() => requireNativeChatContinuationCapacity(saved)).not.toThrow()
    }
  )

  function continuationFor(saved: LocalThreadOwner): NativeChatContinuation {
    const closure = saved.generationClosures![0]
    return {
      workflow: {
        ...saved.chatWorkflow!,
        requestId: randomUUID(),
        sessionRef: randomUUID(),
        textHash: nativeChatTextHash('explicit second input'),
        preparationOperationId: randomUUID(),
        issueOperationId: randomUUID(),
        claimOperationId: randomUUID(),
        turnOperationId: randomUUID()
      },
      predecessor: {
        workflowRequestId: saved.operationId,
        generation: '1',
        closureOperationId: closure.intent.operationId,
        taskVersion: closure.receipt!.version
      }
    }
  }
  async function closedOwnerForContinuation(): Promise<LocalThreadOwner> {
    await textClosureFixture()
    await service.startNativeChat(input())
    return waitForClosure()
  }
  function continuationSource(
    saved: LocalThreadOwner,
    next: NativeChatContinuation
  ): {
    intent: NativeThreadBootstrapIntent
    receipt: NativeThreadBootstrapConfig
  } {
    const intent = {
      ...saved.bootstrap!.intent,
      creationOperationId: next.workflow.requestId,
      sessionRef: next.workflow.sessionRef,
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'b'.repeat(64)
    }
    const receipt: NativeThreadBootstrapConfig = {
      ...saved.bootstrap!.receipt!,
      ...intent,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
      authVersion: '2',
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 59_000).toISOString()
    }
    return { intent, receipt }
  }
  it('atomically appends only explicit next input after accepted closure and preserves the original task across reload', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved)
    expect(await store.reserveNativeChatContinuation(saved.operationId, next)).toEqual({
      entry: next,
      fresh: true
    })
    const reloaded = new EnterpriseThreadOwnerStore(root, secrets)
    expect((await reloaded.read())[0]).toEqual({
      ...saved,
      chatContinuations: [next]
    })
    expect(await reloaded.reserveNativeChatContinuation(saved.operationId, next)).toEqual({
      entry: next,
      fresh: false
    })
    await store.update(saved) // A stale control observation cannot erase the newly reserved input.
    expect((await store.read())[0].chatContinuations).toEqual([next])
    await service.readNativeChat({ requestId: saved.operationId })
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(identity.createTask).toHaveBeenCalledTimes(1)
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
  })
  it('permits only one concurrent successor for an accepted predecessor; same-ID replay is observation only', async () => {
    const saved = await closedOwnerForContinuation(),
      a = continuationFor(saved),
      b = continuationFor(saved)
    const results = await Promise.allSettled([
      store.reserveNativeChatContinuation(saved.operationId, a),
      store.reserveNativeChatContinuation(saved.operationId, b)
    ])
    expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected'])
    const current = (await store.read())[0]
    expect(current.chatContinuations).toHaveLength(1)
    expect(
      await store.reserveNativeChatContinuation(saved.operationId, current.chatContinuations![0])
    ).toMatchObject({ fresh: false })
  })
  it.each(['missing', 'unknown', 'rejected'] as const)(
    'rejects %s closure as a continuation source without creating any new effect',
    async (state) => {
      const saved = await closedOwnerForContinuation(),
        next = continuationFor(saved)
      const changed = structuredClone(saved)
      if (state === 'missing') changed.generationClosures = []
      else if (state === 'unknown') changed.generationClosures![0].receipt = null
      else {
        const entry = changed.generationClosures![0]
        entry.receipt = {
          ...entry.receipt!,
          state: 'REJECTED',
          errorCode: 'CLOSURE_SOURCE_UNAVAILABLE',
          generationClosureState: 'UNCONFIRMED',
          taskClosureState: 'UNCONFIRMED',
          closedAt: null,
          version: entry.intent.expectedVersion
        }
      }
      expect(localThreadOwnerSchema.safeParse(changed).success).toBe(true)
      expect(
        localThreadOwnerSchema.safeParse({
          ...changed,
          chatContinuations: [next]
        }).success
      ).toBe(false)
      expect(native.turn).toHaveBeenCalledTimes(1)
    }
  )
  it('rejects changed original input, wrong closure/version/generation, reordered history and every reserved-ID collision', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved)
    for (const predecessor of [
      { ...next.predecessor, workflowRequestId: randomUUID() },
      { ...next.predecessor, closureOperationId: randomUUID() },
      { ...next.predecessor, generation: '2' },
      { ...next.predecessor, taskVersion: '99' }
    ])
      await expect(
        store.reserveNativeChatContinuation(saved.operationId, {
          ...next,
          predecessor
        })
      ).rejects.toThrow()
    for (const id of [
      saved.operationId,
      saved.chatWorkflow!.issueOperationId,
      saved.generationClosures![0].intent.operationId
    ])
      await expect(
        store.reserveNativeChatContinuation(saved.operationId, {
          ...next,
          workflow: { ...next.workflow, requestId: id }
        })
      ).rejects.toThrow()
    await store.reserveNativeChatContinuation(saved.operationId, next)
    await expect(
      store.reserveNativeChatContinuation(saved.operationId, {
        ...next,
        workflow: {
          ...next.workflow,
          textHash: nativeChatTextHash('different input')
        }
      })
    ).rejects.toThrow('cannot be changed')
    await expect(
      store.update({
        ...(await store.read())[0],
        chatContinuations: [{ ...next, predecessor: { ...next.predecessor, taskVersion: '9' } }]
      })
    ).rejects.toThrow('atomic update entry')
    await expect(
      store.reserveNativeChatContinuation(saved.operationId, continuationFor(saved))
    ).rejects.toThrow()
    expect((await store.read())[0].chatContinuations).toEqual([next])
  })
  it('reserves continuation IDs globally across other permanent owners and rejects stale attempts to attach a follow-up directly', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved)
    await expect(store.update({ ...saved, chatContinuations: [next] })).rejects.toThrow(
      'atomic update entry'
    )
    await store.reserveNativeChatContinuation(saved.operationId, next)
    for (const operationId of [next.workflow.requestId, ...nativeChatStepIds(next.workflow)])
      await expect(store.add({ ...owner(), operationId })).rejects.toThrow()
    expect(await store.read()).toHaveLength(1)
    await expect(
      service.execute('prepare', {
        requestId: next.workflow.preparationOperationId,
        clientTaskId: saved.clientTaskId
      })
    ).resolves.toMatchObject({ ok: false, code: 'INVALID_REQUEST' })
    expect(identity.prepareGeneration).toHaveBeenCalledTimes(1)
  })
  it('retains fresh session/configuration in a separate original operation, with immutable original creation and GET-only replay', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved),
      source = continuationSource(saved, next)
    await store.reserveNativeChatContinuation(saved.operationId, next)
    await expect(
      store.recordNativeChatContinuationBootstrap(
        saved.operationId,
        next.workflow.requestId,
        source.receipt
      )
    ).rejects.toThrow('intent unavailable')
    expect(
      await store.reserveNativeChatContinuationBootstrap(
        saved.operationId,
        next.workflow.requestId,
        { intent: source.intent, receipt: null }
      )
    ).toMatchObject({ fresh: true })
    await store.recordNativeChatContinuationBootstrap(
      saved.operationId,
      next.workflow.requestId,
      source.receipt
    )
    expect(
      await store.reserveNativeChatContinuationBootstrap(
        saved.operationId,
        next.workflow.requestId,
        { intent: source.intent, receipt: null }
      )
    ).toEqual({ source, fresh: false })
    await store.recordNativeChatContinuationBootstrap(
      saved.operationId,
      next.workflow.requestId,
      source.receipt
    )
    await expect(
      store.recordNativeChatContinuationBootstrap(saved.operationId, next.workflow.requestId, {
        ...source.receipt,
        authVersion: '3'
      })
    ).rejects.toThrow('cannot be replaced')
    await expect(
      store.reserveNativeChatContinuationBootstrap(saved.operationId, next.workflow.requestId, {
        intent: { ...source.intent, executionInstanceId: randomUUID() },
        receipt: null
      })
    ).rejects.toThrow('cannot be reassigned')
    const current = (await store.read())[0]
    expect(current.bootstrap).toEqual(saved.bootstrap)
    expect(current.chatContinuations).toEqual([{ ...next, bootstrap: source }])
    await store.update(saved)
    expect((await store.read())[0].chatContinuations![0].bootstrap).toEqual(source)
  })
  it('rejects changed owner/configuration binding and requires a null original observation before a configuration receipt', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved),
      source = continuationSource(saved, next)
    await store.reserveNativeChatContinuation(saved.operationId, next)
    await expect(
      store.reserveNativeChatContinuationBootstrap(
        saved.operationId,
        next.workflow.requestId,
        source
      )
    ).rejects.toThrow('intent must precede')
    for (const field of [
      'creationOperationId',
      'clientTaskId',
      'enterpriseId',
      'sessionRef',
      'subjectId'
    ] as const) {
      const intent = {
        ...source.intent,
        [field]: field === 'subjectId' ? '8' : randomUUID()
      }
      await expect(
        store.reserveNativeChatContinuationBootstrap(saved.operationId, next.workflow.requestId, {
          intent,
          receipt: null
        })
      ).rejects.toThrow()
    }
    await store.reserveNativeChatContinuationBootstrap(saved.operationId, next.workflow.requestId, {
      intent: source.intent,
      receipt: null
    })
    for (const receipt of [
      { ...source.receipt, sessionRef: randomUUID() },
      { ...source.receipt, serviceId: 'other-service' },
      { ...source.receipt, gatewayId: 'other-gateway' },
      {
        ...source.receipt,
        inferenceBaseUrl: 'https://other.fixture.invalid/v1'
      }
    ])
      await expect(
        store.recordNativeChatContinuationBootstrap(
          saved.operationId,
          next.workflow.requestId,
          receipt
        )
      ).rejects.toThrow()
    expect((await store.read())[0].chatContinuations![0].bootstrap!.receipt).toBeNull()
  })
  it('accepts the exact later preparation and selects the fresh auth scope for its own turn without rewriting generation one', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved),
      source = continuationSource(saved, next)
    await store.reserveNativeChatContinuation(saved.operationId, next)
    await store.reserveNativeChatContinuationBootstrap(saved.operationId, next.workflow.requestId, {
      intent: source.intent,
      receipt: null
    })
    await store.recordNativeChatContinuationBootstrap(
      saved.operationId,
      next.workflow.requestId,
      source.receipt
    )
    const original = saved.generationOperations![0]
    if (original.receipt?.state !== 'PREPARED') throw new Error('Fixture preparation missing')
    const intent: DesktopGenerationIntent = {
      ...original.intent,
      operationId: next.workflow.preparationOperationId,
      expectedVersion: next.predecessor.taskVersion,
      executionInstanceId: source.intent.executionInstanceId,
      resumeFromGeneration: '1'
    }
    const receipt: DesktopGenerationReceipt = {
      ...original.receipt,
      operationId: intent.operationId,
      expectedVersion: intent.expectedVersion,
      version: (BigInt(intent.expectedVersion) + 1n).toString(),
      sessionRef: next.workflow.sessionRef,
      executionInstanceId: intent.executionInstanceId,
      bodyHash: desktopGenerationBodyHash(intent),
      preparation: {
        ...original.receipt.preparation,
        generation: '2',
        predecessorClosureOperationId: next.predecessor.closureOperationId,
        bindingId: randomUUID(),
        credentialId: randomUUID(),
        credentialDeliveryId: randomUUID(),
        lease: { ...original.receipt.preparation.lease, id: randomUUID() }
      }
    }
    let current = (await store.read())[0]
    const preparation = {
      intent,
      sessionRef: next.workflow.sessionRef,
      receipt
    }
    await store.update({
      ...current,
      generationOperations: [...current.generationOperations!, preparation]
    })
    current = (await store.read())[0]
    expect(current.generationOperations).toHaveLength(2)
    const credentials = saved.credentialOperations!.map((entry) => {
      const control: DesktopCredentialIntent = {
        ...entry.intent,
        operationId:
          entry.intent.action === 'ISSUE'
            ? next.workflow.issueOperationId
            : next.workflow.claimOperationId,
        preparationOperationId: intent.operationId,
        executionInstanceId: intent.executionInstanceId,
        expectedVersion: receipt.version
      }
      if (entry.receipt?.state !== 'ACCEPTED') throw new Error('Fixture claim missing')
      return {
        ...entry,
        intent: control,
        sessionRef: next.workflow.sessionRef,
        delivery: entry.delivery
          ? { ...entry.delivery, operationId: control.operationId }
          : undefined,
        receipt: {
          ...entry.receipt,
          ...control,
          profile: entry.receipt.profile,
          sessionRef: next.workflow.sessionRef,
          bodyHash: desktopCredentialBodyHash(control),
          version: control.expectedVersion,
          credential: {
            ...entry.receipt.credential,
            id: receipt.preparation.credentialId,
            deliveryId: receipt.preparation.credentialDeliveryId
          }
        }
      }
    })
    // Complete material records here are schema fixtures, never a second real ISSUE/CLAIM.
    const priorTurn = saved.nativeTurns![0],
      nativeTurnId = randomUUID()
    const laterTurn = {
      ...priorTurn,
      intent: {
        ...priorTurn.intent,
        operationId: next.workflow.turnOperationId,
        preparationOperationId: intent.operationId,
        claimOperationId: next.workflow.claimOperationId,
        sessionRef: next.workflow.sessionRef,
        executionInstanceId: intent.executionInstanceId,
        authVersion: source.receipt.authVersion
      },
      nativeTurnId,
      activityEvidence: { ...priorTurn.activityEvidence!, nativeTurnId },
      confirmations: []
    }
    const complete = {
      ...current,
      credentialOperations: [...current.credentialOperations!, ...credentials],
      nativeTurns: [...current.nativeTurns!, laterTurn]
    }
    expect(localThreadOwnerSchema.parse(complete)).toMatchObject({
      clientTaskId: saved.clientTaskId
    })
    for (const field of ['bindingId', 'credentialId', 'credentialDeliveryId'] as const)
      expect(
        localThreadOwnerSchema.safeParse({
          ...current,
          generationOperations: [
            original,
            {
              ...preparation,
              receipt: {
                ...receipt,
                preparation: {
                  ...receipt.preparation,
                  [field]: original.receipt.preparation[field]
                }
              }
            }
          ]
        }).success
      ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...current,
        generationOperations: [
          original,
          {
            ...preparation,
            receipt: {
              ...receipt,
              preparation: {
                ...receipt.preparation,
                lease: original.receipt.preparation.lease
              }
            }
          }
        ]
      }).success
    ).toBe(false)
    const terminalIntent: GenerationLifecycleIntent = {
      ...saved.generationLifecycles![0].intent,
      operationId: randomUUID(),
      generation: '2',
      preparationOperationId: intent.operationId,
      executionInstanceId: intent.executionInstanceId,
      nativeTurnId
    }
    const closureIntent: GenerationClosureIntent = {
      ...saved.generationClosures![0].intent,
      operationId: randomUUID(),
      generation: '2',
      expectedVersion: receipt.version,
      preparationOperationId: intent.operationId,
      lifecycleOperationId: terminalIntent.operationId,
      executionInstanceId: intent.executionInstanceId,
      nativeTurnId,
      activityEvidence: laterTurn.activityEvidence
    }
    const third = {
      workflow: {
        ...next.workflow,
        requestId: randomUUID(),
        preparationOperationId: randomUUID(),
        issueOperationId: randomUUID(),
        claimOperationId: randomUUID(),
        turnOperationId: randomUUID()
      },
      predecessor: {
        workflowRequestId: next.workflow.requestId,
        generation: '2',
        closureOperationId: closureIntent.operationId,
        taskVersion: (BigInt(receipt.version) + 1n).toString()
      }
    }
    const closedSecond = {
      ...complete,
      generationLifecycles: [
        ...complete.generationLifecycles!,
        {
          intent: terminalIntent,
          sessionRef: next.workflow.sessionRef,
          receipt: lifecycleReceipt(terminalIntent, next.workflow.sessionRef)
        }
      ],
      generationClosures: [
        ...complete.generationClosures!,
        {
          intent: closureIntent,
          sessionRef: next.workflow.sessionRef,
          receipt: closureReceipt(closureIntent, next.workflow.sessionRef)
        }
      ]
    }
    expect(
      localThreadOwnerSchema.safeParse({
        ...closedSecond,
        chatContinuations: [...closedSecond.chatContinuations!, third]
      }).success
    ).toBe(true)
    expect(
      localThreadOwnerSchema.safeParse({
        ...closedSecond,
        chatContinuations: [third, ...closedSecond.chatContinuations!]
      }).success
    ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...complete,
        nativeTurns: [
          priorTurn,
          {
            ...laterTurn,
            intent: {
              ...laterTurn.intent,
              authVersion: saved.bootstrap!.receipt!.authVersion
            }
          }
        ]
      }).success
    ).toBe(false)
    for (const changed of [
      { ...preparation, intent: { ...intent, resumeFromGeneration: null } },
      {
        ...preparation,
        receipt: {
          ...receipt,
          preparation: {
            ...receipt.preparation,
            predecessorClosureOperationId: randomUUID()
          }
        }
      },
      { ...preparation, intent: { ...intent, expectedVersion: '1' } }
    ])
      expect(
        localThreadOwnerSchema.safeParse({
          ...current,
          generationOperations: [original, changed]
        }).success
      ).toBe(false)
    expect((await store.read())[0].generationOperations![0]).toEqual(original)
  })
  it('binds stop to the actual later workflow and forbids adding another input after a task stop', async () => {
    const saved = await closedOwnerForContinuation(),
      next = continuationFor(saved)
    await store.reserveNativeChatContinuation(saved.operationId, next)
    const stop = {
      schemaVersion: 1 as const,
      profile: 'MAIN_NATIVE_CHAT_STOP_V1' as const,
      requestId: randomUUID(),
      workflowRequestId: next.workflow.requestId,
      sessionRef: next.workflow.sessionRef,
      cleanupOperationId: randomUUID(),
      requestedAt: new Date().toISOString()
    }
    expect(await store.requestNativeChatStop(saved.operationId, stop)).toEqual({
      intent: stop,
      fresh: true
    })
    await expect(
      store.reserveNativeChatContinuation(saved.operationId, continuationFor(saved))
    ).rejects.toThrow('Stopped task')
    const current = (await store.read())[0]
    expect(current.chatStop).toEqual(stop)
    expect(
      localThreadOwnerSchema.safeParse({
        ...current,
        chatStop: { ...stop, requestId: next.workflow.turnOperationId }
      }).success
    ).toBe(false)
    expect(
      localThreadOwnerSchema.safeParse({
        ...current,
        chatStop: { ...stop, workflowRequestId: randomUUID() }
      }).success
    ).toBe(false)
  })
})
