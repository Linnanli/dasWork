import type { ThreadSettingsUpdateParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettingsUpdateParams'
import type { ThreadSettingsUpdateResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettingsUpdateResponse'
import {
  nativeClosedPositionSchema,
  type NativeClosedPosition,
  type NativeActivityEvidence,
  type NativeActivitySnapshot
} from './NativeActivityEvidence'
import {
  WorkbenchActivity,
  verifyClosedWorkbenchPosition,
  matchesWorkbenchSandboxPolicy
} from './WorkbenchActivity'
import type { CodexRunDriverInput } from '../codexRun/CodexRunDriver'
import type { UserInput } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/UserInput'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import {
  registerNativeServerRequestHandlers,
  routeNativeServerRequest
} from '../codexRun/NativeServerRequestRouter'
import { codexTurnActivityFromNotification } from '../codexRun/CodexTurnActivity'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { stringify } from 'smol-toml'
import { z } from 'zod'
import { enterpriseNativeModelRouteSchema } from '../models/ModelCatalogContracts'
import {
  createCodexHistoryClient,
  CodexRunEventNormalizer,
  TurnLifecycleNormalizer,
  type CodexRunEvent,
  type CodexHistoryClient,
  agentLifecycleEvents
} from '@daswork/codex-app-server-client'
import { createCodexClientInfo } from '../codexClientInfo'
import type { ItemStartedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ItemStartedNotification'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { TurnStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartParams'
import type { TurnStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartResponse'
import type { TurnSteerParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnSteerParams'
import type { TurnSteerResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnSteerResponse'
import { JsonRpcError } from '@daswork/codex-app-server-client'
import { CodexSteerError } from '../codexRun/CodexSteerError'
import type { TurnStartedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartedNotification'
import type { ThreadResumeParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeParams'
import type { ThreadResumeResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeResponse'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { ThreadStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartResponse'
import type { ThreadReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadReadResponse'
import type { ThreadSettingsUpdatedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettingsUpdatedNotification'
import type { ThreadGoalUpdatedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadGoalUpdatedNotification'
import type { ThreadGoalSetParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadGoalSetParams'
import type { ThreadGoalSetResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadGoalSetResponse'
import type { ThreadGoalClearResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadGoalClearResponse'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import {
  resolveCodexAppServerLaunchOptions,
  type CodexAppServerLaunchOptions
} from '../codexAppServerLaunch'
import {
  localNativeThreadBootstrapSchema,
  localNativeConnectionBootstrapSchema,
  type NativeSessionThreadBootstrapConfig,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import {
  NativeCredentialChannel,
  nativeCredentialShellEnvironmentPolicy,
  verifyNativeCredentialHelper
} from './NativeCredentialChannel'
import type { CredentialRecipient } from './TaskService'
import type { PrivateSession } from '../auth/SessionStore'
import { workbenchSkillsSchema, type WorkbenchSkills } from './WorkbenchSkills'
import { bindWorkbenchPluginStore, type WorkbenchCapabilities } from './WorkbenchCapabilities'
import type { SkillsExtraRootsSetParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetParams'
import type { SkillsExtraRootsSetResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetResponse'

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
export type NativeWorkbenchSteer = Pick<TurnSteerParams, 'input' | 'expectedTurnId'> & {
  clientUserMessageId: string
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

export type NativeCreationTurn = {
  text: string
  model: string
  signal: AbortSignal
  requireCurrent(): void
  onKnownTurn(id: string): Promise<void>
  onTurnTerminal?(turn: Pick<Turn, 'id' | 'status'>): Promise<void>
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
// Cold resume reloads native tool history and configuration before replying.
const nativeThreadResumeTimeoutMs = 30_000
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
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1'
  })
  const launch = resolveCodexAppServerLaunchOptions({ env })
  launch.args.push('-c', 'features.goals=true')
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
  private sessionCredentialInstalled = false
  private removeTermination?: () => void
  private nativeThreadId?: string
  private workspace?: string
  private turning = false
  private turnAttempted = false
  private terminalPosition?: NativeClosedPosition
  private resumeGuard?: () => void
  private removeResumeGuard?: () => void
  private goalReady = false
  private activeTurnControl?: { id: string; requireCurrent(): void; attempts: Set<string> }
  private stopped = false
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
      this.turning ||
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
        onInvalidated: () => creation.stopNative()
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
      if (resume) {
        const settings = {
          model: 'enterprise-unqualified',
          modelProvider: receipt.providerId,
          cwd: creation.workspace!
        }
        const fence = new WorkbenchActivity(
          resume.nativeThreadId,
          {
            ...settings,
            approvalPolicy: policy.approvalPolicy,
            sandboxPolicy: policy.sandboxPolicy
          },
          { cwd: creation.workspace!, runtimeWorkspaceRoots, requireLocalEnvironment: true }
        )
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
            approvalPolicy: policy.approvalPolicy,
            ...(input.workbench ? { approvalsReviewer: policy.approvalsReviewer } : {}),
            sandbox: policy.sandbox,
            ...(input.workbench ? { runtimeWorkspaceRoots, config } : {}),
            excludeTurns: true,
            ...(input.workbench?.developerInstructions
              ? { developerInstructions: input.workbench.developerInstructions }
              : {})
          } satisfies ThreadResumeParams
          stage = 'THREAD_RESUME'
          const response = await creation.lease.client.request<ThreadResumeResponse>(
            'thread/resume',
            params,
            nativeThreadResumeTimeoutMs
          )
          requireIdle()
          stage = 'RESUME_SETTINGS'
          z.object({
            thread: z.object({ id: z.literal(resume.nativeThreadId) }),
            model: z.literal(settings.model),
            modelProvider: z.literal(settings.modelProvider),
            cwd: z.literal(settings.cwd),
            approvalPolicy: z.literal(policy.approvalPolicy),
            sandbox: z
              .unknown()
              .refine((sandbox) =>
                matchesWorkbenchSandboxPolicy(sandbox, policy.sandboxPolicy, creation.workspace!)
              )
          }).parse(response)
          const read = (method: string, parameters: Record<string, unknown>): Promise<unknown> =>
            creation.lease!.client.request(method, parameters, 5_000)
          stage = 'CLOSED_POSITION'
          await verifyClosedWorkbenchPosition(
            read,
            resume.nativeThreadId,
            resume.closedPosition,
            requireIdle,
            { cwd: creation.workspace!, runtimeWorkspaceRoots, requireLocalEnvironment: true }
          )
          requireIdle()
          creation.nativeThreadId = resume.nativeThreadId
          // Keep the original observation fence through the handoff to the next execution.
          creation.resumeGuard = requireIdle
          creation.removeResumeGuard = remove
        } catch (error) {
          remove()
          throw error
        }
      } else {
        const params = {
          cwd: creation.workspace!,
          ...(input.workbench?.developerInstructions
            ? { developerInstructions: input.workbench.developerInstructions }
            : {}),
          model: 'enterprise-unqualified',
          modelProvider: receipt.providerId,
          allowProviderModelFallback: false,
          approvalPolicy: policy.approvalPolicy,
          ...(input.workbench ? { approvalsReviewer: policy.approvalsReviewer } : {}),
          sandbox: policy.sandbox,
          ...(input.workbench ? { runtimeWorkspaceRoots, config } : {}),
          ephemeral: input.lifetime === 'ephemeral',
          ...(input.lifetime === 'ephemeral' ? {} : { historyMode: 'paginated' as const }),
          environments: [],
          dynamicTools: input.workbench?.dynamicTools ? [...input.workbench.dynamicTools] : [],
          selectedCapabilityRoots: []
        } satisfies ThreadStartParams
        stage = 'THREAD_START'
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
    this.sessionCredentialInstalled = true
  }
  /** Adds input only to this original active turn; an uncertain request is never retried. */
  async steer(expected: string, raw: NativeWorkbenchSteer): Promise<TurnSteerResponse> {
    const control = this.activeTurnControl
    const requireActive = (): void => {
      if (
        !this.input.workbench ||
        this.stopped ||
        !this.lease ||
        expected !== this.id ||
        !control ||
        this.activeTurnControl !== control
      )
        throw new CodexSteerError('session_inactive', '当前调用已结束。')
      this.input.requireCurrent()
      control.requireCurrent()
    }
    requireActive()
    const input = structuredClone({
      input: raw.input,
      expectedTurnId: raw.expectedTurnId,
      clientUserMessageId: raw.clientUserMessageId
    })
    threadId.parse(input.expectedTurnId)
    z.string().min(1).max(128).parse(input.clientUserMessageId)
    if (input.expectedTurnId !== control!.id)
      throw new CodexSteerError('expected_turn_mismatch', '当前调用已变化。')
    if (control!.attempts.has(input.clientUserMessageId))
      throw new CodexSteerError('steer_result_unknown', '该输入已提交过，请先核对原结果。')
    if (control!.attempts.size >= 1024)
      throw new CodexSteerError('app_server_rejected', '当前调用的追加输入已达到上限。')
    control!.attempts.add(input.clientUserMessageId)
    try {
      const response = await this.lease!.client.request<TurnSteerResponse>('turn/steer', {
        threadId: expected,
        input: input.input,
        expectedTurnId: input.expectedTurnId,
        clientUserMessageId: input.clientUserMessageId
      } satisfies TurnSteerParams)
      requireActive()
      if (response.turnId !== control!.id) throw unavailable()
      return { turnId: response.turnId }
    } catch (error) {
      if (error instanceof JsonRpcError)
        throw new CodexSteerError('app_server_rejected', '原生运行时拒绝了本次追加输入。')
      throw new CodexSteerError('steer_result_unknown', '追加输入的结果尚未确认，请先核对原结果。')
    }
  }
  async turn(
    expected: string,
    input: NativeCreationTurn
  ): Promise<
    Pick<Turn, 'id' | 'status'> & {
      activityEvidence?: NativeActivityEvidence
      activitySnapshot?: NativeActivitySnapshot
      goalSnapshots?: NativeActivitySnapshot[]
    }
  > {
    if (
      this.turnAttempted ||
      this.turning ||
      this.stopped ||
      expected !== this.id ||
      !this.lease ||
      (this.source.intent.schemaVersion === 3 && !this.sessionCredentialInstalled)
    )
      throw unavailable()
    const text = z.string().min(1).max(256_000).parse(input.text)
    const model = enterpriseNativeModelRouteSchema.parse(input.model)
    const current = (): void => {
      if (this.stopped || input.signal.aborted) throw unavailable()
      this.input.requireCurrent()
      input.requireCurrent()
    }
    current()
    this.resumeGuard?.()
    this.turning = true
    this.turnAttempted = true
    let known: string | undefined
    const workbench = this.input.workbench
    const policy = workbenchSettings(workbench)
    const runtimeWorkspaceRoots = workbench?.runtimeWorkspaceRoots ?? [this.workspace!]
    const activity = input.requireActivityCurrent
      ? new WorkbenchActivity(
          expected,
          {
            model,
            modelProvider: configuration(this.source).providerId,
            cwd: this.workspace!,
            approvalPolicy: policy.approvalPolicy,
            sandboxPolicy: policy.sandboxPolicy
          },
          { cwd: this.workspace!, runtimeWorkspaceRoots },
          Boolean(workbench?.goalContinuous)
        )
      : undefined
    const normalizer = input.onEvent ? new CodexRunEventNormalizer() : undefined
    const lifecycleNormalizer = new TurnLifecycleNormalizer()
    normalizer?.setThreadId(expected)
    normalizer?.setThreadCwd(this.workspace)
    let streamCompleted = false,
      pendingEvents = 0,
      pendingBytes = 0
    const emit = (method: string, params: unknown): void => {
      if (!normalizer || streamCompleted) return
      if (this.stopped || input.signal.aborted) throw unavailable()
      this.input.requireCurrent()
      for (const event of normalizer.map({ method, params })) {
        if (workbench?.goalContinuous && event.type === 'finish') finalEvent = event
        else input.onEvent!(event)
      }
      if (method === 'turn/completed' && !workbench?.goalContinuous) streamCompleted = true
    }
    let finalEvent: CodexRunEvent | undefined
    let complete!: (turn: Pick<Turn, 'id' | 'status'>) => void
    let failed!: (error: Error) => void
    const completion = new Promise<Pick<Turn, 'id' | 'status'>>((resolve, reject) => {
      complete = resolve
      failed = reject
    })
    void completion.catch(() => undefined)
    // A response and its earlier wire notification can race; serialize their durable identity publication.
    let observations = Promise.resolve()
    let terminalObserved = false
    let goalEnded = false
    let latestGoalEnded = false
    let lastTerminal: Pick<Turn, 'id' | 'status'> | undefined
    let firstNativeTurn: string | undefined
    const finishGoal = (): void => {
      if (goalEnded && lastTerminal && terminalObserved) {
        input.onTerminal()
        complete(lastTerminal)
      }
    }
    let cancellationCleanup: Promise<void> | undefined
    const interrupt = async (id: string): Promise<void> => {
      await this.lease?.client
        .request('turn/interrupt', { threadId: expected, turnId: id }, 1000)
        .catch(() => undefined)
    }
    const fail = (): void => {
      if (cancellationCleanup) return
      this.activeTurnControl = undefined
      failed(unavailable())
      cancellationCleanup = (async () => {
        if (this.input.lifetime === 'ephemeral' && known && !terminalObserved)
          await interrupt(known)
        await this.close()
      })()
      void cancellationCleanup.catch(() => undefined)
    }
    const observe = (turn: Turn, startResponse = false): Promise<void> => {
      observations = observations.then(async () => {
        const id = threadId.parse(turn.id)
        // The start RPC reply can arrive after its terminal notification and even a later Goal turn.
        if (
          (known === id && terminalObserved) ||
          (startResponse && firstNativeTurn === id && known !== id)
        )
          return
        if (known && known !== id) {
          if (!workbench?.goalContinuous || !terminalObserved) throw unavailable()
          known = undefined
          terminalObserved = false
          lastTerminal = undefined
        }
        if (!['inProgress', 'completed', 'failed', 'interrupted'].includes(turn.status))
          throw unavailable()
        // A terminal start response is also an original native observation; a separate notification is optional.
        activity?.observe(turn.status === 'inProgress' ? 'turn/started' : 'turn/completed', {
          threadId: expected,
          turn
        })
        if (turn.status !== 'inProgress') {
          terminalObserved = true
          this.activeTurnControl = undefined
        }
        if (!known) {
          known = id
          firstNativeTurn ??= id
          // Known actual IDs remain durable even when a concurrent logout has already withdrawn authority.
          await input.onKnownTurn(id)
          if (this.input.lifetime === 'ephemeral' && input.signal.aborted && !terminalObserved)
            await interrupt(id)
          normalizer?.setTurnId(id)
          if (!terminalObserved)
            this.activeTurnControl = { id, requireCurrent: current, attempts: new Set() }
          await workbench?.onTurnStarted?.(id)
        }
        if (!this.stopped && !input.signal.aborted) {
          emit('turn/started', { threadId: expected, turn })
          if (turn.status !== 'inProgress') emit('turn/completed', { threadId: expected, turn })
        }
        if (turn.status !== 'inProgress') {
          lastTerminal = { id, status: turn.status }
          await input.onTurnTerminal?.(lastTerminal)
          if (!workbench?.goalContinuous || turn.status !== 'completed') {
            input.onTerminal()
            complete(lastTerminal)
          } else finishGoal()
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
      if (workbench && method === 'thread/settings/updated') {
        const event = raw as ThreadSettingsUpdatedNotification
        await workbench.onThreadSettingsUpdated?.({
          threadId: expected,
          modeKind: event.threadSettings.collaborationMode.mode === 'plan' ? 'plan' : 'default'
        })
      }
      if (workbench && (method === 'thread/goal/updated' || method === 'thread/goal/cleared')) {
        const goal =
          method === 'thread/goal/cleared' ? null : (raw as ThreadGoalUpdatedNotification).goal
        await workbench.onThreadGoalUpdated?.({
          threadId: expected,
          goal
        })
        latestGoalEnded =
          !goal ||
          ['paused', 'blocked', 'usageLimited', 'budgetLimited', 'complete'].includes(goal.status)
        if (workbench.goalContinuous && this.goalReady) {
          observations = observations.then(() => {
            goalEnded = latestGoalEnded
            finishGoal()
          })
          void observations.catch(fail)
        }
      }
      if (method !== 'turn/started' && method !== 'turn/completed') {
        if (!normalizer && !workbench?.onTurnLifecycle) return
        const scope = raw as Partial<Pick<ItemStartedNotification, 'threadId' | 'turnId'>>
        if (!scope.turnId) return
        try {
          const bytes = Buffer.byteLength(JSON.stringify(raw), 'utf8')
          // Bound notifications waiting behind the durable identity write, rather than dropping messages.
          if (++pendingEvents > 512 || (pendingBytes += bytes) > 4 * 1024 * 1024)
            throw unavailable()
          observations = observations.then(async () => {
            try {
              if (!known) throw unavailable()
              if (scope.turnId === known) {
                if (this.stopped || input.signal.aborted) throw unavailable()
                this.input.requireCurrent()
                const lifecycle = lifecycleNormalizer.normalize(method, raw)
                if (lifecycle) await workbench?.onTurnLifecycle?.(lifecycle)
                emit(method, raw)
              }
            } finally {
              pendingEvents--
              pendingBytes -= bytes
            }
          })
          void observations.catch(fail)
          await observations
          if (workbench && scope.turnId === known) {
            const activityEvent = codexTurnActivityFromNotification(method, raw)
            if (activityEvent) await workbench.onTurnActivity?.(activityEvent)
            for (const event of agentLifecycleEvents(method, raw))
              await workbench.onAgentLifecycle?.(event)
            if (method === 'turn/diff/updated') {
              const event = raw as { diff?: unknown }
              if (typeof event.diff === 'string')
                await workbench.onTurnDiffUpdated?.({
                  threadId: expected,
                  turnId: known!,
                  diff: event.diff
                })
            }
          }
        } catch {
          fail()
        }
        return
      }
      try {
        if (method === 'turn/completed' && !workbench?.goalContinuous) input.onTerminal()
        await observe(params.turn)
      } catch {
        fail()
      }
    })
    // Server requests may outlive a turn/completed notification. They cannot be omitted from closure.
    let pendingRequests = 0
    const removeRequests = workbench
      ? registerNativeServerRequestHandlers(this.lease.client, async (request, batches) => {
          pendingRequests++
          try {
            current()
            await observations
            const requestScope = request.params as { threadId?: unknown; turnId?: unknown }
            if (
              !known ||
              requestScope.threadId !== expected ||
              (requestScope.turnId !== known &&
                !(
                  request.method === 'mcpServer/elicitation/request' && requestScope.turnId === null
                ))
            )
              throw unavailable()
            const result = await routeNativeServerRequest(
              request,
              {
                onTurnActivity: workbench.onTurnActivity,
                onDynamicToolCall: workbench.onDynamicToolCall
                  ? (params) => workbench.onDynamicToolCall!(params, input.signal)
                  : undefined,
                onApprovalRequest: (kind, params) => {
                  switch (kind) {
                    case 'command':
                      return workbench.approvals?.command?.(params) ?? Promise.resolve('cancel')
                    case 'file-change':
                      return workbench.approvals?.fileChange?.(params) ?? Promise.resolve('cancel')
                    case 'tool-user-input':
                      return (
                        workbench.approvals?.toolUserInput?.(params) ??
                        Promise.resolve({ answers: {} })
                      )
                    case 'mcp-elicitation':
                      return (
                        workbench.approvals?.elicitation?.(params) ??
                        Promise.resolve({ action: 'decline' })
                      )
                    case 'permission-request':
                      return (
                        workbench.approvals?.permissions?.(params) ??
                        Promise.resolve({ permissions: {}, scope: 'turn' })
                      )
                  }
                }
              },
              batches
            )
            current()
            return result
          } finally {
            pendingRequests--
          }
        })
      : undefined
    this.removeResumeGuard?.()
    this.resumeGuard = undefined
    this.removeResumeGuard = undefined
    const removeTermination = this.lease.client.onTransportTermination(fail)
    input.signal.addEventListener('abort', fail, { once: true })
    // Start once; an ambiguous start cannot create a replacement turn or connection.
    const params = {
      threadId: expected,
      ...(this.input.workbench
        ? { clientUserMessageId: this.input.workbench.clientUserMessageId }
        : {}),
      input: workbench?.input ?? [{ type: 'text', text, text_elements: [] }],
      model,
      approvalPolicy: policy.approvalPolicy,
      ...(workbench ? { approvalsReviewer: policy.approvalsReviewer } : {}),
      sandboxPolicy: policy.sandboxPolicy,
      ...(workbench
        ? {
            cwd: this.workspace!,
            runtimeWorkspaceRoots,
            collaborationMode: workbench.collaborationMode
              ? {
                  ...workbench.collaborationMode,
                  settings: { ...workbench.collaborationMode.settings, model }
                }
              : undefined
          }
        : { environments: [] })
    } satisfies TurnStartParams
    let request: Promise<void> | undefined
    try {
      current()
      if (workbench?.goalContinuous) {
        // Goal control can start an automatic turn without turn/start. Set the admitted model and
        // native policies before enabling the goal; never let it run with the bootstrap placeholder.
        await this.lease.client.request<ThreadSettingsUpdateResponse>('thread/settings/update', {
          threadId: expected,
          model,
          cwd: this.workspace!,
          approvalPolicy: policy.approvalPolicy,
          approvalsReviewer: policy.approvalsReviewer,
          sandboxPolicy: policy.sandboxPolicy,
          ...('collaborationMode' in params && params.collaborationMode
            ? { collaborationMode: params.collaborationMode }
            : {})
        } satisfies ThreadSettingsUpdateParams)
        current()
        await workbench.onReady?.()
        await observations
        goalEnded = latestGoalEnded
        finishGoal()
      }
      current()
      request = workbench?.goalControl
        ? Promise.resolve()
        : this.lease.client
            .request<TurnStartResponse>('turn/start', params)
            .then(async (response) => {
              await observe(response.turn, true)
            })
            .catch(() => {
              fail()
            })
      const result = await completion
      await request
      await observations
      const readActivity = (
        method: string,
        parameters: Record<string, unknown>
      ): Promise<unknown> => this.lease!.client.request(method, parameters, 5_000)
      const activityCurrent = (): void => {
        if (
          this.stopped ||
          input.signal.aborted ||
          pendingRequests !== 0 ||
          (workbench?.goalContinuous && !goalEnded)
        )
          throw unavailable()
        this.input.requireCurrent()
        input.requireActivityCurrent!()
      }
      const activityEvidence = await activity?.collectTerminal(
        readActivity,
        result,
        activityCurrent
      )
      if (activityEvidence)
        this.terminalPosition = nativeClosedPositionSchema.parse({
          nativeThreadId: activityEvidence.nativeThreadId,
          nativeTurnId: activityEvidence.nativeTurnId,
          nativeResult: activityEvidence.nativeResult
        })
      if (workbench?.goalContinuous && finalEvent) input.onEvent?.(finalEvent)
      return activityEvidence
        ? {
            ...result,
            activityEvidence
          }
        : result
    } catch {
      await (cancellationCleanup ?? this.close()).catch(() => undefined)
      await request
      throw unavailable()
    } finally {
      this.activeTurnControl = undefined
      remove()
      removeRequests?.()
      removeTermination()
      input.signal.removeEventListener('abort', fail)
      this.turning = false
    }
  }
  async setGoal(
    expected: string,
    params: Pick<ThreadGoalSetParams, 'objective' | 'status'>
  ): Promise<ThreadGoalSetResponse['goal']> {
    if (
      this.stopped ||
      expected !== this.id ||
      !this.turning ||
      !this.input.workbench?.goalContinuous ||
      !this.lease
    )
      throw new Error('请在新的连续目标执行中设置目标。')
    this.input.requireCurrent()
    const result = await this.lease.client.request<ThreadGoalSetResponse>('thread/goal/set', {
      threadId: expected,
      ...params
    } satisfies ThreadGoalSetParams)
    this.input.requireCurrent()
    this.goalReady = true
    return result.goal
  }
  async clearGoal(expected: string): Promise<boolean> {
    if (
      this.stopped ||
      expected !== this.id ||
      !this.turning ||
      !this.input.workbench?.goalContinuous ||
      !this.lease
    )
      throw unavailable()
    this.input.requireCurrent()
    const result = await this.lease.client.request<ThreadGoalClearResponse>('thread/goal/clear', {
      threadId: expected
    })
    this.input.requireCurrent()
    return result.cleared
  }
  close(): Promise<void> {
    this.stopped = true
    return this.channel ? this.channel.close() : this.stopNative()
  }
  private stopNative(): Promise<void> {
    if (this.stopping) return this.stopping
    this.stopped = true
    this.removeResumeGuard?.()
    this.removeResumeGuard = undefined
    this.resumeGuard = undefined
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
