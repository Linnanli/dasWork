import { createCodexHistoryClient, type CodexHistoryClient } from '@daswork/codex-app-server-client'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import type { SkillsExtraRootsSetParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetParams'
import type { SkillsExtraRootsSetResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetResponse'
import type { ThreadReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadReadResponse'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { UserInput } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/UserInput'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { stringify } from 'smol-toml'
import { z } from 'zod'
import type { PrivateSession } from '../auth/SessionStore'
import {
  resolveCodexAppServerLaunchOptions,
  type CodexAppServerLaunchOptions
} from '../codexAppServerLaunch'
import { createCodexClientInfo } from '../codexClientInfo'
import type { CodexRunDriverInput } from '../codexRun/CodexRunDriver'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import type { NativeRunConnection } from '../codexRun/NativeRunContext'
import { nativeClosedPositionSchema, type NativeClosedPosition } from './NativeActivityEvidence'
import {
  NativeCredentialChannel,
  nativeCredentialShellEnvironmentPolicy,
  verifyNativeCredentialHelper
} from './NativeCredentialChannel'
import {
  localNativeConnectionBootstrapSchema,
  localNativeThreadBootstrapSchema,
  type NativeSessionThreadBootstrapConfig,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import type { CredentialRecipient } from './TaskService'
import { bindWorkbenchPluginStore, type WorkbenchCapabilities } from './WorkbenchCapabilities'
import { workbenchSkillsSchema, type WorkbenchSkills } from './WorkbenchSkills'

export type NativeCreationSource = z.infer<typeof localNativeThreadBootstrapSchema>
export type NativeConnectionSource = z.infer<typeof localNativeConnectionBootstrapSchema>
export type NativeWorkbenchContext = {
  cwd: string
  runtimeWorkspaceRoots?: string[]
  developerInstructions?: string
  clientUserMessageId: string
  input?: UserInput[]
  skills?: WorkbenchSkills
  plugins?: WorkbenchCapabilities['plugins']
  goalContinuous?: boolean
  goalControl?: boolean
  onReady?(): Promise<void>
  onTurnStarted?(turnId: string): Promise<void>
} & Pick<
  CodexRunDriverInput,
  | 'approvalSettings'
  | 'collaborationMode'
  | 'dynamicTools'
  | 'threadConfig'
  | 'approvals'
  | 'onDynamicToolCall'
  | 'onAgentLifecycle'
  | 'onTurnActivity'
  | 'onTurnLifecycle'
  | 'onTurnDiffUpdated'
  | 'onThreadSettingsUpdated'
  | 'onThreadGoalUpdated'
>

export type NativeCreationStart = {
  bootstrap: NativeConnectionSource
  lifetime?: 'persistent' | 'ephemeral'
  authorityExpiresAt: string
  signal: AbortSignal
  requireCurrent(): void
  workbench?: NativeWorkbenchContext
}
export type NativeCreationResume = NativeCreationStart & {
  /** Original immutable directory/configuration source; never current authorization. */
  layout: NativeConnectionSource
  nativeThreadId: string
  /** Last accepted closure position, selected by Main from its original receipt. */
  closedPosition: NativeClosedPosition
}

/** Validate/copy all input before retiring any existing native process. No effects. */
export function nativeCreationResumeInput(input: NativeCreationResume): NativeCreationResume {
  const bootstrap = localNativeConnectionBootstrapSchema.parse(input.bootstrap)
  const layout = localNativeConnectionBootstrapSchema.parse(input.layout)
  const receipt = configuration(bootstrap),
    original = configuration(layout)
  const id = threadId.parse(input.nativeThreadId)
  const closedPosition = nativeClosedPositionSchema.parse(input.closedPosition)
  if (
    input.lifetime === 'ephemeral' ||
    bootstrap.intent.creationOperationId === layout.intent.creationOperationId ||
    ['clientTaskId', 'enterpriseId', 'subjectId'].some(
      (key) =>
        bootstrap.intent[key as keyof typeof bootstrap.intent] !==
        layout.intent[key as keyof typeof layout.intent]
    ) ||
    ['serviceId', 'gatewayId', 'inferenceBaseUrl', 'providerId', 'wireApi'].some(
      (key) => receipt[key as keyof typeof receipt] !== original[key as keyof typeof original]
    ) ||
    closedPosition.nativeThreadId !== id ||
    input.signal.aborted ||
    !Number.isFinite(Date.parse(input.authorityExpiresAt)) ||
    Date.parse(input.authorityExpiresAt) <= Date.now() ||
    Date.parse(receipt.expiresAt) <= Date.now() ||
    Date.parse(receipt.issuedAt) > Date.now() + 5000 ||
    Date.parse(receipt.expiresAt) > Date.parse(input.authorityExpiresAt) ||
    (receipt.schemaVersion === 3 &&
      Date.parse(receipt.sessionExpiresAt) !== Date.parse(input.authorityExpiresAt))
  )
    throw unavailable()
  input.requireCurrent()
  return {
    ...input,
    bootstrap,
    layout,
    nativeThreadId: id,
    closedPosition,
    requireCurrent: () => input.requireCurrent()
  }
}

export type NativeCreationPaths = {
  helperPath: string
  nodeExecutable?: string
}
const unavailable = (): Error => new Error('Enterprise native creation unavailable')
const threadId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
// Cold resume reloads native tool history and configuration before replying.
function configuration(
  source: NativeConnectionSource
): NativeThreadBootstrapConfig | NativeSessionThreadBootstrapConfig {
  const value = localNativeConnectionBootstrapSchema.parse(source)
  if (!value.receipt) throw unavailable()
  return value.receipt
}
function workbenchConfig(
  context: NativeWorkbenchContext | undefined
): NonNullable<ThreadStartParams['config']> | undefined {
  if (!context) return undefined
  const config = context.threadConfig ?? {}
  if (Object.keys(config).some((key) => key !== 'mcp_servers')) throw unavailable()
  const result = z.record(z.string(), z.json()).parse(structuredClone(config))
  if (context.skills) result.skills = workbenchSkillsSchema.parse(context.skills).settings
  if (context.approvalSettings) {
    // Native thread/start otherwise persists project trust into the private provider config.
    // Use the same native setting in memory, scoped to Main's resolved working directory.
    result.projects = { [context.cwd]: { trust_level: 'trusted' } }
  }
  return Object.keys(result).length ? result : undefined
}
function workbenchSettings(context: NativeWorkbenchContext | undefined): {
  approvalPolicy: 'never' | 'on-request'
  approvalsReviewer: 'user' | 'auto_review'
  sandbox: 'read-only' | 'workspace-write' | 'danger-full-access'
  sandboxPolicy: SandboxPolicy
} {
  if (!context?.approvalSettings)
    return {
      approvalPolicy: 'never',
      approvalsReviewer: 'user',
      sandbox: 'read-only',
      sandboxPolicy: { type: 'readOnly', networkAccess: false }
    }
  return {
    ...context.approvalSettings,
    sandboxPolicy: context.approvalSettings.sandboxPolicy as SandboxPolicy
  }
}
export function nativeCreationConfig(
  source: NativeConnectionSource,
  paths: NativeCreationPaths
): string {
  return nativeEnterpriseProviderConfig(configuration(source), paths)
}
/** Non-secret provider settings shared by ordinary tasks and the distinct diagnostic runtime. */
export function nativeEnterpriseProviderConfig(
  receipt: Pick<NativeThreadBootstrapConfig, 'providerId' | 'inferenceBaseUrl' | 'wireApi'>,
  paths: NativeCreationPaths
): string {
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
          refresh_interval_ms: 1000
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
  source: NativeConnectionSource,
  paths: NativeCreationPaths,
  inherited: NodeJS.ProcessEnv,
  create: boolean,
  onCreated?: (path: string) => void
): Promise<CodexAppServerLaunchOptions> {
  const receipt = configuration(source),
    userData = await realpath(root),
    parent = join(userData, 'enterprise'),
    creations = join(parent, 'native-creations'),
    owned = join(creations, receipt.creationOperationId)
  await directory(parent, create)
  await directory(creations, create)
  if (create) {
    await mkdir(owned, { mode: 0o700 }) // Never adopt another operation's directory.
    onCreated?.(owned)
  }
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
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
    // Cold metadata has no credential channel, but its configured helper must still run as Node.
    ELECTRON_RUN_AS_NODE: '1'
  })
  const launch = resolveCodexAppServerLaunchOptions({ env })
  // Keep existing creation files immutable; native launch overrides also apply on cold resume.
  launch.args.push(
    '-c',
    'features.goals=true',
    '-c',
    'features.apps=true',
    '-c',
    'features.multi_agent=true',
    '-c',
    'web_search="cached"'
  )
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
export class NativeCreation {
  private host?: HostCodexConnection
  private lease?: Awaited<ReturnType<HostCodexConnection['acquireLease']>>
  private pendingLease?: Promise<Awaited<ReturnType<HostCodexConnection['acquireLease']>>>
  private channel?: NativeCredentialChannel
  private removeTermination?: () => void
  private nativeThreadId?: string
  private generation?: number
  private thread?: NativeRunConnection['thread']
  private settings?: Omit<NativeRunConnection['settings'], 'modelId'>
  private providerId?: string
  private workspace?: string
  private terminalPosition?: NativeClosedPosition
  private stopped = false
  private interrupt?: () => Promise<void>
  setInterrupt(handler: () => Promise<void>): void {
    this.interrupt = handler
  }
  private stopping?: Promise<void>
  private temporaryDirectory?: string
  private readonly source: NativeConnectionSource
  private readonly layout: NativeConnectionSource
  private constructor(
    private readonly input: NativeCreationStart,
    layout: NativeConnectionSource = input.bootstrap
  ) {
    this.source = localNativeConnectionBootstrapSchema.parse(input.bootstrap)
    this.layout = localNativeConnectionBootstrapSchema.parse(layout)
  }
  matchesLayout(layout: NativeConnectionSource): boolean {
    return (
      JSON.stringify(this.layout) ===
      JSON.stringify(localNativeConnectionBootstrapSchema.parse(layout))
    )
  }
  async retireForResume(expected: string, position: NativeClosedPosition): Promise<void> {
    if (
      expected !== this.id ||
      !this.terminalPosition ||
      JSON.stringify(this.terminalPosition) !==
        JSON.stringify(nativeClosedPositionSchema.parse(position))
    ) {
      console.warn('[workbench-native] RETIRE_VALIDATION_FAILED')
      throw unavailable()
    }
    await this.close()
  }
  matches(source: NativeConnectionSource): boolean {
    return (
      JSON.stringify(this.source) ===
      JSON.stringify(localNativeConnectionBootstrapSchema.parse(source))
    )
  }
  static async start(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    input: NativeCreationStart
  ): Promise<NativeCreation> {
    return this.open(root, paths, inherited, {
      ...input,
      bootstrap: localNativeConnectionBootstrapSchema.parse(input.bootstrap),
      requireCurrent: () => input.requireCurrent()
    })
  }
  static async resume(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    raw: NativeCreationResume
  ): Promise<NativeCreation> {
    const input = nativeCreationResumeInput(raw)
    return this.open(root, paths, inherited, input, input)
  }
  private static async open(
    root: string,
    paths: NativeCreationPaths,
    inherited: NodeJS.ProcessEnv,
    input: NativeCreationStart,
    resume?: NativeCreationResume
  ): Promise<NativeCreation> {
    const creation = new NativeCreation(input, resume?.layout)
    let stage = 'SOURCE_VALIDATION'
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
      if (input.lifetime === 'ephemeral' && (resume || input.workbench)) throw unavailable()
      if (
        Date.parse(receipt.expiresAt) <= Date.now() ||
        Date.parse(receipt.issuedAt) > Date.now() + 5000 ||
        Date.parse(receipt.expiresAt) > Date.parse(input.authorityExpiresAt) ||
        (receipt.schemaVersion === 3 &&
          Date.parse(receipt.sessionExpiresAt) !== Date.parse(input.authorityExpiresAt))
      )
        throw unavailable()
      stage = 'HELPER_VERIFICATION'
      const helperPath = await verifyNativeCredentialHelper(paths.helperPath),
        verified = { ...paths, helperPath }
      current()
      if (
        resume &&
        nativeCreationConfig(input.bootstrap, verified) !==
          nativeCreationConfig(resume.layout, verified)
      )
        throw unavailable()
      stage = 'PRIVATE_LAYOUT'
      const launch = await nativeCreationLaunch(
        root,
        resume?.layout ?? input.bootstrap,
        verified,
        inherited,
        !resume,
        input.lifetime === 'ephemeral'
          ? (path) => {
              creation.temporaryDirectory = path
            }
          : undefined
      )
      current()
      creation.workspace = input.workbench?.cwd ?? launch.cwd
      const policy = workbenchSettings(input.workbench)
      const runtimeWorkspaceRoots = input.workbench?.runtimeWorkspaceRoots ?? [creation.workspace!]
      const config = workbenchConfig(input.workbench) ?? (input.workbench?.plugins ? {} : undefined)
      if (input.workbench?.plugins && config) {
        const plugins = input.workbench.plugins
        let enabled = plugins.enabled
        if (enabled) {
          try {
            await bindWorkbenchPluginStore(launch.env!.CODEX_HOME!, plugins.root)
          } catch {
            // Plugin storage failure must not remove native chat or host tools.
            enabled = false
            console.warn('[workbench-native] PLUGIN_STORE_UNAVAILABLE')
          }
        }
        config.plugins = plugins.settings
        config.features = { plugins: enabled }
      }
      stage = 'CREDENTIAL_CHANNEL'
      const authority = {
        authorityExpiresAt: input.authorityExpiresAt,
        signal: input.signal,
        requireCurrent: current,
        onInvalidated: async () => {
          // Withdraw credentials immediately, then interrupt this original session before releasing transport.
          await creation.interrupt?.().catch(() => undefined)
          await creation.stopNative()
        }
      }
      const intent = input.bootstrap.intent
      creation.channel =
        intent.schemaVersion === 3
          ? await NativeCredentialChannel.createSession({
              ...authority,
              session: {
                enterpriseId: intent.enterpriseId,
                subjectId: intent.subjectId,
                sessionRef: intent.sessionRef
              }
            })
          : await NativeCredentialChannel.create({ ...authority, intent })
      launch.env = { ...launch.env, ...creation.channel.launchEnvironment() }
      stage = 'HELPER_PROBE'
      await probeHelper(verified, launch.env)
      current()
      // A retained logical lease prevents idle restart. Unexpected transport loss closes this original cache, never reconnects it.
      stage = 'NATIVE_CONNECTION'
      creation.host = new HostCodexConnection(launch)
      creation.pendingLease = creation.host.acquireLease()
      creation.lease = await creation.pendingLease
      current()
      creation.removeTermination = creation.lease.client.onTransportTermination(() => {
        void creation.close().catch(() => undefined)
      })
      if (input.workbench?.skills) {
        stage = 'SKILL_ROOTS'
        const { extraRoots } = workbenchSkillsSchema.parse(input.workbench.skills)
        await creation.lease.client.request<SkillsExtraRootsSetResponse>(
          'skills/extraRoots/set',
          { extraRoots } satisfies SkillsExtraRootsSetParams,
          5_000
        )
        current()
      }
      creation.thread = {
        method: resume ? 'thread/resume' : 'thread/start',
        params: {
          ...(resume
            ? { threadId: resume.nativeThreadId, excludeTurns: true }
            : {
                allowProviderModelFallback: false,
                ephemeral: input.lifetime === 'ephemeral',
                ...(input.lifetime === 'ephemeral' ? {} : { historyMode: 'paginated' }),
                environments: [],
                dynamicTools: [...(input.workbench?.dynamicTools ?? [])],
                selectedCapabilityRoots: []
              }),
          model: 'enterprise-unqualified',
          modelProvider: receipt.providerId,
          cwd: creation.workspace!,
          runtimeWorkspaceRoots,
          approvalPolicy: policy.approvalPolicy,
          approvalsReviewer: policy.approvalsReviewer,
          sandbox: policy.sandbox,
          config,
          ...(input.workbench?.developerInstructions
            ? { developerInstructions: input.workbench.developerInstructions }
            : {})
        },
        ...(resume ? { closedPosition: resume.closedPosition } : {})
      }
      creation.settings = {
        cwd: creation.workspace!,
        runtimeWorkspaceRoots,
        approvalPolicy: policy.approvalPolicy,
        approvalsReviewer: policy.approvalsReviewer,
        sandboxPolicy: policy.sandboxPolicy
      }
      creation.providerId = receipt.providerId
      creation.generation = creation.host.diagnostics()?.generation
      if (!Number.isSafeInteger(creation.generation) || creation.generation! < 0)
        throw unavailable()
      return creation
    } catch {
      // Bounded stage only: provider errors, credentials and private configuration stay out of logs.
      console.warn(`[workbench-native] ${stage}_FAILED`)
      await creation.close().catch(() => undefined)
      await creation.disposeEphemeral()
      throw unavailable()
    }
  }
  /** Called after start settles and the isolated process has stopped. */
  async disposeEphemeral(): Promise<void> {
    await this.close()
    if (this.temporaryDirectory) {
      await rm(this.temporaryDirectory, { recursive: true, force: true })
      this.temporaryDirectory = undefined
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
  /** Uses the original physical connection; ownership is checked by TaskService. */
  async withHistory<T>(
    expected: string,
    operation: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    if (this.stopped || expected !== this.id || !this.host) throw unavailable()
    return operation(
      createCodexHistoryClient({
        clientInfo: createCodexClientInfo('daswork_workbench_history', 'DasWork Workbench History'),
        experimentalApi: true,
        acquireClient: () => this.host!.acquireLease(expected)
      })
    )
  }
  recipient(expected: string): CredentialRecipient {
    if (
      this.source.intent.schemaVersion === 3 ||
      this.stopped ||
      expected !== this.id ||
      !this.channel
    )
      throw unavailable()
    this.input.requireCurrent()
    return this.channel
  }
  /** Install only the private login delivery into this actual live thread; never a claim or renewal. */
  consumeSession(expected: string, session: PrivateSession, signal: AbortSignal): void {
    if (
      this.source.intent.schemaVersion !== 3 ||
      this.stopped ||
      expected !== this.id ||
      !this.channel
    )
      throw unavailable()
    this.input.requireCurrent()
    this.channel.consumeSession(session, signal)
  }
  /** Resource handoff only. All thread/turn control belongs to NativeCodexRunDriver. */
  connection(model: string): NativeRunConnection {
    const client = this.lease?.client
    if (!client || !this.thread || !this.settings || !this.providerId) throw unavailable()
    const requireConnection = (): void => {
      if (this.stopped || !this.host || this.host.diagnostics()?.generation !== this.generation)
        throw unavailable()
    }
    return {
      client,
      generation: this.generation!,
      thread: this.thread,
      settings: { ...this.settings, modelId: model },
      closure: {
        settings: {
          model,
          modelProvider: this.providerId,
          cwd: this.workspace!,
          approvalPolicy: this.settings.approvalPolicy!,
          sandboxPolicy: this.settings.sandboxPolicy as SandboxPolicy
        },
        scope: {
          cwd: this.workspace!,
          runtimeWorkspaceRoots: this.settings.runtimeWorkspaceRoots!,
          requireLocalEnvironment: true
        }
      },
      requireConnection,
      bindThread: (id) => {
        requireConnection()
        this.nativeThreadId = threadId.parse(id)
        this.channel!.attachThread(this.nativeThreadId)
      },
      rememberTerminal: (position) => {
        this.terminalPosition = nativeClosedPositionSchema.parse(position)
      },
      release: () => this.close()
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
