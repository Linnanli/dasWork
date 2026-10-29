import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { ThreadStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartResponse'
import type { TurnStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartParams'
import type { TurnStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartResponse'
import type { DynamicToolCallParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/DynamicToolCallParams'
import type { NativeDiagnosticToolSession } from '../appTools/NativeDiagnosticTools'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import {
  resolveCodexAppServerLaunchOptions,
  type CodexAppServerLaunchOptions
} from '../codexAppServerLaunch'
import { nativeEnterpriseProviderConfig, type NativeCreationPaths } from './NativeCreation'
import { NativeCredentialChannel, verifyNativeCredentialHelper } from './NativeCredentialChannel'
import {
  nativeDiagnosticBootstrapConfigSchema,
  type NativeDiagnosticBootstrapConfig
} from './NativeDiagnosticBootstrap'
import {
  nativeDiagnosticKeyDeliverySchema,
  type NativeDiagnosticKeyDelivery
} from './NativeDiagnosticKeyClaim'
import type { CredentialDeliveryMetadata } from './CredentialDelivery'
import type { NativeDiagnosticTurnCallbacks } from './NativeDiagnosticCaseExecutor'

const unavailable = (): Error => new Error('Original native diagnostic runtime unavailable')
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const turnSchema = z.object({
  id: nativeId,
  status: z.enum(['inProgress', 'completed', 'interrupted', 'failed'])
})
type Input = {
  config: NativeDiagnosticBootstrapConfig
  delivery: NativeDiagnosticKeyDelivery
  signal: AbortSignal
  tool?: NativeDiagnosticToolSession
  requireCurrent(): void
}
export type NativeDiagnosticTurnResult = {
  id: string
  status: string
  text: string
  textDeltaCount: number
}
export const nativeDiagnosticInputLimitBytes = 16_384
export class NativeDiagnosticInputLimitError extends Error {
  constructor() {
    super('Diagnostic input limit exceeded')
  }
}

async function directory(path: string): Promise<void> {
  const info = await lstat(path)
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
  )
    throw unavailable()
}

/** One original operation owns a fresh private directory. Existing state is never replayed. */
export async function nativeDiagnosticLaunch(
  root: string,
  config: NativeDiagnosticBootstrapConfig,
  paths: NativeCreationPaths,
  inherited: NodeJS.ProcessEnv
): Promise<CodexAppServerLaunchOptions> {
  const source = nativeDiagnosticBootstrapConfigSchema.parse(config)
  const parent = join(await realpath(root), 'enterprise')
  const diagnostics = join(parent, 'native-diagnostics')
  for (const path of [parent, diagnostics]) {
    await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
    await directory(path)
  }
  const owned = join(diagnostics, source.operationId)
  await mkdir(owned, { mode: 0o700 })
  await directory(owned)
  const home = join(owned, 'codex'),
    workspace = join(owned, 'workspace'),
    profile = join(owned, 'home')
  for (const path of [home, workspace, profile]) {
    await mkdir(path, { mode: 0o700 })
    await directory(path)
  }
  const content = nativeEnterpriseProviderConfig(source, paths),
    target = join(home, 'config.toml')
  const output = await open(target, 'wx', 0o600)
  try {
    await output.writeFile(content)
    await output.sync()
  } finally {
    await output.close()
  }
  const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      info.size !== Buffer.byteLength(content) ||
      (process.platform !== 'win32' && (info.mode & 0o077) !== 0) ||
      (await file.readFile('utf8')) !== content
    )
      throw unavailable()
  } finally {
    await file.close()
  }
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    ['PATH', 'TMPDIR', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'CODEX_APP_SERVER_BIN'].flatMap(
      (key) => (inherited[key] ? [[key, inherited[key]]] : [])
    )
  )
  Object.assign(env, {
    HOME: profile,
    USERPROFILE: profile,
    CODEX_HOME: home,
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1'
  })
  return { ...resolveCodexAppServerLaunchOptions({ env }), cwd: workspace }
}

/** Main-owned diagnostic connection and RAM Key. It grants neither report qualification nor task identity. */
export class NativeDiagnosticRuntime {
  private host?: HostCodexConnection
  private lease?: Awaited<ReturnType<HostCodexConnection['acquireLease']>>
  private pendingLease?: ReturnType<HostCodexConnection['acquireLease']>
  private channel?: NativeCredentialChannel
  private removeTermination?: () => void
  private closing?: Promise<void>
  private stopping?: Promise<void>
  private stopped = false
  private materialReady = false
  private active = false
  private calls = 0
  private thread?: string
  private workspace?: string
  private readonly stop = new AbortController()
  private readonly lifetime: AbortSignal
  private readonly abort = (): void => {
    if (!this.stopped) void this.close().catch(() => undefined)
  }

  private constructor(private readonly input: Input) {
    this.lifetime = AbortSignal.any([
      this.stop.signal,
      input.signal,
      AbortSignal.timeout(Math.max(1, Date.parse(input.delivery.nativeExpiresAt) - Date.now()))
    ])
  }

  static async start(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    raw: Input
  ): Promise<NativeDiagnosticRuntime> {
    const input = {
      ...raw,
      config: nativeDiagnosticBootstrapConfigSchema.parse(raw.config),
      delivery: nativeDiagnosticKeyDeliverySchema.parse(raw.delivery)
    }
    if (
      input.signal.aborted ||
      (input.tool && input.tool.operationId !== input.config.operationId) ||
      input.delivery.state !== 'AVAILABLE' ||
      input.config.operationId !== input.delivery.operationId ||
      input.config.checkId !== input.delivery.checkId ||
      input.config.authenticatedKeyFingerprint !== input.delivery.fingerprint ||
      Date.parse(input.config.expiresAt) <= Date.now() ||
      Date.parse(input.config.issuedAt) > Date.now() + 5000 ||
      Date.parse(input.delivery.expiresAt) <= Date.now() ||
      Date.parse(input.delivery.nativeExpiresAt) - Date.now() > 300_000
    )
      throw unavailable()
    const runtime = new NativeDiagnosticRuntime(input)
    let stage = 'HELPER_VERIFY'
    try {
      runtime.current()
      const verified = {
        ...paths,
        helperPath: await verifyNativeCredentialHelper(paths.helperPath)
      }
      stage = 'PRIVATE_CONFIGURATION'
      const launch = await nativeDiagnosticLaunch(root, input.config, verified, inherited)
      runtime.workspace = launch.cwd
      runtime.current()
      stage = 'PRIVATE_CHANNEL'
      runtime.channel = await NativeCredentialChannel.createDiagnostic({
        diagnostic: input.config,
        authorityExpiresAt: input.delivery.nativeExpiresAt,
        signal: runtime.lifetime,
        requireCurrent: () => runtime.current(),
        onInvalidated: () => runtime.stopNative()
      })
      launch.env = { ...launch.env, ...runtime.channel.launchEnvironment() }
      stage = 'HELPER_PROBE'
      await new Promise<void>((done, fail) =>
        execFile(
          verified.nodeExecutable ?? process.execPath,
          [verified.helperPath, '--probe'],
          { env: launch.env, timeout: 3000, maxBuffer: 1024, windowsHide: true },
          (error, stdout, stderr) =>
            error || stdout !== 'READY\n' || stderr !== '' ? fail(unavailable()) : done()
        )
      )
      runtime.current()
      stage = 'NATIVE_CONNECTION'
      runtime.host = new HostCodexConnection(launch)
      runtime.pendingLease = runtime.host.acquireLease()
      runtime.lease = await runtime.pendingLease
      runtime.current()
      runtime.removeTermination = runtime.lease.client.onTransportTermination(runtime.abort)
      runtime.lifetime.addEventListener('abort', runtime.abort, { once: true })
      runtime.current()
      stage = 'THREAD_START'
      const dynamicTools = input.tool ? await input.tool.snapshot() : []
      runtime.current()
      const response = await runtime.lease.client.request<ThreadStartResponse>('thread/start', {
        model: input.config.route,
        modelProvider: input.config.providerId,
        allowProviderModelFallback: false,
        cwd: runtime.workspace,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        ephemeral: false,
        historyMode: 'paginated',
        environments: [],
        dynamicTools: [...dynamicTools],
        selectedCapabilityRoots: []
      } satisfies ThreadStartParams)
      runtime.thread = nativeId.parse(response.thread.id)
      runtime.current()
      runtime.channel.attachThread(runtime.thread)
      input.tool?.attachThread(runtime.thread)
      runtime.channel.assertDiagnosticReady(input.config, runtime.lifetime)
      return runtime
    } catch {
      console.warn(`[diagnostic-native] ${stage}_FAILED`)
      await runtime.close().catch(() => undefined)
      throw unavailable()
    }
  }

  get id(): string {
    if (!this.thread) throw unavailable()
    return this.thread
  }

  async consume(
    metadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): Promise<void> {
    this.current()
    if (
      !this.channel ||
      this.materialReady ||
      metadata.expiresAt !== this.input.delivery.nativeExpiresAt
    )
      throw unavailable()
    await this.channel.consumeDiagnostic(this.input.config, metadata, bytes, signal)
    this.current()
    this.materialReady = true
  }

  /** The caller reserves the original case before invoking this one-shot turn/start. */
  async turn(
    text: string,
    callbacks: NativeDiagnosticTurnCallbacks
  ): Promise<NativeDiagnosticTurnResult> {
    this.current()
    // A local input-limit rejection consumes no native request or call slot.
    if (!text.trim() || Buffer.byteLength(text, 'utf8') > nativeDiagnosticInputLimitBytes)
      throw new NativeDiagnosticInputLimitError()
    if (
      !this.lease ||
      !this.materialReady ||
      this.active ||
      (callbacks.onToolResult && !this.input.tool) ||
      this.calls + (callbacks.onToolResult ? 2 : 1) > this.input.config.maxCalls ||
      callbacks.signal.aborted
    )
      throw unavailable()
    this.active = true
    this.calls += callbacks.onToolResult ? 2 : 1
    const client = this.lease.client
    let known: string | undefined,
      terminal = false,
      textBytes = 0,
      deltas = 0
    const messages = new Map<string, { text: string; final: boolean }>()
    const captureText = (id: string, text: string, final: boolean): void => {
      const previous = messages.get(id)
      if (previous?.final) {
        if (!final || previous.text !== text) throw unavailable()
        return
      }
      const next = final ? text : (previous?.text ?? '') + text
      const size =
        textBytes -
        Buffer.byteLength(previous?.text ?? '', 'utf8') +
        Buffer.byteLength(next, 'utf8')
      if (size > 65_536 || (!previous && messages.size >= 256)) throw unavailable()
      textBytes = size
      messages.set(id, { text: next, final })
    }
    let resolve!: (value: NativeDiagnosticTurnResult) => void, reject!: (error: Error) => void
    const completed = new Promise<NativeDiagnosticTurnResult>((done, fail) => {
      resolve = done
      reject = fail
    })
    void completed.catch(() => undefined)
    let queue = Promise.resolve()
    const fail = (): void => {
      reject(unavailable())
      if (!this.stopped) void this.close().catch(() => undefined)
    }
    const abort = (): void => {
      if (!terminal) fail()
    }
    const observe = async (rawTurn: unknown, notified: boolean): Promise<void> => {
      const turn = turnSchema.parse(rawTurn)
      if (known && known !== turn.id) throw unavailable()
      if (!known) {
        this.current()
        known = turn.id
        if (callbacks.onToolResult) this.input.tool!.armTurn(known)
        await callbacks.onKnownTurn(this.id, known)
      }
      if (notified && turn.status !== 'inProgress')
        resolve({
          id: known,
          status: turn.status,
          text: [...messages.values()].map((message) => message.text).join(''),
          textDeltaCount: deltas
        })
    }
    const enqueue = (task: () => Promise<void>): void => {
      queue = queue.then(task).catch(fail)
    }
    const remove = client.onAnyNotification((method, params) => {
      if (
        !params ||
        typeof params !== 'object' ||
        !('threadId' in params) ||
        params.threadId !== this.id
      )
        return
      if (method === 'turn/started' || method === 'turn/completed') {
        const value = z.object({ turn: turnSchema }).safeParse(params)
        if (!value.success) return fail()
        if (method === 'turn/completed') {
          if (value.data.turn.status === 'inProgress' || terminal) return fail()
          terminal = true
          callbacks.onTerminal()
        }
        enqueue(() => observe(value.data.turn, method === 'turn/completed'))
      } else if (method === 'item/agentMessage/delta') {
        const value = z
          .object({ turnId: nativeId, itemId: nativeId, delta: z.string() })
          .safeParse(params)
        if (!value.success) return fail()
        enqueue(async () => {
          if (!known || value.data.turnId !== known) throw unavailable()
          captureText(value.data.itemId, value.data.delta, false)
          deltas++
        })
      } else if (
        method === 'item/completed' &&
        'item' in params &&
        params.item &&
        typeof params.item === 'object' &&
        'type' in params.item &&
        params.item.type === 'agentMessage'
      ) {
        const value = z
          .object({
            turnId: nativeId,
            item: z.object({ id: nativeId, text: z.string() })
          })
          .safeParse(params)
        if (!value.success) return fail()
        enqueue(async () => {
          if (!known || value.data.turnId !== known) throw unavailable()
          // Final items are authoritative even when the provider emits no text deltas.
          captureText(value.data.item.id, value.data.item.text, true)
        })
      }
    })
    const removeRequests = client.onRequest('item/tool/call', async (params) => {
      try {
        await queue
        this.current()
        if (
          terminal ||
          !known ||
          !this.input.tool ||
          !callbacks.onToolResult ||
          !params ||
          typeof params !== 'object'
        )
          throw unavailable()
        const call = params as DynamicToolCallParams
        if (call.threadId !== this.id || call.turnId !== known) throw unavailable()
        const result = await this.input.tool.handle(call, signal)
        await callbacks.onToolResult()
        this.current()
        if (signal.aborted || terminal) throw unavailable()
        return result
      } catch {
        fail()
        throw unavailable()
      }
    })
    const signal = AbortSignal.any([callbacks.signal, this.lifetime])
    signal.addEventListener('abort', abort, { once: true })
    try {
      if (signal.aborted) throw unavailable()
      this.current()
      const response = client
        .request<TurnStartResponse>('turn/start', {
          threadId: this.id,
          input: [{ type: 'text', text, text_elements: [] }],
          model: this.input.config.route,
          cwd: this.workspace,
          approvalPolicy: 'never',
          sandboxPolicy: { type: 'readOnly', networkAccess: false },
          environments: []
        } satisfies TurnStartParams)
        .then((value) => {
          enqueue(() => observe(value.turn, false))
        })
        .catch(fail)
      const result = await completed
      await response
      await queue
      this.current()
      return result
    } catch {
      await this.close().catch(() => undefined)
      throw unavailable()
    } finally {
      signal.removeEventListener('abort', abort)
      remove()
      removeRequests()
      this.active = false
    }
  }

  close(): Promise<void> {
    if (this.closing) return this.closing
    this.stopped = true
    this.stop.abort()
    this.lifetime.removeEventListener('abort', this.abort)
    this.removeTermination?.()
    this.removeTermination = undefined
    this.input.tool?.close()
    this.closing = this.channel ? this.channel.close() : this.stopNative()
    return this.closing
  }
  private stopNative(): Promise<void> {
    if (this.stopping) return this.stopping
    this.stopped = true
    this.stop.abort()
    this.removeTermination?.()
    this.removeTermination = undefined
    this.input.tool?.close()
    this.stopping = (async () => {
      const lease = this.lease ?? (await this.pendingLease?.catch(() => undefined))
      // The host waits for active leases before shutting down its physical transport.
      await lease?.release().catch(() => undefined)
      await this.host?.shutdown()
      this.lease = undefined
    })()
    return this.stopping
  }
  private current(): void {
    if (
      this.stopped ||
      this.lifetime.aborted ||
      Date.parse(this.input.delivery.nativeExpiresAt) <= Date.now()
    )
      throw unavailable()
    this.input.requireCurrent()
  }
}
