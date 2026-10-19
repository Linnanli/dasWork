import { EnterpriseNativeMessageStream } from './EnterpriseNativeMessageStream'
// @vitest-environment node
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import {
  EnterpriseNativeCreation,
  nativeCreationConfig,
  nativeCreationLaunch,
  type NativeCreationStart,
  type NativeCreationResume,
  type NativeCreationTurn,
  type NativeCreationSource
} from './EnterpriseNativeCreation'
import { EnterpriseNativeThreadHost } from './EnterpriseNativeThreadHost'
import type { EnterpriseCredentialClaimScope } from './EnterpriseTaskService'

const mocks = vi.hoisted(() => ({
  hosts: [] as Array<{
    launch: CodexAppServerLaunchOptions
    request: ReturnType<typeof vi.fn>
    release: ReturnType<typeof vi.fn>
    shutdown: ReturnType<typeof vi.fn>
    notify(method: string, params: unknown): Promise<void>
    terminate?: () => void
  }>,
  request: undefined as
    | ((method: string, params: { threadId?: string }, index: number) => Promise<unknown>)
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
    constructor(launch: CodexAppServerLaunchOptions) {
      const id = randomUUID()
      this.host = {
        launch,
        request: vi.fn(async (method: string, params: { threadId?: string }): Promise<unknown> => {
          if (mocks.request) return mocks.request(method, params, mocks.hosts.indexOf(this.host))
          return {
            thread: {
              id: method === 'thread/start' ? await (mocks.start?.() ?? id) : params.threadId
            }
          }
        }),
        release: vi.fn(async () => undefined),
        shutdown: vi.fn(async () => undefined),
        notify: async (method: string, params: unknown): Promise<void> => {
          for (const callback of this.notifications) await callback(method, params)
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
const creations: EnterpriseNativeCreation[] = []
const managers: EnterpriseNativeThreadHost[] = []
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
async function fixture(): Promise<{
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
async function start(f: Awaited<ReturnType<typeof fixture>>): Promise<EnterpriseNativeCreation> {
  const creation = await EnterpriseNativeCreation.start(f.root, paths, process.env, f.input)
  creations.push(creation)
  return creation
}
function claim(f: Awaited<ReturnType<typeof fixture>>, id: string): EnterpriseCredentialClaimScope {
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
      EnterpriseNativeCreation.start(f.root, { helperPath: fake }, process.env, f.input)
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
      manager = new EnterpriseNativeThreadHost(f.root, process.env, paths)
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
      first = new EnterpriseNativeThreadHost(f.root, process.env, paths)
    managers.push(first)
    const id = await first.start(f.input)
    await first.shutdown()
    const cold = new EnterpriseNativeThreadHost(f.root, process.env, paths)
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
    const manager = new EnterpriseNativeThreadHost(f.root, process.env, paths)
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
  async function turnFixture(): Promise<{
    f: Awaited<ReturnType<typeof fixture>>
    creation: EnterpriseNativeCreation
    host: (typeof mocks.hosts)[number]
    input: NativeCreationTurn
    known: ReturnType<typeof vi.fn>
    terminal: ReturnType<typeof vi.fn>
  }> {
    const f = await fixture(),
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
                itemsView: 'full',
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
          itemCount: 2
        })
        expect(result.activitySnapshot?.activity).toEqual(result.activityEvidence)
        expect(result.activitySnapshot?.items.length).toBe(result.activityEvidence?.itemCount)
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
        stream = new EnterpriseNativeMessageStream(publish)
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
  it('starts one typed actual turn and persists the notification ID once despite an equal response', async () => {
    const f = await turnFixture(),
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
    expect(f.host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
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

async function resumeFixture(): Promise<{
  f: Awaited<ReturnType<typeof fixture>>
  manager: EnterpriseNativeThreadHost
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
    prior: NonNullable<Awaited<ReturnType<EnterpriseNativeCreation['turn']>>['activitySnapshot']>[]
  ): NativeCreationResume
}> {
  const f = await fixture()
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
    if (method === 'thread/start') return { thread: { id: thread } }
    if (method === 'thread/resume') {
      resumed.add(index)
      return {
        thread: { id: thread },
        model: 'enterprise-unqualified',
        modelProvider: 'daswork_enterprise',
        cwd: host.launch.cwd,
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
                  cwd: host.launch.cwd,
                  runtimeWorkspaceRoots: [host.launch.cwd]
                }
              ]
            : [],
          status: { type: 'idle' }
        }
      }
    if (method === 'thread/turns/list') return { data: structuredClone(history), nextCursor: null }
    if (method === 'thread/backgroundTerminals/list') return { data: [], nextCursor: null }
    if (method === 'turn/start') {
      resumed.delete(index)
      const id = randomUUID(),
        inputId = randomUUID(),
        output = randomUUID()
      history.push({
        id,
        status: 'completed',
        itemsView: 'full',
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
  const manager = new EnterpriseNativeThreadHost(f.root, process.env, paths)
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
    successor: (prior) => {
      const source = structuredClone(f.source)
      const intent = {
        ...source.intent,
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
        prior
      }
    }
  }
}

describe('fresh native cache with original-thread resume', () => {
  it('retires the original process/cache before one typed resume and current-history turn', async () => {
    const f = await resumeFixture()
    const first = await f.manager.turn(f.thread, f.f.source, f.input())
    if (!first.activitySnapshot) throw new Error('Expected first activity snapshot')
    const next = f.successor([first.activitySnapshot])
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
      'thread/backgroundTerminals/list',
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
      5_000
    )
    await expect(f.manager.recipient(f.thread, f.f.source)).rejects.toThrow()
    await f.manager.read(f.thread, f.f.source)
    expect(mocks.hosts).toHaveLength(2)
    const second = await f.manager.turn(f.thread, next.bootstrap, f.input())
    expect(second.id).not.toBe(first.id)
    expect(second.activitySnapshot?.activity.nativeTurnId).toBe(second.id)
    expect(f.history).toHaveLength(2)
    await expect(f.manager.turn(f.thread, next.bootstrap, f.input())).rejects.toThrow()
    expect(
      mocks.hosts[1].request.mock.calls.filter(([method]) => method === 'turn/start')
    ).toHaveLength(1)
    const third = f.successor([first.activitySnapshot, second.activitySnapshot!])
    await expect(f.manager.resume(third)).resolves.toBe(f.thread)
    expect(mocks.hosts[1].shutdown).toHaveBeenCalledTimes(1)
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
    'empty-history',
    'duplicate-turn',
    'foreign-thread',
    'digest',
    'expired',
    'authority'
  ])('rejects invalid %s before retiring a valid old cache', async (change) => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    const next = f.successor([first.activitySnapshot!])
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
    if (change === 'empty-history') next.prior = []
    if (change === 'duplicate-turn') next.prior = [first.activitySnapshot!, first.activitySnapshot!]
    if (change === 'foreign-thread') next.nativeThreadId = 'foreign'
    if (change === 'digest')
      next.prior = [
        {
          ...first.activitySnapshot!,
          activity: { ...first.activityEvidence!, digest: 'b'.repeat(64) }
        }
      ]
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
    const a = f.successor([first.activitySnapshot!]),
      b = f.successor([first.activitySnapshot!])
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
    'compaction',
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
        if (change === 'compaction')
          await mocks.hosts[index].notify('thread/compacted', { threadId: f.thread })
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
    const next = f.successor([first.activitySnapshot!])
    await expect(f.manager.resume(next)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
    expect(mocks.hosts.every((host) => host.shutdown.mock.calls.length === 1)).toBe(true)
    await expect(f.manager.resume(next)).rejects.toThrow()
    await expect(f.manager.resume(f.successor([first.activitySnapshot!]))).rejects.toThrow()
    await expect(f.manager.recipient(f.thread, next.bootstrap)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(2)
  })

  it('awaits current reads, blocks new layout reads and closes cold metadata before resume', async () => {
    const f = await resumeFixture(),
      first = await f.manager.turn(f.thread, f.f.source, f.input())
    await f.manager.shutdown()
    const manager = new EnterpriseNativeThreadHost(f.f.root, process.env, paths)
    managers.push(manager)
    const next = f.successor([first.activitySnapshot!])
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
    const next = f.successor([first.activitySnapshot!])
    next.layout = structuredClone(f.f.source)
    Object.assign(next.layout.receipt!, {
      issuedAt: new Date(Date.now() - 120_000).toISOString(),
      expiresAt: new Date(Date.now() - 61_000).toISOString()
    })
    const manager = new EnterpriseNativeThreadHost(f.f.root, process.env, paths)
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
    const next = f.successor([first.activitySnapshot!])
    next.nativeThreadId = other.thread
    await expect(f.manager.resume(next)).rejects.toThrow()
    expect(f.history.length).toBe(initial)
    expect(mocks.hosts).toHaveLength(2)
    expect(mocks.hosts[0].shutdown).not.toHaveBeenCalled()
  })
})
