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
  type CodexRunDriverResult,
  type CodexRunSession
} from '../codexRun/CodexRunDriver'
import type { NativeRunConnection } from '../codexRun/NativeRunContext'
import { Installations } from '../pluginCenter/enterprise/Installations'
import { MarketReferences } from '../pluginCenter/enterprise/MarketReferences'
import { MarketPermissionChanged, MarketRuntimes } from '../pluginCenter/enterprise/MarketRuntimes'
import type { NativeSessionModelSelection } from '../models/ModelCatalogContracts'
import { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeTurnPosition } from './NativeTurnPosition'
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
function makeService(managedAliases?: () => Promise<string[]>): TaskService {
  return new TaskService(
    store,
    native,
    identity,
    verify,
    { currentGenerationSelection: selectModel },
    { allowLoopback: false, fetch: control, managedAliases }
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
      const resource = makeResource(value, value.nativeThreadId, value.previousTurn)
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
        readThread: async () =>
          ((await resource.client.request('thread/read', {})) as { thread: unknown }).thread,
        listTurns: async () => resource.client.request('thread/turns/list', {}),
        getThreadGoal: async () => null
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
    onRequest(
      method: string,
      handler: (params: unknown, request: { id: number }) => Promise<unknown>
    ): () => void
  }
  interruptTerminal: boolean
  historyFails: boolean
  threadStatus: string
  readonly turn: ResourceTurn | undefined
  terminal(status: 'completed' | 'failed' | 'interrupted'): Promise<void>
  notify(method: string, params: unknown): Promise<void>
  terminate(): void
  close: Mock<() => Promise<void>>
  serverRequest(method: string, params: unknown): Promise<unknown>
  setInterrupt(callback: () => Promise<void>): void
  consumeSession: Mock<(id: string, supplied: PrivateSession, signal: AbortSignal) => void>
  connection(model: string): NativeRunConnection
}
const resources: Resource[] = []
const runs: Promise<unknown>[] = []
const makeResource = (
  value: NativeCreationStart,
  resumeId?: string,
  position?: NativeTurnPosition
): Resource => {
  const id = resumeId ?? randomUUID()
  const serverRequests = new Map<
    string,
    (params: unknown, request: { id: number }) => Promise<unknown>
  >()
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
            status: { type: resource.threadStatus }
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
    onRequest: (
      method: string,
      handler: (params: unknown, request: { id: number }) => Promise<unknown>
    ) => {
      serverRequests.set(method, handler)
      return () => {
        serverRequests.delete(method)
      }
    }
  }
  const resource = {
    id,
    client,
    value,
    interruptTerminal: true,
    historyFails: false,
    threadStatus: 'idle',
    get turn() {
      return turn
    },
    terminal,
    notify,
    serverRequest: (method: string, params: unknown) =>
      serverRequests.get(method)!(params, { id: 1 }),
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
      marketRuntime: value.workbench?.plugins?.enterprise?.attach(async () => {
        // NativeCreation.close invalidates the credential and interrupts a bound session.
        await resource.close()
        await interrupt?.()
      }, 'preparing'),
      generation: 1,
      thread: {
        method: resumeId ? 'thread/resume' : 'thread/start',
        params: { model: 'enterprise-unqualified' },
        ...(position ? { previousTurn: position } : {})
      },
      settings: {
        modelId: model,
        cwd,
        runtimeWorkspaceRoots: roots,
        approvalPolicy: 'never',
        approvalsReviewer: 'user',
        sandboxPolicy: policy
      },
      boundary: {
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

async function sendRejectedReference(input: CodexRunDriverInput, directive: string): Promise<void> {
  input.request.messages[0].parts = [{ type: 'text', text: 'use ' + directive }]
  const result = await createNativeCodexRunDriver(launch, undefined, (value) =>
    service.prepareNativeRun(value)
  ).start(input)
  await expectPermissionRejection(result)
}

async function expectPermissionRejection(result: CodexRunDriverResult): Promise<void> {
  const chunks: unknown[] = []
  for await (const chunk of result.toUIMessageStream()) chunks.push(chunk)
  expect(chunks).toContainEqual(
    expect.objectContaining({
      type: 'error',
      errorText: new MarketPermissionChanged().message
    })
  )
}

describe('enterprise context on the unique native core', { timeout: 15_000 }, () => {
  it('rechecks enterprise MCP on resume even without a plugin capability reader', async () => {
    await service.shutdown()
    const aliases = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(['knowledge'])
      .mockResolvedValue([])
    service = makeService(aliases)
    service.updateSession(session)
    const first = await start()
    expect(first.resource.value.workbench?.threadConfig).toMatchObject({
      mcp_servers: { daswork_managed: { http_headers: { 'x-mcp-servers': 'knowledge' } } }
    })
    await first.resource.terminal('completed')
    await first.done
    const resumed = await start(request(first.session.threadId))
    expect(aliases).toHaveBeenCalledTimes(2)
    expect(resumed.resource.value.workbench?.threadConfig ?? {}).not.toHaveProperty(
      'mcp_servers.daswork_managed'
    )
    await resumed.resource.terminal('completed')
    await resumed.done
  })
  it('persists real identity and original credentials before one turn, then records the native result without a closure proof', async () => {
    const run = await start()
    const owner = await ownerFor(run.session.threadId)
    expect(owner.workflow.turn?.nativeTurnId).toBe(run.session.turnId)
    expect(owner.workflow.credentialInstalledAt).toBeTruthy()
    await run.resource.terminal('completed')
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow.turn?.nativeResult).toBe('COMPLETED')
    expect(run.resource.close).not.toHaveBeenCalled()
    expect(legacyTransport).not.toHaveBeenCalled()
  })
  it.each(['completed', 'failed', 'interrupted'] as const)(
    'continues the same thread after native %s with systemError metadata, without old writes',
    async (status) => {
      const run = await start()
      run.resource.threadStatus = 'systemError'
      await run.resource.terminal(status)
      await run.resource.terminal(status) // Duplicate native delivery cannot finish twice.
      await run.done
      expect(await service.readWorkbenchExecution(run.session.threadId)).toBeUndefined()
      const continued = await start(request(run.session.threadId))
      expect(continued.session.threadId).toBe(run.session.threadId)
      expect(continued.session.turnId).not.toBe(run.session.turnId)
      await continued.resource.terminal('completed')
      await continued.done
      expect(legacyTransport).not.toHaveBeenCalled()
      expect((await ownerFor(run.session.threadId)).workflow).not.toHaveProperty('terminal')
    }
  )
  it('reconciles a disconnected exact original turn and sends only the next explicit input', async () => {
    const run = await start()
    const oldId = run.session.turnId
    run.resource.terminate()
    await run.done
    expect(await service.readWorkbenchExecution(run.session.threadId)).toMatchObject({
      source: 'native',
      phase: 'UNKNOWN'
    })
    // Native history later establishes the original outcome, with no active event consumer.
    await run.resource.terminal('failed')
    run.resource.threadStatus = 'systemError'
    service = makeService()
    service.updateSession(session)
    expect(await service.readWorkbenchExecution(run.session.threadId)).toBeUndefined()
    expect((await ownerFor(run.session.threadId)).workflow.turn).toMatchObject({
      nativeTurnId: oldId,
      nativeResult: 'FAILED'
    })
    expect(resources).toHaveLength(1)
    const continued = await start(request(run.session.threadId))
    await continued.resource.terminal('completed')
    await continued.done
    expect(resources).toHaveLength(2)
    expect(
      resources
        .flatMap((resource) => resource.client.request.mock.calls)
        .filter(([method]) => method === 'turn/start')
    ).toHaveLength(2)
  })
  it('does not treat systemError alone or an unrelated latest turn as original termination', async () => {
    const run = await start()
    run.resource.terminate()
    await run.done
    run.resource.threadStatus = 'systemError'
    expect(await service.readWorkbenchExecution(run.session.threadId)).toMatchObject({
      phase: 'UNKNOWN'
    })
    const original = run.resource.client.request.getMockImplementation()!
    run.resource.client.request.mockImplementation(async (method, params) =>
      method === 'thread/turns/list'
        ? {
            data: [{ id: 'foreign-turn', status: 'failed', itemsView: 'notLoaded' }],
            nextCursor: null
          }
        : original(method, params)
    )
    expect(await service.readWorkbenchExecution(run.session.threadId)).toMatchObject({
      phase: 'UNKNOWN'
    })
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
    const retry = request()
    await expect(
      service.prepareNativeRun({
        ...retry,
        startFreshTerminalRetry: true,
        request: {
          ...retry.request,
          trigger: 'regenerate-message',
          body: { threadId: run.session.threadId, retryTerminalTurn: true }
        }
      })
    ).rejects.toThrow()
    expect(resources).toHaveLength(1)
  })
  it('keeps a terminal turn open until its in-flight approval response is resolved', async () => {
    let resolve!: (decision: 'accept') => void
    const decision = new Promise<'accept'>((done) => {
      resolve = done
    })
    const command = vi.fn(async () => decision)
    const run = await start({ ...request(), approvals: { command } })
    let settled = false
    void run.done.then(() => {
      settled = true
    })
    const approval = run.resource.serverRequest('item/commandExecution/requestApproval', {
      threadId: run.session.threadId,
      turnId: run.session.turnId,
      itemId: 'command'
    })
    await vi.waitFor(() => expect(command).toHaveBeenCalledOnce())
    await run.resource.terminal('completed')
    expect(settled).toBe(false)
    resolve('accept')
    await approval
    await run.done
    expect(settled).toBe(true)
  })
  it('does not finish an active Goal at its intermediate completed turn', async () => {
    const run = await start({
      ...request(),
      goalContinuous: true,
      onSessionCreated: async (session) => {
        await session.setThreadGoal({ objective: 'fixture goal', status: 'active' })
      }
    })
    let settled = false
    void run.done.then(() => {
      settled = true
    })
    await run.resource.terminal('completed')
    expect(settled).toBe(false)
    expect(await service.readWorkbenchExecution(run.session.threadId)).toBeUndefined()
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
    await run.resource.notify('thread/goal/updated', {
      threadId: run.session.threadId,
      goal: { status: 'complete', objective: 'fixture goal' }
    })
    await run.done
    expect(settled).toBe(true)
  })
  it('does not publish a new thread for a stale enterprise reference', async () => {
    const onThreadStarted = vi.fn()
    await sendRejectedReference(
      { ...request(), onThreadStarted },
      ':plugin[reports]{name=plugin://reports@daswork-hub}'
    )
    expect(onThreadStarted).not.toHaveBeenCalled()
    expect(resources[0].client.request).not.toHaveBeenCalledWith('thread/start', expect.anything())
    expect(await new ThreadOwnerStore(root, codec).readSessions()).toEqual([])
  })
  it('keeps the old head when the lease expires during native preparation', async () => {
    const first = await start()
    const id = first.session.threadId
    await first.resource.terminal('completed')
    await first.done
    const prior = await ownerFor(id)
    vi.mocked(native.prepareResume).mockRejectedValueOnce(new MarketPermissionChanged())
    await expect(service.prepareNativeRun(request(id))).rejects.toBeInstanceOf(
      MarketPermissionChanged
    )
    expect(await ownerFor(id)).toEqual(prior)
    const next = await start(request(id))
    await next.resource.terminal('completed')
    await next.done
  })
  it.each([
    ':plugin[reports]{name=plugin://reports@daswork-hub}',
    ':skill[reports]{name=/workspace/daswork-hub/skill-reports/reports/SKILL.md}'
  ])(
    'restores the last completed turn after rejecting an unsent reference %s',
    async (directive) => {
      const first = await start()
      const id = first.session.threadId
      await first.resource.terminal('completed')
      await first.done
      const prior = await ownerFor(id)
      await sendRejectedReference(request(id), directive)
      const rejected = resources.at(-1)!
      expect(rejected.client.request).not.toHaveBeenCalledWith('turn/start', expect.anything())
      const cold = new ThreadOwnerStore(root, codec)
      expect(await cold.readSessions()).toEqual([prior])
      expect(
        await cold.readSessionOriginal(rejected.value.bootstrap.intent.creationOperationId)
      ).toBeUndefined()
      expect(await service.readWorkbenchExecution(id)).toBeUndefined()
      const next = await start(request(id))
      expect(next.session.threadId).toBe(id)
      await next.resource.terminal('completed')
      await next.done
      expect((await ownerFor(id)).workflow.intent.predecessor?.requestId).toBe(
        prior.workflow.intent.requestId
      )
    }
  )
  it('drops a recorded attempt if the grant expires immediately before turn/start', async () => {
    let valid = true
    const runtime = new MarketRuntimes()
      .snapshot(['reports'], new MarketReferences(new Installations(root), []), () => valid)!
      .attach(async () => {})
    const driver = createNativeCodexRunDriver(launch, undefined, async (value) => {
      const context = await service.prepareNativeRun(value)
      return {
        ...context,
        marketRuntime: runtime,
        beforeExecution: async () => {
          await context.beforeExecution()
          valid = false
        }
      }
    })
    await expectPermissionRejection(await driver.start(request()))
    expect(resources[0].client.request).not.toHaveBeenCalledWith('turn/start', expect.anything())
    expect(await new ThreadOwnerStore(root, codec).readSessions()).toEqual([])
  })
  it.each(['thread/resume', 'beforeExecution'])(
    'restores a continuation revoked during %s before dispatch',
    async (checkpoint) => {
      const first = await start()
      const id = first.session.threadId
      await first.resource.terminal('completed')
      await first.done
      const prior = await ownerFor(id)
      const runtimes = new MarketRuntimes()
      let valid = true
      const enterprise = runtimes.snapshot(
        ['reports'],
        new MarketReferences(new Installations(root), []),
        () => valid
      )
      const revoke = (): void => {
        valid = false
        void runtimes.retire('reports')
      }
      const driver = createNativeCodexRunDriver(launch, undefined, async (value) => {
        const context = await service.prepareNativeRun(value, async () => ({
          skills: { settings: {}, extraRoots: [] },
          plugins: { root, enabled: true, settings: {}, enterprise },
          mcpServers: {}
        }))
        const { request } = resources.at(-1)!.client
        const original = request.getMockImplementation()!
        request.mockImplementation(async (method, params) => {
          if (method === checkpoint) revoke()
          return original(method, params)
        })
        return {
          ...context,
          beforeExecution: async () => {
            await context.beforeExecution()
            if (checkpoint === 'beforeExecution') revoke()
          }
        }
      })
      await expectPermissionRejection(await driver.start(request(id)))
      const resource = resources.at(-1)!
      expect(resource.close).toHaveBeenCalled()
      expect(resource.client.request).not.toHaveBeenCalledWith('turn/start', expect.anything())
      expect(await service.readWorkbenchExecution(id)).toBeUndefined()
      expect(await ownerFor(id)).toEqual(prior)
      const resumed = await start(request(id))
      await resumed.resource.terminal('completed')
      await resumed.done
    }
  )
  it('retains an uncertain attempt with no trustworthy turn ID without starting another input', async () => {
    const context = await service.prepareNativeRun(request())
    const id = resources[0].id
    await context.onThreadBound(id)
    await context.beforeExecution()
    await context.finish(new Error('lost before turn ID'))
    expect(await service.readWorkbenchExecution(id)).toMatchObject({
      source: 'native',
      phase: 'UNKNOWN'
    })
    await expect(service.prepareNativeRun(request(id))).rejects.toThrow()
    expect(native.prepareResume).not.toHaveBeenCalled()
  })
  it('rejects continuation in a changed original environment before reserving it', async () => {
    const run = await start()
    await run.resource.terminal('completed')
    await run.done
    await expect(
      service.prepareNativeRun({
        ...request(run.session.threadId),
        executionTarget: { cwd: '/different', runtimeWorkspaceRoots: ['/different'] } as never
      })
    ).rejects.toThrow()
    expect(native.prepareResume).not.toHaveBeenCalled()
    expect((await ownerFor(run.session.threadId)).workflow.turn?.nativeResult).toBe('COMPLETED')
  })
  it('blocks a competing send or move only until this thread mutation exits', async () => {
    const run = await start()
    const id = run.session.threadId
    await expect(service.withWorkbenchMutation((m) => m.idle([id]))).rejects.toThrow('运行')
    await run.resource.terminal('completed')
    await run.done
    await expect(
      service.withWorkbenchMutation(async (m) => {
        await m.idle([id])
        await expect(service.withWorkbenchMutation((other) => other.idle([id]))).rejects.toThrow(
          '运行'
        )
        await expect(service.prepareNativeRun(request(id))).rejects.toThrow()
        throw new Error('commit failed')
      })
    ).rejects.toThrow('commit failed')
    expect(native.prepareResume).not.toHaveBeenCalled()
    const continued = await start(request(id))
    await continued.resource.terminal('completed')
    await continued.done
    expect(continued.session.threadId).toBe(id)
  })
  it('does not authorize a different account to mutate a settled local thread', async () => {
    const run = await start()
    await run.resource.terminal('completed')
    await run.done
    service.updateSession({
      ...session,
      user: { ...session.user, id: '84' },
      sessionRef: randomUUID()
    })
    await expect(
      service.withWorkbenchMutation((m) => m.idle([run.session.threadId]))
    ).rejects.toThrow('找不到')
    expect(await service.listWorkbenchThreads()).toEqual([])
  })
  it.each([
    { cwd: '/different', runtimeWorkspaceRoots: ['/different'], unloaded: false },
    { cwd: '/tmp/workbench', runtimeWorkspaceRoots: ['/different'], unloaded: false },
    { cwd: '/different', runtimeWorkspaceRoots: ['/different'], unloaded: true }
  ])(
    'checks the native environment before resuming an owner without V2 environment facts: %j',
    async (target) => {
      const run = await start()
      await run.resource.terminal('completed')
      await run.done
      // V2 decoding yields this same owner shape with no persisted environment fact.
      const readSessions = store.readSessions.bind(store)
      const readOriginal = store.readSessionOriginal.bind(store)
      vi.spyOn(store, 'readSessions').mockImplementation(async () => {
        const entries = await readSessions()
        for (const entry of entries) delete entry.environment
        return entries
      })
      vi.spyOn(store, 'readSessionOriginal').mockImplementation(async (id) => {
        const entry = await readOriginal(id)
        if (entry) delete entry.environment
        return entry
      })
      if (target.unloaded) {
        const original = run.resource.client.request.getMockImplementation()!
        run.resource.client.request.mockImplementation(async (method, params) => {
          const result = await original(method, params)
          if (method !== 'thread/read') return result
          const { thread } = result as { thread: Record<string, unknown> }
          return {
            thread: {
              ...thread,
              cwd: '/tmp/workbench',
              environments: null,
              status: { type: 'notLoaded' }
            }
          }
        })
      }
      const before = (await ownerFor(run.session.threadId)).workflow.intent.requestId
      await expect(
        service.prepareNativeRun({
          ...request(run.session.threadId),
          executionTarget: {
            cwd: target.cwd,
            runtimeWorkspaceRoots: target.runtimeWorkspaceRoots
          } as never
        })
      ).rejects.toThrow()
      expect(native.prepareResume).not.toHaveBeenCalled()
      expect((await ownerFor(run.session.threadId)).workflow.intent.requestId).toBe(before)
      expect(resources).toHaveLength(1)
    }
  )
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
    expect(saved).not.toHaveProperty('state')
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
  it('blocks a new submission while the original native state cannot be read', async () => {
    const run = await start()
    run.resource.historyFails = true
    await run.resource.terminal('interrupted')
    await run.done
    expect((await ownerFor(run.session.threadId)).workflow).toMatchObject({
      turn: { nativeResult: 'INTERRUPTED' }
    })
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
  })
  it('keeps transport loss UNKNOWN through cold reads without issuing model/bootstrap requests', async () => {
    const run = await start()
    run.resource.terminate()
    await run.done
    const owner = await ownerFor(run.session.threadId)
    expect(owner.workflow.turn?.nativeResult).toBeNull()
    const reads = control.mock.calls.length
    service = makeService()
    service.updateSession(session)
    await service.listWorkbenchThreads()
    await service.readNativeChat({ requestId: owner.workflow.intent.requestId })
    expect(control).toHaveBeenCalledTimes(reads)
    await expect(service.prepareNativeRun(request(run.session.threadId))).rejects.toThrow()
  })
  it('checks the saved turn and workspace before reopening a page without issuing a workflow', async () => {
    const run = await start()
    const { threadId } = run.session
    const capabilities = vi.fn(async () => ({
      skills: { extraRoots: [], settings: {} },
      plugins: { root, enabled: true, settings: {} },
      mcpServers: {}
    }))
    native.resumePluginPage = vi.fn<NativeThreadHost['resumePluginPage']>(
      async (_id, _source, input) => {
        const prepared = await input.prepare()
        expect(prepared.cwd).toBe('/tmp/workbench')
        expect(prepared.runtimeWorkspaceRoots).toEqual(['/tmp/workbench'])
      }
    )
    await expect(service.resumePluginThread(threadId, capabilities)).rejects.toThrow(
      'PLUGIN_THREAD_UNAVAILABLE'
    )
    await run.resource.terminal('completed')
    await run.done
    const before = await ownerFor(threadId)
    const requests = control.mock.calls.length
    await service.resumePluginThread(threadId, capabilities)
    expect(capabilities).toHaveBeenCalledOnce()
    expect(capabilities).toHaveBeenCalledWith('/tmp/workbench', expect.any(AbortSignal))
    expect(await ownerFor(threadId)).toEqual(before)
    expect(control).toHaveBeenCalledTimes(requests)
    expect(native.prepareResume).not.toHaveBeenCalled()
  })
  it('plans nested forks before their parents and rejects incomplete selections', async () => {
    const owners: Awaited<ReturnType<ThreadOwnerStore['readSessions']>> = []
    for (let index = 0; index < 4; index++) {
      const run = await start()
      await run.resource.terminal('completed')
      await run.done
      owners.push(await ownerFor(run.session.threadId))
    }
    const [root, child, sibling, leaf] = owners
    for (const [entry, parent] of [
      [child, root],
      [sibling, root],
      [leaf, child]
    ]) {
      entry.fork = {
        threadId: parent.nativeThreadId!,
        turnId: parent.workflow.turn!.nativeTurnId!,
        requestId: parent.workflow.intent.requestId,
        layoutId: parent.layout!.intent.creationOperationId,
        layoutTaskId: parent.layout!.intent.clientTaskId
      }
    }
    vi.spyOn(store, 'readSessions').mockResolvedValue(owners)
    const original = native.withHistory
    native.withHistory = (id, source, work, parent) =>
      original(id, source, (client) => {
        const read = client.readThread.bind(client)
        client.readThread = async () => ({ ...(await read(id)), forkedFromId: parent ?? null })
        client.listAllThreads = async () => []
        return work(client)
      })
    await service.withWorkbenchMutation(async (mutation) => {
      const ids = owners.map((owner) => owner.nativeThreadId!)
      await expect(mutation.deletionPlan(ids.slice(0, 3))).rejects.toThrow('其他分叉')
      const plan = await mutation.deletionPlan(ids)
      const order = plan.map(({ id }) => id)
      expect(order).toHaveLength(ids.length)
      expect(order.at(-1)).toBe(root.nativeThreadId)
      expect(order.indexOf(leaf.nativeThreadId!)).toBeLessThan(order.indexOf(child.nativeThreadId!))
    })
  })
  it('serializes restore with a pending deletion and refuses an already restored archive', async () => {
    const run = await start()
    await run.resource.terminal('completed')
    await run.done
    const id = run.session.threadId
    const remove = vi.fn()
    const listAllThreads = vi.fn(async () => [])
    const original = native.withHistory
    native.withHistory = (threadId, source, work) =>
      original(threadId, source, (client) =>
        work(Object.assign(client, { listAllThreads, deleteThread: remove }))
      )
    await service.withWorkbenchMutation(async (mutation) => {
      await mutation.idle([id])
      await expect(service.restoreWorkbenchThread(id)).rejects.toThrow('会话操作尚未完成')
      await expect(mutation.delete(id, 'archived')).rejects.toThrow('已不在归档中')
    })
    expect(listAllThreads).toHaveBeenCalledWith({ archived: true, modelProviders: [] })
    expect(remove).not.toHaveBeenCalled()
    const restore = vi.spyOn(service, 'withWorkbenchHistory').mockResolvedValueOnce(undefined)
    await service.restoreWorkbenchThread(id)
    expect(restore).toHaveBeenCalledOnce()
  })
  it('uses one owner snapshot per history scan and discards it on account change', async () => {
    for (let index = 0; index < 2; index++) {
      const run = await start()
      await run.resource.terminal('completed')
      await run.done
    }
    const reads = vi.spyOn(store, 'readSessions')
    await service.withWorkbenchHistoryScan(async (sources) => {
      expect(sources.size).toBe(2)
      for (const source of sources.values()) await source(async () => undefined)
    })
    expect(reads).toHaveBeenCalledTimes(1)
    await expect(
      service.withWorkbenchHistoryScan(async (sources) => {
        service.updateSession(null)
        for (const source of sources.values())
          await expect(source(async () => undefined)).rejects.toThrow('AUTH_CHANGED')
      })
    ).rejects.toThrow('AUTH_CHANGED')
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
    const openPlugin = vi.fn()
    await expect(service.withPluginThread(run.session.threadId, openPlugin)).rejects.toThrow(
      'NOT_FOUND'
    )
    await expect(service.resumePluginThread(run.session.threadId, openPlugin)).rejects.toThrow(
      'NOT_FOUND'
    )
    expect(openPlugin).not.toHaveBeenCalled()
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
