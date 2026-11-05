// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import {
  createNativeCodexRunDriver,
  type CodexRunDriverInput,
  type CodexRunSession
} from '../codexRun/CodexRunDriver'
import type { NativeRunConnection } from '../codexRun/NativeRunContext'
import type { NativeSessionModelSelection } from '../models/ModelCatalogContracts'
import { ExecutionIdentity } from './ExecutionIdentity'
import { nativeClosedPositionSchema, type NativeClosedPosition } from './NativeActivityEvidence'
import type { NativeCreationResume, NativeCreationStart } from './NativeCreation'
import { NativeThreadHost } from './NativeThreadHost'
import { TaskService } from './TaskService'
import { ThreadOwnerStore } from './ThreadOwnerStore'

const codec = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString(),
  getSelectedStorageBackend: () => 'gnome_libsecret'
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
  resources.length = 0
  runs.length = 0
  native = {
    prepare: vi.fn(async (value: NativeCreationStart) => {
      const resource = makeResource(value)
      resources.push(resource)
      return resource
    }),
    prepareResume: vi.fn(async (value: NativeCreationResume) => {
      const previous = resources.findLast((entry) => entry.id === value.nativeThreadId)
      await previous?.close()
      const resource = makeResource(value, value.nativeThreadId, value.closedPosition)
      resources.push(resource)
      return resource
    }),
    abortCreation: vi.fn(async () => undefined),
    releaseEphemeral: vi.fn(async () => {
      await resources.at(-1)?.close()
    }),
    withHistory: vi.fn(async (id, _source, work) => {
      const resource = resources.findLast((entry) => entry.id === id)
      if (!resource) throw new Error('not found')
      return work({
        readThread: async () => ({ id, turns: [resource.turn].filter(Boolean) }),
        listTurns: async () => ({ data: resource.turn ? [resource.turn] : [], nextCursor: null })
      })
    }),
    shutdown: vi.fn(async () => undefined)
  } as unknown as NativeThreadHost
  service = makeService()
  service.updateSession(session)
})
afterEach(async () => {
  for (const entry of resources)
    if (entry.turn?.status === 'inProgress') await entry.terminal('interrupted')
  await Promise.allSettled(runs)
  await service.shutdown()
  await identity.shutdown()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

const launch = { command: '/fixture/codex', args: [], displayBinary: 'fixture' }
type ResourceTurn = {
  id: string
  status: 'inProgress' | 'completed' | 'failed' | 'interrupted'
  itemsView: 'notLoaded'
}
type Resource = {
  id: string
  value: NativeCreationStart
  client: {
    request: Mock<(method: string, params: Record<string, unknown>) => Promise<unknown>>
    onAnyNotification(
      callback: (method: string, params: unknown) => void | Promise<void>
    ): () => void
    onTransportTermination(callback: (error: Error) => void): () => void
    onNotification(): () => void
    onRequest(): () => void
  }
  interruptTerminal: boolean
  historyFails: boolean
  readonly turn: ResourceTurn | undefined
  terminal(status: 'completed' | 'failed' | 'interrupted'): Promise<void>
  notify(method: string, params: unknown): Promise<void>
  terminate(): void
  close: Mock<() => Promise<void>>
  setInterrupt(callback: () => Promise<void>): void
  consumeSession: Mock<(id: string, supplied: PrivateSession, signal: AbortSignal) => void>
  connection(model: string): NativeRunConnection
}
const resources: Resource[] = []
const runs: Promise<unknown>[] = []
const makeResource = (
  value: NativeCreationStart,
  resumeId?: string,
  position?: NativeClosedPosition
): Resource => {
  const id = resumeId ?? randomUUID()
  const handlers = new Set<(method: string, params: unknown) => void | Promise<void>>()
  const terminations = new Set<(error: Error) => void>()
  const policy = { type: 'readOnly', networkAccess: false } as const
  const cwd = value.workbench?.cwd ?? '/tmp/private-generation'
  const roots = value.workbench?.runtimeWorkspaceRoots ?? [cwd]
  let installed = false,
    closed = false,
    interrupt: (() => Promise<void>) | undefined
  let turn:
    | {
        id: string
        status: 'inProgress' | 'completed' | 'failed' | 'interrupted'
        itemsView: 'notLoaded'
      }
    | undefined
  const notify = async (method: string, params: unknown): Promise<void> => {
    for (const handler of handlers) await handler(method, params)
  }
  const terminal = async (status: 'completed' | 'failed' | 'interrupted'): Promise<void> => {
    if (!turn) throw new Error('missing turn')
    turn = { ...turn, status }
    await notify('turn/completed', { threadId: id, turn })
  }
  const client = {
    request: vi.fn(async (method: string, params: Record<string, unknown>): Promise<unknown> => {
      if (method === 'thread/start' || method === 'thread/resume')
        return {
          thread: { id },
          model: 'enterprise-unqualified',
          modelProvider: 'daswork_enterprise',
          cwd,
          approvalPolicy: 'never',
          sandbox: policy
        }
      if (method === 'turn/start') {
        expect(installed).toBe(true)
        expect(params.environments).toEqual(value.lifetime === 'ephemeral' ? [] : undefined)
        expect(params.model).toMatch(/^dw-model-/)
        const saved = await store.readSessionOriginal(value.bootstrap.intent.creationOperationId)
        if (saved) expect(saved.workflow.turn?.nativeTurnId).toBeNull()
        turn = { id: randomUUID(), status: 'inProgress', itemsView: 'notLoaded' }
        return { turn }
      }
      if (method === 'turn/interrupt') {
        expect(params).toEqual({ threadId: id, turnId: turn!.id })
        if (resource.interruptTerminal)
          queueMicrotask(() => {
            // Like the transport dispatcher, retain delivery after a consumer failure.
            void terminal('interrupted').catch(() => undefined)
          })
        return {}
      }
      if (method === 'thread/read')
        return {
          thread: {
            id,
            historyMode: 'paginated',
            ephemeral: false,
            parentThreadId: null,
            forkedFromId: null,
            environments: [{ environmentId: 'local', cwd, runtimeWorkspaceRoots: roots }],
            status: { type: 'idle' }
          }
        }
      if (method === 'thread/turns/list') {
        if (resource.historyFails) throw new Error('unavailable')
        return {
          data: turn
            ? [turn]
            : position
              ? [
                  {
                    id: position.nativeTurnId,
                    status: position.nativeResult.toLowerCase(),
                    itemsView: 'notLoaded'
                  }
                ]
              : [],
          nextCursor: null
        }
      }
      if (method === 'turn/steer') return { turnId: params.expectedTurnId }
      if (method === 'thread/settings/update') return {}
      if (method === 'thread/goal/set')
        return { goal: { threadId: id, objective: params.objective, status: 'active' } }
      throw new Error('unexpected protocol ' + method)
    }),
    onAnyNotification: (callback: (method: string, params: unknown) => void | Promise<void>) => {
      handlers.add(callback)
      return () => {
        handlers.delete(callback)
      }
    },
    onTransportTermination: (callback: (error: Error) => void) => {
      terminations.add(callback)
      return () => {
        terminations.delete(callback)
      }
    },
    onNotification: () => () => undefined,
    onRequest: () => () => undefined
  }
  const resource = {
    id,
    client,
    value,
    interruptTerminal: true,
    historyFails: false,
    get turn() {
      return turn
    },
    terminal,
    notify,
    terminate: () => {
      for (const handler of terminations) handler(new Error('transport lost'))
    },
    close: vi.fn(async () => {
      closed = true
    }),
    setInterrupt: (callback: () => Promise<void>) => {
      interrupt = callback
    },
    consumeSession: vi.fn((_id: string, supplied: PrivateSession, signal: AbortSignal) => {
      expect(supplied.modelCredential).toEqual(session.modelCredential)
      expect(signal).toBe(value.signal)
      installed = true
    }),
    connection: (model: string): NativeRunConnection => ({
      client: client as never,
      generation: 1,
      thread: {
        method: resumeId ? 'thread/resume' : 'thread/start',
        params: { model: 'enterprise-unqualified' },
        ...(position ? { closedPosition: position } : {})
      },
      settings: {
        modelId: model,
        cwd,
        runtimeWorkspaceRoots: roots,
        approvalPolicy: 'never',
        approvalsReviewer: 'user',
        sandboxPolicy: policy
      },
      closure: {
        settings: {
          cwd,
          model,
          modelProvider: 'daswork_enterprise',
          approvalPolicy: 'never',
          sandboxPolicy: policy
        },
        scope: { cwd, runtimeWorkspaceRoots: roots, requireLocalEnvironment: true }
      },
      bindThread: (threadId) => {
        expect(threadId).toBe(id)
      },
      requireConnection: () => {
        if (closed) throw new Error('original connection closed')
      },
      rememberTerminal: (position) => {
        nativeClosedPositionSchema.parse(position)
      },
      release: async () => {
        await resource.close()
      }
    })
  }
  value.signal.addEventListener(
    'abort',
    () => {
      void interrupt?.().finally(() => resource.close())
    },
    { once: true }
  )
  return resource
}
function request(resumeThreadId?: string): CodexRunDriverInput {
  return {
    request: {
      chatId: resumeThreadId ?? randomUUID(),
      trigger: 'submit-message',
      messages: [
        { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'private input' }] }
      ]
    },
    modelId: selection.modelId,
    executionTarget: { cwd: '/tmp/workbench', runtimeWorkspaceRoots: ['/tmp/workbench'] } as never,
    abortSignal: new AbortController().signal,
    resumeThreadId
  }
}
const start = async (
  input = request()
): Promise<{
  session: CodexRunSession
  done: Promise<void>
  chunks: unknown[]
  resource: Resource
}> => {
  let live: CodexRunSession | undefined
  const result = await createNativeCodexRunDriver(launch, undefined, (value) =>
    service.prepareNativeRun(value)
  ).start({
    ...input,
    onSessionCreated: (session) => {
      live = session
      return input.onSessionCreated?.(session)
    }
  })
  const chunks: unknown[] = []
  const done = (async () => {
    for await (const chunk of result.toUIMessageStream()) chunks.push(chunk)
  })()
  runs.push(done)
  await vi.waitFor(() => expect(live?.turnId).toBeTruthy(), { timeout: 5_000 })
  return { session: live!, done, chunks, resource: resources.at(-1)! }
}
const ownerFor = async (
  id: string
): Promise<NonNullable<Awaited<ReturnType<ThreadOwnerStore['readSessions']>>[number]>> => {
  return (await store.readSessions()).find((owner) => owner.nativeThreadId === id)!
}

describe('enterprise context on the unique native core', { timeout: 15_000 }, () => {
  it('persists real identity and original credentials before one turn, then closes using bounded native evidence', async () => {
    const run = await start()
    const owner = await ownerFor(run.session.threadId)
    expect(owner.workflow.turn?.nativeTurnId).toBe(run.session.turnId)
    expect(owner.workflow.credentialInstalledAt).toBeTruthy()
    await run.resource.terminal('completed')
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow.state).toBe('CLOSED')
    expect(run.resource.close).not.toHaveBeenCalled()
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it('interrupts exactly the target on its original connection while another live dialog finishes with the same Key', async () => {
    const foreground = await start(),
      background = await start()
    expect(background.resource.turn?.status).toBe('inProgress')
    await Promise.all([foreground.session.interrupt(), foreground.session.interrupt()])
    await foreground.done
    expect(
      foreground.resource.client.request.mock.calls.filter(
        ([method]) => method === 'turn/interrupt'
      )
    ).toHaveLength(1)
    expect(
      background.resource.client.request.mock.calls.filter(
        ([method]) => method === 'turn/interrupt'
      )
    ).toHaveLength(0)
    expect(background.resource.turn?.status).toBe('inProgress')
    await background.resource.terminal('completed')
    await background.done
    const stopped = await ownerFor(foreground.session.threadId)
    expect(stopped.workflow).toMatchObject({
      state: 'CLOSED',
      turn: { nativeResult: 'INTERRUPTED' },
      stop: { localCacheState: 'CLEARED' }
    })
    for (const resource of resources)
      expect(resource.consumeSession.mock.calls[0][1].modelCredential).toEqual(
        session.modelCredential
      )
    expect(session.modelCredential?.state).toBe('READY')
    const continued = await start(request(foreground.session.threadId))
    expect(continued.session.threadId).toBe(foreground.session.threadId)
    await continued.resource.terminal('completed')
    await continued.done
  })
  it('keeps a natural completion that races Stop as COMPLETED with independent Stop intent', async () => {
    const run = await start()
    run.resource.interruptTerminal = false
    await run.session.interrupt()
    await run.resource.terminal('completed')
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow).toMatchObject({
      state: 'CLOSED',
      turn: { nativeResult: 'COMPLETED' },
      stop: {}
    })
  })
  it('coalesces explicit Stop with session Stop and preserves the caller request identity', async () => {
    const run = await start()
    const owner = await ownerFor(run.session.threadId)
    const requestId = randomUUID()
    await Promise.all([
      service.stopNativeChat({ requestId, workflowRequestId: owner.workflow.intent.requestId }),
      service.stopNativeChat({ requestId, workflowRequestId: owner.workflow.intent.requestId })
    ])
    await run.session.interrupt()
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow.stop?.requestId).toBe(requestId)
    expect(
      run.resource.client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
    ).toHaveLength(1)
  })
  it('still interrupts and releases the original connection when Stop persistence fails', async () => {
    const run = await start()
    const owner = await ownerFor(run.session.threadId)
    vi.spyOn(store, 'updateSession').mockRejectedValue(new Error('fixture storage unavailable'))
    await expect(
      service.stopNativeChat({
        requestId: randomUUID(),
        workflowRequestId: owner.workflow.intent.requestId
      })
    ).rejects.toThrow('fixture storage unavailable')
    await run.done
    expect(
      run.resource.client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
    ).toHaveLength(1)
    expect(run.resource.close).toHaveBeenCalledOnce()
    const saved = (await ownerFor(run.session.threadId)).workflow
    expect(saved.state).toBe('OPEN')
    expect(saved.stop).toBeUndefined()
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
  })
  it('reserves only one successor when two continuations race on a closed thread', async () => {
    const run = await start()
    await run.resource.terminal('completed')
    await run.done
    const results = await Promise.allSettled([
      service.prepareNativeRun(request(run.session.threadId)),
      service.prepareNativeRun(request(run.session.threadId))
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const accepted = results.find((result) => result.status === 'fulfilled')!
    if (accepted.status === 'fulfilled') await accepted.value.finish()
    expect(native.prepareResume).toHaveBeenCalledOnce()
  })
  it('does not convert a terminal without closure evidence into continuation rights', async () => {
    const run = await start()
    run.resource.historyFails = true
    await run.resource.terminal('interrupted')
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow).toMatchObject({
      state: 'UNKNOWN',
      turn: { nativeResult: 'INTERRUPTED' }
    })
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
  })
  it('keeps transport loss UNKNOWN through cold reads without issuing model/bootstrap requests', async () => {
    const run = await start()
    run.resource.terminate()
    await run.done
    const owner = await ownerFor(run.session.threadId)
    expect(owner.workflow.state).toBe('UNKNOWN')
    const reads = control.mock.calls.length
    service = makeService()
    service.updateSession(session)
    await service.listWorkbenchThreads()
    await service.readNativeChat({ requestId: owner.workflow.intent.requestId })
    expect(control).toHaveBeenCalledTimes(reads)
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
  })
  it('rejects cross-account history, Stop and continuation without changing permanent ownership', async () => {
    const run = await start()
    await run.resource.terminal('completed')
    await run.done
    const owner = await ownerFor(run.session.threadId)
    service.updateSession({ ...session, enterpriseId: randomUUID(), sessionRef: randomUUID() })
    expect(await service.listWorkbenchThreads()).toEqual([])
    await expect(
      service.withWorkbenchHistory(run.session.threadId, async () => undefined)
    ).rejects.toThrow()
    await expect(service.stopWorkbenchThread(run.session.threadId)).rejects.toThrow()
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
    expect((await store.readSessions())[0].enterpriseId).toBe(owner.enterpriseId)
  })
  it('withdraws new execution on logout and interrupts the matching original live session', async () => {
    const run = await start()
    service.updateSession(null)
    await run.done
    expect(
      run.resource.client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
    ).toHaveLength(1)
    await expect(service.prepareNativeRun(request())).rejects.toThrow('AUTH_UNAVAILABLE')
  })
  it('fails closed when catalog authorization changes before native creation', async () => {
    selectModel
      .mockImplementationOnce(async () => selection)
      .mockImplementation(async () => model('2'))
    await expect(service.prepareNativeRun(request())).rejects.toThrow()
    expect(native.prepare).not.toHaveBeenCalled()
  })
  it('keeps Stop independent of another conversation waiting for its model catalog', async () => {
    const run = await start()
    let release!: (value: NativeSessionModelSelection) => void
    selectModel.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        })
    )
    const waiting = service.prepareNativeRun(request())
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    try {
      const owner = await ownerFor(run.session.threadId)
      await service.stopNativeChat({
        requestId: randomUUID(),
        workflowRequestId: owner.workflow.intent.requestId
      })
      await run.done
      expect(run.resource.turn?.status).toBe('interrupted')
    } finally {
      release(selection)
      const context = await waiting
      await context.finish()
    }
  })
  it('accepts same-session credential redelivery without replacing an already installed Key', async () => {
    service.updateSession(null)
    service.updateSession({
      ...session,
      modelCredential: {
        contract: 'LITELLM_SESSION_V1',
        state: 'PENDING',
        expiresAt: null
      }
    })
    service.updateSession(session)
    const run = await start()
    service.updateSession({
      ...session,
      modelCredential: {
        ...session.modelCredential!,
        state: 'READY',
        key: 'sk-replacement',
        expiresAt: new Date(Date.now() + 86_401_000).toISOString()
      }
    })
    await run.done
    expect(run.resource.consumeSession.mock.calls[0][1].modelCredential).toEqual(
      session.modelCredential
    )
    expect(run.resource.turn?.status).toBe('interrupted')
    await expect(service.prepareNativeRun(request())).rejects.toThrow()
  })
  it.each(['PENDING', 'UNAVAILABLE', 'EXPIRED'] as const)(
    'rejects a %s credential before native/model requests',
    async (state) => {
      service.updateSession({
        ...session,
        modelCredential: { contract: 'LITELLM_SESSION_V1', state, expiresAt: null }
      })
      await expect(service.prepareNativeRun(request())).rejects.toThrow()
      expect(native.prepare).not.toHaveBeenCalled()
    }
  )
  it('ephemeral preparation has no owner/workflow and disposes its isolated resources', async () => {
    const context = await service.prepareNativeRun({ ...request(), ephemeral: true })
    expect(await store.readSessions()).toEqual([])
    expect(context.purpose).toBe('ephemeral-generation')
    await context.finish()
    expect(native.releaseEphemeral).toHaveBeenCalledOnce()
  })
})
