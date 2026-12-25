import { createCodexHistoryClient, type CodexHistoryClient } from '@daswork/codex-app-server-client'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import type { SkillsExtraRootsSetParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetParams'
import type { SkillsExtraRootsSetResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetResponse'
import type { ThreadReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadReadResponse'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { UserInput } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/UserInput'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises'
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
import type { CodexAppServerSupervisor } from '../codexRun/CodexAppServerSupervisor'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import { OwnedCodexAppServer } from '../codexRun/OwnedCodexAppServer'
import type { NativeRunConnection } from '../codexRun/NativeRunContext'
import { bindPageClient, type NativePluginConnection } from '../codexRun/NativePluginPolicy'
import { nativeTurnPositionSchema, type NativeTurnPosition } from './NativeTurnPosition'
import {
  NativeCredentialChannel,
  nativeCredentialShellEnvironmentPolicy,
  verifyNativeCredentialHelper
} from './NativeCredentialChannel'
import { NativeSessionCredential } from './NativeSessionCredential'
import {
  localNativeConnectionBootstrapSchema,
  localNativeThreadBootstrapSchema,
  type NativeSessionThreadBootstrapConfig,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import type { CredentialRecipient } from './TaskService'
import {
  MarketPermissionChanged,
  type MarketRuntime
} from '../pluginCenter/enterprise/MarketRuntimes'
import { bindWorkbenchStores, type WorkbenchCapabilities } from './WorkbenchCapabilities'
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
  /** Bound by the account owner journal and verified against the live native tail. */
  fork?: {
    threadId: string
    clientTaskId: string
    layoutTaskId: string
    layoutId: string
  }
  /** Last observed native turn, selected by Main from its original record. */
  previousTurn: NativeTurnPosition
}

/** Validate/copy all input before retiring any existing native process. No effects. */
export function nativeCreationResumeInput(input: NativeCreationResume): NativeCreationResume {
  const bootstrap = localNativeConnectionBootstrapSchema.parse(input.bootstrap)
  const layout = localNativeConnectionBootstrapSchema.parse(input.layout)
  const receipt = configuration(bootstrap),
    original = configuration(layout)
  const id = threadId.parse(input.nativeThreadId)
  const previousTurn = nativeTurnPositionSchema.parse(input.previousTurn)
  if (
    input.lifetime === 'ephemeral' ||
    bootstrap.intent.creationOperationId === layout.intent.creationOperationId ||
    (input.fork
      ? threadId.parse(input.fork.threadId) === id ||
        layout.intent.schemaVersion !== 3 ||
        bootstrap.intent.schemaVersion !== 3 ||
        input.fork.layoutId !== layout.intent.creationOperationId ||
        input.fork.layoutTaskId !== layout.intent.clientTaskId ||
        input.fork.clientTaskId !== bootstrap.intent.clientTaskId ||
        bootstrap.intent.clientTaskId === layout.intent.clientTaskId
      : bootstrap.intent.clientTaskId !== layout.intent.clientTaskId) ||
    ['enterpriseId', 'subjectId'].some(
      (key) =>
        bootstrap.intent[key as keyof typeof bootstrap.intent] !==
        layout.intent[key as keyof typeof layout.intent]
    ) ||
    ['serviceId', 'gatewayId', 'inferenceBaseUrl', 'providerId', 'wireApi'].some(
      (key) => receipt[key as keyof typeof receipt] !== original[key as keyof typeof original]
    ) ||
    previousTurn.nativeThreadId !== id ||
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
    previousTurn,
    requireCurrent: () => input.requireCurrent()
  }
}

export type NativeCreationPaths = {
  helperPath: string
  nodeExecutable?: string
  appServerSupervisor?: CodexAppServerSupervisor
  localInferenceCaPath?: string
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
// thread/start replaces the entire features table when overriding plugins.
const nativeFeatures = {
  goals: true,
  apps: true,
  multi_agent: true,
  multi_agent_v2: true,
  multi_agent_v2_dynamic_tools: true
} as const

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
    // The private Codex home has no Windows sandbox setup. Without an
    // implementation Codex resolves workspace-write to read-only on resume.
    if (process.platform === 'win32' && context.approvalSettings.sandbox === 'workspace-write')
      result.windows = { sandbox: 'unelevated' }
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
  const receipt = configuration(source)
  return nativeEnterpriseProviderConfig(receipt, receipt.schemaVersion === 3 ? undefined : paths)
}
type ProviderRoute = Pick<
  NativeThreadBootstrapConfig,
  'providerId' | 'inferenceBaseUrl' | 'wireApi'
>

/** Non-secret provider config for isolated session, task and diagnostic processes. */
export function nativeEnterpriseProviderConfig(
  receipt: ProviderRoute,
  paths?: NativeCreationPaths
): string {
  if (
    paths &&
    (!isAbsolute(paths.helperPath) || !isAbsolute(paths.nodeExecutable ?? process.execPath))
  )
    throw unavailable()
  return stringify({
    model: 'enterprise-unqualified',
    model_provider: receipt.providerId,
    ...(!paths ? { cli_auth_credentials_store: 'ephemeral', forced_login_method: 'api' } : {}),
    model_providers: {
      [receipt.providerId]: {
        name: 'DasWork Enterprise',
        base_url: receipt.inferenceBaseUrl,
        wire_api: receipt.wireApi,
        // This Codex setting selects its API-key slot for the configured enterprise URL.
        requires_openai_auth: !paths,
        supports_websockets: false,
        request_max_retries: 0,
        stream_max_retries: 0,
        ...(paths
          ? {
              auth: {
                command: paths.nodeExecutable ?? process.execPath,
                args: [paths.helperPath, '--get'],
                cwd: dirname(paths.helperPath),
                timeout_ms: 3000,
                refresh_interval_ms: 1000
              }
            }
          : {})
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
async function writePrivateConfig(path: string, content: string): Promise<void> {
  const output = await open(path, 'wx', 0o600)
  try {
    await output.writeFile(content)
    await output.sync()
  } finally {
    await output.close()
  }
}

/** Retain the original private layout and upgrade only an exact, previously shipped config. */
export async function nativeCreationLaunch(
  root: string,
  source: NativeConnectionSource,
  paths: NativeCreationPaths,
  inherited: NodeJS.ProcessEnv,
  create: boolean,
  onCreated?: (path: string) => void,
  activeAuth?: 'session' | 'task'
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
  const sessionConfig = nativeEnterpriseProviderConfig(receipt),
    helperConfig = nativeEnterpriseProviderConfig(receipt, paths),
    target = join(home, 'config.toml')
  if (create)
    await writePrivateConfig(
      target,
      activeAuth === 'session' ? sessionConfig : nativeCreationConfig(source, paths)
    )
  const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  let content: string
  try {
    const info = await file.stat()
    if (
      !info.isFile() ||
      ![Buffer.byteLength(sessionConfig), Buffer.byteLength(helperConfig)].includes(info.size) ||
      (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw unavailable()
    content = await file.readFile('utf8')
    if (content !== sessionConfig && content !== helperConfig) throw unavailable()
  } finally {
    await file.close()
  }
  if (activeAuth === 'task' && content !== helperConfig) throw unavailable()
  if (activeAuth === 'session' && content === helperConfig) {
    const staging = join(home, `.config-${randomUUID()}.toml`)
    try {
      await writePrivateConfig(staging, sessionConfig)
      await rename(staging, target)
    } finally {
      await rm(staging, { force: true })
    }
  }
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    ['PATH', 'TMPDIR', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'CODEX_APP_SERVER_BIN'].flatMap(
      (key) => (inherited[key] ? [[key, inherited[key]]] : [])
    )
  )
  // Only Main can select the development CA. Never inherit a global CA override or
  // apply it to metadata readers, a remote provider, or another local deployment.
  const caPath = paths.localInferenceCaPath
  if (
    activeAuth &&
    caPath &&
    isAbsolute(caPath) &&
    inherited.DASWORK_ENTERPRISE_INFERENCE_BASE_URL?.trim() === receipt.inferenceBaseUrl &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(receipt.inferenceBaseUrl).hostname)
  ) {
    const info = await lstat(caPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    if (info?.isFile()) env.CODEX_CA_CERTIFICATE = caPath
  }
  Object.assign(env, {
    HOME: profile,
    USERPROFILE: profile,
    CODEX_HOME: home,
    // Resolve through the same process PATH as other node-based MCP plugins.
    CODEX_MCP_NODE_PATH: 'node',
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
    // Stored helper configs still need Node for unauthenticated metadata initialization.
    ...(activeAuth !== 'session' && content === helperConfig ? { ELECTRON_RUN_AS_NODE: '1' } : {})
  })
  const launch = resolveCodexAppServerLaunchOptions({ env })
  // Keep existing creation files immutable; native launch overrides also apply on cold resume.
  launch.args.push(
    ...Object.entries(nativeFeatures).flatMap(([name, enabled]) => [
      '-c',
      `features.${name}=${enabled}`
    ]),
    '-c',
    'mcp_oauth_credentials_store="file"',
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
  private process?: OwnedCodexAppServer
  private removeProcessExit?: () => void
  private lease?: Awaited<ReturnType<HostCodexConnection['acquireLease']>>
  private pluginConnection?: NativePluginConnection
  private marketRuntime?: MarketRuntime
  private pendingLease?: Promise<Awaited<ReturnType<HostCodexConnection['acquireLease']>>>
  private channel?: NativeCredentialChannel
  private sessionCredential?: NativeSessionCredential
  private removeTermination?: () => void
  private nativeThreadId?: string
  private generation?: number
  private thread?: NativeRunConnection['thread']
  private settings?: Omit<NativeRunConnection['settings'], 'modelId'>
  private providerId?: string
  private workspace?: string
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
  async retireForResume(expected: string): Promise<void> {
    if (expected !== this.id) throw unavailable()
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
      const intent = input.bootstrap.intent
      let verified = paths
      if (intent.schemaVersion !== 3) {
        stage = 'HELPER_VERIFICATION'
        verified = { ...paths, helperPath: await verifyNativeCredentialHelper(paths.helperPath) }
        current()
      }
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
          : undefined,
        intent.schemaVersion === 3 ? 'session' : 'task'
      )
      current()
      creation.workspace = input.workbench?.cwd ?? launch.cwd
      creation.forkedFromId = resume?.fork?.threadId
      const policy = workbenchSettings(input.workbench)
      const runtimeWorkspaceRoots = input.workbench?.runtimeWorkspaceRoots ?? [creation.workspace!]
      const config = workbenchConfig(input.workbench) ?? (input.workbench?.plugins ? {} : undefined)
      if (input.workbench?.plugins && config) {
        const plugins = input.workbench.plugins
        let enabled = plugins.enabled
        try {
          await bindWorkbenchStores(launch.env!.CODEX_HOME!, plugins)
        } catch {
          // Storage failure must not remove native chat or host tools.
          enabled = false
          console.warn('[workbench-native] WORKBENCH_STORE_UNAVAILABLE')
        }
        config.plugins = plugins.settings
        if (plugins.hookState) config.hooks = { state: plugins.hookState }
        config.features = { ...nativeFeatures, plugins: enabled }
      }
      stage = 'CREDENTIAL_CHANNEL'
      const authority = {
        authorityExpiresAt: input.authorityExpiresAt,
        signal: input.signal,
        requireCurrent: current,
        onInvalidated: async () => {
          const connected = creation.host?.diagnostics()
          const logout =
            connected?.physicalConnectionActive && connected.generation === creation.generation
              ? creation.sessionCredential?.clearKey()
              : undefined
          await Promise.allSettled([logout, creation.interrupt?.()])
          await creation.stopNative()
        }
      }
      if (intent.schemaVersion === 3) {
        creation.sessionCredential = new NativeSessionCredential(intent, authority)
      } else {
        creation.channel = await NativeCredentialChannel.create({ ...authority, intent })
        launch.env = { ...launch.env, ...creation.channel.launchEnvironment() }
        stage = 'HELPER_PROBE'
        await probeHelper(verified, launch.env)
        current()
      }
      stage = 'NATIVE_CONNECTION'
      // The built-in CLI supports reconnecting to its own local listener. An
      // explicit executable override supplies a single stdio protocol connection.
      if (
        input.lifetime === 'persistent' &&
        intent.schemaVersion === 3 &&
        !launch.env?.CODEX_APP_SERVER_BIN
      ) {
        if (!paths.appServerSupervisor) throw unavailable()
        creation.process = new OwnedCodexAppServer(launch, paths.appServerSupervisor)
        creation.removeProcessExit = creation.process.onExit(() => {
          void creation.close().catch(() => undefined)
        })
      }
      creation.host = new HostCodexConnection(launch, creation.process?.connection)
      const lease = await creation.acquireLease()
      current()
      if (input.workbench?.skills) {
        stage = 'SKILL_ROOTS'
        const { extraRoots } = workbenchSkillsSchema.parse(input.workbench.skills)
        await lease.client.request<SkillsExtraRootsSetResponse>(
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
        ...(resume ? { previousTurn: resume.previousTurn } : {})
      }
      creation.settings = {
        cwd: creation.workspace!,
        runtimeWorkspaceRoots,
        approvalPolicy: policy.approvalPolicy,
        approvalsReviewer: policy.approvalsReviewer,
        sandboxPolicy: policy.sandboxPolicy
      }
      creation.marketRuntime = input.workbench?.plugins?.enterprise?.attach(
        () => creation.close(),
        'preparing'
      )
      creation.providerId = receipt.providerId
      return creation
    } catch (error) {
      // Bounded stage only: provider errors, credentials and private configuration stay out of logs.
      console.warn(`[workbench-native] ${stage}_FAILED`)
      await creation.close().catch(() => undefined)
      await creation.disposeEphemeral()
      if (error instanceof MarketPermissionChanged) throw error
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
  private forkedFromId?: string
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
  /** Only the original thread owner can receive out-of-turn MCP server requests. */
  pluginPage(expected: string): NativePluginConnection {
    if (expected !== this.id || !this.lease || !this.thread || !this.connectionIsCurrent())
      throw unavailable()
    this.input.requireCurrent()
    return (this.pluginConnection ??= bindPageClient(
      this.lease.client,
      expected,
      this.thread.params.config,
      {
        cwd: this.workspace,
        sources: this.input.workbench?.plugins?.sources,
        allowFileWrite:
          this.thread.params.sandbox === 'danger-full-access' ||
          this.thread.params.sandbox === 'workspace-write'
      }
    ))
  }
  /** Uses the original physical connection; ownership is checked by TaskService. */
  async withHistory<T>(
    expected: string,
    operation: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    if (expected !== this.id || !this.connectionIsCurrent()) throw unavailable()
    return operation(
      createCodexHistoryClient({
        clientInfo: createCodexClientInfo('daswork_workbench_history', 'DasWork Workbench History'),
        experimentalApi: true,
        acquireClient: () => {
          if (!this.connectionIsCurrent()) throw unavailable()
          return this.host!.acquireLease(expected)
        }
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
  async consumeSession(
    expected: string,
    session: PrivateSession,
    signal: AbortSignal
  ): Promise<void> {
    const client = this.lease?.client
    if (this.stopped || expected !== this.id || !this.sessionCredential || !client)
      throw unavailable()
    this.input.requireCurrent()
    await this.sessionCredential.install(session, signal, client)
  }
  /** Resource handoff only. All thread/turn control belongs to NativeCodexRunDriver. */
  connection(model: string): NativeRunConnection {
    const client = this.lease?.client
    if (!client || !this.thread || !this.settings || !this.providerId) throw unavailable()
    const generation = this.generation!
    const requireConnection = (): void => {
      if (!this.connectionIsCurrent() || generation !== this.generation) throw unavailable()
    }
    return {
      client,
      generation,
      marketRuntime: this.marketRuntime,
      thread: this.thread,
      recordMcpOrigin: async (thread, turn, item) => {
        requireConnection()
        await this.pluginPage(thread).recordOrigin(turn, item)
      },
      settings: { ...this.settings, modelId: model },
      boundary: {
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
          ...(this.forkedFromId ? { forkedFromId: this.forkedFromId } : {}),
          requireLocalEnvironment: true
        }
      },
      ...(this.process && {
        reconnect: async (id: string) => {
          if (!this.process?.alive || this.stopped || id !== this.id) throw unavailable()
          this.input.requireCurrent()
          const lease = await this.acquireLease(id)
          this.input.requireCurrent()
          if (!this.process.alive || this.stopped || this.generation === generation)
            throw unavailable()
          this.sessionCredential!.useConnection(lease.client)
          return this.connection(model)
        }
      }),
      requireConnection,
      bindThread: (id) => {
        requireConnection()
        this.nativeThreadId = threadId.parse(id)
        this.channel?.attachThread(this.nativeThreadId)
      },
      release: () => this.close()
    }
  }
  private connectionIsCurrent(): boolean {
    if (this.stopped || this.generation === undefined) return false
    const diagnostics = this.host?.diagnostics()
    return (
      diagnostics?.generation === this.generation &&
      (!this.process || diagnostics.physicalConnectionActive)
    )
  }

  private async acquireLease(
    id?: string
  ): Promise<Awaited<ReturnType<HostCodexConnection['acquireLease']>>> {
    const previous = this.lease
    const pending = this.host!.acquireLease(id)
    this.pendingLease = pending
    const lease = await pending
    if (this.stopped || (this.process && !this.process.alive)) throw unavailable()
    const diagnostics = this.host?.diagnostics()
    const generation = diagnostics?.generation
    if (
      generation === undefined ||
      !Number.isSafeInteger(generation) ||
      generation < 0 ||
      (this.process && !diagnostics?.physicalConnectionActive)
    )
      throw unavailable()
    this.lease = lease
    this.pluginConnection = undefined
    this.generation = generation
    this.removeTermination?.()
    if (!this.process) {
      this.removeTermination = lease.client.onTransportTermination(() => {
        void this.close().catch(() => undefined)
      })
    }
    await previous?.release()
    return lease
  }

  close(): Promise<void> {
    this.stopped = true
    return this.sessionCredential?.close() ?? this.channel?.close() ?? this.stopNative()
  }
  private stopNative(): Promise<void> {
    if (this.stopping) return this.stopping
    this.stopped = true
    this.removeTermination?.()
    this.removeTermination = undefined
    this.removeProcessExit?.()
    this.removeProcessExit = undefined
    this.stopping = (async () => {
      const pending = await this.pendingLease?.catch(() => undefined)
      await Promise.all(
        [...new Set([this.lease, pending])].map((lease) => lease?.release().catch(() => undefined))
      )
      try {
        await this.host?.shutdown().finally(() => this.process?.shutdown())
        this.marketRuntime?.closed()
      } catch (error) {
        this.marketRuntime?.closed(false)
        throw error
      }
      this.lease = undefined
    })()
    return this.stopping
  }
}
