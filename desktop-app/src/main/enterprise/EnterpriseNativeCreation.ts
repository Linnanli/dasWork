import {
  EnterpriseNativeActivity,
  nativeTextActivitySnapshotSchema,
  verifyClosedNativeTextHistory,
  type NativeTextActivity,
  type NativeTextActivitySnapshot
} from './EnterpriseNativeActivity'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { stringify } from 'smol-toml'
import { z } from 'zod'
import { CodexRunEventNormalizer, type CodexRunEvent } from '@daswork/codex-app-server-client'
import type { ItemStartedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ItemStartedNotification'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { TurnStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartParams'
import type { TurnStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartResponse'
import type { TurnStartedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartedNotification'
import type { ThreadResumeParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeParams'
import type { ThreadResumeResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeResponse'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { ThreadStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartResponse'
import type { ThreadReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadReadResponse'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import {
  resolveCodexAppServerLaunchOptions,
  type CodexAppServerLaunchOptions
} from '../codexAppServerLaunch'
import {
  localNativeThreadBootstrapSchema,
  type NativeThreadBootstrapConfig
} from './EnterpriseNativeThreadBootstrap'
import {
  EnterpriseNativeCredentialChannel,
  nativeCredentialShellEnvironmentPolicy,
  verifyNativeCredentialHelper
} from './EnterpriseNativeCredentialChannel'
import type { EnterpriseCredentialRecipient } from './EnterpriseTaskService'

export type NativeCreationSource = z.infer<typeof localNativeThreadBootstrapSchema>
export type NativeCreationStart = {
  bootstrap: NativeCreationSource
  authorityExpiresAt: string
  signal: AbortSignal
  requireCurrent(): void
}
export type NativeCreationResume = NativeCreationStart & {
  /** Original immutable directory/configuration source; never current authorization. */
  layout: NativeCreationSource
  nativeThreadId: string
  /** Exact durable snapshots selected by Main from its accepted business closure chain. */
  prior: readonly NativeTextActivitySnapshot[]
}

/** Validate/copy all input before retiring any existing native process. No effects. */
export function nativeCreationResumeInput(input: NativeCreationResume): NativeCreationResume {
  const bootstrap = localNativeThreadBootstrapSchema.parse(input.bootstrap)
  const layout = localNativeThreadBootstrapSchema.parse(input.layout)
  const receipt = configuration(bootstrap),
    original = configuration(layout)
  const id = threadId.parse(input.nativeThreadId)
  const prior = z.array(nativeTextActivitySnapshotSchema).min(1).max(63).parse(input.prior)
  if (
    bootstrap.intent.creationOperationId === layout.intent.creationOperationId ||
    ['clientTaskId', 'enterpriseId', 'subjectId'].some(
      (key) =>
        bootstrap.intent[key as keyof typeof bootstrap.intent] !==
        layout.intent[key as keyof typeof layout.intent]
    ) ||
    ['serviceId', 'gatewayId', 'inferenceBaseUrl', 'providerId', 'wireApi'].some(
      (key) => receipt[key as keyof typeof receipt] !== original[key as keyof typeof original]
    ) ||
    prior.some((entry) => entry.activity.nativeThreadId !== id) ||
    new Set(prior.map((entry) => entry.activity.nativeTurnId)).size !== prior.length ||
    input.signal.aborted ||
    !Number.isFinite(Date.parse(input.authorityExpiresAt)) ||
    Date.parse(input.authorityExpiresAt) <= Date.now() ||
    Date.parse(receipt.expiresAt) <= Date.now() ||
    Date.parse(receipt.issuedAt) > Date.now() + 5000 ||
    Date.parse(receipt.expiresAt) > Date.parse(input.authorityExpiresAt)
  )
    throw unavailable()
  input.requireCurrent()
  return {
    ...input,
    bootstrap,
    layout,
    nativeThreadId: id,
    prior,
    requireCurrent: () => input.requireCurrent()
  }
}

export type NativeCreationTurn = {
  text: string
  model: string
  signal: AbortSignal
  requireCurrent(): void
  onKnownTurn(id: string): Promise<void>
  onTerminal(): void
  /** Main requests a bounded original-connection activity check before releasing this turn. */
  requireActivityCurrent?(): void
  /** Main-only neutral messages; never raw protocol or credential/configuration state. */
  onEvent?(event: CodexRunEvent): void
}
export type NativeCreationPaths = {
  helperPath: string
  nodeExecutable?: string
}
const unavailable = (): Error => new Error('Enterprise native creation unavailable')
const threadId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
function configuration(source: NativeCreationSource): NativeThreadBootstrapConfig {
  const value = localNativeThreadBootstrapSchema.parse(source)
  if (!value.receipt) throw unavailable()
  return value.receipt
}
export function nativeCreationConfig(
  source: NativeCreationSource,
  paths: NativeCreationPaths
): string {
  const receipt = configuration(source)
  if (!isAbsolute(paths.helperPath) || !isAbsolute(paths.nodeExecutable ?? process.execPath))
    throw unavailable()
  return stringify({
    model: 'enterprise-unqualified',
    model_provider: receipt.providerId,
    model_providers: {
      [receipt.providerId]: {
        name: 'DasWork Enterprise',
        base_url: receipt.inferenceBaseUrl,
        wire_api: receipt.wireApi,
        requires_openai_auth: false,
        supports_websockets: false,
        request_max_retries: 0,
        stream_max_retries: 0,
        auth: {
          command: paths.nodeExecutable ?? process.execPath,
          args: [paths.helperPath, '--get'],
          cwd: dirname(paths.helperPath),
          timeout_ms: 3000,
          refresh_interval_ms: 0
        }
      }
    },
    shell_environment_policy: nativeCredentialShellEnvironmentPolicy,
    features: {
      respect_system_proxy: false,
      apps: false,
      plugins: false,
      multi_agent: false,
      multi_agent_v2: false,
      realtime_conversation: false,
      remote_control: false,
      responses_websockets: false,
      responses_websockets_v2: false
    },
    web_search: 'disabled',
    analytics: { enabled: false },
    feedback: { enabled: false },
    mcp_servers: {}
  })
}
async function directory(path: string, create: boolean): Promise<void> {
  if (create)
    await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
  const info = await lstat(path)
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
  )
    throw unavailable()
}
/** Creation directories/config are private and immutable; metadata reads never create a missing creation. */
export async function nativeCreationLaunch(
  root: string,
  source: NativeCreationSource,
  paths: NativeCreationPaths,
  inherited: NodeJS.ProcessEnv,
  create: boolean
): Promise<CodexAppServerLaunchOptions> {
  const receipt = configuration(source),
    userData = await realpath(root),
    parent = join(userData, 'enterprise'),
    creations = join(parent, 'native-creations'),
    owned = join(creations, receipt.creationOperationId)
  await directory(parent, create)
  await directory(creations, create)
  if (create) await mkdir(owned, { mode: 0o700 }) // Existing effects are never retried/adopted by a new thread/start.
  await directory(owned, false)
  const home = join(owned, 'codex'),
    workspace = join(owned, 'workspace'),
    profile = join(owned, 'home')
  for (const path of [home, workspace, profile]) await directory(path, create)
  const content = nativeCreationConfig(source, paths),
    target = join(home, 'config.toml')
  if (create) {
    const output = await open(target, 'wx', 0o600)
    try {
      await output.writeFile(content)
      await output.sync()
    } finally {
      await output.close()
    }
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
  const launch = resolveCodexAppServerLaunchOptions({ env })
  launch.cwd = workspace
  return launch
}
function probeHelper(paths: NativeCreationPaths, env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((done, fail) =>
    execFile(
      paths.nodeExecutable ?? process.execPath,
      [paths.helperPath, '--probe'],
      { env, timeout: 3000, maxBuffer: 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error || stdout !== 'READY\n' || stderr !== '') fail(unavailable())
        else done()
      }
    )
  )
}
/** Owns one original native connection, private credential recipient and typed Main-only turn entry. */
export class EnterpriseNativeCreation {
  private host?: HostCodexConnection
  private lease?: Awaited<ReturnType<HostCodexConnection['acquireLease']>>
  private pendingLease?: Promise<Awaited<ReturnType<HostCodexConnection['acquireLease']>>>
  private channel?: EnterpriseNativeCredentialChannel
  private removeTermination?: () => void
  private nativeThreadId?: string
  private workspace?: string
  private turning = false
  private turnAttempted = false
  private terminalSnapshot?: NativeTextActivitySnapshot
  private stopped = false
  private stopping?: Promise<void>
  private readonly source: NativeCreationSource
  private readonly layout: NativeCreationSource
  private constructor(
    private readonly input: NativeCreationStart,
    private readonly prior: readonly NativeTextActivitySnapshot[] = [],
    layout: NativeCreationSource = input.bootstrap
  ) {
    this.source = localNativeThreadBootstrapSchema.parse(input.bootstrap)
    this.layout = localNativeThreadBootstrapSchema.parse(layout)
  }
  matchesLayout(layout: NativeCreationSource): boolean {
    return (
      JSON.stringify(this.layout) === JSON.stringify(localNativeThreadBootstrapSchema.parse(layout))
    )
  }
  async retireForResume(
    expected: string,
    prior: readonly NativeTextActivitySnapshot[]
  ): Promise<void> {
    if (
      this.turning ||
      expected !== this.id ||
      !this.terminalSnapshot ||
      JSON.stringify([...this.prior, this.terminalSnapshot]) !== JSON.stringify(prior)
    )
      throw unavailable()
    await this.close()
  }
  matches(source: NativeCreationSource): boolean {
    return (
      JSON.stringify(this.source) === JSON.stringify(localNativeThreadBootstrapSchema.parse(source))
    )
  }
  static async start(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    input: NativeCreationStart
  ): Promise<EnterpriseNativeCreation> {
    return this.open(root, paths, inherited, {
      ...input,
      bootstrap: localNativeThreadBootstrapSchema.parse(input.bootstrap),
      requireCurrent: () => input.requireCurrent()
    })
  }
  static async resume(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    raw: NativeCreationResume
  ): Promise<EnterpriseNativeCreation> {
    const input = nativeCreationResumeInput(raw)
    return this.open(root, paths, inherited, input, input)
  }
  private static async open(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    input: NativeCreationStart,
    resume?: NativeCreationResume
  ): Promise<EnterpriseNativeCreation> {
    const creation = new EnterpriseNativeCreation(input, resume?.prior, resume?.layout)
    const receipt = configuration(input.bootstrap),
      current = (): void => {
        if (
          creation.stopped ||
          input.signal.aborted ||
          !Number.isFinite(Date.parse(input.authorityExpiresAt)) ||
          Date.parse(input.authorityExpiresAt) <= Date.now()
        )
          throw unavailable()
        input.requireCurrent()
      }
    try {
      current()
      if (
        Date.parse(receipt.expiresAt) <= Date.now() ||
        Date.parse(receipt.issuedAt) > Date.now() + 5000 ||
        Date.parse(receipt.expiresAt) > Date.parse(input.authorityExpiresAt)
      )
        throw unavailable()
      const helperPath = await verifyNativeCredentialHelper(paths.helperPath),
        verified = { ...paths, helperPath }
      current()
      if (
        resume &&
        nativeCreationConfig(input.bootstrap, verified) !==
          nativeCreationConfig(resume.layout, verified)
      )
        throw unavailable()
      const launch = await nativeCreationLaunch(
        root,
        resume?.layout ?? input.bootstrap,
        verified,
        inherited,
        !resume
      )
      current()
      creation.workspace = launch.cwd
      creation.channel = await EnterpriseNativeCredentialChannel.create({
        intent: input.bootstrap.intent,
        authorityExpiresAt: input.authorityExpiresAt,
        signal: input.signal,
        requireCurrent: current,
        onInvalidated: () => creation.stopNative()
      })
      launch.env = { ...launch.env, ...creation.channel.launchEnvironment() }
      await probeHelper(verified, launch.env)
      current()
      // A retained logical lease prevents idle restart. Unexpected transport loss closes this original cache, never reconnects it.
      creation.host = new HostCodexConnection(launch)
      creation.pendingLease = creation.host.acquireLease()
      creation.lease = await creation.pendingLease
      current()
      creation.removeTermination = creation.lease.client.onTransportTermination(() => {
        void creation.close().catch(() => undefined)
      })
      if (resume) {
        const settings = {
          model: 'enterprise-unqualified',
          modelProvider: receipt.providerId,
          cwd: launch.cwd!
        }
        const fence = new EnterpriseNativeActivity(resume.nativeThreadId, settings)
        const remove = creation.lease.client.onAnyNotification((method, params) =>
          fence.observe(method, params)
        )
        const requireIdle = (): void => {
          current()
          fence.requireQuiescent()
        }
        try {
          requireIdle()
          const params = {
            threadId: resume.nativeThreadId,
            ...settings,
            approvalPolicy: 'never',
            sandbox: 'read-only',
            excludeTurns: true
          } satisfies ThreadResumeParams
          const response = await creation.lease.client.request<ThreadResumeResponse>(
            'thread/resume',
            params,
            5_000
          )
          requireIdle()
          z.object({
            thread: z.object({ id: z.literal(resume.nativeThreadId) }),
            model: z.literal(settings.model),
            modelProvider: z.literal(settings.modelProvider),
            cwd: z.literal(settings.cwd),
            approvalPolicy: z.literal('never'),
            sandbox: z
              .object({ type: z.literal('readOnly'), networkAccess: z.literal(false) })
              .strict()
          }).parse(response)
          await verifyClosedNativeTextHistory(
            (method, parameters) => creation.lease!.client.request(method, parameters, 5_000),
            resume.nativeThreadId,
            resume.prior,
            requireIdle,
            launch.cwd!
          )
          requireIdle()
          creation.nativeThreadId = resume.nativeThreadId
        } finally {
          remove()
        }
      } else {
        const params = {
          cwd: launch.cwd!,
          model: 'enterprise-unqualified',
          modelProvider: receipt.providerId,
          allowProviderModelFallback: false,
          approvalPolicy: 'never',
          sandbox: 'read-only',
          ephemeral: false,
          historyMode: 'paginated',
          environments: [],
          dynamicTools: [],
          selectedCapabilityRoots: []
        } satisfies ThreadStartParams
        const response = await creation.lease.client.request<ThreadStartResponse>(
          'thread/start',
          params
        )
        creation.nativeThreadId = threadId.parse(response.thread.id)
      }
      // Preserve a known actual response even if logout raced it; TaskService journals it before rechecking authority.
      try {
        current()
        creation.channel.attachThread(creation.nativeThreadId)
      } catch {
        await creation.close().catch(() => undefined)
        if (resume) throw unavailable()
      }
      return creation
    } catch {
      await creation.close().catch(() => undefined)
      throw unavailable()
    }
  }
  get id(): string {
    if (!this.nativeThreadId) throw unavailable()
    return this.nativeThreadId
  }
  get closed(): boolean {
    return this.stopped
  }
  async read(expected: string): Promise<void> {
    if (this.stopped || expected !== this.id || !this.lease) throw unavailable()
    const response = await this.lease.client.request<ThreadReadResponse>('thread/read', {
      threadId: expected,
      includeTurns: false
    })
    if (this.stopped || response.thread.id !== expected) throw unavailable()
  }
  recipient(expected: string): EnterpriseCredentialRecipient {
    if (this.stopped || expected !== this.id || !this.channel) throw unavailable()
    this.input.requireCurrent()
    return this.channel
  }
  async turn(
    expected: string,
    input: NativeCreationTurn
  ): Promise<
    Pick<Turn, 'id' | 'status'> & {
      activityEvidence?: NativeTextActivity
      activitySnapshot?: NativeTextActivitySnapshot
    }
  > {
    if (this.turnAttempted || this.turning || this.stopped || expected !== this.id || !this.lease)
      throw unavailable()
    const text = z.string().min(1).max(256_000).parse(input.text)
    const model = z
      .string()
      .regex(/^dw-model-[1-9][0-9]*-r[1-9][0-9]*-p[1-9][0-9]*$/)
      .parse(input.model)
    const current = (): void => {
      if (this.stopped || input.signal.aborted) throw unavailable()
      this.input.requireCurrent()
      input.requireCurrent()
    }
    current()
    this.turning = true
    this.turnAttempted = true
    let known: string | undefined
    const activity = input.requireActivityCurrent
      ? new EnterpriseNativeActivity(
          expected,
          {
            model,
            modelProvider: configuration(this.source).providerId,
            cwd: this.workspace!
          },
          this.prior
        )
      : undefined
    const normalizer = input.onEvent ? new CodexRunEventNormalizer() : undefined
    normalizer?.setThreadId(expected)
    let streamCompleted = false,
      pendingEvents = 0,
      pendingBytes = 0
    const emit = (method: string, params: unknown): void => {
      if (!normalizer || streamCompleted) return
      if (this.stopped || input.signal.aborted) throw unavailable()
      this.input.requireCurrent()
      for (const event of normalizer.map({ method, params })) input.onEvent!(event)
      if (method === 'turn/completed') streamCompleted = true
    }
    let complete!: (turn: Pick<Turn, 'id' | 'status'>) => void
    let failed!: (error: Error) => void
    const completion = new Promise<Pick<Turn, 'id' | 'status'>>((resolve, reject) => {
      complete = resolve
      failed = reject
    })
    void completion.catch(() => undefined)
    // A response and its earlier wire notification can race; serialize their durable identity publication.
    let observations = Promise.resolve()
    const fail = (): void => {
      failed(unavailable())
      void this.close().catch(() => undefined)
    }
    const observe = (turn: Turn): Promise<void> => {
      observations = observations.then(async () => {
        const id = threadId.parse(turn.id)
        if (known && known !== id) throw unavailable()
        if (!known) {
          known = id
          // Known actual IDs remain durable even when a concurrent logout has already withdrawn authority.
          await input.onKnownTurn(id)
          normalizer?.setTurnId(id)
        }
        if (!['inProgress', 'completed', 'failed', 'interrupted'].includes(turn.status))
          throw unavailable()
        if (!this.stopped && !input.signal.aborted) {
          emit('turn/started', { threadId: expected, turn })
          if (turn.status !== 'inProgress') emit('turn/completed', { threadId: expected, turn })
        }
        if (turn.status !== 'inProgress') {
          input.onTerminal()
          complete({ id, status: turn.status })
        }
      })
      void observations.catch(fail)
      return observations
    }
    const remove = this.lease.client.onAnyNotification(async (method, raw) => {
      activity?.observe(method, raw)
      const params = raw as TurnStartedNotification
      if (params?.threadId !== expected || this.stopped) return
      if (
        method === 'modelProvider/authRecoveryStarted' ||
        method === 'modelProvider/authRecoveryCompleted'
      ) {
        fail()
        return
      }
      if (method !== 'turn/started' && method !== 'turn/completed') {
        if (!normalizer) return
        const scope = raw as Partial<Pick<ItemStartedNotification, 'threadId' | 'turnId'>>
        if (!scope.turnId) return
        try {
          const bytes = Buffer.byteLength(JSON.stringify(raw), 'utf8')
          // Bound notifications waiting behind the durable identity write, rather than dropping messages.
          if (++pendingEvents > 512 || (pendingBytes += bytes) > 4 * 1024 * 1024)
            throw unavailable()
          observations = observations.then(() => {
            try {
              if (!known) throw unavailable()
              if (scope.turnId === known) emit(method, raw)
            } finally {
              pendingEvents--
              pendingBytes -= bytes
            }
          })
          void observations.catch(fail)
          await observations
        } catch {
          fail()
        }
        return
      }
      try {
        if (method === 'turn/completed') input.onTerminal()
        await observe(params.turn)
      } catch {
        fail()
      }
    })
    const removeTermination = this.lease.client.onTransportTermination(fail)
    input.signal.addEventListener('abort', fail, { once: true })
    // The RPC starts once. No resume, steer, replacement connection or retry after an ambiguous response.
    const params = {
      threadId: expected,
      input: [{ type: 'text', text, text_elements: [] }],
      model,
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'readOnly', networkAccess: false },
      environments: []
    } satisfies TurnStartParams
    let request: Promise<void> | undefined
    try {
      current()
      request = this.lease.client
        .request<TurnStartResponse>('turn/start', params)
        .then(async (response) => {
          await observe(response.turn)
        })
        .catch(() => {
          fail()
        })
      const result = await completion
      await request
      await observations
      const activitySnapshot = await activity?.collectSnapshot(
        (method, parameters) => this.lease!.client.request(method, parameters, 5_000),
        result,
        () => {
          if (this.stopped || input.signal.aborted) throw unavailable()
          this.input.requireCurrent()
          input.requireActivityCurrent!()
        }
      )
      if (activitySnapshot)
        this.terminalSnapshot = nativeTextActivitySnapshotSchema.parse(activitySnapshot)
      return activitySnapshot
        ? {
            ...result,
            activityEvidence: activitySnapshot.activity,
            activitySnapshot
          }
        : result
    } catch {
      await this.close().catch(() => undefined)
      await request
      throw unavailable()
    } finally {
      remove()
      removeTermination()
      input.signal.removeEventListener('abort', fail)
      this.turning = false
    }
  }
  close(): Promise<void> {
    this.stopped = true
    return this.channel ? this.channel.close() : this.stopNative()
  }
  private stopNative(): Promise<void> {
    if (this.stopping) return this.stopping
    this.stopped = true
    this.removeTermination?.()
    this.removeTermination = undefined
    this.stopping = (async () => {
      const lease = await this.pendingLease?.catch(() => undefined)
      await lease?.release().catch(() => undefined)
      await this.host?.shutdown()
      this.lease = undefined
    })()
    return this.stopping
  }
}
