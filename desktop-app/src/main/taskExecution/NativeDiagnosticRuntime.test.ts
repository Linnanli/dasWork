// @vitest-environment node
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import { NativeDiagnosticRuntime, nativeDiagnosticLaunch } from './NativeDiagnosticRuntime'
import type { NativeDiagnosticBootstrapConfig } from './NativeDiagnosticBootstrap'
import type { NativeDiagnosticKeyDelivery } from './NativeDiagnosticKeyClaim'
import type { NativeDiagnosticTurnCallbacks } from './NativeDiagnosticCaseExecutor'
import { DynamicAppToolRegistry } from '../appTools/DynamicAppToolRegistry'
import {
  NativeDiagnosticTools,
  type NativeDiagnosticToolSession
} from '../appTools/NativeDiagnosticTools'

type Host = {
  launch: CodexAppServerLaunchOptions
  request: Mock<(method: string, params?: unknown) => Promise<unknown>>
  shutdown: Mock<() => Promise<void>>
  release: Mock<() => Promise<void>>
  notify(method: string, params: unknown): void
  terminate(): void
  requestTool(params: unknown): Promise<unknown>
}
const mocks = vi.hoisted(() => ({ hosts: [] as Host[] }))
vi.mock('../codexRun/HostCodexConnection', () => ({
  HostCodexConnection: class {
    host: Host
    notifications = new Set<(method: string, params: unknown) => void>()
    terminations = new Set<() => void>()
    requests = new Map<string, (params: unknown) => Promise<unknown>>()
    constructor(launch: CodexAppServerLaunchOptions) {
      this.host = {
        launch,
        request: vi.fn(async (method: string) => {
          if (method === 'thread/start') return { thread: { id: 'thread-original' } }
          if (method === 'turn/start')
            return { turn: { id: 'turn-original', status: 'inProgress' } }
          throw new Error('Unexpected fixture request')
        }),
        release: vi.fn(async () => undefined),
        shutdown: vi.fn(async () => undefined),
        notify: (method, params) => {
          for (const fn of this.notifications) fn(method, params)
        },
        terminate: () => {
          for (const fn of this.terminations) fn()
        },
        requestTool: async (params) => {
          const handler = this.requests.get('item/tool/call')
          if (!handler) throw new Error('No original tool request handler')
          return handler(params)
        }
      }
      mocks.hosts.push(this.host)
    }
    async acquireLease(): Promise<unknown> {
      return {
        client: {
          request: this.host.request,
          onAnyNotification: (fn: (method: string, params: unknown) => void): (() => void) => {
            this.notifications.add(fn)
            return () => {
              this.notifications.delete(fn)
            }
          },
          onTransportTermination: (fn: () => void): (() => void) => {
            this.terminations.add(fn)
            return () => {
              this.terminations.delete(fn)
            }
          },
          onRequest: (method: string, fn: (params: unknown) => Promise<unknown>): (() => void) => {
            this.requests.set(method, fn)
            return () => {
              this.requests.delete(method)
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
const paths = {
  helperPath: join(process.cwd(), 'resources/enterprise-native/credential-helper.mjs')
}
let root: string
let config: NativeDiagnosticBootstrapConfig
let delivery: NativeDiagnosticKeyDelivery
let controller: AbortController
const runtimes: NativeDiagnosticRuntime[] = []
const bytes = Buffer.from('sk-diagnostic-fixture-material-123456')
const fingerprint = createHash('sha256').update(bytes).digest('hex')
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-runtime-'))
  mocks.hosts.length = 0
  controller = new AbortController()
  const now = Date.now()
  config = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
    operationId: randomUUID(),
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
    authenticatedKeyFingerprint: fingerprint,
    serviceId: 'fixture',
    gatewayId: 'fixture-gateway',
    inferenceBaseUrl: 'https://gateway.example.test/v1',
    providerId: 'daswork_enterprise',
    wireApi: 'responses',
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 59_000).toISOString(),
    runtimeQualified: false,
    executionAuthorized: false
  }
  delivery = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
    operationId: config.operationId,
    checkId: config.checkId,
    fingerprint,
    state: 'AVAILABLE',
    expiresAt: new Date(now + 24_000).toISOString(),
    nativeExpiresAt: new Date(now + 120_000).toISOString()
  }
})
afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.close()))
  await rm(root, { recursive: true, force: true })
})
async function start(tool?: NativeDiagnosticToolSession): Promise<NativeDiagnosticRuntime> {
  const runtime = await NativeDiagnosticRuntime.start(root, paths, process.env, {
    config,
    delivery,
    signal: controller.signal,
    ...(tool ? { tool } : {}),
    requireCurrent: () => undefined
  })
  runtimes.push(runtime)
  return runtime
}
async function consume(runtime: NativeDiagnosticRuntime): Promise<void> {
  await runtime.consume(
    {
      schemaVersion: 1,
      operationId: config.operationId,
      fingerprint,
      expiresAt: delivery.nativeExpiresAt,
      executionAuthorized: false
    },
    bytes,
    controller.signal
  )
}
function callbacks(): NativeDiagnosticTurnCallbacks {
  return {
    signal: controller.signal,
    onKnownTurn: vi.fn(async () => undefined),
    onTerminal: vi.fn()
  }
}
async function flush(): Promise<void> {
  await new Promise<void>((done) => setImmediate(done))
}

describe('original Main diagnostic runtime', () => {
  it('routes the actual bound tool request through the shared registry before returning its result', async () => {
    const registry = new DynamicAppToolRegistry()
    const tool = NativeDiagnosticTools.forRegistry(registry).open({
      operationId: config.operationId,
      expiresAt: delivery.nativeExpiresAt,
      signal: controller.signal,
      requireCurrent: () => undefined
    })
    const runtime = await start(tool),
      host = mocks.hosts[0]
    expect(
      host.request.mock.calls.find(([method]) => method === 'thread/start')?.[1]
    ).toMatchObject({ dynamicTools: [expect.objectContaining({ name: 'daswork_app' })] })
    await consume(runtime)
    const cb = { ...callbacks(), onToolResult: vi.fn(async () => undefined) }
    const pending = runtime.turn('Use the original diagnostic tool.', cb)
    await vi.waitFor(() => expect(cb.onKnownTurn).toHaveBeenCalledOnce())
    const result = await host.requestTool({
      threadId: runtime.id,
      turnId: 'turn-original',
      callId: 'actual-call',
      namespace: 'daswork_app',
      tool: 'native_diagnostic_echo',
      arguments: { challenge: tool.challenge }
    })
    expect(result).toEqual({
      success: true,
      contentItems: [{ type: 'inputText', text: tool.expectedResult }]
    })
    expect(cb.onToolResult).toHaveBeenCalledOnce()
    host.notify('item/agentMessage/delta', {
      threadId: runtime.id,
      turnId: 'turn-original',
      itemId: 'message-original',
      delta: tool.expectedResult
    })
    host.notify('turn/completed', {
      threadId: runtime.id,
      turn: { id: 'turn-original', status: 'completed' }
    })
    expect((await pending).text).toBe(tool.expectedResult)
    expect(tool.completed).toBe(true)
  })

  it('closes an unexpected tool call during a plain diagnostic case without executing the tool', async () => {
    const registry = new DynamicAppToolRegistry()
    const tool = NativeDiagnosticTools.forRegistry(registry).open({
      operationId: config.operationId,
      expiresAt: delivery.nativeExpiresAt,
      signal: controller.signal,
      requireCurrent: () => undefined
    })
    const runtime = await start(tool),
      host = mocks.hosts[0],
      cb = callbacks()
    await consume(runtime)
    const pending = runtime.turn('Plain response only.', cb)
    await vi.waitFor(() => expect(cb.onKnownTurn).toHaveBeenCalledOnce())
    const rejected = expect(pending).rejects.toThrow()
    await expect(
      host.requestTool({
        threadId: runtime.id,
        turnId: 'turn-original',
        callId: 'actual-call',
        namespace: 'daswork_app',
        tool: 'native_diagnostic_echo',
        arguments: { challenge: tool.challenge }
      })
    ).rejects.toThrow()
    await rejected
    expect(tool.completed).toBe(false)
    await runtime.close()
    expect(host.shutdown).toHaveBeenCalledOnce()
  })
  it('uses a private diagnostic launch with no invented task or inherited provider credentials', async () => {
    const launch = await nativeDiagnosticLaunch(root, config, paths, {
      ...process.env,
      OPENAI_API_KEY: 'must-not-inherit',
      HTTPS_PROXY: 'must-not-inherit'
    })
    expect(launch.env).not.toHaveProperty('OPENAI_API_KEY')
    expect(launch.env).not.toHaveProperty('HTTPS_PROXY')
    const text = await readFile(join(launch.env!.CODEX_HOME!, 'config.toml'), 'utf8')
    const stored = parse(text)
    expect(stored.model_provider).toBe('daswork_enterprise')
    expect(JSON.stringify(stored)).not.toContain('taskId')
    expect(JSON.stringify(stored)).not.toContain('sk-')
    expect(stored.model_providers).toMatchObject({
      daswork_enterprise: {
        request_max_retries: 0,
        stream_max_retries: 0,
        supports_websockets: false
      }
    })
    await expect(nativeDiagnosticLaunch(root, config, paths, process.env)).rejects.toThrow()
  })
  it('rejects a symlinked diagnostic parent without opening a native connection', async () => {
    const other = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-parent-'))
    try {
      await symlink(other, join(root, 'enterprise'), 'dir')
      await expect(start()).rejects.toThrow()
      expect(mocks.hosts).toHaveLength(0)
    } finally {
      await rm(other, { recursive: true, force: true })
    }
  })
  it('keeps material in the authenticated helper channel and binds real connection callbacks in order', async () => {
    const runtime = await start(),
      host = mocks.hosts[0],
      cb = callbacks()
    await expect(runtime.turn('你好', cb)).rejects.toThrow()
    await consume(runtime)
    const result = await run(process.execPath, [paths.helperPath, '--get'], {
      env: host.launch.env
    })
    expect(result.stdout).toBe(bytes.toString())
    const pending = runtime.turn('你好', cb)
    await flush()
    expect(cb.onKnownTurn).toHaveBeenCalledExactlyOnceWith('thread-original', 'turn-original')
    host.notify('item/agentMessage/delta', {
      threadId: runtime.id,
      turnId: 'turn-original',
      itemId: 'message-original',
      delta: '你'
    })
    host.notify('item/agentMessage/delta', {
      threadId: runtime.id,
      turnId: 'turn-original',
      itemId: 'message-original',
      delta: '好'
    })
    host.notify('turn/completed', {
      threadId: runtime.id,
      turn: { id: 'turn-original', status: 'completed' }
    })
    expect(cb.onTerminal).toHaveBeenCalledTimes(1)
    expect(await pending).toEqual({
      id: 'turn-original',
      status: 'completed',
      text: '你好',
      textDeltaCount: 2
    })
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
    await expect(consume(runtime)).rejects.toThrow()
  })
  it.each([false, true])(
    'reads a final native message without duplicating streamed text (deltas: %s)',
    async (streamed) => {
      const runtime = await start(),
        host = mocks.hosts[0],
        cb = callbacks()
      await consume(runtime)
      const pending = runtime.turn('Return the original diagnostic result.', cb)
      await vi.waitFor(() => expect(cb.onKnownTurn).toHaveBeenCalledOnce())
      if (streamed)
        host.notify('item/agentMessage/delta', {
          threadId: runtime.id,
          turnId: 'turn-original',
          itemId: 'message-original',
          delta: '原生结果'
        })
      host.notify('item/completed', {
        threadId: runtime.id,
        turnId: 'turn-original',
        item: { type: 'agentMessage', id: 'message-original', text: '原生结果' }
      })
      host.notify('turn/completed', {
        threadId: runtime.id,
        turn: { id: 'turn-original', status: 'completed' }
      })
      expect(await pending).toMatchObject({
        text: '原生结果',
        textDeltaCount: streamed ? 1 : 0,
        status: 'completed'
      })
    }
  )
  it.each(['foreign-turn', 'oversized-output'])(
    'closes an invalid completed message without retry: %s',
    async (failure) => {
      const runtime = await start(),
        host = mocks.hosts[0],
        cb = callbacks()
      await consume(runtime)
      const pending = runtime.turn('Return a bounded result.', cb)
      await vi.waitFor(() => expect(cb.onKnownTurn).toHaveBeenCalledOnce())
      const rejected = expect(pending).rejects.toThrow()
      host.notify('item/completed', {
        threadId: runtime.id,
        turnId: failure === 'foreign-turn' ? 'different-turn' : 'turn-original',
        item: { type: 'agentMessage', id: 'message-original', text: '中'.repeat(22_000) }
      })
      await rejected
      await runtime.close()
      expect(host.shutdown).toHaveBeenCalledOnce()
      expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
    }
  )
  it('does not send an oversized input and closes an interrupted original without retry', async () => {
    const runtime = await start(),
      host = mocks.hosts[0]
    await consume(runtime)
    await expect(runtime.turn('中'.repeat(6000), callbacks())).rejects.toThrow('input limit')
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(0)
    const pending = runtime.turn('你好', callbacks())
    await flush()
    controller.abort()
    await expect(pending).rejects.toThrow()
    await runtime.close()
    expect(host.shutdown).toHaveBeenCalledTimes(1)
    expect(host.release).toHaveBeenCalledTimes(1)
    await expect(runtime.turn('再试', callbacks())).rejects.toThrow()
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
  it('closes on transport loss instead of reconnecting or starting another turn', async () => {
    const runtime = await start(),
      host = mocks.hosts[0]
    await consume(runtime)
    const pending = runtime.turn('你好', callbacks())
    await flush()
    host.terminate()
    await expect(pending).rejects.toThrow()
    await runtime.close()
    expect(mocks.hosts).toHaveLength(1)
    expect(host.shutdown).toHaveBeenCalledTimes(1)
    expect(host.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })
  it('awaits lease release before host shutdown and shares repeated close calls', async () => {
    const runtime = await start(),
      host = mocks.hosts[0]
    let releaseLease!: () => void
    host.release.mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          releaseLease = done
        })
    )
    const first = runtime.close()
    expect(runtime.close()).toBe(first)
    await vi.waitFor(() => expect(host.release).toHaveBeenCalledTimes(1))
    expect(host.shutdown).not.toHaveBeenCalled()
    releaseLease()
    await first
    expect(host.shutdown).toHaveBeenCalledTimes(1)
    await runtime.close()
    expect(host.release).toHaveBeenCalledTimes(1)
    expect(host.shutdown).toHaveBeenCalledTimes(1)
  })
  it('rejects changed Key identity before any material enters the channel', async () => {
    const runtime = await start()
    await expect(
      runtime.consume(
        {
          schemaVersion: 1,
          operationId: randomUUID(),
          fingerprint,
          expiresAt: delivery.nativeExpiresAt,
          executionAuthorized: false
        },
        bytes,
        controller.signal
      )
    ).rejects.toThrow()
    await expect(runtime.turn('你好', callbacks())).rejects.toThrow()
    await consume(runtime)
  })
})
