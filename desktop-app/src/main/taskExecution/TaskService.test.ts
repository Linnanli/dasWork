// @vitest-environment node
// Historical V1 observations/cleanup. V3 execution is covered by SessionTaskService.test.ts.
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm, symlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThreadOwnerStore, type LocalThreadOwner } from './ThreadOwnerStore'
import { NativeThreadHost } from './NativeThreadHost'
import { ExecutionIdentity } from './ExecutionIdentity'
import { LegacyTaskService as TaskService } from './LegacyTaskService'
import { TaskService as SessionTaskService } from './TaskService'
import { nativeChatTextHash } from './NativeChatWorkflow'
import type { PrivateSession } from '../auth/SessionStore'
import type { DesktopTaskInput, DesktopTaskReceipt } from './DesktopTaskProof'
import {
  desktopGenerationBodyHash,
  type DesktopGenerationIntent,
  type DesktopGenerationReceipt
} from './DesktopGenerationProof'
import {
  desktopCredentialBodyHash,
  type DesktopCredentialIntent,
  type DesktopCredentialReceipt
} from './DesktopCredentialProof'
import {
  desktopCredentialCleanupBodyHash,
  type DesktopCredentialCleanupIntent,
  type DesktopCredentialCleanupReceipt
} from './DesktopCredentialCleanupProof'
import {
  generationLifecycleBodyHash,
  type GenerationLifecycleIntent,
  type GenerationLifecycleReceipt
} from './GenerationLifecycle'
const secrets = {
  isEncryptionAvailable: () => true,
  encryptString: (v: string) => Buffer.from(v),
  decryptString: (v: Buffer) => v.toString()
}
let root: string,
  store: ThreadOwnerStore,
  native: NativeThreadHost,
  identity: ExecutionIdentity,
  service: TaskService,
  session: PrivateSession
const verifySession = vi.fn<() => Promise<boolean>>()
const receipt = (input: DesktopTaskInput): DesktopTaskReceipt => ({
  schemaVersion: 1,
  ...input,
  taskId: randomUUID(),
  enterpriseId: session.enterpriseId,
  createdSessionRef: session.sessionRef,
  createdInstanceId: identity.currentProof!.executionInstanceId,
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
  root = await mkdtemp(join(tmpdir(), 'daswork-legacy-retirement-'))
  store = new ThreadOwnerStore(root, secrets)
  native = new NativeThreadHost(root)
  identity = new ExecutionIdentity({ allowLoopback: true })
  session = {
    baseUrl: 'http://127.0.0.1:9',
    token: 'unit-session',
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    user: { id: '7', login: 'owner', name: 'Owner', role: 'EMPLOYEE', state: 'ACTIVE', version: 1 }
  }
  verifySession.mockReset().mockResolvedValue(true)
  service = new TaskService(store, native, identity, verifySession)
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
  for (const name of [
    'createTask',
    'prepareGeneration',
    'issueCredential',
    'claimCredential',
    'prepareNativeThreadBootstrap'
  ] as const)
    vi.spyOn(identity, name).mockRejectedValue(new Error('Retired write'))
  vi.spyOn(identity, 'readTaskOperation').mockRejectedValue(new Error('Original operation unknown'))
  vi.spyOn(identity, 'readCurrentTask').mockImplementation(async (original) => original)
  vi.spyOn(identity, 'readCredentialOperation').mockRejectedValue(
    new Error('Original credential unknown')
  )
  vi.spyOn(identity, 'recordGenerationLifecycle').mockImplementation(
    async (intent, sessionRef, persist) => {
      await persist(intent)
      return lifecycleReceipt(intent, sessionRef)
    }
  )
  vi.spyOn(identity, 'readGenerationLifecycle').mockRejectedValue(
    new Error('Original lifecycle unknown')
  )
  vi.spyOn(identity, 'readGenerationClosure').mockRejectedValue(
    new Error('Original closure unknown')
  )
  vi.spyOn(native, 'start').mockRejectedValue(new Error('Retired native creation'))
  vi.spyOn(native, 'turn').mockRejectedValue(new Error('Retired native turn'))
  vi.spyOn(native, 'read').mockResolvedValue(undefined)
  vi.spyOn(native, 'abortCreation').mockResolvedValue(undefined)
})
afterEach(async () => {
  await service.shutdown()
  await identity.shutdown()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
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
// Seed an already saved historical journal. No retired production create/issue/claim method is used.
async function savedOwner(workflow = false): Promise<LocalThreadOwner> {
  const original = { ...owner(), nativeThreadId: randomUUID() }
  original.receipt = receipt({
    operationId: original.operationId,
    clientTaskId: original.clientTaskId,
    nativeThreadId: original.nativeThreadId
  })
  const intent: DesktopGenerationIntent = {
    schemaVersion: 1,
    operationId: randomUUID(),
    taskId: original.receipt.taskId,
    expectedVersion: '1',
    nativeThreadId: original.nativeThreadId,
    executionInstanceId: identity.currentProof!.executionInstanceId,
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
  const issuedAt = new Date().toISOString()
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
        issuedAt,
        expiresAt: new Date(Date.parse(issuedAt) + 300_000).toISOString()
      }
    }
  }
  const issue: DesktopCredentialIntent = {
    schemaVersion: 1,
    operationId: randomUUID(),
    action: 'ISSUE',
    expectedVersion: '2',
    taskId: original.receipt.taskId,
    preparationOperationId: intent.operationId,
    executionInstanceId: intent.executionInstanceId
  }
  const accepted: DesktopCredentialReceipt = {
    ...credentialReceipt(issue),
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
  const saved: LocalThreadOwner = {
    ...original,
    generationOperations: [{ intent, sessionRef: session.sessionRef, receipt: prepared }],
    credentialOperations: [{ intent: issue, sessionRef: session.sessionRef, receipt: accepted }]
  }
  if (workflow)
    saved.chatWorkflow = {
      schemaVersion: 1,
      profile: 'MAIN_NATIVE_CHAT_WORKFLOW_V1',
      requestId: original.operationId,
      sessionRef: session.sessionRef,
      textHash: nativeChatTextHash('historical input not persisted'),
      preparationOperationId: intent.operationId,
      issueOperationId: issue.operationId,
      claimOperationId: randomUUID(),
      turnOperationId: randomUUID()
    }
  if (workflow) {
    const bootstrapIntent = {
      schemaVersion: 1 as const,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1' as const,
      creationOperationId: saved.operationId,
      clientTaskId: saved.clientTaskId,
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      executionInstanceId: identity.currentProof!.executionInstanceId,
      proofKeyFingerprint: 'a'.repeat(64)
    }
    saved.bootstrap = {
      intent: bootstrapIntent,
      receipt: {
        ...bootstrapIntent,
        profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
        authVersion: '1',
        serviceId: 'history-fixture',
        gatewayId: 'history-fixture',
        inferenceBaseUrl: 'https://inference.fixture.invalid/v1',
        providerId: 'daswork_enterprise',
        wireApi: 'responses',
        requiresOpenaiAuth: false,
        supportsWebsockets: false,
        requestMaxRetries: 0,
        streamMaxRetries: 0,
        requiresExplicitModelAtTurnStart: true,
        issuedAt,
        expiresAt: new Date(Date.parse(issuedAt) + 59_000).toISOString(),
        runtimeQualified: false,
        executionAuthorized: false
      }
    }
    await store.read()
    await writeFile(
      join(root, 'enterprise', 'thread-owners.json'),
      JSON.stringify({
        schemaVersion: 1,
        encrypted: Buffer.from(JSON.stringify({ schemaVersion: 1, owners: [saved] })).toString(
          'base64'
        )
      }),
      { mode: 0o600 }
    )
  } else await store.add(saved)
  return saved
}
function noNewExecution(): void {
  for (const call of [
    native.start,
    native.turn,
    identity.createTask,
    identity.prepareNativeThreadBootstrap,
    identity.prepareGeneration,
    identity.issueCredential,
    identity.claimCredential
  ])
    expect(call).not.toHaveBeenCalled()
}
async function cleanupFixture(workflow = false): Promise<{
  original: LocalThreadOwner
  input: {
    requestId: string
    clientTaskId: string
    credentialRequestId: string
  }
  committed(): DesktopCredentialCleanupReceipt
}> {
  const originalOwner = await savedOwner(workflow),
    source = originalOwner.credentialOperations![0]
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
    original: originalOwner,
    input: {
      requestId: randomUUID(),
      clientTaskId: originalOwner.clientTaskId,
      credentialRequestId: source.intent.operationId
    },
    committed: () => committed
  }
}
describe('retained original cleanup and ownership', () => {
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
  it('the current entry permits retained cleanup when maintenance proof is established only before its durable callback', async () => {
    const f = await cleanupFixture()
    const proof = identity.currentProof!
    const readProof = vi.spyOn(identity, 'currentProof', 'get').mockReturnValue(undefined)
    const cleanup = vi.mocked(identity.cleanupCredential).getMockImplementation()!
    vi.mocked(identity.cleanupCredential).mockImplementation(async (...args) => {
      readProof.mockReturnValue(proof)
      return cleanup(...args)
    })
    const current = new SessionTaskService(store, native, identity, verifySession)
    current.updateSession(session)
    expect(identity.currentProof).toBeUndefined()
    expect(await current.execute('cleanupCredential', f.input)).toMatchObject({
      ok: true,
      credentialCleanupControl: { state: 'ACCEPTED', executionAuthorized: false }
    })
    expect(identity.cleanupCredential).toHaveBeenCalledTimes(1)
    expect((await store.read())[0].credentialCleanups![0].receipt).toEqual(f.committed())
    await current.shutdown()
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
    expect(await service.execute('list', {})).toEqual({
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

describe('retired entry and original observations', () => {
  it.each(['create', 'prepare', 'issueCredential'] as const)(
    'rejects %s before authentication or journal effects',
    async (action) => {
      const load = vi.spyOn(store, 'read')
      for (const current of [
        service,
        new SessionTaskService(store, native, identity, verifySession)
      ]) {
        current.updateSession(null)
        expect(await current.execute(action, { requestId: randomUUID() })).toEqual({
          ok: false,
          code: 'INVALID_REQUEST'
        })
      }
      expect(load).not.toHaveBeenCalled()
      expect(verifySession).not.toHaveBeenCalled()
      noNewExecution()
      for (const removed of [
        'startNativeChat',
        'continueNativeChat',
        'startGitCommitMessage',
        'claimCredential',
        'startNativeTurn',
        'steerWorkbench',
        'setWorkbenchGoal'
      ])
        expect(service).not.toHaveProperty(removed)
    }
  )
  it('keeps a known task readable with unavailable native history', async () => {
    const saved = await savedOwner()
    vi.mocked(native.read).mockRejectedValue(new Error('History absent'))
    const result = await service.execute('read', { clientTaskId: saved.clientTaskId })
    expect(result).toMatchObject({
      ok: true,
      tasks: [{ clientTaskId: saved.clientTaskId, nativeHistory: 'UNAVAILABLE' }]
    })
    expect((await store.read())[0].receipt).toEqual(saved.receipt)
    noNewExecution()
  })
  it('retains an UNKNOWN task and queries its original ID without recreating it', async () => {
    const saved = { ...owner(), nativeThreadId: randomUUID() }
    await store.add(saved)
    expect(await service.execute('read', { clientTaskId: saved.clientTaskId })).toMatchObject({
      ok: true,
      tasks: [{ registration: 'UNCONFIRMED' }]
    })
    expect(identity.readTaskOperation).toHaveBeenCalledWith({
      operationId: saved.operationId,
      clientTaskId: saved.clientTaskId,
      nativeThreadId: saved.nativeThreadId
    })
    expect((await store.read())[0].receipt).toBeNull()
    const originalReceipt = receipt({
      operationId: saved.operationId,
      clientTaskId: saved.clientTaskId,
      nativeThreadId: saved.nativeThreadId
    })
    vi.mocked(identity.readTaskOperation).mockResolvedValue(originalReceipt)
    expect(await service.execute('read', { clientTaskId: saved.clientTaskId })).toMatchObject({
      ok: true,
      tasks: [{ registration: 'REGISTERED' }]
    })
    expect((await store.read())[0].receipt).toEqual(originalReceipt)
    noNewExecution()
  })
  it('queries issue metadata after a new owner session without reading native history', async () => {
    const saved = await savedOwner(),
      original = saved.credentialOperations![0]
    vi.mocked(identity.readCredentialOperation).mockResolvedValue(original.receipt!)
    service.updateSession({ ...session, sessionRef: randomUUID() })
    expect(
      await service.execute('credentialStatus', {
        requestId: original.intent.operationId,
        clientTaskId: saved.clientTaskId
      })
    ).toMatchObject({
      ok: true,
      credentialControl: { state: 'ACCEPTED', executionAuthorized: false }
    })
    expect(identity.readCredentialOperation).toHaveBeenCalledWith(original.intent)
    expect(native.read).not.toHaveBeenCalled()
    expect((await store.read())[0].credentialOperations![0]).toEqual(original)
    noNewExecution()
  })
  it.each(['UNCONFIRMED', 'CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'] as const)(
    'keeps historical %s CLAIM readable without redelivery',
    async (materialState) => {
      const saved = await savedOwner(),
        issue = saved.credentialOperations![0]
      const intent: DesktopCredentialIntent = {
        ...issue.intent,
        action: 'CLAIM',
        operationId: randomUUID()
      }
      const accepted = {
        ...issue.receipt!,
        ...intent,
        profile: 'DESKTOP_CREDENTIAL_CLAIM_V1',
        bodyHash: desktopCredentialBodyHash(intent)
      } as DesktopCredentialReceipt
      const claim = {
        intent,
        sessionRef: session.sessionRef,
        receipt: materialState === 'UNCONFIRMED' ? null : accepted,
        materialState
      }
      // Unit-only pre-upgrade file: never run the retired material-delivery path to prepare history.
      const path = join(root, 'enterprise', 'thread-owners.json'),
        envelope = JSON.parse(await readFile(path, 'utf8'))
      saved.credentialOperations!.push(claim)
      envelope.encrypted = Buffer.from(
        JSON.stringify({ schemaVersion: 1, owners: [saved] })
      ).toString('base64')
      await writeFile(path, JSON.stringify(envelope), { mode: 0o600 })
      vi.mocked(identity.readCredentialOperation).mockResolvedValue(accepted)
      expect(
        await service.execute('credentialStatus', {
          requestId: intent.operationId,
          clientTaskId: saved.clientTaskId
        })
      ).toMatchObject({
        ok: true,
        credentialControl: {
          state: 'ACCEPTED',
          materialState: 'CLEANUP_REQUIRED',
          executionAuthorized: false
        }
      })
      expect((await store.read())[0].credentialOperations![1]).toMatchObject({
        receipt: accepted,
        materialState: 'CLEANUP_REQUIRED'
      })
      expect(native.read).not.toHaveBeenCalled()
      noNewExecution()
    }
  )
  it('retains an unknown issue response and never replaces its original operation', async () => {
    const saved = await savedOwner(),
      original = saved.credentialOperations![0]
    const path = join(root, 'enterprise', 'thread-owners.json'),
      envelope = JSON.parse(await readFile(path, 'utf8'))
    saved.credentialOperations![0].receipt = null
    envelope.encrypted = Buffer.from(
      JSON.stringify({ schemaVersion: 1, owners: [saved] })
    ).toString('base64')
    await writeFile(path, JSON.stringify(envelope), { mode: 0o600 })
    expect(
      await service.execute('credentialStatus', {
        requestId: original.intent.operationId,
        clientTaskId: saved.clientTaskId
      })
    ).toEqual({ ok: false, code: 'CREDENTIAL_UNCONFIRMED' })
    expect((await store.read())[0].credentialOperations).toEqual(saved.credentialOperations)
    noNewExecution()
  })
  it('hides history and cleanup from a foreign subject or enterprise', async () => {
    const saved = await savedOwner(true)
    for (const changed of [
      { ...session, user: { ...session.user, id: '8' } },
      { ...session, enterpriseId: randomUUID() }
    ]) {
      service.updateSession(changed)
      expect(await service.execute('list', {})).toEqual({ ok: true, tasks: [] })
      expect(await service.execute('read', { clientTaskId: saved.clientTaskId })).toEqual({
        ok: false,
        code: 'NOT_FOUND'
      })
      await expect(service.readNativeChat({ requestId: saved.operationId })).rejects.toThrow(
        'NOT_FOUND'
      )
      await expect(service.stopWorkbenchThread(saved.nativeThreadId!)).rejects.toThrow('NOT_FOUND')
    }
    expect(native.read).not.toHaveBeenCalled()
    noNewExecution()
  })
  it('rejects an account change while native history is being read', async () => {
    const saved = await savedOwner()
    vi.mocked(native.read).mockImplementation(async () => {
      service.updateSession(null)
    })
    expect(await service.execute('read', { clientTaskId: saved.clientTaskId })).toEqual({
      ok: false,
      code: 'AUTH_CHANGED'
    })
    noNewExecution()
  })
  it('requires current backend authority and rejects limited, disabled and expired sessions', async () => {
    verifySession.mockResolvedValue(false)
    expect(await service.execute('list', {})).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
    for (const changed of [
      { ...session, purpose: 'PASSWORD_CHANGE' as const },
      { ...session, user: { ...session.user, state: 'DISABLED' as const } },
      { ...session, expiresAt: new Date(Date.now() - 1).toISOString() }
    ]) {
      service.updateSession(changed)
      expect(await service.execute('list', {})).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
    }
    noNewExecution()
  })
  it('reads a cold original workflow as UNKNOWN without resuming it', async () => {
    const saved = await savedOwner(true)
    expect(await service.readWorkbenchExecution(saved.nativeThreadId!)).toEqual({
      phase: 'UNKNOWN',
      observation: 'CURRENT',
      closure: null,
      credentialCleanup: null,
      upstreamStopState: 'UNKNOWN',
      costSettlementState: 'UNKNOWN'
    })
    expect(await service.listWorkbenchThreads()).toEqual([
      { threadId: saved.nativeThreadId, workflowRequestId: saved.operationId }
    ])
    noNewExecution()
  })
  it('stops a cold workflow once, retains its original outcome and signs only safety cleanup', async () => {
    const f = await cleanupFixture(true),
      saved = f.original
    await Promise.all([
      service.stopWorkbenchThread(saved.nativeThreadId!),
      service.stopWorkbenchThread(saved.nativeThreadId!)
    ])
    await vi.waitFor(async () =>
      expect((await store.read())[0].credentialCleanups?.[0].receipt?.state).toBe('ACCEPTED')
    )
    await vi.waitFor(async () =>
      expect((await store.read())[0].generationLifecycles?.[0].receipt?.state).toBe('ACCEPTED')
    )
    await service.shutdown()
    const stopped = (await store.read())[0]
    expect(stopped.chatStop).toBeDefined()
    expect(stopped.credentialCleanups).toHaveLength(1)
    expect(native.abortCreation).toHaveBeenCalledWith(saved.bootstrap)
    expect(stopped.generationLifecycles).toHaveLength(1)
    expect(identity.recordGenerationLifecycle).toHaveBeenCalledTimes(1)
    noNewExecution()
  })
  it('withdraws cached native resources on a failed Stop save without signing an unsaved cleanup', async () => {
    const f = await cleanupFixture(true)
    vi.spyOn(store, 'requestNativeChatStop').mockRejectedValue(new Error('Disk unavailable'))
    await expect(service.stopWorkbenchThread(f.original.nativeThreadId!)).rejects.toThrow(
      'OWNER_UNAVAILABLE'
    )
    await vi.waitFor(() => expect(native.abortCreation).toHaveBeenCalledWith(f.original.bootstrap))
    expect(identity.cleanupCredential).not.toHaveBeenCalled()
    expect(identity.recordGenerationLifecycle).not.toHaveBeenCalled()
    expect((await store.read())[0].chatStop).toBeUndefined()
    noNewExecution()
  })
  it('keeps historical Git ownership readable and isolated without result-query APIs', async () => {
    const saved = await savedOwner(true)
    saved.chatWorkflow!.gitCommitMessage = {
      repositoryHash: 'd'.repeat(64),
      selection: saved.generationOperations![0].intent.selection!
    }
    const path = join(root, 'enterprise', 'thread-owners.json')
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: 1,
        encrypted: Buffer.from(JSON.stringify({ schemaVersion: 1, owners: [saved] })).toString(
          'base64'
        )
      }),
      { mode: 0o600 }
    )
    expect(await service.listNativeChats()).toEqual([])
    expect(await service.listWorkbenchThreads()).toEqual([])
    expect((await store.read())[0].operationId).toBe(saved.operationId)
    for (const method of ['listGitCommitMessages', 'readGitCommitMessage', 'startGitCommitMessage'])
      expect(service).not.toHaveProperty(method)
    noNewExecution()
  })
})
