// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import type { NativeSessionModelSelection } from '../models/ModelCatalogContracts'
import { ExecutionIdentity } from './ExecutionIdentity'
import { NativeThreadHost } from './NativeThreadHost'
import type {
  NativeCreationStart,
  NativeCreationTurn,
  NativeConnectionSource
} from './NativeCreation'
import { TaskService, type WorkbenchChatOptions } from './TaskService'
import { ThreadOwnerStore } from './ThreadOwnerStore'
import type { LocalSessionThreadOwner } from './NativeSessionWorkflow'
import { workbenchHistory } from './workbenchHistory'

const codec = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString(),
  getSelectedStorageBackend: () => 'gnome_libsecret'
}
function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: Error): void
} {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
let root: string,
  store: ThreadOwnerStore,
  service: TaskService,
  native: NativeThreadHost,
  session: PrivateSession,
  identity: ExecutionIdentity
let selection = model('1')
const control = vi.fn<typeof fetch>(),
  verify = vi.fn<() => Promise<boolean>>()
const legacyTransport = vi.fn<typeof fetch>()
const selectModel = vi.fn(async () => selection)
function model(id: string): NativeSessionModelSelection {
  return {
    schemaVersion: 2,
    modelId: id,
    revision: '1',
    configurationCommandId: randomUUID(),
    route: `dw-model-${id}`,
    policyEpoch: '1',
    catalogVersion: '1',
    capabilityDigest: 'a'.repeat(64)
  }
}
const input = (): { requestId: string; text: string } => ({
  requestId: randomUUID(),
  text: 'private input'
})
function makeService(): TaskService {
  return new TaskService(
    store,
    native,
    identity,
    verify,
    { currentGenerationSelection: selectModel },
    { allowLoopback: false, fetch: control }
  )
}
async function recorded(source: NativeConnectionSource): Promise<LocalSessionThreadOwner> {
  const owner = await new ThreadOwnerStore(root, codec).readSessionOriginal(
    source.intent.creationOperationId
  )
  expect(owner).toBeDefined()
  return owner!
}
async function finish(
  threadId: string,
  source: NativeConnectionSource,
  turn: NativeCreationTurn
): ReturnType<NativeThreadHost['turn']> {
  expect((await recorded(source)).workflow.turn).toMatchObject({ nativeTurnId: null })
  turn.requireCurrent()
  const id = randomUUID()
  await turn.onKnownTurn(id)
  turn.onEvent?.({ type: 'text-start', id: 'text' })
  turn.onEvent?.({ type: 'text-delta', id: 'text', delta: 'answer' })
  turn.onEvent?.({ type: 'text-end', id: 'text' })
  await turn.onTurnTerminal?.({ id, status: 'completed' })
  turn.requireActivityCurrent?.()
  return {
    id,
    status: 'completed',
    activityEvidence: {
      schemaVersion: 3,
      profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3',
      nativeThreadId: threadId,
      nativeTurnId: id,
      nativeResult: 'COMPLETED'
    }
  }
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'session-task-'))
  store = new ThreadOwnerStore(root, codec)
  session = {
    baseUrl: 'https://enterprise.fixture.invalid',
    token: 'private-bearer',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    user: {
      id: '42',
      login: 'member',
      name: 'Member',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    },
    modelCredential: {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      key: 'sk-' + randomUUID(),
      expiresAt: new Date(Date.now() + 86_401_000).toISOString()
    }
  }
  selection = model('1')
  selectModel.mockReset().mockImplementation(async () => selection)
  verify.mockReset().mockResolvedValue(true)
  legacyTransport.mockReset().mockRejectedValue(new Error('Legacy network must not execute'))
  identity = new ExecutionIdentity({
    allowLoopback: false,
    legacyMaintenanceOnly: true,
    fetch: legacyTransport
  })
  identity.updateSession(session)
  control.mockReset().mockImplementation(async (url, options) => {
    expect(options?.method).toBe('GET')
    expect(options?.headers).toEqual({ Authorization: 'Bearer ' + session.token })
    const query = new URL(String(url)).searchParams
    expect(query.get('schemaVersion')).toBe('3')
    const owner = await store.readSessionOriginal(query.get('creationOperationId')!)
    if (owner) expect(owner.workflow.bootstrap?.receipt).toBeNull()
    const intent = owner?.workflow.bootstrap?.intent ?? {
      schemaVersion: 3,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
      creationOperationId: query.get('creationOperationId'),
      clientTaskId: query.get('clientTaskId'),
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      sessionExpiresAt: session.expiresAt
    }
    return new Response(
      JSON.stringify({
        code: 200,
        msg: 'OK',
        data: {
          ...intent,
          profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
          credentialContract: 'LITELLM_SESSION_V1',
          requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
          authVersion: '1',
          serviceId: 'fixture',
          gatewayId: 'fixture',
          inferenceBaseUrl: 'https://fixture.invalid/v1',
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
        }
      })
    )
  })
  native = {
    start: vi.fn(async (value: NativeCreationStart) => {
      expect((await recorded(value.bootstrap)).workflow.creation).toMatchObject({
        nativeThreadId: null
      })
      value.requireCurrent()
      return randomUUID()
    }),
    resume: vi.fn(async (value) => {
      expect((await recorded(value.bootstrap)).workflow.creation).toMatchObject({
        nativeThreadId: null
      })
      expect(value.closedPosition.nativeThreadId).toBe(value.nativeThreadId)
      value.requireCurrent()
      return value.nativeThreadId
    }),
    consumeSession: vi.fn(async (threadId, source, supplied, signal) => {
      expect((await recorded(source)).workflow.creation!.nativeThreadId).toBe(threadId)
      expect(supplied.modelCredential).toEqual(session.modelCredential)
      expect(signal.aborted).toBe(false)
    }),
    turn: vi.fn(finish),
    abortCreation: vi.fn(async () => undefined),
    releaseEphemeral: vi.fn(async () => undefined),
    withHistory: vi.fn(),
    steer: vi.fn(async (_id, _source, value) => ({ turnId: value.expectedTurnId })),
    setGoal: vi.fn(),
    clearGoal: vi.fn(),
    shutdown: vi.fn(async () => undefined)
  } as unknown as NativeThreadHost
  service = makeService()
  service.updateSession(session)
})
afterEach(async () => {
  await service.shutdown()
  await identity.shutdown()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

// Real filesystem publication, native/Java fixtures. These tests do not qualify model inference.
describe('current session TaskService', { timeout: 15_000 }, () => {
  it('saves each pre-effect fact, installs the login Key and closes only actual terminal evidence', async () => {
    const request = input(),
      chunks = vi.fn(),
      reserved = vi.fn()
    const result = await service.startNativeChat(request, chunks, reserved)
    expect(result).toMatchObject({
      requestId: request.requestId,
      phase: 'COMPLETED',
      closure: { state: 'CLOSED' }
    })
    expect(reserved.mock.calls[0][0]).toMatchObject({ phase: 'CREATING', nativeTurnId: null })
    expect(chunks).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'text-delta', delta: 'answer' })
    )
    const [owner] = await store.readSessions()
    expect(owner.workflow.state).toBe('CLOSED')
    expect(owner.workflow.turn!.firstNativeTurnId).toBe(result.nativeTurnId)
    expect(await store.read()).toEqual([])
    const serialized = JSON.stringify(owner)
    for (const value of [
      session.token,
      session.modelCredential!.state === 'READY' ? session.modelCredential!.key : '',
      request.text
    ])
      expect(serialized).not.toContain(value)
    for (const field of [
      'preparationOperationId',
      'claimOperationId',
      'executionInstanceId',
      'generation',
      'registrations',
      'priceRevision'
    ])
      expect(serialized).not.toContain(field)
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('reuses the same original login Key across dialogs and model selections', async () => {
    await service.startNativeChat(input())
    selection = model('2')
    await service.startNativeChat(input())
    expect(native.consumeSession).toHaveBeenCalledTimes(2)
    expect(
      vi.mocked(native.consumeSession).mock.calls.map((call) => call[2].modelCredential)
    ).toEqual([session.modelCredential, session.modelCredential])
    expect(vi.mocked(native.turn).mock.calls.map((call) => call[2].model)).toEqual([
      'dw-model-1',
      'dw-model-2'
    ])
  })
  it('rejects a legacy price selection before persisting or sending new work', async () => {
    selectModel.mockResolvedValueOnce({
      modelId: '1',
      revision: '1',
      priceRevision: '1',
      policyEpoch: '1',
      catalogVersion: '1',
      capabilityDigest: 'a'.repeat(64)
    } as never)
    await expect(service.startNativeChat(input())).rejects.toThrow()
    expect(await store.readSessions()).toEqual([])
    expect(control).not.toHaveBeenCalled()
    expect(native.start).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
  })
  it('rejects a changed saved configuration after bootstrap and before thread creation', async () => {
    const fetchBootstrap = control.getMockImplementation()!
    control.mockImplementationOnce(async (...args) => {
      const result = await fetchBootstrap(...args)
      selection = {
        ...selection,
        configurationCommandId: randomUUID(),
        capabilityDigest: 'b'.repeat(64)
      }
      return result
    })
    expect(await service.startNativeChat(input())).toMatchObject({
      phase: 'FAILED',
      nativeTurnId: null
    })
    expect(control).toHaveBeenCalledTimes(1)
    expect(native.start).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
  })
  it('repeating a request only reads its original result and rejects changed input', async () => {
    const request = input(),
      first = await service.startNativeChat(request)
    expect(await service.startNativeChat(request)).toEqual(first)
    await expect(service.startNativeChat({ ...request, text: 'different' })).rejects.toThrow(
      'INVALID_REQUEST'
    )
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(control).toHaveBeenCalledTimes(1)
  })
  it('continues a closed original on the same permanent account/task/thread without generation', async () => {
    const first = input(),
      second = input()
    const a = await service.startNativeChat(first)
    const [owner] = await store.readSessions()
    const b = await service.continueNativeChat({ ...second, workflowRequestId: first.requestId })
    expect(b.clientTaskId).toBe(a.clientTaskId)
    expect(vi.mocked(native.resume).mock.calls[0][0]).toMatchObject({
      nativeThreadId: owner.nativeThreadId,
      layout: owner.layout,
      closedPosition: { nativeTurnId: a.nativeTurnId }
    })
    expect((await store.readSessions())[0].nativeThreadId).toBe(owner.nativeThreadId)
    expect((await store.readSessionHistoryPage(owner.operationId)).entries).toHaveLength(2)
    await expect(
      service.continueNativeChat({ ...input(), workflowRequestId: first.requestId })
    ).rejects.toThrow()
  })
  it('allows only one concurrent successor of a closed position', async () => {
    const first = input()
    await service.startNativeChat(first)
    const results = await Promise.allSettled(
      [1, 2].map(() =>
        service.continueNativeChat({ ...input(), workflowRequestId: first.requestId })
      )
    )
    expect(results.filter((value) => value.status === 'fulfilled')).toHaveLength(1)
    expect(native.resume).toHaveBeenCalledTimes(1)
  })
  it.each(['PENDING', 'UNAVAILABLE', 'EXPIRED'] as const)(
    'rejects %s delivery before native effects',
    async (state) => {
      service.updateSession(null)
      session.modelCredential = { contract: 'LITELLM_SESSION_V1', state, expiresAt: null }
      service.updateSession(session)
      await expect(service.startNativeChat(input())).rejects.toThrow('NATIVE_UNAVAILABLE')
      expect(control).not.toHaveBeenCalled()
      expect(native.start).not.toHaveBeenCalled()
    }
  )
  it('accepts a PENDING to READY redelivery in the same context without proof registration', async () => {
    const ready = structuredClone(session)
    service.updateSession(null)
    service.updateSession({
      ...session,
      modelCredential: { contract: 'LITELLM_SESSION_V1', state: 'PENDING', expiresAt: null }
    })
    await expect(service.startNativeChat(input())).rejects.toThrow()
    service.updateSession(ready)
    expect((await service.startNativeChat(input())).phase).toBe('COMPLETED')
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it.each(['key', 'expiresAt'] as const)(
    'rejects replacing the delivered same-session %s without resurrecting the context',
    async (field) => {
      const changed = structuredClone(session)
      if (changed.modelCredential?.state !== 'READY') throw new Error('Fixture not ready')
      changed.modelCredential[field] =
        field === 'key' ? 'sk-' + randomUUID() : new Date(Date.now() + 172_800_000).toISOString()
      service.updateSession(changed)
      service.updateSession(session)
      await expect(service.startNativeChat(input())).rejects.toThrow('AUTH_CHANGED')
      expect(native.start).not.toHaveBeenCalled()
    }
  )
  it('abandons a reserved input when its admission callback fails, with no effect or leaked active slot', async () => {
    const request = input()
    await expect(
      service.startNativeChat(request, undefined, () => {
        throw new Error('Detached UI')
      })
    ).rejects.toThrow('Detached UI')
    expect((await store.readSessionOriginal(request.requestId))!.workflow.state).toBe('ABANDONED')
    expect((await service.startNativeChat(request)).phase).toBe('FAILED')
    expect(native.start).not.toHaveBeenCalled()
    expect(control).not.toHaveBeenCalled()
  })
  it('reads a known original unknown outcome without new bootstrap, credentials, turn or closure', async () => {
    let actualId = ''
    vi.mocked(native.turn).mockImplementationOnce(async (_thread, _source, turn) => {
      actualId = randomUUID()
      await turn.onKnownTurn(actualId)
      throw new Error('Transport lost after send')
    })
    const request = input()
    expect((await service.startNativeChat(request)).phase).toBe('UNKNOWN')
    const client = {
      listTurns: vi.fn(async () => ({
        data: [{ id: actualId, status: 'completed' }],
        nextCursor: null
      }))
    }
    vi.mocked(native.withHistory).mockImplementation(async (_id, _layout, work) =>
      work(client as never)
    )
    expect(await service.readNativeChat(request)).toMatchObject({
      phase: 'COMPLETED',
      closure: { state: 'UNCONFIRMED' }
    })
    expect((await store.readSessionOriginal(request.requestId))!.workflow.state).toBe('UNKNOWN')
    await expect(
      service.continueNativeChat({ ...input(), workflowRequestId: request.requestId })
    ).rejects.toThrow()
    expect(client.listTurns).toHaveBeenCalledWith(expect.any(String), {
      limit: 1,
      itemsView: 'summary'
    })
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(control).toHaveBeenCalledTimes(1)
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it.each(['PASSWORD_CHANGE', 'DISABLED', 'EXPIRED'] as const)(
    'rejects %s session',
    async (kind) => {
      if (kind === 'PASSWORD_CHANGE') session.purpose = 'PASSWORD_CHANGE'
      else if (kind === 'DISABLED') session.user.state = 'DISABLED'
      else session.expiresAt = new Date(Date.now() - 1000).toISOString()
      service.updateSession(session)
      await expect(service.startNativeChat(input())).rejects.toThrow()
      expect(native.start).not.toHaveBeenCalled()
    }
  )
  it('never retries an unknown native send, including after cold reload or attach', async () => {
    vi.mocked(native.turn).mockRejectedValueOnce(new Error('private provider details'))
    const request = input()
    expect((await service.startNativeChat(request)).phase).toBe('UNKNOWN')
    expect((await service.startNativeChat(request)).phase).toBe('UNKNOWN')
    service = makeService()
    service.updateSession(session)
    expect((await service.recoverNativeChat(request)).replay).toEqual({ state: 'UNAVAILABLE' })
    await expect(
      service.attachNativeChat(
        {
          requestId: request.requestId,
          streamId: randomUUID(),
          afterSequence: 0
        },
        { send: vi.fn(), close: vi.fn() }
      )
    ).rejects.toThrow('STREAM_UNAVAILABLE')
    await expect(
      service.continueNativeChat({ ...input(), workflowRequestId: request.requestId })
    ).rejects.toThrow()
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(control).toHaveBeenCalledTimes(1)
  })
  it('keeps a known terminal without bounded live evidence unclosed', async () => {
    vi.mocked(native.turn).mockImplementationOnce(async (_thread, _source, value) => {
      const id = randomUUID()
      await value.onKnownTurn(id)
      await value.onTurnTerminal?.({ id, status: 'completed' })
      return { id, status: 'completed' }
    })
    const request = input(),
      result = await service.startNativeChat(request)
    expect(result).toMatchObject({ phase: 'COMPLETED', closure: { state: 'UNCONFIRMED' } })
    expect((await store.readSessions())[0].workflow.state).toBe('UNKNOWN')
    await expect(
      service.continueNativeChat({ ...input(), workflowRequestId: request.requestId })
    ).rejects.toThrow()
  })
  it('Stop withdraws only the original local connection and cannot revoke a shared Key', async () => {
    const started = deferred<NativeCreationTurn>(),
      ended = deferred<void>()
    vi.mocked(native.turn).mockImplementationOnce(async (_thread, _source, value) => {
      started.resolve(value)
      await ended.promise
      value.requireCurrent()
      throw new Error('stopped')
    })
    const first = input(),
      operation = service.startNativeChat(first)
    const turn = await started.promise
    const second = await service.startNativeChat(input())
    const stop = { requestId: randomUUID(), workflowRequestId: first.requestId }
    expect(await service.stopNativeChat(stop)).toMatchObject({
      phase: 'STOP_REQUESTED',
      stop: { profile: 'SESSION_LOCAL_STOP_V1', localCacheState: 'UNCONFIRMED' }
    })
    expect(turn.signal.aborted).toBe(true)
    ended.resolve()
    await operation
    await vi.waitFor(async () =>
      expect((await service.readNativeChat(first)).stop).toMatchObject({
        localCacheState: 'CLEARED'
      })
    )
    expect((await service.readNativeChat({ requestId: second.requestId })).closure?.state).toBe(
      'CLOSED'
    )
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('a failed durable Stop still withdraws its local connection without acknowledging saved cleanup', async () => {
    const entered = deferred<NativeCreationTurn>(),
      release = deferred<void>()
    vi.mocked(native.turn).mockImplementationOnce(async (_id, _source, turn) => {
      entered.resolve(turn)
      await release.promise
      turn.requireCurrent()
      throw new Error('stopped')
    })
    const request = input(),
      operation = service.startNativeChat(request)
    const turn = await entered.promise
    const save = store.updateSession.bind(store)
    vi.spyOn(store, 'updateSession').mockImplementation(save)
    // Use one explicit failure for this Stop, then permit factual original finalization.
    vi.mocked(store.updateSession).mockImplementationOnce(async (owner) => {
      expect(owner.workflow.stop).toBeDefined()
      throw new Error('Disk full')
    })
    await expect(
      service.stopNativeChat({ requestId: randomUUID(), workflowRequestId: request.requestId })
    ).rejects.toThrow('Disk full')
    expect(turn.signal.aborted).toBe(true)
    release.resolve()
    await operation
    expect((await store.readSessionOriginal(request.requestId))!.workflow.stop).toBeUndefined()
    expect(native.abortCreation).toHaveBeenCalled()
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('a pending catalog lookup for another dialog cannot hold the Stop journal queue', async () => {
    const entered = deferred<NativeCreationTurn>(),
      releaseTurn = deferred<void>(),
      catalogEntered = deferred<void>(),
      releaseCatalog = deferred<typeof selection>()
    vi.mocked(native.turn).mockImplementationOnce(async (_id, _source, turn) => {
      entered.resolve(turn)
      await releaseTurn.promise
      turn.requireCurrent()
      throw new Error('stopped')
    })
    const first = input(),
      original = service.startNativeChat(first)
    const turn = await entered.promise
    selectModel.mockImplementationOnce(async () => {
      catalogEntered.resolve()
      return releaseCatalog.promise
    })
    const waiting = service.startNativeChat(input())
    await catalogEntered.promise
    let stopped = false
    const stopping = service
      .stopNativeChat({ requestId: randomUUID(), workflowRequestId: first.requestId })
      .then(() => {
        stopped = true
      })
    try {
      await vi.waitFor(() => expect(stopped).toBe(true), { timeout: 5000 })
      expect(turn.signal.aborted).toBe(true)
      expect(control).toHaveBeenCalledTimes(1)
    } finally {
      releaseCatalog.resolve(selection)
      releaseTurn.resolve()
      await Promise.allSettled([original, waiting, stopping])
    }
  })
  it('cold reconciliation of a crash-persisted OPEN terminal remains unclosed and cannot resend', async () => {
    const save = store.updateSession.bind(store)
    vi.spyOn(store, 'updateSession').mockImplementation(async (owner) => {
      if (owner.workflow.state === 'CLOSED' || owner.workflow.state === 'UNKNOWN')
        throw new Error('Commit lost')
      await save(owner)
    })
    const request = input()
    await service.startNativeChat(request)
    expect((await store.readSessionOriginal(request.requestId))!.workflow.state).toBe('OPEN')
    vi.mocked(store.updateSession).mockImplementation(save)
    service = makeService()
    service.updateSession(session)
    expect(await service.readNativeChat(request)).toMatchObject({
      phase: 'COMPLETED',
      closure: { state: 'UNCONFIRMED' }
    })
    expect((await store.readSessionOriginal(request.requestId))!.workflow.state).toBe('UNKNOWN')
    await expect(
      service.continueNativeChat({ ...input(), workflowRequestId: request.requestId })
    ).rejects.toThrow()
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(native.withHistory).not.toHaveBeenCalled()
  })
  it('persists actual late native IDs after logout and gives them no new execution rights', async () => {
    const started = deferred<NativeCreationTurn>(),
      release = deferred<void>()
    const id = randomUUID()
    vi.mocked(native.turn).mockImplementationOnce(async (_thread, _source, value) => {
      started.resolve(value)
      await release.promise
      await value.onKnownTurn(id)
      await value.onTurnTerminal?.({ id, status: 'completed' })
      throw new Error('logout')
    })
    const request = input(),
      operation = service.startNativeChat(request)
    const observed = operation.catch(() => undefined)
    await started.promise
    service.updateSession(null)
    release.resolve()
    await observed
    expect((await store.readSessionOriginal(request.requestId))!.workflow).toMatchObject({
      state: 'UNKNOWN',
      turn: { nativeTurnId: id, nativeResult: 'COMPLETED' }
    })
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('keeps first/latest actual Goal IDs and routes steer/Goal controls through the same connection', async () => {
    const ready = deferred<void>(),
      release = deferred<void>()
    const first = randomUUID(),
      latest = randomUUID()
    const options: WorkbenchChatOptions = {
      context: { cwd: root, clientUserMessageId: 'goal-input', goalContinuous: true },
      requireModelCurrent: async () => undefined,
      onThreadStarted: async () => undefined
    }
    vi.mocked(native.turn).mockImplementationOnce(async (threadId, _source, value) => {
      await value.onKnownTurn(first)
      ready.resolve()
      await release.promise
      await value.onTurnTerminal?.({ id: first, status: 'completed' })
      await value.onKnownTurn(latest)
      await value.onTurnTerminal?.({ id: latest, status: 'completed' })
      return {
        id: latest,
        status: 'completed',
        activityEvidence: {
          schemaVersion: 3,
          profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3',
          nativeThreadId: threadId,
          nativeTurnId: latest,
          nativeResult: 'COMPLETED'
        }
      }
    })
    const request = input(),
      operation = service.startNativeChat(request, undefined, undefined, options)
    await ready.promise
    const thread = (await service.listWorkbenchThreads())[0].threadId
    await service.steerWorkbench(thread, {
      expectedTurnId: first,
      clientUserMessageId: 'steer',
      input: [{ type: 'text', text: 'next', text_elements: [] }]
    })
    await service.clearWorkbenchGoal(thread)
    release.resolve()
    expect((await operation).nativeTurnId).toBe(latest)
    expect((await store.readSessions())[0].workflow.turn).toMatchObject({
      firstNativeTurnId: first,
      nativeTurnId: latest
    })
    expect(native.steer).toHaveBeenCalledTimes(1)
    expect(native.clearGoal).toHaveBeenCalledTimes(1)
  })
  it('generates once with the shared session Key and no durable workflow or history', async () => {
    vi.mocked(native.start).mockImplementation(async (value) => {
      expect(value.lifetime).toBe('ephemeral')
      expect(value.workbench).toBeUndefined()
      value.requireCurrent()
      return 'ephemeral-thread'
    })
    vi.mocked(native.consumeSession).mockImplementation(async (_id, _source, supplied) => {
      expect(supplied.modelCredential).toEqual(session.modelCredential)
    })
    vi.mocked(native.turn).mockImplementation(async (_id, _source, turn) => {
      expect(turn.requireActivityCurrent).toBeUndefined()
      turn.onEvent?.({ type: 'text-start', id: 'text' })
      turn.onEvent?.({ type: 'text-delta', id: 'text', delta: 'Update notes' })
      turn.onEvent?.({ type: 'text-end', id: 'text' })
      return { id: 'turn', status: 'completed' }
    })
    const result = await service.generateTextOnce({
      ...input(),
      signal: new AbortController().signal
    })
    expect(result).toBe('Update notes')
    expect(await store.readSessions()).toEqual([])
    expect(await store.read()).toEqual([])
    expect(native.releaseEphemeral).toHaveBeenCalledTimes(1)
    expect(native.withHistory).not.toHaveBeenCalled()
    expect(native.resume).not.toHaveBeenCalled()
    expect(native.consumeSession).toHaveBeenCalledTimes(1)
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('cleans an ephemeral creation after account changes while its start response is late', async () => {
    const ready = deferred<void>(),
      late = deferred<string>()
    vi.mocked(native.start).mockImplementation(async () => {
      ready.resolve()
      return late.promise
    })
    const operation = service.generateTextOnce({ ...input(), signal: new AbortController().signal })
    await ready.promise
    service.updateSession(null)
    late.resolve('late-thread')
    await expect(operation).rejects.toThrow()
    expect(native.turn).not.toHaveBeenCalled()
    expect(native.releaseEphemeral).toHaveBeenCalledOnce()
    expect(await store.readSessions()).toEqual([])
  })
  it.each(['create', 'prepare', 'issueCredential'] as const)(
    'rejects removed V1 %s entry without network or a journal record',
    async (action) => {
      expect(await service.execute(action, { requestId: randomUUID() })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
      expect(await store.read()).toEqual([])
      expect(legacyTransport).not.toHaveBeenCalled()
    }
  )
  it('keeps a cold unclosed workflow visible as recovery, without model or credential RPCs', async () => {
    vi.mocked(native.turn).mockRejectedValueOnce(new Error('unknown'))
    await service.startNativeChat(input())
    const [owner] = await store.readSessions()
    service = makeService()
    service.updateSession(session)
    expect(await service.readWorkbenchExecution(owner.nativeThreadId!)).toMatchObject({
      phase: 'UNKNOWN',
      credentialCleanup: null,
      localCacheState: null
    })
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(native.withHistory).not.toHaveBeenCalled()
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('filters permanent owners after an account change without relabelling history', async () => {
    const request = input()
    await service.startNativeChat(request)
    service.updateSession({
      ...session,
      sessionRef: randomUUID(),
      user: { ...session.user, id: '99' }
    })
    expect(await service.listWorkbenchThreads()).toEqual([])
    await expect(service.readNativeChat(request)).rejects.toThrow('NOT_FOUND')
  })

  it('reads Goals only through the authenticated thread owner without new inference', async () => {
    await service.startNativeChat(input())
    const [owner] = await store.readSessions()
    const client = { getThreadGoal: vi.fn(async () => null) }
    vi.mocked(native.withHistory).mockImplementation(async (_id, _layout, work) =>
      work(client as never)
    )
    const history = workbenchHistory(service)

    await expect(history.getThreadGoal!(owner.nativeThreadId!)).resolves.toBeNull()
    expect(native.withHistory).toHaveBeenCalledWith(
      owner.nativeThreadId,
      owner.layout,
      expect.any(Function)
    )
    expect(client.getThreadGoal).toHaveBeenCalledWith(owner.nativeThreadId)

    service.updateSession({
      ...session,
      sessionRef: randomUUID(),
      user: { ...session.user, id: '99' }
    })
    await expect(history.getThreadGoal!(owner.nativeThreadId!)).rejects.toThrow('NOT_FOUND')
    service.updateSession(null)
    await expect(history.getThreadGoal!(owner.nativeThreadId!)).rejects.toThrow('AUTH_UNAVAILABLE')
    expect(native.withHistory).toHaveBeenCalledTimes(1)
    expect(client.getThreadGoal).toHaveBeenCalledTimes(1)
    expect(native.start).toHaveBeenCalledTimes(1)
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(legacyTransport).not.toHaveBeenCalled()
  })

  it('rejects a Goal read result if the authenticated session changes while reading', async () => {
    await service.startNativeChat(input())
    const [owner] = await store.readSessions()
    const started = deferred<void>()
    const result = deferred<null>()
    const client = {
      getThreadGoal: vi.fn(async () => {
        started.resolve()
        return result.promise
      })
    }
    vi.mocked(native.withHistory).mockImplementation(async (_id, _layout, work) =>
      work(client as never)
    )
    const reading = workbenchHistory(service).getThreadGoal!(owner.nativeThreadId!)
    const rejected = expect(reading).rejects.toThrow('AUTH_CHANGED')
    await started.promise
    service.updateSession(null)
    result.resolve(null)

    await rejected
    expect(client.getThreadGoal).toHaveBeenCalledWith(owner.nativeThreadId)
    expect(native.turn).toHaveBeenCalledTimes(1)
    expect(legacyTransport).not.toHaveBeenCalled()
  })
})
