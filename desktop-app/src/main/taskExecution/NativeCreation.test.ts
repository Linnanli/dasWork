import { NativeCodexRunDriver } from '../codexRun/NativeCodexRunDriver'
import type { NativeRunContext } from '../codexRun/NativeRunContext'
// @vitest-environment node
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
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
  type NativeCreationSource,
  type NativeCreationStart
} from './NativeCreation'
import { NativeThreadHost } from './NativeThreadHost'
import { Installations } from '../pluginCenter/enterprise/Installations'
import { MarketReferences } from '../pluginCenter/enterprise/MarketReferences'
import { MarketPermissionChanged, MarketRuntimes } from '../pluginCenter/enterprise/MarketRuntimes'
import type { CredentialClaimScope } from './TaskService'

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
    diagnostics(): { generation: number } {
      return { generation: 0 }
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
  const connection = creation.connection('dw-model-1')
  const context: NativeRunContext = {
    ...connection,
    purpose: 'persistent-chat',
    authoritySignal: f.input.signal,
    requireCurrent: f.input.requireCurrent,
    requireModelCurrent: async () => f.input.requireCurrent(),
    onThreadBound: async (id) => connection.bindThread(id),
    onSessionCreated: () => undefined,
    beforeExecution: async () => {
      throw new Error('resource fixture cannot execute')
    },
    recordTurn: async () => undefined,
    onStop: async () => undefined,
    finish: async () => undefined,
    loadTask: async () => {
      throw new Error('no history')
    }
  }
  const run = new NativeCodexRunDriver({} as never).start({
    context,
    messages: [],
    modelId: 'dw-model-1',
    cwd: connection.settings.cwd,
    goalControl: true,
    signal: new AbortController().signal,
    onSessionCreated: async (session) => {
      await session.interrupt()
    }
  })
  await run.session
  for await (const event of run.events) void event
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
describe('private native resources through the unified driver', () => {
  it('refreshes native helper authentication through the existing provider configuration', async () => {
    const f = await fixture()
    const config = parse(nativeEnterpriseProviderConfig(f.source.receipt!, paths))
    expect(config.model_providers).toMatchObject({
      daswork_enterprise: { auth: { refresh_interval_ms: 1000 } }
    })
  })
  it('keeps page requests on the retained owner and invalidates its access when closed', async () => {
    const f = await fixture()
    const creation = await start(f)
    expect(() => creation.pluginPage('different')).toThrow()
    const page = creation.pluginPage(creation.id)
    mocks.request = async () => ({ data: [], nextCursor: null })
    await expect(page.client.listServers()).resolves.toEqual([])
    expect(mocks.hosts).toHaveLength(1)
    expect(mocks.hosts[0].request.mock.calls.map(([method]) => method)).toEqual([
      'thread/start',
      'mcpServerStatus/list'
    ])
    await creation.close()
    expect(() => creation.pluginPage(creation.id)).toThrow()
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
          features: {
            goals: true,
            apps: true,
            multi_agent: true,
            multi_agent_v2: true,
            multi_agent_v2_dynamic_tools: true,
            plugins: true
          }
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
          features: {
            goals: true,
            apps: true,
            multi_agent: true,
            multi_agent_v2: true,
            multi_agent_v2_dynamic_tools: true,
            plugins: false
          }
        }
      })
    )
  })
  it('binds standalone MCP authorization without opening the disabled plugin store', async () => {
    const f = await fixture()
    const account = join(f.root, 'account')
    await mkdir(account)
    await writeFile(join(account, '.credentials.json'), 'account-only', { mode: 0o600 })
    const mcpServers = {
      docs: { url: 'https://docs.invalid/mcp' },
      daswork_managed: {
        url: 'https://gateway.test/mcp',
        http_headers: { 'x-mcp-servers': 'example' }
      }
    }
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      plugins: { root: join(account, 'plugins'), enabled: false, settings: {} },
      threadConfig: { mcp_servers: mcpServers }
    }
    await start(f)
    const { launch, request } = mocks.hosts[0]
    const home = launch.env!.CODEX_HOME!
    expect(await readFile(join(home, '.credentials.json'), 'utf8')).toBe('account-only')
    await expect(realpath(join(home, 'plugins'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(request).toHaveBeenLastCalledWith(
      'thread/start',
      expect.objectContaining({
        config: {
          plugins: {},
          features: {
            goals: true,
            apps: true,
            multi_agent: true,
            multi_agent_v2: true,
            multi_agent_v2_dynamic_tools: true,
            plugins: false
          },
          mcp_servers: mcpServers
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
  it('uses the development CA only for active turns on the exact local gateway, including resume', async () => {
    const f = await fixture()
    const baseUrl = 'https://localhost:4812/v1'
    const path = join(f.root, 'ca.crt')
    f.source.receipt!.inferenceBaseUrl = baseUrl
    const local = { ...paths, localInferenceCaPath: path }
    const env: NodeJS.ProcessEnv = { DASWORK_ENTERPRISE_INFERENCE_BASE_URL: baseUrl }
    const launch = (
      create: boolean,
      activeAuth?: 'session' | 'task'
    ): Promise<CodexAppServerLaunchOptions> =>
      nativeCreationLaunch(f.root, f.source, local, env, create, undefined, activeAuth)

    expect((await launch(true, 'session')).env).not.toHaveProperty('CODEX_CA_CERTIFICATE')
    await writeFile(path, 'test-only CA path')
    const resumed = await launch(false, 'session')
    expect(resumed.env?.CODEX_CA_CERTIFICATE).toBe(path)
    expect(resumed.env).not.toHaveProperty('DASWORK_ENTERPRISE_INFERENCE_BASE_URL')
    expect((await launch(false)).env).not.toHaveProperty('CODEX_CA_CERTIFICATE')
    env.DASWORK_ENTERPRISE_INFERENCE_BASE_URL = 'https://localhost:4813/v1'
    expect((await launch(false, 'session')).env).not.toHaveProperty('CODEX_CA_CERTIFICATE')
    delete env.DASWORK_ENTERPRISE_INFERENCE_BASE_URL
    expect((await launch(false, 'session')).env).not.toHaveProperty('CODEX_CA_CERTIFICATE')
  })
  it('does not inherit external provider credentials, proxies, personal config or debug packet logging', async () => {
    const f = await fixture()
    const launch = await nativeCreationLaunch(
      f.root,
      f.source,
      { ...paths, localInferenceCaPath: helper },
      {
        PATH: process.env.PATH,
        DASWORK_ENTERPRISE_INFERENCE_BASE_URL: f.source.receipt!.inferenceBaseUrl,
        CODEX_CA_CERTIFICATE: '/external/ca.crt',
        SSL_CERT_FILE: '/external/ssl.crt',
        OPENAI_API_KEY: 'synthetic',
        HTTPS_PROXY: 'http://fixture.invalid',
        CODEX_HOME: '/personal',
        CODEX_ASP_DEBUG_PACKETS: '1',
        HOME: '/personal'
      },
      true,
      undefined,
      'session'
    )
    expect(launch.env).not.toHaveProperty('CODEX_CA_CERTIFICATE')
    expect(launch.env).not.toHaveProperty('SSL_CERT_FILE')
    expect(launch.env).not.toHaveProperty('OPENAI_API_KEY')
    expect(launch.env).not.toHaveProperty('HTTPS_PROXY')
    expect(launch.env).not.toHaveProperty('CODEX_ASP_DEBUG_PACKETS')
    expect(launch.args).toContain('mcp_oauth_credentials_store="file"')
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
  it('upgrades the original provider config when a session resumes an existing layout', async () => {
    const f = await fixture()
    const oldLaunch = await nativeCreationLaunch(f.root, f.source, paths, process.env, true)
    const home = oldLaunch.env!.CODEX_HOME!,
      config = join(home, 'config.toml'),
      history = join(home, 'original-thread.jsonl'),
      original = await readFile(config, 'utf8')
    await writeFile(history, 'original history', { mode: 0o600 })
    await nativeCreationLaunch(f.root, f.source, paths, process.env, false)
    expect(await readFile(config, 'utf8')).toBe(original)

    const launch = await nativeCreationLaunch(
      f.root,
      f.source,
      paths,
      process.env,
      false,
      undefined,
      'session'
    )
    const updated = parse(await readFile(config, 'utf8'))
    expect(updated.cli_auth_credentials_store).toBe('ephemeral')
    expect(updated.model_providers).toEqual({
      daswork_enterprise: {
        name: 'DasWork Enterprise',
        base_url: f.source.receipt!.inferenceBaseUrl,
        wire_api: 'responses',
        requires_openai_auth: true,
        supports_websockets: false,
        request_max_retries: 0,
        stream_max_retries: 0
      }
    })
    expect(launch.env!.CODEX_HOME).toBe(home)
    expect(await readFile(history, 'utf8')).toBe('original history')
    expect(launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_CHANNEL')
    expect(launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_KEY')
    await nativeCreationLaunch(f.root, f.source, paths, process.env, false)
  })

  it('lets the driver finish an unsent preparation before retiring its connection', async () => {
    const f = await fixture()
    const runtimes = new MarketRuntimes()
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'pending',
      plugins: {
        root: join(f.root, 'account', 'plugins'),
        enabled: true,
        settings: {},
        enterprise: runtimes.snapshot(
          ['reports'],
          new MarketReferences(new Installations(f.root), []),
          () => true
        )
      }
    }
    const creation = await NativeCreation.start(f.root, paths, process.env, f.input)
    creations.push(creation)
    const run = creation.connection('dw-model-1').marketRuntime!
    const retiring = runtimes.retire('reports')
    expect(creation.closed).toBe(false)
    expect(run.running).toBe(false)
    expect(() => run.submit()).toThrow(MarketPermissionChanged)
    run.settle()
    await expect(retiring).resolves.toBeUndefined()
    expect(creation.closed).toBe(true)
  })

  it('can reopen the same layout after a stale market grant rejects preparation before resume', async () => {
    const f = await fixture()
    const initial = await start(f)
    await initial.close()
    const cold = new NativeThreadHost(f.root, process.env, paths)
    managers.push(cold)
    const resume = (creationOperationId: string): ReturnType<NativeThreadHost['prepareResume']> =>
      cold.prepareResume({
        ...f.input,
        bootstrap: {
          intent: { ...f.source.intent, creationOperationId },
          receipt: { ...f.source.receipt!, creationOperationId }
        },
        layout: f.source,
        nativeThreadId: initial.id,
        previousTurn: {
          nativeThreadId: initial.id,
          nativeTurnId: 'completed',
          nativeResult: 'COMPLETED'
        }
      })
    f.input.workbench = {
      cwd: f.root,
      clientUserMessageId: 'input',
      plugins: {
        root: join(f.root, 'account', 'plugins'),
        settings: {},
        enabled: true,
        enterprise: {
          attach: () => {
            throw new MarketPermissionChanged()
          }
        }
      }
    }
    const rejected = randomUUID()
    await expect(resume(rejected)).rejects.toBeInstanceOf(MarketPermissionChanged)
    delete f.input.workbench.plugins!.enterprise
    await expect(resume(rejected)).rejects.toThrow('already attempted')
    const retry = await resume(randomUUID())
    expect(retry.connection('dw-model-1').thread.method).toBe('thread/resume')
    await retry.close()
  })
  it('cold metadata has no launch secret and sends only thread/read', async () => {
    const f = await fixture(),
      creation = await start(f)
    await creation.close()
    const cold = new NativeThreadHost(f.root, process.env, paths)
    managers.push(cold)
    await expect(cold.recipient(creation.id, f.source)).rejects.toThrow()
    await cold.read(creation.id, f.source)
    expect(mocks.hosts[1].launch.env).toHaveProperty('ELECTRON_RUN_AS_NODE', '1')
    expect(mocks.hosts[1].launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_CHANNEL')
    expect(mocks.hosts[1].launch.env).not.toHaveProperty('DASWORK_NATIVE_CREDENTIAL_KEY')
    expect(mocks.hosts[1].request.mock.calls.map(([method]) => method)).toEqual(['thread/read'])
    await cold.shutdown()
  })
  it.each([
    ['original', true],
    ['original', false],
    ['changed', true]
  ] as const)(
    'reopens a stored page once and verifies the %s workspace with plugins enabled = %s',
    async (workspace, enabled) => {
      const f = await fixture(),
        creation = await start(f)
      await creation.close()
      const cold = new NativeThreadHost(f.root, process.env, paths)
      managers.push(cold)
      await cold.read(creation.id, f.source)
      const host = mocks.hosts[1]
      await expect(cold.pluginPage(creation.id, f.source)).rejects.toThrow(
        'PLUGIN_THREAD_UNAVAILABLE'
      )
      mocks.request = async (method, { threadId }) => {
        if (method === 'thread/resume')
          return {
            thread: {
              id: threadId,
              status: { type: 'idle' },
              cwd: f.root,
              ephemeral: false,
              environments: [
                {
                  environmentId: 'local',
                  cwd: f.root,
                  runtimeWorkspaceRoots: [
                    workspace === 'original' ? f.root : join(f.root, 'changed')
                  ]
                }
              ]
            },
            sandbox: { type: 'readOnly', networkAccess: false }
          }
        if (method === 'mcpServerStatus/list') return { data: [], nextCursor: null }
        throw new Error('Unexpected page request')
      }
      const account = join(f.root, 'account')
      await mkdir(account)
      await writeFile(join(account, '.credentials.json'), 'account-only', { mode: 0o600 })
      const prepare = vi.fn(async () => ({
        cwd: f.root,
        runtimeWorkspaceRoots: [f.root],
        capabilities: {
          skills: { extraRoots: [], settings: {} },
          plugins: {
            root: join(account, 'plugins'),
            enabled,
            settings: { 'demo@local': { enabled: true } }
          },
          mcpServers: { docs: { url: 'https://docs.invalid/mcp' } }
        }
      }))
      const input = { ...f.input, requestSignal: f.controller.signal, prepare }
      const resumed = Promise.all([
        cold.resumePluginPage(creation.id, f.source, input),
        cold.resumePluginPage(creation.id, f.source, input)
      ])
      if (workspace === 'changed') {
        await expect(resumed).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
        expect(host.shutdown).toHaveBeenCalledOnce()
        await expect(cold.pluginPage(creation.id, f.source)).rejects.toThrow(
          'PLUGIN_THREAD_UNAVAILABLE'
        )
        return
      }
      await resumed
      expect(prepare).toHaveBeenCalledOnce()
      const home = host.launch.env!.CODEX_HOME!
      expect(await readFile(join(home, '.credentials.json'), 'utf8')).toBe('account-only')
      if (!enabled)
        await expect(realpath(join(home, 'plugins'))).rejects.toMatchObject({ code: 'ENOENT' })
      const page = await cold.pluginPage(creation.id, f.source)
      await page.client.listServers()
      expect(host.request.mock.calls.map(([method]) => method)).toEqual([
        'thread/read',
        'thread/resume',
        'mcpServerStatus/list'
      ])
      expect(host.request.mock.calls[1][1]).toEqual({
        threadId: creation.id,
        excludeTurns: true,
        cwd: f.root,
        runtimeWorkspaceRoots: [f.root],
        config: {
          features: { plugins: enabled },
          plugins: { 'demo@local': { enabled: true } },
          mcp_servers: { docs: { url: 'https://docs.invalid/mcp' } }
        },
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: 'read-only'
      })
      await expect(cold.pluginPage(randomUUID(), f.source)).rejects.toThrow(
        'PLUGIN_THREAD_UNAVAILABLE'
      )
      f.controller.abort()
      await vi.waitFor(() => expect(host.shutdown).toHaveBeenCalledOnce())
      await expect(cold.pluginPage(creation.id, f.source)).rejects.toThrow(
        'PLUGIN_THREAD_UNAVAILABLE'
      )
    }
  )
  it('retries a cold metadata source once its original configuration is available', async () => {
    const f = await fixture()
    const cold = new NativeThreadHost(f.root, process.env, paths)
    managers.push(cold)
    const id = randomUUID()
    await expect(cold.read(id, f.source)).rejects.toThrow()
    expect(mocks.hosts).toHaveLength(0)
    await nativeCreationLaunch(f.root, f.source, paths, process.env, true)
    await Promise.all([cold.read(id, f.source), cold.read(id, f.source)])
    expect(mocks.hosts).toHaveLength(1)
    expect(mocks.hosts[0].request.mock.calls.map(([method]) => method)).toEqual([
      'thread/read',
      'thread/read'
    ])
  })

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
