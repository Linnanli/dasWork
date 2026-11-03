import { NativeMessageStream } from './NativeMessageStream'
// @vitest-environment node
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import {
  NativeCreation,
  nativeCreationConfig,
  nativeCreationLaunch,
  nativeEnterpriseProviderConfig,
  type NativeCreationStart,
  type NativeCreationResume,
  type NativeCreationTurn,
  type NativeCreationSource,
  type NativeWorkbenchSteer,
  type NativeWorkbenchContext
} from './NativeCreation'
import { NativeThreadHost } from './NativeThreadHost'
import type { CredentialClaimScope } from './TaskService'
import type { PrivateSession } from '../auth/SessionStore'
import { localNativeSessionThreadBootstrapSchema } from './NativeThreadBootstrap'

const mocks = vi.hoisted(() => ({
  hosts: [] as Array<{
    launch: CodexAppServerLaunchOptions
    request: ReturnType<typeof vi.fn>
    release: ReturnType<typeof vi.fn>
    shutdown: ReturnType<typeof vi.fn>
    notify(method: string, params: unknown): Promise<void>
    serverRequest(method: string, params: unknown): Promise<unknown>
    terminate?: () => void
  }>,
  request: undefined as
    | ((
        method: string,
        params: { threadId?: string },
        index: number,
        timeoutMs?: number
      ) => Promise<unknown>)
    | undefined,
  acquire: undefined as (() => Promise<void>) | undefined,
  start: undefined as (() => Promise<string>) | undefined
}))
vi.mock('../codexRun/HostCodexConnection', () => ({
  HostCodexConnection: class {
    host
    private readonly notifications = new Set<
      (method: string, params: unknown) => void | Promise<void>
    >()
    private readonly terminations = new Set<() => void>()
    private readonly requests = new Map<
      string,
      (params: unknown, request: { id: number }) => Promise<unknown>
    >()
    constructor(launch: CodexAppServerLaunchOptions) {
      const id = randomUUID()
      this.host = {
        launch,
        request: vi.fn(
          async (
            method: string,
            params: { threadId?: string },
            timeoutMs?: number
          ): Promise<unknown> => {
            if (mocks.request)
              return mocks.request(method, params, mocks.hosts.indexOf(this.host), timeoutMs)
            return {
              thread: {
                id: method === 'thread/start' ? await (mocks.start?.() ?? id) : params.threadId
              }
            }
          }
        ),
        release: vi.fn(async () => undefined),
        shutdown: vi.fn(async () => undefined),
        notify: async (method: string, params: unknown): Promise<void> => {
          for (const callback of this.notifications) await callback(method, params)
        },
        serverRequest: async (method: string, params: unknown): Promise<unknown> => {
          const handler = this.requests.get(method)
          if (!handler) throw new Error('Server request handler unavailable')
          return handler(params, { id: 1 })
        },
        terminate: undefined as (() => void) | undefined
      }
      mocks.hosts.push(this.host)
    }
    async acquireLease(): Promise<unknown> {
      await mocks.acquire?.()
      return {
        client: {
          request: this.host.request,
          onNotification: (
            method: string,
            callback: (params: unknown) => void | Promise<void>
          ): (() => void) => {
            const listener = async (actual: string, params: unknown): Promise<void> => {
              if (actual === method) await callback(params)
            }
            this.notifications.add(listener)
            return () => {
              this.notifications.delete(listener)
            }
          },
          onRequest: (
            method: string,
            callback: (params: unknown, request: { id: number }) => Promise<unknown>
          ): (() => void) => {
            this.requests.set(method, callback)
            return () => {
              this.requests.delete(method)
            }
          },
          onAnyNotification: (
            callback: (method: string, params: unknown) => void | Promise<void>
          ): (() => void) => {
            this.notifications.add(callback)
            return () => {
              this.notifications.delete(callback)
            }
          },
          onTransportTermination: (callback: () => void): (() => void) => {
            this.terminations.add(callback)
            this.host.terminate = () => {
              for (const fn of this.terminations) fn()
            }
            return () => {
              this.terminations.delete(callback)
            }
          }
        },
        release: this.host.release
      }
    }
    async shutdown(): Promise<void> {
      await this.host.shutdown()
    }
  }
}))
const run = promisify(execFile)
const helper = join(process.cwd(), 'resources/enterprise-native/credential-helper.mjs')
const paths = { helperPath: helper }
const roots: string[] = []
const creations: NativeCreation[] = []
const managers: NativeThreadHost[] = []
const sha = (value: Uint8Array): string => createHash('sha256').update(value).digest('hex')
beforeEach(() => {
  mocks.hosts.length = 0
  mocks.acquire = undefined
  mocks.request = undefined
  mocks.start = undefined
})
afterEach(async () => {
  await Promise.all(managers.splice(0).map((manager) => manager.shutdown()))
  await Promise.all(creations.splice(0).map((creation) => creation.close()))
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  vi.restoreAllMocks()
})
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function fixture(admissionV2 = false): Promise<{
  root: string
  source: NativeCreationSource
  input: NativeCreationStart
  controller: AbortController
}> {
  const root = await mkdtemp(join(tmpdir(), 'daswork-native-creation-unit-'))
  roots.push(root)
  const intent = {
    schemaVersion: 1 as const,
    profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1' as const,
    creationOperationId: randomUUID(),
    clientTaskId: randomUUID(),
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    executionInstanceId: randomUUID(),
    proofKeyFingerprint: 'a'.repeat(64)
  }
  const source: NativeCreationSource = {
    intent,
    receipt: {
      ...intent,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
      authVersion: '1',
      serviceId: 'unit',
      gatewayId: 'gateway-unit',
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
    }
  }
  if (admissionV2) {
    source.intent = {
      ...source.intent,
      schemaVersion: 2,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V2'
    }
    source.receipt = {
      ...source.receipt!,
      schemaVersion: 2,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V2',
      requestAdmissionProfile: 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2'
    }
  }
  const controller = new AbortController()
  return {
    root,
    source,
    controller,
    input: {
      bootstrap: source,
      signal: controller.signal,
      authorityExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      requireCurrent: () => undefined
    }
  }
}
async function start(
  f: Pick<Awaited<ReturnType<typeof fixture>>, 'root' | 'input'>
): Promise<NativeCreation> {
  const creation = await NativeCreation.start(f.root, paths, process.env, f.input)
  creations.push(creation)
  return creation
}
function claim(f: Awaited<ReturnType<typeof fixture>>, id: string): CredentialClaimScope {
  return {
    operationId: randomUUID(),
    enterpriseId: f.source.intent.enterpriseId,
    subjectId: '42',
    sessionRef: f.source.intent.sessionRef,
    executionInstanceId: f.source.intent.executionInstanceId,
    taskId: randomUUID(),
    nativeThreadId: id,
    generation: '1',
    bindingId: randomUUID(),
    credentialId: randomUUID(),
    deliveryId: randomUUID(),
    leaseId: randomUUID(),
    expiresAt: new Date(Date.now() + 90_000).toISOString()
  }
}
describe('original production native creation', () => {
  it('refreshes native helper authentication through the existing provider configuration', async () => {
    const f = await fixture()
    const config = parse(nativeEnterpriseProviderConfig(f.source.receipt!, paths))
    expect(config.model_providers).toMatchObject({
      daswork_enterprise: { auth: { refresh_interval_ms: 1000 } }
    })
  })
  it('loads the current account plugin store through native config without changing the provider file', async () => {
    const f = await fixture()
    const root = join(f.root, 'account', 'plugins')
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      plugins: { root, settings: { 'demo@local': { enabled: true } }, enabled: true }
    }
    await start(f)
    const host = mocks.hosts[0]
    expect(await realpath(join(host.launch.env!.CODEX_HOME!, 'plugins'))).toBe(await realpath(root))
    expect(host.request).toHaveBeenLastCalledWith(
      'thread/start',
      expect.objectContaining({
        config: {
          plugins: { 'demo@local': { enabled: true } },
          features: { plugins: true }
        }
      })
    )
    expect(await readFile(join(host.launch.env!.CODEX_HOME!, 'config.toml'), 'utf8')).toBe(
      nativeCreationConfig(f.source, paths)
    )
  })

  it('keeps native chat available when the account plugin store cannot be bound', async () => {
    const f = await fixture()
    const root = join(f.root, 'not-a-directory')
    await writeFile(root, 'invalid plugin store')
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      plugins: { root, settings: { 'demo@local': { enabled: true } }, enabled: true }
    }
    const creation = await start(f)
    expect(creation.id).toBeTruthy()
    expect(mocks.hosts[0].request).toHaveBeenLastCalledWith(
      'thread/start',
      expect.objectContaining({
        config: {
          plugins: { 'demo@local': { enabled: true } },
          features: { plugins: false }
        }
      })
    )
  })
  it('registers account skill roots before thread creation without changing private provider config', async () => {
    const f = await fixture()
    const settings = { config: [{ path: '/account/skills/demo/SKILL.md', enabled: false }] }
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      skills: { extraRoots: ['/account/skills'], settings }
    }
    await start(f)
    const host = mocks.hosts[0]
    expect(host.request.mock.calls.map(([method]) => method)).toEqual([
      'skills/extraRoots/set',
      'thread/start'
    ])
    expect(host.request).toHaveBeenNthCalledWith(
      1,
      'skills/extraRoots/set',
      { extraRoots: ['/account/skills'] },
      5_000
    )
    expect(host.request).toHaveBeenLastCalledWith(
      'thread/start',
      expect.objectContaining({ config: { skills: settings } })
    )
    expect(await readFile(join(host.launch.env!.CODEX_HOME!, 'config.toml'), 'utf8')).toBe(
      nativeCreationConfig(f.source, paths)
    )
  })

  it('does not create a thread when native skill registration fails', async () => {
    const f = await fixture()
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      skills: { extraRoots: ['/account/skills'], settings: {} }
    }
    mocks.request = async () => {
      throw new Error('unsupported native capability')
    }
    await expect(start(f)).rejects.toThrow('unavailable')
    expect(mocks.hosts[0].request).toHaveBeenCalledOnce()
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledOnce()
  })

  it('uses original workspace, attachments, tool snapshot and approval routes with V3 terminal metadata', async () => {
    const f = await fixture()
    const command = vi.fn(async () => 'accept'),
      fileChange = vi.fn(async () => 'accept')
    const dynamic = vi.fn(async () => ({ success: true, contentItems: [] }))
    const sandboxPolicy = {
      type: 'workspaceWrite',
      writableRoots: [f.root],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false
    }
    const workbench: NativeWorkbenchContext = {
      cwd: f.root,
      runtimeWorkspaceRoots: [f.root],
      clientUserMessageId: 'input',
      input: [
        { type: 'text', text: 'original', text_elements: [] },
        { type: 'localImage', path: join(f.root, 'image.png') }
      ],
      approvalSettings: {
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: 'workspace-write',
        sandboxPolicy
      },
      dynamicTools: [
        {
          type: 'function',
          name: 'fixture_tool',
          description: 'Main fixture',
          inputSchema: { type: 'object' }
        }
      ],
      threadConfig: { mcp_servers: {} },
      approvals: { command, fileChange },
      onDynamicToolCall: dynamic
    }
    f.input.workbench = workbench
    const creation = await start(f),
      host = mocks.hosts[0],
      id = 'turn-workbench'
    expect(host.request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        cwd: f.root,
        approvalPolicy: 'on-request',
        sandbox: 'workspace-write',
        runtimeWorkspaceRoots: [f.root],
        dynamicTools: workbench.dynamicTools,
        config: { mcp_servers: {}, projects: { [f.root]: { trust_level: 'trusted' } } }
      })
    )
    const terminal = { id, status: 'completed' }
    const scope = { threadId: creation.id, turnId: id }
    const changes = [{ path: join(f.root, 'file.txt'), kind: { type: 'add' }, diff: '+value' }]
    host.request.mockImplementation(async (method) => {
      if (method === 'turn/start') {
        await host.notify('turn/started', {
          threadId: creation.id,
          turn: { id, status: 'inProgress' }
        })
        await host.notify('item/started', {
          ...scope,
          item: { id: 'patch', type: 'fileChange', changes }
        })
        await expect(
          host.serverRequest('item/commandExecution/requestApproval', {
            ...scope,
            itemId: 'command'
          })
        ).resolves.toEqual({ decision: 'accept' })
        await expect(
          host.serverRequest('item/fileChange/requestApproval', { ...scope, itemId: 'patch' })
        ).resolves.toEqual({ decision: 'accept' })
        await expect(
          host.serverRequest('item/tool/call', { ...scope, callId: 'tool' })
        ).resolves.toEqual({ success: true, contentItems: [] })
        return { turn: terminal }
      }
      if (method === 'thread/read')
        return {
          thread: {
            id: creation.id,
            historyMode: 'paginated',
            ephemeral: false,
            parentThreadId: null,
            forkedFromId: null,
            environments: [
              { environmentId: 'local', cwd: f.root, runtimeWorkspaceRoots: [f.root] }
            ],
            status: { type: 'idle' }
          }
        }
      if (method === 'thread/turns/list')
        return {
          data: [
            {
              ...terminal,
              itemsView: 'notLoaded',
              items: [
                { id: 'input', type: 'userMessage' },
                { id: 'patch', type: 'fileChange' },
                { id: 'tool', type: 'dynamicToolCall' }
              ]
            }
          ],
          nextCursor: null
        }
      if (method === 'thread/backgroundTerminals/list') return { data: [], nextCursor: null }
      throw new Error('Unexpected workbench RPC')
    })
    const known = vi.fn(async () => undefined)
    const result = await creation.turn(creation.id, {
      text: 'original',
      model: 'dw-model-1-r1-p1',
      signal: f.controller.signal,
      requireCurrent: () => undefined,
      requireActivityCurrent: () => undefined,
      onKnownTurn: known,
      onTerminal: () => undefined
    })
    expect(result.activityEvidence).toMatchObject({
      schemaVersion: 3,
      profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3'
    })
    expect(host.request).toHaveBeenCalledWith(
      'turn/start',
      expect.objectContaining({
        input: workbench.input,
        sandboxPolicy,
        approvalPolicy: 'on-request',
        cwd: f.root
      })
    )
    expect(fileChange).toHaveBeenCalledWith(expect.objectContaining({ ...scope, changes }))
    expect(dynamic).toHaveBeenCalledWith(expect.objectContaining(scope), f.controller.signal)
    expect(known).toHaveBeenCalledExactlyOnceWith(id)
    await expect(host.serverRequest('item/tool/call', scope)).rejects.toThrow('handler unavailable')
  })

  it('rejects foreign approvals and withdraws a pending approval response after logout', async () => {
    const f = await fixture(),
      approval = deferred<string>()
    let current = true
    f.input.requireCurrent = () => {
      if (!current) throw new Error('signed out')
    }
    const command = vi.fn(() => approval.promise)
    f.input.workbench = { cwd: f.root, clientUserMessageId: 'input', approvals: { command } }
    const creation = await start(f),
      host = mocks.hosts[0],
      known = vi.fn(async () => undefined)
    host.request.mockResolvedValue({ turn: { id: 'turn', status: 'inProgress' } })
    const turn = creation.turn(creation.id, {
      text: 'original',
      model: 'dw-model-1-r1-p1',
      signal: f.controller.signal,
      requireCurrent: () => undefined,
      onKnownTurn: known,
      onTerminal: () => undefined
    })
    await vi.waitFor(() => expect(known).toHaveBeenCalled())
    await expect(
      host.serverRequest('item/commandExecution/requestApproval', {
        threadId: 'foreign',
        turnId: 'turn'
      })
    ).rejects.toThrow('unavailable')
    expect(command).not.toHaveBeenCalled()
    const pending = host.serverRequest('item/commandExecution/requestApproval', {
      threadId: creation.id,
      turnId: 'turn',
      itemId: 'command'
    })
    await vi.waitFor(() => expect(command).toHaveBeenCalled())
    current = false
    approval.resolve('accept')
    await expect(pending).rejects.toThrow('signed out')
    const failed = expect(turn).rejects.toThrow('unavailable')
    f.controller.abort()
    await failed
  })
  it('steers only the original active workbench turn and never lets extra fields replace its thread', async () => {
    const f = await fixture()
    const lifecycle = vi.fn()
    f.input.workbench = { cwd: f.root, clientUserMessageId: 'original', onTurnLifecycle: lifecycle }
    const creation = await start(f),
      host = mocks.hosts[0],
      known = vi.fn(async () => undefined)
    host.request.mockImplementation(async (method) =>
      method === 'turn/steer'
        ? { turnId: 'actual-turn' }
        : { turn: { id: 'actual-turn', status: 'inProgress' } }
    )
    const turn = creation.turn(creation.id, {
      text: 'original',
      model: 'dw-model-1-r1-p1',
      signal: f.controller.signal,
      requireCurrent: () => undefined,
      onKnownTurn: known,
      onTerminal: () => undefined
    })
    await vi.waitFor(() => expect(known).toHaveBeenCalled())
    const addition = {
      expectedTurnId: 'actual-turn',
      clientUserMessageId: 'addition',
      input: [{ type: 'text', text: '追加要求', text_elements: [] }],
      threadId: 'foreign-thread',
      model: 'unmanaged-model'
    } as NativeWorkbenchSteer
    await expect(creation.steer('foreign-thread', addition)).rejects.toMatchObject({
      code: 'session_inactive'
    })
    await expect(
      creation.steer(creation.id, { ...addition, expectedTurnId: 'foreign-turn' })
    ).rejects.toMatchObject({ code: 'expected_turn_mismatch' })
    await expect(creation.steer(creation.id, addition)).resolves.toEqual({ turnId: 'actual-turn' })
    expect(host.request).toHaveBeenLastCalledWith('turn/steer', {
      threadId: creation.id,
      expectedTurnId: 'actual-turn',
      clientUserMessageId: 'addition',
      input: addition.input
    })
    await expect(creation.steer(creation.id, addition)).rejects.toMatchObject({
      code: 'steer_result_unknown'
    })
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/steer')).toHaveLength(1)
    const accepted = {
      threadId: creation.id,
      turnId: 'actual-turn',
      item: {
        type: 'userMessage',
        id: 'native-addition',
        clientId: 'addition',
        content: addition.input
      }
    }
    await host.notify('item/completed', { ...accepted, turnId: 'foreign-turn' })
    expect(lifecycle).not.toHaveBeenCalled()
    await host.notify('item/completed', accepted)
    expect(lifecycle).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        type: 'item-completed',
        threadId: creation.id,
        turnId: 'actual-turn',
        itemType: 'userMessage',
        clientUserMessageId: 'addition'
      })
    )
    await host.notify('turn/completed', {
      threadId: creation.id,
      turn: { id: 'actual-turn', status: 'completed' }
    })
    await turn
    await expect(
      creation.steer(creation.id, { ...addition, clientUserMessageId: 'late' })
    ).rejects.toMatchObject({ code: 'session_inactive' })
  })

  it.each(['lost-reply', 'logout-during-reply'])(
    'preserves an unknown steer result after %s without resending',
    async (mode) => {
      const f = await fixture()
      let current = true
      f.input.requireCurrent = () => {
        if (!current) throw new Error('signed out')
      }
      f.input.workbench = { cwd: f.root, clientUserMessageId: 'original' }
      const creation = await start(f),
        host = mocks.hosts[0],
        known = vi.fn(async () => undefined)
      host.request.mockImplementation(async (method) => {
        if (method === 'turn/steer') {
          if (mode === 'lost-reply') throw new Error('transport reply lost')
          current = false
          return { turnId: 'actual-turn' }
        }
        return { turn: { id: 'actual-turn', status: 'inProgress' } }
      })
      const turn = creation.turn(creation.id, {
        text: 'original',
        model: 'dw-model-1-r1-p1',
        signal: f.controller.signal,
        requireCurrent: () => undefined,
        onKnownTurn: known,
        onTerminal: () => undefined
      })
      await vi.waitFor(() => expect(known).toHaveBeenCalled())
      const addition: NativeWorkbenchSteer = {
        expectedTurnId: 'actual-turn',
        clientUserMessageId: 'addition',
        input: [{ type: 'text', text: '追加要求', text_elements: [] }]
      }
      await expect(creation.steer(creation.id, addition)).rejects.toMatchObject({
        code: 'steer_result_unknown'
      })
      if (current)
        await expect(creation.steer(creation.id, addition)).rejects.toMatchObject({
          code: 'steer_result_unknown'
        })
      expect(host.request.mock.calls.filter(([method]) => method === 'turn/steer')).toHaveLength(1)
      const failed = expect(turn).rejects.toThrow('unavailable')
      f.controller.abort()
      await failed
    }
  )

  it('keeps the Main workbench directory and instructions while the private model configuration stays isolated', async () => {
    const f = await fixture()
    f.input.workbench = {
      cwd: f.root,
      developerInstructions: 'Main-owned workbench instructions',
      clientUserMessageId: 'original-user-message'
    }
    const creation = await start(f),
      host = mocks.hosts[0],
      turnId = randomUUID()
    expect(host.launch.cwd).not.toBe(f.root)
    expect(host.request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        cwd: f.root,
        developerInstructions: 'Main-owned workbench instructions',
        modelProvider: 'daswork_enterprise',
        config: undefined
      })
    )
    await creation.read(creation.id)
    expect(host.request).toHaveBeenLastCalledWith('thread/read', {
      threadId: creation.id,
      includeTurns: false
    })
    host.request.mockImplementation(async (method) => {
      expect(method).toBe('turn/start')
      return { turn: { id: turnId, status: 'completed' } }
    })
    await creation.turn(creation.id, {
      text: 'hello',
      model: 'dw-model-1-r1-p1',
      signal: f.controller.signal,
      requireCurrent: () => undefined,
      onKnownTurn: async () => undefined,
      onTerminal: () => undefined
    })
    expect(host.request).toHaveBeenLastCalledWith(
      'turn/start',
      expect.objectContaining({ clientUserMessageId: 'original-user-message' })
    )
  })
  it('rejects caller-supplied project trust instead of widening the Main working directory', async () => {
    const f = await fixture()
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      threadConfig: { projects: { '/foreign': { trust_level: 'trusted' } } }
    }
    await expect(start(f)).rejects.toThrow('unavailable')
    expect(mocks.hosts).toHaveLength(0)
  })
  it('persists fixed provider config before thread/start, retains one connection and exposes metadata only', async () => {
    const f = await fixture(),
      creation = await start(f),
      host = mocks.hosts[0]
    const configText = await readFile(join(host.launch.env!.CODEX_HOME!, 'config.toml'), 'utf8')
    const config = parse(configText)
    expect(config.model_provider).toBe('daswork_enterprise')
    expect(configText).toBe(nativeCreationConfig(f.source, paths))
    expect(configText).not.toContain('DASWORK_NATIVE_CREDENTIAL_KEY=')
    expect(host.launch.env!.HOME).not.toBe(process.env.HOME)
    expect(host.request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        model: 'enterprise-unqualified',
        modelProvider: 'daswork_enterprise',
        allowProviderModelFallback: false,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        dynamicTools: []
      })
    )
    expect(host.release).not.toHaveBeenCalled()
    await creation.read(creation.id)
    expect(host.request.mock.calls.map(([method]) => method)).toEqual([
      'thread/start',
      'thread/read'
    ])
  })
  it('isolates two native homes/channels and delivers only the original Key to each helper', async () => {
    const fixtures = await Promise.all([fixture(), fixture()])
    const active = await Promise.all(fixtures.map(start))
    expect(mocks.hosts[0].launch.env!.CODEX_HOME).not.toBe(mocks.hosts[1].launch.env!.CODEX_HOME)
    expect(mocks.hosts[0].launch.env!.DASWORK_NATIVE_CREDENTIAL_KEY).not.toBe(
      mocks.hosts[1].launch.env!.DASWORK_NATIVE_CREDENTIAL_KEY
    )
    for (let index = 0; index < active.length; index++) {
      const creation = active[index],
        f = fixtures[index],
        env = mocks.hosts.find((host) =>
          host.launch.env!.CODEX_HOME!.includes(f.source.intent.creationOperationId)
        )!.launch.env!
      await expect(
        run(process.execPath, [helper, '--get'], { env, timeout: 5000 })
      ).rejects.toMatchObject({ stdout: '' })
      const recipient = creation.recipient(creation.id),
        scope = claim(f, creation.id)
      const material = Buffer.from(`sk-${randomUUID()}`)
      await recipient.assertReady(scope, f.controller.signal)
      await recipient.consume(
        scope,
        {
          schemaVersion: 1,
          operationId: scope.operationId,
          fingerprint: sha(material),
          expiresAt: new Date(Date.now() + 59_000).toISOString(),
          executionAuthorized: false
        },
        material,
        f.controller.signal
      )
      const result = await run(process.execPath, [helper, '--get'], {
        env,
        timeout: 5000
      })
      expect(result.stdout).toBe(material.toString())
      expect(result.stderr).toBe('')
    }
  })
  it('does not inherit external provider credentials, proxies, personal config or debug packet logging', async () => {
    const f = await fixture()
    const launch = await nativeCreationLaunch(
      f.root,
      f.source,
      paths,
      {
        PATH: process.env.PATH,
        OPENAI_API_KEY: 'synthetic',
        HTTPS_PROXY: 'http://fixture.invalid',
        CODEX_HOME: '/personal',
        CODEX_ASP_DEBUG_PACKETS: '1',
        HOME: '/personal'
      },
      true
    )
    expect(launch.env).not.toHaveProperty('OPENAI_API_KEY')
    expect(launch.env).not.toHaveProperty('HTTPS_PROXY')
    expect(launch.env).not.toHaveProperty('CODEX_ASP_DEBUG_PACKETS')
    expect(launch.env!.CODEX_HOME).not.toBe('/personal')
    expect(launch.env!.HOME).not.toBe('/personal')
  })
  it('ends the original cache/native connection once on logout and cannot return a recipient again', async () => {
    const f = await fixture(),
      creation = await start(f),
      host = mocks.hosts[0]
    f.controller.abort()
    await creation.close()
    expect(creation.closed).toBe(true)
    expect(host.release).toHaveBeenCalledTimes(1)
    expect(host.shutdown).toHaveBeenCalledTimes(1)
    expect(() => creation.recipient(creation.id)).toThrow()
    await expect(creation.read(creation.id)).rejects.toThrow()
    await expect(
      run(process.execPath, [helper, '--probe'], {
        env: host.launch.env,
        timeout: 5000
      })
    ).rejects.toMatchObject({ stdout: '' })
  })
  it('transport termination closes the original cache instead of acquiring a replacement connection', async () => {
    const f = await fixture(),
      creation = await start(f),
      host = mocks.hosts[0]
    host.terminate!()
    expect(creation.closed).toBe(true)
    await creation.close()
    expect(creation.closed).toBe(true)
    expect(host.shutdown).toHaveBeenCalledTimes(1)
    expect(mocks.hosts).toHaveLength(1)
    expect(() => creation.recipient(creation.id)).toThrow()
  })
  it('waits for a pending initialization before stopping its native connection after logout', async () => {
    const f = await fixture(),
      gate = deferred<void>()
    mocks.acquire = () => gate.promise
    const pending = start(f)
    await vi.waitFor(() => expect(mocks.hosts).toHaveLength(1))
    f.controller.abort()
    expect(mocks.hosts[0].shutdown).not.toHaveBeenCalled()
    gate.resolve()
    await expect(pending).rejects.toThrow()
    expect(mocks.hosts[0].release).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[0].request).not.toHaveBeenCalled()
  })
  it('preserves a known actual thread response after logout while closing its cache', async () => {
    const f = await fixture(),
      gate = deferred<string>()
    mocks.start = () => gate.promise
    const pending = start(f)
    await vi.waitFor(() => expect(mocks.hosts[0]?.request).toHaveBeenCalledTimes(1))
    f.controller.abort()
    const id = randomUUID()
    gate.resolve(id)
    const creation = await pending
    expect(creation.id).toBe(id)
    expect(creation.closed).toBe(true)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
    expect(() => creation.recipient(id)).toThrow()
  })
  it.each(['expired', 'future', 'authority', 'missing'] as const)(
    'rejects %s bootstrap before native effects',
    async (kind) => {
      const f = await fixture()
      if (kind === 'expired') {
        f.source.receipt!.issuedAt = new Date(Date.now() - 120_000).toISOString()
        f.source.receipt!.expiresAt = new Date(Date.now() - 60_000).toISOString()
      }
      if (kind === 'future') {
        f.source.receipt!.issuedAt = new Date(Date.now() + 30_000).toISOString()
        f.source.receipt!.expiresAt = new Date(Date.now() + 59_000).toISOString()
      }
      if (kind === 'authority')
        f.input.authorityExpiresAt = new Date(Date.now() + 30_000).toISOString()
      if (kind === 'missing') f.source.receipt = null
      await expect(start(f)).rejects.toThrow()
      expect(mocks.hosts).toHaveLength(0)
    }
  )
  it('fails closed if the helper resource was substituted', async () => {
    const f = await fixture(),
      fake = join(f.root, 'helper.mjs')
    await writeFile(fake, 'process.stdout.write("READY\\n")', { mode: 0o600 })
    await expect(
      NativeCreation.start(f.root, { helperPath: fake }, process.env, f.input)
    ).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(0)
  })
  it('denies a replacement thread/start in an existing original creation directory', async () => {
    const f = await fixture(),
      creation = await start(f)
    await creation.close()
    await expect(start(f)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(1)
  })
  it.each(['content', 'symlink', 'permissions'] as const)(
    'cold metadata reads reject changed %s configuration',
    async (kind) => {
      const f = await fixture()
      const launch = await nativeCreationLaunch(f.root, f.source, paths, process.env, true)
      const config = join(launch.env!.CODEX_HOME!, 'config.toml')
      if (kind === 'content') await writeFile(config, 'model = "foreign"\n')
      if (kind === 'permissions') await chmod(config, 0o644)
      if (kind === 'symlink') {
        const other = join(f.root, 'other.toml')
        await writeFile(other, await readFile(config), { mode: 0o600 })
        await rm(config)
        await symlink(other, config)
      }
      await expect(
        nativeCreationLaunch(f.root, f.source, paths, process.env, false)
      ).rejects.toThrow()
      expect(mocks.hosts).toHaveLength(0)
    }
  )
  it('cold metadata reads never create missing original files', async () => {
    const f = await fixture()
    await expect(
      nativeCreationLaunch(f.root, f.source, paths, process.env, false)
    ).rejects.toThrow()
    await expect(
      readFile(
        join(
          f.root,
          'enterprise/native-creations',
          f.source.intent.creationOperationId,
          'codex/config.toml'
        )
      )
    ).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('rejects a foreign actual thread ID and a revoked current business context', async () => {
    const f = await fixture(),
      creation = await start(f)
    await expect(creation.read(randomUUID())).rejects.toThrow()
    expect(() => creation.recipient(randomUUID())).toThrow()
    f.input.requireCurrent = () => {
      throw new Error('Synthetic revoked business context')
    }
    expect(() => creation.recipient(creation.id)).toThrow()
  })
})
describe('creation registry and cold metadata ownership', () => {
  it('retains original creation tombstones, rejects foreign source/ID and closes only the original cache', async () => {
    const f = await fixture(),
      manager = new NativeThreadHost(f.root, process.env, paths)
    managers.push(manager)
    const id = await manager.start(f.input)
    await expect(manager.start(f.input)).rejects.toThrow()
    const changed = structuredClone(f.source)
    changed.receipt!.gatewayId = 'foreign'
    await expect(manager.recipient(id, changed)).rejects.toThrow()
    await expect(manager.read(id, changed)).rejects.toThrow()
    await manager.abortCreation(changed)
    expect(mocks.hosts[0].shutdown).not.toHaveBeenCalled()
    await manager.abortCreation(f.source)
    await expect(manager.recipient(id, f.source)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(1)
  })
  it('cold metadata has no launch secret/recipient and sends only thread/read', async () => {
    const f = await fixture(),
      first = new NativeThreadHost(f.root, process.env, paths)
    managers.push(first)
    const id = await first.start(f.input)
    await first.shutdown()
    const cold = new NativeThreadHost(f.root, process.env, paths)
    managers.push(cold)
    await expect(cold.recipient(id, f.source)).rejects.toThrow()
    await cold.read(id, f.source)
    expect(mocks.hosts[1].launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_KEY')
    expect(mocks.hosts[1].request.mock.calls.map(([method]) => method)).toEqual(['thread/read'])
    await expect(cold.start(f.input)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
  })
  it('registry shutdown cancels pending initialization and awaits its final cleanup', async () => {
    const f = await fixture(),
      gate = deferred<void>()
    mocks.acquire = () => gate.promise
    const manager = new NativeThreadHost(f.root, process.env, paths)
    managers.push(manager)
    const pending = manager.start(f.input)
    const failed = expect(pending).rejects.toThrow()
    await vi.waitFor(() => expect(mocks.hosts).toHaveLength(1))
    const closing = manager.shutdown()
    gate.resolve()
    await failed
    await closing
    expect(mocks.hosts[0].release).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
  })
})

describe('original native connection turn entry', () => {
  it.each([false, true])(
    'keeps one Goal stream across automatic turns (existing goal control=%s)',
    async (goalControl) => {
      const f = await fixture()
      f.input.workbench = {
        cwd: f.root,
        clientUserMessageId: 'goal-input',
        goalContinuous: true,
        goalControl,
        onReady: async () => {
          await creation.setGoal(creation.id, { objective: 'complete fixture', status: 'active' })
        }
      }
      const creation = await start(f)
      mocks.hosts[0].request.mockClear()
      const host = mocks.hosts[0],
        known = vi.fn().mockResolvedValue(undefined),
        terminal = vi.fn(),
        perTurn = vi.fn().mockResolvedValue(undefined),
        events: Array<{ type: string }> = []
      const goal = { id: 'goal', objective: 'complete fixture', status: 'active' }
      const runTurns = async (): Promise<void> => {
        for (const id of ['first', 'automatic']) {
          await host.notify('turn/started', {
            threadId: creation.id,
            turn: { id, status: 'inProgress' }
          })
          await host.notify('turn/completed', {
            threadId: creation.id,
            turn: { id, status: 'completed' }
          })
          if (id === 'first') expect(terminal).not.toHaveBeenCalled()
        }
        await host.notify('thread/goal/updated', {
          threadId: creation.id,
          goal: { ...goal, status: 'complete' }
        })
      }
      host.request.mockImplementation(async (method: string) => {
        if (method === 'thread/settings/update') return {}
        if (method === 'thread/goal/set') {
          if (goalControl) await runTurns()
          return { goal }
        }
        if (method === 'turn/start') {
          await runTurns()
          // A late first RPC reply must not roll back the observed automatic turn.
          return { turn: { id: 'first', status: 'inProgress' } }
        }
        throw new Error('unexpected RPC')
      })
      const result = await creation.turn(creation.id, {
        text: 'complete fixture',
        model: 'dw-model-1-r1-p1',
        signal: f.controller.signal,
        requireCurrent: () => undefined,
        onKnownTurn: known,
        onTurnTerminal: perTurn,
        onTerminal: terminal,
        onEvent: (event) => {
          events.push(event)
        }
      })
      expect(result).toMatchObject({ id: 'automatic', status: 'completed' })
      expect(known.mock.calls).toEqual([['first'], ['automatic']])
      expect(perTurn).toHaveBeenCalledTimes(2)
      expect(events.filter((event) => event.type === 'finish')).toHaveLength(1)
      expect(host.request.mock.calls.map(([method]) => method)).toEqual([
        'thread/settings/update',
        'thread/goal/set',
        ...(goalControl ? [] : ['turn/start'])
      ])
      expect(host.request.mock.calls[0][1]).toMatchObject({ model: 'dw-model-1-r1-p1' })
    }
  )
  async function turnFixture(admissionV2 = false): Promise<{
    f: Awaited<ReturnType<typeof fixture>>
    creation: NativeCreation
    host: (typeof mocks.hosts)[number]
    input: NativeCreationTurn
    known: ReturnType<typeof vi.fn>
    terminal: ReturnType<typeof vi.fn>
  }> {
    const f = await fixture(admissionV2),
      creation = await start(f),
      host = mocks.hosts[0]
    const known = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined),
      terminal = vi.fn()
    const input = {
      text: 'unit text',
      model: 'dw-model-1-r1-p1',
      signal: f.controller.signal,
      requireCurrent: () => undefined,
      onKnownTurn: known,
      onTerminal: terminal
    }
    return { f, creation, host, input, known, terminal }
  }
  it.each([false, true])(
    'collects metadata from the original leased native connection without another turn (history failure=%s)',
    async (failHistory) => {
      const f = await turnFixture(),
        id = randomUUID(),
        threadId = f.creation.id
      const terminal = { id, status: 'completed' as const }
      f.input.requireActivityCurrent = () => undefined
      f.host.request.mockImplementation(async (method: string) => {
        if (method === 'turn/start') {
          await f.host.notify('thread/settings/updated', {
            threadId,
            threadSettings: {
              model: f.input.model,
              modelProvider: f.f.source.receipt!.providerId,
              cwd: f.host.launch.cwd,
              approvalPolicy: 'never',
              sandboxPolicy: { type: 'readOnly', networkAccess: false }
            }
          })
          queueMicrotask(() => {
            void f.host.notify('turn/completed', { threadId, turn: terminal })
          })
          return { turn: { id, status: 'inProgress' } }
        }
        if (method === 'thread/read')
          return {
            thread: {
              id: threadId,
              historyMode: 'paginated',
              ephemeral: false,
              parentThreadId: null,
              forkedFromId: null,
              environments: [],
              status: { type: 'idle' }
            }
          }
        if (method === 'thread/turns/list') {
          if (failHistory) throw new Error('original history unavailable')
          return {
            data: [
              {
                ...terminal,
                itemsView: 'notLoaded',
                items: [
                  {
                    id: 'input',
                    type: 'userMessage',
                    content: [{ type: 'text', text: 'private input' }]
                  },
                  { id: 'output', type: 'agentMessage', text: 'private output' }
                ]
              }
            ],
            nextCursor: null
          }
        }
        if (method === 'thread/backgroundTerminals/list') return { data: [], nextCursor: null }
        throw new Error('Unexpected native RPC')
      })
      const result = await f.creation.turn(threadId, f.input)
      expect(result).toMatchObject(terminal)
      if (failHistory) {
        expect(result.activityEvidence).toBeUndefined()
        expect(result.activitySnapshot).toBeUndefined()
      } else {
        expect(result.activityEvidence).toMatchObject({
          nativeThreadId: threadId,
          nativeTurnId: id,
          nativeResult: 'COMPLETED',
          schemaVersion: 3
        })
        expect(result.activitySnapshot).toBeUndefined()
      }
      expect(JSON.stringify(result)).not.toContain('private')
      expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(
        1
      )
      expect(f.host.request).toHaveBeenCalledWith(
        'thread/read',
        { threadId, includeTurns: false },
        5_000
      )
      expect(mocks.hosts).toHaveLength(1)
      expect(f.known).toHaveBeenCalledExactlyOnceWith(id)
      expect(f.terminal).toHaveBeenCalled()
    }
  )

  it('serializes real messages behind durable turn identity and scopes the existing normalizer to that turn', async () => {
    const f = await turnFixture(),
      id = randomUUID(),
      entered = deferred<void>(),
      stored = deferred<void>()
    const events: unknown[] = []
    f.input.onEvent = (event) => events.push(event)
    f.known.mockImplementation(async () => {
      entered.resolve()
      await stored.promise
    })
    f.host.request.mockImplementation(async () => {
      const started = f.host.notify('turn/started', {
        threadId: f.creation.id,
        turn: { id, status: 'inProgress' }
      })
      await entered.promise
      const message = f.host.notify('item/agentMessage/delta', {
        threadId: f.creation.id,
        turnId: id,
        itemId: 'answer',
        delta: 'real answer'
      })
      await Promise.resolve()
      expect(events).toEqual([])
      stored.resolve()
      await Promise.all([started, message])
      for (const scope of [
        { threadId: 'foreign', turnId: id },
        { threadId: f.creation.id, turnId: 'foreign' },
        { threadId: f.creation.id }
      ])
        await f.host.notify('item/agentMessage/delta', {
          ...scope,
          itemId: 'leak',
          delta: 'foreign answer'
        })
      queueMicrotask(() => {
        void f.host.notify('turn/completed', {
          threadId: f.creation.id,
          turn: { id, status: 'completed' }
        })
      })
      return { turn: { id, status: 'inProgress' } }
    })
    expect(await f.creation.turn(f.creation.id, f.input)).toEqual({ id, status: 'completed' })
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'text-delta',
        id: 'answer',
        delta: 'real answer',
        metadata: expect.objectContaining({ threadId: f.creation.id, turnId: id })
      })
    )
    expect(JSON.stringify(events)).not.toContain('foreign answer')
    expect(
      events.filter((event) => (event as { type: string }).type === 'stream-start')
    ).toHaveLength(1)
    expect(events.filter((event) => (event as { type: string }).type === 'finish')).toHaveLength(1)
    expect(f.known).toHaveBeenCalledTimes(1)
  })
  it.each(['receiver', 'early-message', 'capacity', 'auth', 'invalid-status'] as const)(
    'closes an unsafe %s stream without replacing the original turn',
    async (mode) => {
      const f = await turnFixture(),
        id = randomUUID(),
        events: unknown[] = []
      f.input.onEvent = (event) => {
        if (mode === 'receiver') throw new Error('Receiver failed')
        events.push(event)
      }
      f.host.request.mockImplementation(async () => {
        if (mode === 'early-message')
          await f.host.notify('item/agentMessage/delta', {
            threadId: f.creation.id,
            turnId: id,
            itemId: 'a',
            delta: 'early'
          })
        else {
          await f.host.notify('turn/started', {
            threadId: f.creation.id,
            turn: { id, status: 'inProgress' }
          })
          if (mode === 'capacity')
            await f.host.notify('item/agentMessage/delta', {
              threadId: f.creation.id,
              turnId: id,
              itemId: 'a',
              delta: 'x'.repeat(4 * 1024 * 1024)
            })
          if (mode === 'invalid-status')
            await f.host.notify('turn/completed', {
              threadId: f.creation.id,
              turn: { id, status: 'invalid' }
            })
          if (mode === 'auth')
            await f.host.notify('modelProvider/authRecoveryStarted', {
              threadId: f.creation.id,
              turnId: id
            })
        }
        return { turn: { id, status: 'inProgress' } }
      })
      await expect(f.creation.turn(f.creation.id, f.input)).rejects.toThrow()
      expect(f.creation.closed).toBe(true)
      expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(
        1
      )
      expect(events.some((event) => (event as { type: string }).type === 'finish')).toBe(false)
    }
  )
  it.each(['failed', 'interrupted'] as const)(
    'preserves actual %s outcome while projecting safe error and finish messages',
    async (status) => {
      const f = await turnFixture(),
        id = randomUUID(),
        publish = vi.fn(),
        stream = new NativeMessageStream(publish)
      f.input.onEvent = (event) => stream.write(event)
      f.host.request.mockImplementation(async () => {
        await f.host.notify('turn/started', {
          threadId: f.creation.id,
          turn: { id, status: 'inProgress' }
        })
        queueMicrotask(() => {
          void f.host.notify('turn/completed', {
            threadId: f.creation.id,
            turn: {
              id,
              status,
              error: status === 'failed' ? { message: 'private-provider-header' } : null
            }
          })
        })
        return { turn: { id, status: 'inProgress' } }
      })
      expect(await f.creation.turn(f.creation.id, f.input)).toEqual({ id, status })
      expect(publish.mock.calls.at(-1)![0]).toMatchObject({
        type: 'finish',
        finishReason: status === 'failed' ? 'error' : 'other'
      })
      expect(JSON.stringify(publish.mock.calls)).not.toContain('private-provider-header')
      if (status === 'failed')
        expect(publish.mock.calls).toContainEqual([
          expect.objectContaining({
            type: 'error',
            errorText: '企业模型调用未完成，请核对本次调用状态。'
          })
        ])
    }
  )
  it.each([false, true])(
    'starts one typed actual turn and persists its notification once (V2 admission=%s)',
    async (admissionV2) => {
      const f = await turnFixture(admissionV2),
        id = randomUUID()
      f.host.request.mockImplementation(async (method) => {
        expect(method).toBe('turn/start')
        await f.host.notify('turn/started', {
          threadId: f.creation.id,
          turn: { id, status: 'inProgress' }
        })
        expect(f.known).toHaveBeenCalledWith(id)
        queueMicrotask(() => {
          void f.host.notify('turn/completed', {
            threadId: f.creation.id,
            turn: { id, status: 'completed' }
          })
        })
        return { turn: { id, status: 'inProgress' } }
      })
      expect(await f.creation.turn(f.creation.id, f.input)).toEqual({ id, status: 'completed' })
      expect(f.known).toHaveBeenCalledTimes(1)
      expect(f.host.request).toHaveBeenLastCalledWith('turn/start', {
        threadId: f.creation.id,
        input: [{ type: 'text', text: 'unit text', text_elements: [] }],
        model: 'dw-model-1-r1-p1',
        approvalPolicy: 'never',
        sandboxPolicy: { type: 'readOnly', networkAccess: false },
        environments: []
      })
      expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(
        1
      )
    }
  )
  it('retains a known actual response after logout and never starts a replacement', async () => {
    const f = await turnFixture(),
      returned = deferred<unknown>(),
      entered = deferred<void>(),
      id = randomUUID()
    f.host.request.mockImplementation(async () => {
      entered.resolve()
      return returned.promise
    })
    const operation = f.creation.turn(f.creation.id, f.input)
    const rejected = expect(operation).rejects.toThrow()
    await entered.promise
    f.f.controller.abort()
    returned.resolve({ turn: { id, status: 'inProgress' } })
    await rejected
    expect(f.known).toHaveBeenCalledWith(id)
    expect(f.creation.closed).toBe(true)
    expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
  it.each(['disk', 'conflict', 'auth', 'transport'] as const)(
    'closes the original connection after %s without a retry',
    async (mode) => {
      const f = await turnFixture(),
        id = randomUUID()
      if (mode === 'disk') f.known.mockRejectedValue(new Error('Disk unavailable'))
      f.host.request.mockImplementation(async () => {
        await f.host.notify('turn/started', {
          threadId: f.creation.id,
          turn: { id, status: 'inProgress' }
        })
        if (mode === 'conflict') return { turn: { id: randomUUID(), status: 'inProgress' } }
        if (mode === 'auth')
          await f.host.notify('modelProvider/authRecoveryStarted', {
            threadId: f.creation.id,
            turnId: id
          })
        if (mode === 'transport') f.host.terminate!()
        return { turn: { id, status: 'inProgress' } }
      })
      await expect(f.creation.turn(f.creation.id, f.input)).rejects.toThrow()
      expect(f.creation.closed).toBe(true)
      expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(
        1
      )
    }
  )
  it('rejects a simultaneous turn, a foreign thread and an arbitrary model before issuing another RPC', async () => {
    const f = await turnFixture(),
      entered = deferred<void>()
    f.host.request.mockImplementation(async () => {
      entered.resolve()
      return { turn: { id: randomUUID(), status: 'inProgress' } }
    })
    await expect(f.creation.turn('foreign', f.input)).rejects.toThrow()
    await expect(
      f.creation.turn(f.creation.id, { ...f.input, model: 'arbitrary' })
    ).rejects.toThrow()
    const operation = f.creation.turn(f.creation.id, f.input)
    const rejected = expect(operation).rejects.toThrow()
    await entered.promise
    await expect(f.creation.turn(f.creation.id, f.input)).rejects.toThrow()
    f.f.controller.abort()
    await rejected
    expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
})

async function resumeFixture(workbench = false): Promise<{
  f: Awaited<ReturnType<typeof fixture>>
  manager: NativeThreadHost
  thread: string
  history: Array<{
    id: string
    status: string
    itemsView: string
    items: Array<{
      id: string
      type: string
      content?: Array<{ type: string; text: string }>
      text?: string
    }>
  }>
  input(): NativeCreationTurn
  successor(
    terminal: NonNullable<Awaited<ReturnType<NativeCreation['turn']>>['activityEvidence']>
  ): NativeCreationResume
}> {
  const f = await fixture()
  if (workbench) f.input.workbench = { cwd: f.root, clientUserMessageId: randomUUID() }
  const thread = randomUUID()
  const history: Array<{
    id: string
    status: string
    itemsView: string
    items: Array<{
      id: string
      type: string
      content?: Array<{ type: string; text: string }>
      text?: string
    }>
  }> = []
  const resumed = new Set<number>()
  mocks.request = async (method, params, index) => {
    const host = mocks.hosts[index]
    const cwd = f.input.workbench?.cwd ?? host.launch.cwd
    if (method === 'thread/start') return { thread: { id: thread } }
    if (method === 'thread/resume') {
      resumed.add(index)
      return {
        thread: { id: thread },
        model: 'enterprise-unqualified',
        modelProvider: 'daswork_enterprise',
        cwd,
        approvalPolicy: 'never',
        sandbox: { type: 'readOnly', networkAccess: false }
      }
    }
    if (method === 'thread/read')
      return {
        thread: {
          id: thread,
          historyMode: 'paginated',
          ephemeral: false,
          parentThreadId: null,
          forkedFromId: null,
          environments: resumed.has(index)
            ? [
                {
                  environmentId: 'local',
                  cwd,
                  runtimeWorkspaceRoots: [cwd]
                }
              ]
            : [],
          status: { type: 'idle' }
        }
      }
    if (method === 'thread/turns/list')
      return {
        data: structuredClone(history.slice(-1)),
        nextCursor: history.length > 1 ? 'older' : null
      }
    if (method === 'thread/backgroundTerminals/list') return { data: [], nextCursor: null }
    if (method === 'turn/start') {
      resumed.delete(index)
      const id = randomUUID(),
        inputId = randomUUID(),
        output = randomUUID()
      history.push({
        id,
        status: 'completed',
        itemsView: 'notLoaded',
        items: [
          { id: inputId, type: 'userMessage', content: [{ type: 'text', text: 'private text' }] },
          { id: output, type: 'agentMessage', text: 'private answer' }
        ]
      })
      await host.notify('turn/started', { threadId: thread, turn: { id, status: 'inProgress' } })
      await host.notify('item/agentMessage/delta', {
        threadId: thread,
        turnId: id,
        itemId: output,
        delta: 'private answer'
      })
      await host.notify('turn/completed', { threadId: thread, turn: { id, status: 'completed' } })
      return { turn: { id, status: 'inProgress' } }
    }
    throw new Error('Unexpected resume fixture method: ' + method + JSON.stringify(params))
  }
  const manager = new NativeThreadHost(f.root, process.env, paths)
  managers.push(manager)
  expect(await manager.start(f.input)).toBe(thread)
  return {
    f,
    manager,
    thread,
    history,
    input: () => ({
      text: 'private text',
      model: 'dw-model-42-r1-p1',
      signal: f.controller.signal,
      requireCurrent: vi.fn(),
      requireActivityCurrent: vi.fn(),
      onKnownTurn: vi.fn(),
      onTerminal: vi.fn()
    }),
    successor: (terminal) => {
      const source = structuredClone(f.source)
      const intent = {
        ...source.intent,
        schemaVersion: 1 as const,
        profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1' as const,
        creationOperationId: randomUUID(),
        sessionRef: randomUUID(),
        executionInstanceId: randomUUID(),
        proofKeyFingerprint: 'b'.repeat(64)
      }
      const receipt = {
        ...source.receipt!,
        ...intent,
        profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1' as const,
        authVersion: '2',
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 59_000).toISOString()
      }
      return {
        ...f.input,
        bootstrap: { intent, receipt },
        layout: f.source,
        nativeThreadId: thread,
        closedPosition: {
          nativeThreadId: terminal.nativeThreadId,
          nativeTurnId: terminal.nativeTurnId,
          nativeResult: terminal.nativeResult
        }
      }
    }
  }
}

describe('fresh native cache with original-thread resume', () => {
  it('retires the original process/cache before one typed resume and current-history turn', async () => {
    const f = await resumeFixture()
    const first = await f.manager.turn(f.thread, f.f.source, f.input())
    if (!first.activityEvidence) throw new Error('Expected first terminal evidence')
    const next = f.successor(first.activityEvidence!)
    expect(await f.manager.resume(next)).toBe(f.thread)
    expect(mocks.hosts).toHaveLength(2)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[0].release).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[1].launch.env!.CODEX_HOME).toBe(mocks.hosts[0].launch.env!.CODEX_HOME)
    expect(mocks.hosts[1].launch.env!.DASWORK_NATIVE_CREDENTIAL_CHANNEL).not.toBe(
      mocks.hosts[0].launch.env!.DASWORK_NATIVE_CREDENTIAL_CHANNEL
    )
    expect(mocks.hosts[1].launch.env!.DASWORK_NATIVE_CREDENTIAL_KEY).not.toBe(
      mocks.hosts[0].launch.env!.DASWORK_NATIVE_CREDENTIAL_KEY
    )
    expect(mocks.hosts[1].request.mock.calls.map(([method]) => method)).toEqual([
      'thread/resume',
      'thread/read',
      'thread/turns/list',
      'thread/read'
    ])
    expect(mocks.hosts[1].request).toHaveBeenCalledWith(
      'thread/resume',
      {
        threadId: f.thread,
        model: 'enterprise-unqualified',
        modelProvider: 'daswork_enterprise',
        cwd: mocks.hosts[0].launch.cwd,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        excludeTurns: true
      },
      30_000
    )
    await expect(f.manager.recipient(f.thread, f.f.source)).rejects.toThrow()
    await f.manager.read(f.thread, f.f.source)
    expect(mocks.hosts).toHaveLength(2)
    const second = await f.manager.turn(f.thread, next.bootstrap, f.input())
    expect(second.id).not.toBe(first.id)
    expect(second.activityEvidence?.nativeTurnId).toBe(second.id)
    expect(f.history).toHaveLength(2)
    await expect(f.manager.turn(f.thread, next.bootstrap, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[1].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(1)
    const third = f.successor(second.activityEvidence!)
    await expect(f.manager.resume(third)).resolves.toBe(f.thread)
    expect(mocks.hosts[1].shutdown).toHaveBeenCalledTimes(1)
  })

  it('keeps a slow workbench resume pending without starting or duplicating a turn', async () => {
    const f = await resumeFixture(true)
    const first = await f.manager.turn(f.thread, f.f.source, f.input())
    expect(first.activityEvidence?.schemaVersion).toBe(3)
    const next = f.successor(first.activityEvidence!)
    const original = mocks.request!
    const entered = deferred<void>()
    const scheduled = deferred<void>()
    const response = deferred<void>()
    mocks.request = async (method, params, index, timeoutMs) => {
      if (method !== 'thread/resume') return original(method, params, index, timeoutMs)
      entered.resolve()
      await scheduled.promise
      let timer: ReturnType<typeof setTimeout> | undefined
      return Promise.race([
        response.promise.then(() => original(method, params, index, timeoutMs)),
        new Promise<never>((_, reject) => {
          if (timeoutMs)
            timer = setTimeout(
              () => reject(new Error('Native resume deadline exceeded')),
              timeoutMs
            )
        })
      ]).finally(() => clearTimeout(timer))
    }
    let settled = false
    const pending = f.manager.resume(next).finally(() => {
      settled = true
    })
    void pending.catch(() => undefined)
    await entered.promise
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      scheduled.resolve()
      await vi.advanceTimersByTimeAsync(6_000)
      expect(settled).toBe(false)
      expect(mocks.hosts).toHaveLength(2)
      expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
      expect(mocks.hosts[1].request.mock.calls.map(([method]) => method)).toEqual(['thread/resume'])
      expect(mocks.hosts[1].request.mock.calls[0][2]).toBe(30_000)
      expect(f.history).toHaveLength(1)
      response.resolve()
      await expect(pending).resolves.toBe(f.thread)
    } finally {
      response.resolve()
      vi.useRealTimers()
      await pending.catch(() => undefined)
    }
    expect(mocks.hosts[1].request.mock.calls.map(([method]) => method)).toEqual([
      'thread/resume',
      'thread/read',
      'thread/turns/list',
      'thread/read'
    ])
    const second = await f.manager.turn(f.thread, next.bootstrap, f.input())
    expect(second.id).not.toBe(first.id)
    expect(second.activityEvidence?.schemaVersion).toBe(3)
    expect(f.history).toHaveLength(2)
    await expect(f.manager.turn(f.thread, next.bootstrap, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[1].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(1)
  })

  it.each([
    'enterpriseId',
    'subjectId',
    'clientTaskId',
    'creationOperationId',
    'serviceId',
    'gatewayId',
    'inferenceBaseUrl',
    'missing-receipt',
    'missing-position',
    'wrong-turn',
    'foreign-thread',
    'expired',
    'authority'
  ])('rejects invalid %s before retiring a valid old cache', async (change) => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    const next = f.successor(first.activityEvidence!)
    if (
      change === 'enterpriseId' ||
      change === 'subjectId' ||
      change === 'clientTaskId' ||
      change === 'creationOperationId'
    ) {
      const value =
        change === 'subjectId'
          ? '43'
          : change === 'creationOperationId'
            ? f.f.source.intent.creationOperationId
            : randomUUID()
      Object.assign(next.bootstrap.intent, { [change]: value })
      Object.assign(next.bootstrap.receipt!, { [change]: value })
    }
    if (change === 'serviceId' || change === 'gatewayId' || change === 'inferenceBaseUrl')
      Object.assign(next.bootstrap.receipt!, {
        [change]: change === 'inferenceBaseUrl' ? 'https://other.fixture.invalid/v1' : 'other'
      })
    if (change === 'missing-receipt') next.bootstrap.receipt = null
    if (change === 'missing-position') Object.assign(next.closedPosition, { nativeTurnId: '' })
    if (change === 'wrong-turn') next.closedPosition.nativeTurnId = 'another'
    if (change === 'foreign-thread') next.nativeThreadId = 'foreign'
    if (change === 'expired')
      Object.assign(next.bootstrap.receipt!, {
        issuedAt: new Date(Date.now() - 61_000).toISOString(),
        expiresAt: new Date(Date.now() - 2_000).toISOString()
      })
    if (change === 'authority') next.authorityExpiresAt = 'invalid'
    await expect(f.manager.resume(next)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(1)
    expect(mocks.hosts[0].shutdown).not.toHaveBeenCalled()
    await expect(f.manager.recipient(f.thread, f.f.source)).resolves.toBeDefined()
  })

  it('accepts changed older items and paginated history while keeping reads bounded to the accepted tail', async () => {
    const f = await resumeFixture(true)
    const first = await f.manager.turn(f.thread, f.f.source, f.input())
    f.history[0].items = []
    const next = f.successor(first.activityEvidence!)
    await expect(f.manager.resume(next)).resolves.toBe(f.thread)
    const second = await f.manager.turn(f.thread, next.bootstrap, f.input())
    f.history[0].id = 'unavailable-old-page'
    f.history[0].items = []
    await expect(f.manager.resume(f.successor(second.activityEvidence!))).resolves.toBe(f.thread)
    for (const host of mocks.hosts)
      for (const [method, params] of host.request.mock.calls)
        if (method === 'thread/turns/list')
          expect(params).toMatchObject({ limit: 1, sortDirection: 'desc', itemsView: 'notLoaded' })
  })

  it('keeps the resume observation fence until the next execution handoff', async () => {
    const f = await resumeFixture(true)
    const first = await f.manager.turn(f.thread, f.f.source, f.input())
    const next = f.successor(first.activityEvidence!)
    await f.manager.resume(next)
    await mocks.hosts[1].notify('turn/started', { threadId: f.thread, turn: { id: 'unexpected' } })
    await expect(f.manager.turn(f.thread, next.bootstrap, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[1].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(0)
  })

  it('cannot repeat one native turn with the same cached credential', async () => {
    const f = await resumeFixture()
    await f.manager.turn(f.thread, f.f.source, f.input())
    await expect(f.manager.turn(f.thread, f.f.source, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[0].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(1)
  })

  it('serializes concurrent successors on the same immutable home', async () => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    const a = f.successor(first.activityEvidence!),
      b = f.successor(first.activityEvidence!)
    const results = await Promise.allSettled([f.manager.resume(a), f.manager.resume(b)])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(mocks.hosts).toHaveLength(2)
    await expect(f.manager.resume(a)).rejects.toThrow()
  })

  it.each([
    'unknown-rpc',
    'wrong-thread',
    'settings',
    'history',
    'activity',
    'authentication',
    'environment-root',
    'environment-cwd',
    'environment-id',
    'environment-extra',
    'environment-missing'
  ])('closes a failed %s resume and retains its tombstone', async (change) => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    const original = mocks.request!
    mocks.request = async (method, params, index) => {
      if (method === 'thread/resume') {
        if (change === 'unknown-rpc') throw new Error('Committed response lost')
        if (change === 'wrong-thread') return { thread: { id: 'foreign' } }
        if (change === 'settings')
          return {
            ...((await original(method, params, index)) as object),
            approvalPolicy: 'on-request'
          }
        if (change === 'activity')
          await mocks.hosts[index].notify('turn/started', {
            threadId: f.thread,
            turn: { id: randomUUID() }
          })
        if (change === 'authentication')
          await mocks.hosts[index].notify('modelProvider/authRecoveryStarted', {
            threadId: f.thread
          })
      }
      if (change.startsWith('environment-') && method === 'thread/read') {
        const value = (await original(method, params, index)) as {
          thread: {
            environments: Array<{
              environmentId: string
              cwd: string
              runtimeWorkspaceRoots: string[]
              extra?: boolean
            }>
          }
        }
        const env = value.thread.environments[0]
        if (change === 'environment-root') env.runtimeWorkspaceRoots.push('/foreign')
        if (change === 'environment-cwd') env.cwd = '/foreign'
        if (change === 'environment-id') env.environmentId = 'foreign'
        if (change === 'environment-extra') env.extra = true
        if (change === 'environment-missing') value.thread.environments = []
        return value
      }
      if (change === 'history' && method === 'thread/turns/list')
        return { data: [], nextCursor: null }
      return original(method, params, index)
    }
    const next = f.successor(first.activityEvidence!)
    await expect(f.manager.resume(next)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
    expect(mocks.hosts.every((host) => host.shutdown.mock.calls.length === 1)).toBe(true)
    await expect(f.manager.resume(next)).rejects.toThrow()
    await expect(f.manager.resume(f.successor(first.activityEvidence!))).rejects.toThrow()
    await expect(f.manager.recipient(f.thread, next.bootstrap)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
  })

  it('awaits current reads, blocks new layout reads and closes cold metadata before resume', async () => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    await f.manager.shutdown()
    const manager = new NativeThreadHost(f.f.root, process.env, paths)
    managers.push(manager)
    const next = f.successor(first.activityEvidence!)
    const entered = deferred<void>(),
      gate = deferred<void>(),
      original = mocks.request!
    mocks.request = async (method, params, index) => {
      if (method === 'thread/read' && index === 1) {
        entered.resolve()
        await gate.promise
      }
      return original(method, params, index)
    }
    const read = manager.read(f.thread, f.f.source)
    await entered.promise
    const pending = manager.resume(next)
    await expect(manager.read(f.thread, f.f.source)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
    gate.resolve()
    await read
    await expect(pending).resolves.toBe(f.thread)
    expect(mocks.hosts).toHaveLength(3)
    expect(mocks.hosts[1].shutdown).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[1].launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_KEY')
    expect(
      mocks.hosts[2].request.mock.calls.filter(([method]) => method === 'thread/start')
    ).toEqual([])
  })

  it('uses expired original bootstrap only as immutable layout metadata after a registry restart', async () => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    await f.manager.shutdown()
    const next = f.successor(first.activityEvidence!)
    next.layout = structuredClone(f.f.source)
    Object.assign(next.layout.receipt!, {
      issuedAt: new Date(Date.now() - 120_000).toISOString(),
      expiresAt: new Date(Date.now() - 61_000).toISOString()
    })
    const manager = new NativeThreadHost(f.f.root, process.env, paths)
    managers.push(manager)
    await expect(manager.resume(next)).resolves.toBe(f.thread)
    await expect(manager.start(f.f.input)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
  })

  it('refuses a new process when the live predecessor lacks its actual terminal snapshot', async () => {
    const f = await resumeFixture(),
      initial = f.history.length
    // A separate collector cannot supply a live predecessor snapshot which was never observed there.
    const other = await resumeFixture(),
      first = await other.manager.turn(other.thread, other.f.source, other.input())
    const next = f.successor(first.activityEvidence!)
    next.nativeThreadId = other.thread
    await expect(f.manager.resume(next)).rejects.toThrow()
    expect(f.history.length).toBe(initial)
    expect(mocks.hosts).toHaveLength(2)
    expect(mocks.hosts[0].shutdown).not.toHaveBeenCalled()
  })
})

function sessionSource(
  source: NativeCreationSource,
  expiresAt: string
): ReturnType<typeof localNativeSessionThreadBootstrapSchema.parse> {
  const intent = {
    schemaVersion: 3,
    profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
    creationOperationId: source.intent.creationOperationId,
    clientTaskId: source.intent.clientTaskId,
    enterpriseId: source.intent.enterpriseId,
    subjectId: source.intent.subjectId,
    sessionRef: source.intent.sessionRef,
    sessionExpiresAt: expiresAt
  }
  const receipt: Record<string, unknown> = {
    ...source.receipt,
    ...intent,
    profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
    credentialContract: 'LITELLM_SESSION_V1',
    requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1'
  }
  delete receipt.executionInstanceId
  delete receipt.proofKeyFingerprint
  return localNativeSessionThreadBootstrapSchema.parse({ intent, receipt })
}
function privateLogin(source: ReturnType<typeof sessionSource>): PrivateSession {
  return {
    baseUrl: 'https://enterprise.fixture.invalid',
    token: 'private-desktop-bearer',
    enterpriseId: source.intent.enterpriseId,
    sessionRef: source.intent.sessionRef,
    purpose: 'NORMAL',
    expiresAt: source.intent.sessionExpiresAt,
    user: {
      id: source.intent.subjectId,
      login: 'member',
      name: 'Member',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    },
    modelCredential: {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      key: `sk-${randomUUID()}`,
      expiresAt: new Date(Date.parse(source.intent.sessionExpiresAt) + 1_000).toISOString()
    }
  }
}
async function sessionFixture(login?: PrivateSession): Promise<{
  root: string
  source: ReturnType<typeof sessionSource>
  input: NativeCreationStart
  controller: AbortController
  session: PrivateSession
}> {
  const legacy = await fixture()
  if (login)
    Object.assign(legacy.source.intent, {
      enterpriseId: login.enterpriseId,
      subjectId: login.user.id,
      sessionRef: login.sessionRef
    })
  Object.assign(legacy.source.receipt!, legacy.source.intent)
  const source = sessionSource(
    legacy.source,
    login?.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString()
  )
  return {
    ...legacy,
    source,
    session: login ?? privateLogin(source),
    input: {
      ...legacy.input,
      bootstrap: source,
      authorityExpiresAt: source.intent.sessionExpiresAt
    }
  }
}

describe('one-shot native generation', () => {
  it('uses an ephemeral read-only thread, releases the original process and removes only its temporary layout', async () => {
    const f = await sessionFixture()
    f.input.lifetime = 'ephemeral'
    const manager = new NativeThreadHost(f.root, process.env, paths)
    managers.push(manager)
    const thread = await manager.start(f.input)
    await manager.consumeSession(thread, f.source, f.session, f.controller.signal)
    const host = mocks.hosts[0]
    expect(host.request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        ephemeral: true,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        dynamicTools: []
      })
    )
    expect(host.request.mock.calls[0][1]).not.toHaveProperty('historyMode')
    host.request.mockImplementation(async () => ({ turn: { id: 'one', status: 'completed' } }))
    await expect(
      manager.turn(thread, f.source, {
        text: 'Generate one subject',
        model: 'dw-model-1',
        signal: f.controller.signal,
        requireCurrent: () => undefined,
        onKnownTurn: async () => undefined,
        onTerminal: () => undefined
      })
    ).resolves.toEqual({ id: 'one', status: 'completed' })
    const config = join(host.launch.env!.CODEX_HOME!, 'config.toml')
    await manager.releaseEphemeral(f.source)
    await expect(readFile(config)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(host.shutdown).toHaveBeenCalledOnce()
    await expect(manager.turn(thread, f.source, {} as never)).rejects.toThrow()
    expect(host.request.mock.calls.map(([method]) => method)).toEqual([
      'thread/start',
      'turn/start'
    ])
  })
  it('attempts to interrupt the known turn when its one-shot signal is cancelled', async () => {
    const f = await sessionFixture()
    f.input.lifetime = 'ephemeral'
    const creation = await start(f),
      host = mocks.hosts[0]
    creation.consumeSession(creation.id, f.session, f.controller.signal)
    host.request.mockImplementation(async (method) => {
      if (method === 'turn/start') {
        await host.notify('turn/started', {
          threadId: creation.id,
          turn: { id: 'cancelled', status: 'inProgress' }
        })
        f.controller.abort()
        return { turn: { id: 'cancelled', status: 'inProgress' } }
      }
      return {}
    })
    await expect(
      creation.turn(creation.id, {
        text: 'Generate',
        model: 'dw-model-1',
        signal: f.controller.signal,
        requireCurrent: () => undefined,
        onKnownTurn: async () => undefined,
        onTerminal: () => undefined
      })
    ).rejects.toThrow()
    expect(host.request).toHaveBeenCalledWith(
      'turn/interrupt',
      { threadId: creation.id, turnId: 'cancelled' },
      1000
    )
    await creation.disposeEphemeral()
  })
})

describe('session bootstrap on the original native connection', () => {
  it('uses the same private provider configuration with no login Key persisted or task claim exposed', async () => {
    const f = await sessionFixture(),
      creation = await start(f),
      host = mocks.hosts[0]
    expect(host.request.mock.calls.map(([method]) => method)).toEqual(['thread/start'])
    expect(() => creation.recipient(creation.id)).toThrow()
    creation.consumeSession(creation.id, f.session, f.controller.signal)
    const result = await run(process.execPath, [helper, '--get'], {
      env: host.launch.env,
      timeout: 5000
    })
    expect(result.stdout).toBe(
      f.session.modelCredential!.state === 'READY' ? f.session.modelCredential!.key : ''
    )
    expect(result.stderr).toBe('')
    const config = await readFile(join(host.launch.env!.CODEX_HOME!, 'config.toml'), 'utf8')
    expect(config).not.toContain(result.stdout)
    expect(config).not.toContain(f.session.token)
    expect(config).not.toContain('proofKeyFingerprint')
    expect(parse(config)).toMatchObject({
      model_provider: 'daswork_enterprise',
      model_providers: { daswork_enterprise: { request_max_retries: 0, stream_max_retries: 0 } }
    })
    expect(() => creation.consumeSession(creation.id, f.session, f.controller.signal)).toThrow()
  })
  it('does not send or consume a turn attempt before the session Key is installed', async () => {
    const f = await sessionFixture(),
      creation = await start(f),
      host = mocks.hosts[0]
    const input: NativeCreationTurn = {
      text: 'private text',
      model: 'dw-model-42',
      signal: f.controller.signal,
      requireCurrent: vi.fn(),
      onKnownTurn: vi.fn(),
      onTerminal: vi.fn()
    }
    await expect(creation.turn(creation.id, input)).rejects.toThrow()
    expect(host.request.mock.calls.map(([method]) => method)).toEqual(['thread/start'])
    creation.consumeSession(creation.id, f.session, f.controller.signal)
    host.request.mockImplementation(async (method: string) => {
      expect(method).toBe('turn/start')
      await host.notify('turn/completed', {
        threadId: creation.id,
        turn: { id: 'actual-turn', status: 'completed' }
      })
      return { turn: { id: 'actual-turn', status: 'inProgress' } }
    })
    await expect(creation.turn(creation.id, input)).resolves.toMatchObject({
      id: 'actual-turn',
      status: 'completed'
    })
    await expect(creation.turn(creation.id, input)).rejects.toThrow()
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
  it('shares the original login Key across two live threads and stopping one leaves the other usable', async () => {
    const a = await sessionFixture(),
      b = await sessionFixture(a.session)
    const manager = new NativeThreadHost(a.root, process.env, paths)
    managers.push(manager)
    const first = await manager.start(a.input),
      second = await manager.start(b.input)
    await manager.consumeSession(first, a.source, a.session, a.controller.signal)
    await manager.consumeSession(second, b.source, b.session, b.controller.signal)
    const firstEnv = mocks.hosts[0].launch.env!,
      secondEnv = mocks.hosts[1].launch.env!
    expect(firstEnv.DASWORK_NATIVE_CREDENTIAL_KEY).not.toBe(secondEnv.DASWORK_NATIVE_CREDENTIAL_KEY)
    const key = (await run(process.execPath, [helper, '--get'], { env: firstEnv, timeout: 5000 }))
      .stdout
    expect(
      (await run(process.execPath, [helper, '--get'], { env: secondEnv, timeout: 5000 })).stdout
    ).toBe(key)
    await manager.abortCreation(a.source)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
    expect(mocks.hosts[1].shutdown).not.toHaveBeenCalled()
    await expect(
      run(process.execPath, [helper, '--get'], { env: firstEnv, timeout: 5000 })
    ).rejects.toMatchObject({ stdout: '' })
    expect(
      (await run(process.execPath, [helper, '--get'], { env: secondEnv, timeout: 5000 })).stdout
    ).toBe(key)
    b.controller.abort()
    await expect(
      run(process.execPath, [helper, '--get'], { env: secondEnv, timeout: 5000 })
    ).rejects.toMatchObject({ stdout: '' })
  })
  it.each(['owner', 'thread', 'bootstrap', 'caller-abort'])(
    'rejects installation from another %s and leaves the actual Key uninstalled',
    async (kind) => {
      const f = await sessionFixture(),
        manager = new NativeThreadHost(f.root, process.env, paths)
      managers.push(manager)
      const thread = await manager.start(f.input),
        changed = structuredClone(f.source)
      const login = structuredClone(f.session),
        caller = new AbortController()
      if (kind === 'owner') login.sessionRef = randomUUID()
      if (kind === 'bootstrap') changed.receipt!.authVersion = '4'
      if (kind === 'caller-abort') caller.abort()
      await expect(
        manager.consumeSession(
          kind === 'thread' ? 'foreign-thread' : thread,
          changed,
          login,
          caller.signal
        )
      ).rejects.toThrow()
      await expect(
        run(process.execPath, [helper, '--get'], { env: mocks.hosts[0].launch.env, timeout: 5000 })
      ).rejects.toMatchObject({ stdout: '' })
      await manager.consumeSession(thread, f.source, f.session, f.controller.signal)
    }
  )
  it('rejects a V3 authority duration change before private layout or native startup', async () => {
    const f = await sessionFixture()
    f.input.authorityExpiresAt = new Date(Date.parse(f.session.expiresAt) + 1_000).toISOString()
    await expect(start(f)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(0)
  })
  it('uses cold session layout for metadata only without installing credentials or starting a turn', async () => {
    const f = await sessionFixture(),
      first = new NativeThreadHost(f.root, process.env, paths)
    managers.push(first)
    const thread = await first.start(f.input)
    await first.consumeSession(thread, f.source, f.session, f.controller.signal)
    await first.shutdown()
    const cold = new NativeThreadHost(f.root, process.env, paths)
    managers.push(cold)
    await cold.read(thread, f.source)
    const host = mocks.hosts[1]
    expect(host.request.mock.calls.map(([method]) => method)).toEqual(['thread/read'])
    expect(host.launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_KEY')
    await expect(
      cold.consumeSession(thread, f.source, f.session, f.controller.signal)
    ).rejects.toThrow()
    await expect(cold.start(f.input)).rejects.toThrow()
  })
  it('resumes an explicitly closed account thread with a fresh V3 session and no legacy claim', async () => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    const next = f.successor(first.activityEvidence!)
    const source = sessionSource(
      next.bootstrap as NativeCreationSource,
      new Date(Date.now() + 86_400_000).toISOString()
    )
    next.bootstrap = source
    next.authorityExpiresAt = source.intent.sessionExpiresAt
    const login = privateLogin(source)
    await f.manager.resume(next)
    expect(mocks.hosts[0].shutdown).toHaveBeenCalledTimes(1)
    await expect(f.manager.recipient(f.thread, source)).rejects.toThrow()
    await f.manager.consumeSession(f.thread, source, login, f.f.controller.signal)
    const second = await f.manager.turn(f.thread, source, f.input())
    expect(second.activityEvidence?.nativeTurnId).toBe(second.id)
    expect(f.history).toHaveLength(2)
    await expect(f.manager.turn(f.thread, source, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[1].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(1)
  })
})
