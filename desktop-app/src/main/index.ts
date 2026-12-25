import {
  app,
  shell,
  BrowserWindow,
  clipboard,
  type WebContents,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  nativeImage,
  powerMonitor,
  net,
  protocol,
  safeStorage,
  session
} from 'electron'
import { randomUUID } from 'node:crypto'
import { ModelCatalogService } from './models/ModelCatalogService'
import { mkdir, stat } from 'node:fs/promises'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import {
  createCodexContextCatalogClient,
  createCodexHistoryClient,
  type CodexContextCatalogClient
} from '@daswork/codex-app-server-client'
import icon from './assets/DasWork-app-icon.png?asset'
import sidebarMenuIcons from './assets/sidebar-menu.png?asset'
import { createBeforeQuitHandler } from './appShutdown'
import {
  appDataEncryptionName,
  LEGACY_APP_DATA_NAMES,
  LEGACY_ENCRYPTION_APP_NAME,
  migrateAppData
} from './appDataMigration'
import { CodexChatRuntimeService } from './codexChatRuntimeService'
import { browserPolicyReader } from './browserUse/BrowserSitePolicy'
import { browserTool } from './browserUse/browserTool'
import { DesktopHostCapabilityRuntime } from './appTools/DesktopHostCapabilityRuntime'
import { DesktopThreadConfigSource } from './appTools/DesktopThreadConfigSource'
import { DasWorkAppToolsNativePipeServer } from './appTools/nativePipeServer'
import { CodexAppServerSupervisor } from './codexRun/CodexAppServerSupervisor'
import { HostCodexConnection } from './codexRun/HostCodexConnection'
import { createCodexNativeSharedConnection } from './codexRun/codexNativeConnection'
import { createCodexClientInfo } from './codexClientInfo'
import { AppServerThreadClient } from './conversations/AppServerThreadClient'
import {
  ConversationLinks,
  PendingConversationLinks,
  launchLink
} from './conversations/ConversationWindows'
import { TurnDiffStore } from './conversations/TurnDiffStore'
import {
  approvedEnvironment,
  ConversationActions,
  withProjectEnvironmentChange
} from './conversations/ConversationActions'
import { registerConversationActions } from './conversations/registerConversationActions'
import type { ProjectStore } from './projects/ProjectStore'
import {
  ConversationApiService,
  type ObservedStartedThread
} from './conversations/ConversationApiService'
import { createNativeContextMenuHandler, installWindowContextMenu } from './contextMenu'
import {
  createPickLocalContextHandler,
  resolveSelectedPaths,
  type LocalContextPickerDependencies
} from './localContextPicker'
import { registerChatImageIpc } from './chatImages/registerChatImageIpc'
import { ArtifactPreviewCapabilityStore } from './artifacts/ArtifactPreviewCapabilityStore'
import { ArtifactComposerAttachmentStore } from './artifacts/ArtifactComposerAttachmentStore'
import { ArtifactPreviewSourceManifest } from './artifacts/ArtifactPreviewSourceManifest'
import { LocalImageCapabilityStore } from './localImageCapabilityStore'
import { LocalPathCapabilityStore } from './localPathCapabilityStore'
import { createListExistingLocalPathsHandler } from './localPathExistence'
import { createOpenLocalPathHandler, createRevealLocalPathHandler } from './localPathOpen'
import { sendToActiveRenderer } from './rendererIpc'
import {
  createAppRendererUrl,
  registerAppProtocol,
  registerAppSchemePrivileges
} from './localMediaProtocol'
import { AccountIpcScope } from './auth/AccountIpcScope'
import { workbenchMetadataLaunch, workbenchProfilePath } from './auth/workbenchProfile'
import { workbenchCapabilitiesReader } from './taskExecution/WorkbenchCapabilities'
import { createSidebarScheduleReader } from './taskExecution/sidebarSchedule'
import { workbenchHistory } from './taskExecution/workbenchHistory'
import { AuthService } from './auth/AuthService'
import { ExecutionIdentity } from './taskExecution/ExecutionIdentity'
import { SessionStore, type PrivateSession } from './auth/SessionStore'
import { registerAuthIpc } from './auth/registerAuthIpc'
import { readInstallerSource } from './auth/installerSource'
import { TaskService } from './taskExecution/TaskService'
import { ThreadOwnerStore } from './taskExecution/ThreadOwnerStore'
import { NativeThreadHost } from './taskExecution/NativeThreadHost'
import { ComposerContextCatalogService } from './composerContext/ComposerContextCatalogService'
import { ComposerContextChangeBroker } from './composerContext/ComposerContextChangeBroker'
import { ComposerContextSearchService } from './composerContext/ComposerContextSearchService'
import {
  createListComposerContextHandler,
  createRefreshComposerContextHandler
} from './composerContext/composerContextIpc'
import {
  createStartComposerContextSearchHandler,
  createStopComposerContextSearchHandler,
  createUpdateComposerContextSearchHandler
} from './composerContext/composerContextSearchIpc'
import { LiveAgentRegistry } from './composerContext/LiveAgentRegistry'
import { LocalAgentRoleCatalog, resolveCodexHome } from './composerContext/LocalAgentRoleCatalog'
import { createValidateLocalAttachmentsHandler } from './composerContext/localAttachmentValidation'
import { ConversationFollowUpQueueService } from './followUps/ConversationFollowUpQueueService'
import { ConversationFollowUpQueueStore } from './followUps/ConversationFollowUpQueueStore'
import { FollowUpAssetStore } from './followUps/FollowUpAssetStore'
import { steerQueuedFollowUp } from './followUps/steerQueuedFollowUp'
import { validateQueuedLocalAttachments } from './followUps/validateQueuedLocalAttachments'
import { McpServerStatusService } from './mcp/McpServerStatusService'
import { createListMcpServersHandler } from './mcp/mcpServerStatusIpc'
import { pluginPageScheme, pluginPageChannels } from '../shared/pluginPages'
import { NativePluginPages } from './codexRun/NativePluginPages'
import { MANAGED_MCP_DISCOVERY_SECONDS, ManagedConnectors } from './pluginCenter/ManagedConnectors'
import { WorkbenchPluginThread } from './codexRun/WorkbenchPluginThread'
import { PluginPageSources } from './codexRun/PluginPageSources'
import { verifiedReviewPackage } from './pluginCenter/ManagedPluginPackages'
import { pageActions } from './pluginPages/pageActions'
import { pageAutomation, pluginAutomationTool } from './pluginPages/pluginAutomation'
import { PluginPageHost } from './pluginPages/PluginPageHost'
import { registerPluginPages } from './pluginPages/registerPluginPages'
import { createPluginInstallPrompts } from './pluginCenter/PluginInstallPrompts'
import { EnterpriseMarket } from './pluginCenter/enterprise/EnterpriseMarket'
import { PluginCenterService } from './pluginCenter/PluginCenterService'
import { RecommendedSkillsService } from './pluginCenter/RecommendedSkillsService'
import {
  createPluginCenterCancelRequestHandler,
  createPluginCenterIpcHandlers,
  pluginCenterIpcChannels
} from './pluginCenter/registerPluginCenterIpc'
import type { ProjectApiService } from './projects/ProjectApiService'
import type { ProjectService } from './projects/ProjectService'
import { createProjectRuntimeServices } from './projects/projectRuntimeServices'
import { validateProjectSources } from './projects/projectSources'
import {
  projectEditLocalPayloadSchema,
  projectRevealPayloadSchema
} from '../shared/projects/projectSchemas'
import type { WorkspaceRecoveryService } from './projects/WorkspaceRecoveryService'
import { LocalGitService } from './localGit/LocalGitService'
import { LocalCommitService } from './localGit/LocalCommitService'
import { ManagedGitCommitMessageService } from './localGit/ManagedGitCommitMessageService'
import { LocalPushService } from './localGit/LocalPushService'
import { GitManager } from './localGit/GitManager'
import { GitHostRegistry } from './localGit/GitHostRegistry'
import { GitRepositoryTargetResolver } from './localGit/GitRepositoryTargetResolver'
import { CodexHostConnectionRegistry } from './hosts/CodexHostConnectionRegistry'
import { TerminalBackendFactory } from './terminal/TerminalBackendFactory'
import { registerLocalGitIpc } from './localGit/localGitIpc'
import { LocalGitWatchBroker } from './localGit/LocalGitWatchBroker'
import { invalidateLocalGitWatchCaches } from './localGit/LocalGitWatchInvalidation'
import type { DesktopRuntimeConfig } from './runtimeConfig'
import { loadPrimaryRuntimeStartupConfig } from './primaryRuntime/PrimaryRuntimeStartupConfig'
import { resolvePrimaryRuntimeCacheRoot } from './primaryRuntime/primaryRuntimeCacheRoot'
import {
  FilePrimaryRuntimeTrustStateStore,
  FilePrimaryRuntimeUpdateJitterStore,
  PrimaryRuntimeCapabilityPolicy,
  PrimaryRuntimeHttpClient,
  PrimaryRuntimeLocator,
  PrimaryRuntimePostInstallError,
  PrimaryRuntimeService,
  PrimaryRuntimeTlsPolicy,
  PrimaryRuntimeUpdateCoordinator,
  SignedPrimaryRuntimeReleaseProvider,
  TrustedPrimaryRuntimeReleaseProvider,
  WorkspaceDependenciesFeatureGate,
  type PrimaryRuntimeDiagnostic
} from './primaryRuntime'
import {
  BundledPluginReconcileCoordinator,
  BundledPluginManager,
  isInternalBundledPlugin,
  readAppBundledPluginDescriptors,
  readPrimaryRuntimeBundledPluginDescriptors,
  readRetiredPrimaryRuntimeBundledPluginDescriptors,
  readInstalledPrimaryRuntimePluginCatalog,
  RuntimeOwnedSkillManager,
  type BundledPluginDescriptor
} from './bundledPlugins'
import {
  registerRightWorkspaceIpc,
  type RightWorkspaceIpcRegistration
} from './rightWorkspace/registerRightWorkspaceIpc'
import { bindRightWorkspaceWindowLifecycle } from './rightWorkspace/bindRightWorkspaceWindowLifecycle'
import { createMainWindowOptions } from './windowOptions'
import {
  codexChatAttachPayloadSchema,
  codexChatPortDetachedPayloadSchema,
  codexChatStartPayloadSchema,
  isExternalHttpUrl,
  codexOpenExternalHttpUrlPayloadSchema,
  projectCreateBlankPayloadSchema,
  projectCreateLocalPayloadSchema,
  projectCreateRemotePayloadSchema,
  projectRenamePayloadSchema,
  projectSelectPayloadSchema,
  workspaceRecoveryPayloadSchema,
  codexRespondApprovalPayloadSchema,
  codexSnoozeApprovalAutoResolutionPayloadSchema,
  codexSetSelectedModelPayloadSchema,
  addLocalModelInputSchema,
  type CodexChatAttachResult,
  type ComposerContextCatalogChangeEvent,
  type FollowUpQueueChangeEvent,
  followUpClaimNextPayloadSchema,
  followUpCommitEditPayloadSchema,
  followUpConversationActionPayloadSchema,
  followUpEditPayloadSchema,
  followUpEnqueuePayloadSchema,
  followUpGetStatePayloadSchema,
  followUpItemActionPayloadSchema,
  followUpReorderPayloadSchema,
  followUpSetDefaultModePayloadSchema,
  followUpSteerItemPayloadSchema,
  sidebarBatchArchivePayloadSchema,
  sidebarConversationActionPayloadSchema,
  sidebarConversationSearchPayloadSchema,
  sidebarConversationGoalSetPayloadSchema,
  sidebarConversationOpenPayloadSchema,
  sidebarConversationRenamePayloadSchema,
  sidebarPreferencesPatchSchema
} from '../shared/codexIpcApi'
import { sidebarDropPayloadSchema } from '../shared/codexIpcApi'
import { nativeContextMenuIpcChannels, nativeMenuIcons } from '../shared/nativeContextMenuApi'
import type { ProjectState } from '../shared/projects/projectTypes'
import { PLUGIN_CENTER_API_VERSION, pluginCenterIpcEvents } from '../shared/pluginCenterApi'

let codexRuntime: CodexChatRuntimeService | undefined
let projectApi: ProjectApiService | undefined
let projectService: ProjectService | undefined
let workspaceRecovery: WorkspaceRecoveryService | undefined
let conversationApi: ConversationApiService | undefined
let composerContextCatalog: ComposerContextCatalogService | undefined
let composerContextSearch: ComposerContextSearchService | undefined
let composerContextChanges: ComposerContextChangeBroker | undefined
let composerContextClient: CodexContextCatalogClient | undefined
let mcpServerStatus: McpServerStatusService | undefined
let pluginPages: PluginPageHost | undefined
let pluginCenterService: PluginCenterService | undefined
let codexAppServerConnection: ReturnType<typeof createCodexNativeSharedConnection> | undefined
let followUpQueue: ConversationFollowUpQueueService | undefined
let localGitWatchBroker: LocalGitWatchBroker | undefined
let gitHostRegistry: GitHostRegistry | undefined
let codexHostConnectionRegistry: CodexHostConnectionRegistry | undefined
let rightWorkspaceIpc: RightWorkspaceIpcRegistration | undefined
let chatImageIpc: ReturnType<typeof registerChatImageIpc> | undefined
let dasWorkAppToolsPipe: DasWorkAppToolsNativePipeServer | undefined
let primaryRuntimeService: PrimaryRuntimeService | undefined
let primaryRuntimeUpdateCoordinator: PrimaryRuntimeUpdateCoordinator | undefined
let authService: AuthService | undefined
let executionIdentity: ExecutionIdentity | undefined
let authIpc: ReturnType<typeof registerAuthIpc> | undefined
let taskService: TaskService | undefined
let modelCatalog: ModelCatalogService | undefined
// Only windows created here join the logged-in workbench. Native previews never join.
const workbenchWindows = new Map<WebContents, BrowserWindow>()
const pendingLinks = new PendingConversationLinks()
let workbenchSession: PrivateSession | null = null
let workbenchEpoch = 0
let readyWorkbenchEpoch: number | undefined
let workbenchScope: AccountIpcScope | undefined
let workbenchQueue: Promise<void> = Promise.resolve()
let removeWorkbenchWindowListeners: (() => void) | undefined
let workbenchExpiryTimer: ReturnType<typeof setTimeout> | undefined
let localImageCapabilities = new LocalImageCapabilityStore()
let localPathCapabilities = new LocalPathCapabilityStore()
let artifactPreviewCapabilities = new ArtifactPreviewCapabilityStore()
let artifactComposerAttachments = new ArtifactComposerAttachmentStore()
const convergingConversationThreadIds = new Set<string>()

const e2eUserDataPath = process.env.DASWORK_E2E_USER_DATA_DIR?.trim()
const currentAppDataPath = join(app.getPath('appData'), 'DasWork')
const userDataPath =
  e2eUserDataPath ??
  migrateAppData({
    target: currentAppDataPath,
    legacyPaths: LEGACY_APP_DATA_NAMES.map((name) => join(app.getPath('appData'), name)),
    onError: (error) => console.warn('[daswork] application data migration deferred', error)
  })
// Electron captures the macOS/Linux encryption identity before ready. Keep it
// for upgraded profiles, then expose the new application name after ready.
const encryptionAppName =
  appDataEncryptionName(userDataPath) ??
  (!e2eUserDataPath && userDataPath !== currentAppDataPath ? LEGACY_ENCRYPTION_APP_NAME : 'DasWork')
app.setName(encryptionAppName)
app.setPath('userData', userDataPath)
app.setPath('sessionData', userDataPath)
// One Main owns the private session checkpoint for this application profile.
const profileOwned = app.requestSingleInstanceLock()
// A rejected singleton may never reach ready, so relinquish the process immediately.
if (!profileOwned) app.quit()
if (profileOwned) {
  const startupLink = launchLink(process.argv)
  if (startupLink !== undefined) pendingLinks.queue(startupLink)
  app.on('open-url', (event, url) => {
    event.preventDefault()
    activateWorkspace(url)
  })
  app.on('second-instance', (_event, argv) => activateWorkspace(launchLink(argv)))
}
const primaryRuntimeCacheRoot = resolvePrimaryRuntimeCacheRoot({
  userDataPath: app.getPath('userData'),
  localFeedCachePath: process.env.DASWORK_DEV_LOCAL_FEED_RUNTIME_CACHE_DIR,
  useLocalFeedCache: process.env.DASWORK_DEV_LOCAL_FEED === '1',
  isPackaged: app.isPackaged
})
const e2eDocumentsPath = process.env.DASWORK_E2E_DOCUMENTS_DIR?.trim()
if (e2eDocumentsPath) app.setPath('documents', e2eDocumentsPath)
let artifactPreviewManifest = new ArtifactPreviewSourceManifest(
  join(app.getPath('userData'), 'artifact-preview-sources.json')
)
registerAppSchemePrivileges(protocol)

async function createCodexRuntime(
  hosts: GitHostRegistry,
  manager: GitManager,
  turnDiffStore: TurnDiffStore,
  runtimeConfig: DesktopRuntimeConfig,
  accountRoot: string,
  workbenchSignal: AbortSignal
): Promise<{
  runtime: CodexChatRuntimeService
  codexHome: string
  workbenchThread: WorkbenchPluginThread
  readNativeCapabilities: ReturnType<typeof workbenchCapabilitiesReader>
  pageSources: PluginPageSources
  projectStore: ProjectStore
}> {
  const accountSession = workbenchSession
  const primaryRuntimeCapabilities = new PrimaryRuntimeCapabilityPolicy(
    runtimeConfig.workspaceDependenciesFeatureEnabled ?? true
  )
  const primaryRuntimeReleaseProvider = runtimeConfig.primaryRuntimeManifest
    ? await createPrimaryRuntimeManifestProvider(
        runtimeConfig.primaryRuntimeManifest,
        primaryRuntimeCacheRoot
      ).catch((error: unknown) => {
        console.error('[primary-runtime] release configuration failed', error)
        return undefined
      })
    : runtimeConfig.primaryRuntimeRelease
      ? new TrustedPrimaryRuntimeReleaseProvider({
          ...runtimeConfig.primaryRuntimeRelease,
          archiveFormat: 'zip'
        })
      : undefined
  const primaryRuntime = new PrimaryRuntimeService({
    locator: new PrimaryRuntimeLocator({
      env: process.env,
      allowDevelopmentRoot: is.dev || process.env['NODE_ENV'] === 'test',
      appCacheRoot: primaryRuntimeCacheRoot,
      resourcesPath: process.resourcesPath
    }),
    cacheRoot: primaryRuntimeCacheRoot,
    // A repository-owned synthetic Runtime can exercise the signed Feed path
    // locally. Packaged builds always reject it, even if the environment leaks.
    allowSyntheticTestRuntime:
      !app.isPackaged && process.env.DASWORK_PRIMARY_RUNTIME_ALLOW_SYNTHETIC_TEST_RUNTIME === '1',
    ...(primaryRuntimeReleaseProvider ? { releaseProvider: primaryRuntimeReleaseProvider } : {})
  })
  primaryRuntimeService = primaryRuntime
  primaryRuntime.subscribeStatus(() => {
    void primaryRuntime
      .getUserStatus()
      .then((status) => broadcastPrimaryRuntimeStatus(status))
      .catch(() => undefined)
  })
  const hostCapabilities = new DesktopHostCapabilityRuntime({
    workspaceDependencies: primaryRuntime,
    primaryRuntimeCapabilities,
    readThreadTerminal: (threadId) =>
      rightWorkspaceIpc?.terminalManager.readThreadTerminal(threadId) ?? { terminalAttached: false }
  })
  hostCapabilities.registry.register(browserTool)
  hostCapabilities.registry.register(pluginAutomationTool(() => pluginPages))
  const desktopToolBridge = await startDesktopToolBridge(hostCapabilities)
  const launch = await workbenchMetadataLaunch(accountRoot, process.env)
  const codexHome = resolveCodexHome(launch.env)
  let bundledPluginDescriptors = uniqueBundledPluginDescriptors([...desktopToolBridge.descriptors])
  let skillBinding:
    | {
        root: string
        manifestSha256: string
        archiveSha256?: string
        generation: number
      }
    | undefined
  const isSkillReady = (diagnostic: PrimaryRuntimeDiagnostic): boolean => {
    const connection = hostConnection.diagnostics()
    return Boolean(
      skillBinding &&
      diagnostic.status === 'ready' &&
      skillBinding.root === diagnostic.root &&
      skillBinding.manifestSha256 === diagnostic.manifestSha256 &&
      skillBinding.archiveSha256 === diagnostic.archiveSha256 &&
      connection?.physicalConnectionActive &&
      skillBinding.generation === connection.generation
    )
  }

  const reconcileBundledPluginCatalog = async ({
    diagnostic: selected
  }: {
    diagnostic?: PrimaryRuntimeDiagnostic
  }): Promise<void> => {
    const diagnostic = selected ?? (await primaryRuntime.diagnoseDependencies())
    const lease = await hostConnection.acquireLease()
    try {
      const generation = hostConnection.diagnostics()?.generation
      const active = await reconcileBundledPlugins({
        catalogClient,
        appDescriptors: desktopToolBridge.descriptors,
        hostCapabilities,
        retiredPrimaryRuntimeDescriptors: bundledPluginDescriptors.filter(
          (descriptor) => descriptor.sourceKind === 'primary-runtime'
        ),
        diagnostic,
        primaryRuntimeCacheRoot,
        codexHome
      })
      bundledPluginDescriptors = uniqueBundledPluginDescriptors(active.descriptors)
      if (!(await primaryRuntime.isCurrentDiagnostic(diagnostic))) return
      const connection = hostConnection.diagnostics()
      if (
        active.status !== 'ready' ||
        !connection?.physicalConnectionActive ||
        generation !== connection.generation
      ) {
        skillBinding = undefined
        hostCapabilities.updatePrimaryRuntimeState({
          diagnostic,
          runtimePluginsSynchronized: false
        })
        primaryRuntime.notifySkillStatusChanged()
        throw new PrimaryRuntimePostInstallError(
          active.failureStage ?? 'reload_skills',
          'Runtime-owned skills and bundled plugins did not reconcile successfully.'
        )
      }
      skillBinding =
        diagnostic.status === 'ready' && diagnostic.root && diagnostic.manifestSha256
          ? {
              root: diagnostic.root,
              manifestSha256: diagnostic.manifestSha256,
              archiveSha256: diagnostic.archiveSha256,
              generation: connection.generation
            }
          : undefined
      hostCapabilities.updatePrimaryRuntimeState({
        diagnostic,
        runtimePluginsSynchronized: isSkillReady(diagnostic)
      })
      primaryRuntime.notifySkillStatusChanged(diagnostic)
    } finally {
      await lease.release()
    }
  }
  const connection = createCodexNativeSharedConnection(launch)
  codexAppServerConnection = connection
  const hostConnection = new HostCodexConnection(launch, connection.connection)
  const metadataClient = createCodexHistoryClient({
    clientInfo: createCodexClientInfo('daswork_desktop_sidebar', 'DasWork Desktop Sidebar'),
    experimentalApi: true,
    acquireClient: () => hostConnection.acquireLease()
  })
  const schedules = createSidebarScheduleReader(
    { home: codexHome, database: app.isPackaged ? 'codex.db' : 'codex-dev.db' },
    workbenchSignal,
    () => broadcastConversationState()
  )
  const historyClient = workbenchHistory(taskService!, schedules)
  primaryRuntimeCapabilities.setLoaderFeatureGate(
    new WorkspaceDependenciesFeatureGate({
      // The desktop product owns this feature flag. The app-server feature is
      // checked separately below for every new-thread capability snapshot.
      productFeatureEnabled: runtimeConfig.workspaceDependenciesFeatureEnabled ?? true,
      listExperimentalFeatures: () => metadataClient.listExperimentalFeatures(),
      connectionGeneration: () => hostConnection.diagnostics()?.generation
    })
  )
  hostCapabilities.refresh()
  const projectRuntimeServices = createProjectRuntimeServices({
    withProjectEnvironmentChange: (work) =>
      withProjectEnvironmentChange(
        {
          tasks: taskService!,
          isRunning: (id) => codexRuntime?.getActiveChatRun(id)?.state === 'active',
          signal: workbenchSignal
        },
        work
      ),
    userDataPath: accountRoot,
    documentsPath: app.getPath('documents'),
    pickWorkspaceRoot: pickWorkspaceRootPath,
    confirmProjectSources: async (roots) => {
      const result = await dialog.showMessageBox({
        type: 'question',
        title: '信任项目文件夹',
        message:
          '仅在信任这些文件夹时继续。此项目的所有会话都能读取其中的文件，也可能按当前权限修改文件或运行命令。',
        detail: roots.join('\n'),
        buttons: ['取消', '信任并继续'],
        defaultId: 0,
        cancelId: 0,
        signal: workbenchSignal,
        noLink: true
      })
      return result.response === 1 && !workbenchSignal.aborted
    },
    validateRemoteRoot: (hostId, path) => hosts.validateRemoteRoot(hostId, path),
    readThread: async (threadId) => ({
      thread: await historyClient.readThread(threadId)
    })
  })
  projectApi = projectRuntimeServices.projectApi
  projectService = projectRuntimeServices.projectService
  workspaceRecovery = projectRuntimeServices.workspaceRecovery
  const threadClient = new AppServerThreadClient({ historyClient, turnDiffStore })
  conversationApi = new ConversationApiService({
    threadClient,
    projectStore: projectRuntimeServices.projectStore,
    readExecutionRecovery: (threadId) => taskService!.readWorkbenchExecution(threadId),
    waitForConversationSettlement: (conversationId) =>
      codexRuntime?.waitForConversationSettlement(conversationId) ?? Promise.resolve(),
    isConversationRunning: (id) => codexRuntime?.getActiveChatRun(id)?.state === 'active',
    onConversationArchived: async (conversationId) => {
      const cleanup = await Promise.allSettled([
        rightWorkspaceIpc?.terminalManager.closeForConversation(conversationId),
        requireFollowUpQueue().setArchived(conversationId, true),
        Promise.resolve().then(() => rightWorkspaceIpc?.archiveConversation(conversationId))
      ])
      if (cleanup.some((operation) => operation.status === 'rejected')) {
        throw new Error('归档会话的工作区或追问队列清理失败')
      }
    }
  })
  const liveAgents = new LiveAgentRegistry(threadClient)
  const agentRoles = new LocalAgentRoleCatalog({
    codexHome,
    projectService: projectRuntimeServices.projectService,
    warn: (message) => console.warn(`[agent-role-catalog] ${message}`)
  })
  const catalogClient = createCodexContextCatalogClient({
    clientInfo: createCodexClientInfo(
      'daswork_desktop_composer_context',
      'DasWork Desktop Composer Context'
    ),
    experimentalApi: true,
    connectionLifecycle: 'per-operation',
    acquireClient: (context) => hostConnection.acquireLease(context)
  })
  composerContextClient = catalogClient
  mcpServerStatus = new McpServerStatusService({
    provider: composerContextClient
  })
  const installPrompts = createPluginInstallPrompts(dialog)
  const enterprise = usableSession(accountSession)
    ? new EnterpriseMarket({
        session: accountSession,
        signal: workbenchSignal,
        version: app.getVersion(),
        home: codexHome,
        allowLoopback: !app.isPackaged,
        provider: catalogClient,
        prompts: installPrompts,
        changed: (id) => {
          if (workbenchSignal.aborted) return
          pluginCenterService?.enterpriseChanged(id)
          composerContextChanges?.notify({ sectionIds: ['plugins', 'skills'] })
          for (const window of workbenchScope?.activeWindows() ?? []) {
            if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed())
              sendToActiveRenderer(window.webContents, pluginCenterIpcEvents.enterpriseChanged, {
                version: PLUGIN_CENTER_API_VERSION
              })
          }
        }
      })
    : undefined
  pluginCenterService = new PluginCenterService({
    enterprise,
    managed:
      authService && workbenchSession
        ? new ManagedConnectors(
            authService,
            workbenchSession.baseUrl,
            workbenchSignal,
            accountRoot,
            (url) => shell.openExternal(url),
            async (threadId, alias, action) =>
              taskService!.withPluginThread(
                threadId,
                async ({ client, managedAliases }, signal) => {
                  // A reload cannot add a server or change thread-level headers.
                  if (!managedAliases?.includes(alias)) return action === 'disconnect'
                  const current = AbortSignal.any([
                    signal,
                    workbenchSignal,
                    AbortSignal.timeout(MANAGED_MCP_DISCOVERY_SECONDS * 1000)
                  ])
                  await client.reload(current)
                  const servers = await client.listServers(current)
                  const gateway = servers.find((s) => s.name === 'daswork_managed')
                  if (!gateway || gateway.runtimeStatus !== 'connected') return false
                  const visible = Object.keys(gateway.tools).some((name) =>
                    name.startsWith(alias + '-')
                  )
                  return visible === (action === 'connect')
                }
              )
          )
        : undefined,
    installPrompts,
    openOAuthUrl: (url) => shell.openExternal(url),
    onMcpInvalidated: (name) => pluginPages?.invalidateServer(name),
    onPluginInvalidated: (id, reason) => pluginPages?.invalidate(id, reason),
    provider: composerContextClient,
    defaultCwd: () => undefined,
    codexHome,
    recommendedSkills: new RecommendedSkillsService({ codexHome }),
    isInternalPlugin: (plugin) =>
      isInternalBundledPlugin(bundledPluginDescriptors, {
        id: plugin.id,
        name: plugin.name,
        marketplaceName: plugin.marketplaceId
      }),
    primaryRuntime: {
      getUserStatus: () => primaryRuntime.getUserStatus(),
      installOrRepair: () => primaryRuntime.installOrRepair(),
      runUpdateNow: () => primaryRuntime.runUpdateNow(),
      cancelInstall: () => primaryRuntime.cancelInstall()
    }
  })
  composerContextCatalog = new ComposerContextCatalogService({
    provider: composerContextClient,
    enterprise: enterprise?.policy,
    agentRoles,
    liveAgents,
    defaultCwd: app.getAppPath()
  })
  composerContextSearch = new ComposerContextSearchService({
    provider: composerContextClient,
    projectService: projectRuntimeServices.projectService,
    projectStore: projectRuntimeServices.projectStore,
    conversations: conversationApi,
    publish: (ownerWebContentsId, event) => {
      if (workbenchSignal.aborted) return
      const ownerWindow = workbenchScope
        ?.activeWindows()
        .find((window) => window.webContents.id === ownerWebContentsId)
      if (ownerWindow && !ownerWindow.isDestroyed()) {
        sendToActiveRenderer(ownerWindow.webContents, 'codex:composer-context-search-update', event)
      }
    }
  })
  composerContextChanges?.dispose()
  composerContextChanges = new ComposerContextChangeBroker({
    publish: broadcastComposerContextChange
  })
  const followUpRoot = join(accountRoot, 'follow-ups')
  followUpQueue = new ConversationFollowUpQueueService({
    store: ConversationFollowUpQueueStore.onDisk(join(followUpRoot, 'queue.json')),
    assetStore: new FollowUpAssetStore(join(followUpRoot, 'assets'), {
      authorizeLocalImages: (requests) => localImageCapabilities.consumeAll(requests)
    }),
    validateLocalAttachments: (attachments) =>
      validateQueuedLocalAttachments(attachments, {
        capabilities: localPathCapabilities,
        stat
      }),
    logger: (event, details) => console.info(`[follow-up:${event}]`, details),
    findAcceptedClientUserMessageIds: async (conversationKey, candidateIds) => {
      const thread = await historyClient.readThread(conversationKey, { includeTurns: true })
      const candidates = new Set(candidateIds)
      const accepted = new Set<string>()
      for (const turn of thread.turns) {
        for (const item of turn.items) {
          if (item.type === 'userMessage' && item.clientId && candidates.has(item.clientId)) {
            accepted.add(item.clientId)
          }
        }
      }
      return [...accepted]
    }
  })
  followUpQueue.subscribe(broadcastFollowUpChange)

  const bundledPluginReconciler = new BundledPluginReconcileCoordinator({
    reconcile: reconcileBundledPluginCatalog,
    refreshCapabilities: () => hostCapabilities.refresh(),
    onFailure: () => hostCapabilities.setBundledPluginsStatus('degraded'),
    warn: (message, error) => console.warn(message, error)
  })

  primaryRuntime.setPostActivationHook(async (result) => {
    skillBinding = undefined
    hostCapabilities.updatePrimaryRuntimeState({
      diagnostic: result.diagnostic,
      runtimePluginsSynchronized: false
    })
    await bundledPluginReconciler.run('primary-runtime-install', {
      propagateFailure: true,
      diagnostic: result.diagnostic
    })
  }, isSkillReady)
  hostConnection.setReconnectListener(() => {
    pluginPages?.invalidateServer()
    skillBinding = undefined
    primaryRuntimeCapabilities.invalidateLoaderFeatureCache()
    hostCapabilities.invalidateRuntimeSkillReadiness()
    primaryRuntime.notifySkillStatusChanged()
    void bundledPluginReconciler.run('app-server-reconnected')
  })

  const primaryRuntimeUpdates = primaryRuntimeReleaseProvider
    ? new PrimaryRuntimeUpdateCoordinator({
        runtime: primaryRuntime,
        pollIntervalMs: () =>
          runtimeConfig.primaryRuntimeManifest?.pollIntervalMs ?? 60 * 60 * 1000,
        onUpdated: () => hostCapabilities.refresh(),
        onFailure: (error) => {
          console.warn('[primary-runtime] scheduled update check failed', error)
          hostCapabilities.refresh()
        },
        jitterStore: new FilePrimaryRuntimeUpdateJitterStore(
          join(primaryRuntimeCacheRoot, 'update-jitter.json')
        ),
        onScheduled: (nextCheckAt) => primaryRuntime.setNextUpdateCheckAt(nextCheckAt)
      })
    : undefined
  primaryRuntimeUpdateCoordinator = primaryRuntimeUpdates
  // Initial app-plugin reconciliation and the first Runtime update are
  // independent, Main-owned background work. Do not make a cold Runtime
  // install wait for marketplace synchronization: post-activation still uses
  // the same serial reconciler, so plugin/skill ordering remains intact.
  void bundledPluginReconciler.run('startup')
  if (primaryRuntimeReleaseProvider) void primaryRuntimeUpdates?.start()

  if (enterprise && !workbenchSignal.aborted) {
    const onWake = (): void => enterprise.resume()
    const onSleep = (): void => enterprise.suspend()
    powerMonitor.on('resume', onWake)
    powerMonitor.on('suspend', onSleep)
    workbenchSignal.addEventListener(
      'abort',
      () => {
        powerMonitor.removeListener('resume', onWake)
        powerMonitor.removeListener('suspend', onSleep)
      },
      { once: true }
    )
    await enterprise.start()
  }
  const pageSources = new PluginPageSources(codexHome)
  const workbenchThread = new WorkbenchPluginThread(
    hostConnection,
    workbenchSignal,
    pageSources,
    enterprise?.policy
  )
  const readNativeCapabilities = workbenchCapabilitiesReader(
    codexHome,
    composerContextClient,
    pageSources,
    enterprise?.policy
  )
  const runtime = new CodexChatRuntimeService({
    launch,
    hostConnection,
    authorizedModels: modelCatalog!,
    prepareRunContext: (input) => taskService!.prepareNativeRun(input, readNativeCapabilities),
    readCanonicalTurnOutcome: (threadId, turnId) =>
      taskService!.withWorkbenchHistory(threadId, async (client) => {
        const page = await client.listTurns(threadId, { limit: 1, itemsView: 'summary' })
        const status = page.data.find((turn) => turn.id === turnId)?.status
        return status === 'completed' || status === 'failed' || status === 'interrupted'
          ? status
          : undefined
      }),
    projectService: projectRuntimeServices.projectService,
    projectStore: projectRuntimeServices.projectStore,
    turnDiffStore,
    collaborationModeClient: metadataClient,
    followUpQueue,
    restoreArtifactAttachments: (messages) =>
      artifactComposerAttachments.restoreInMessages(messages),
    onTurnCompleted: () => manager.handleAppEvent({ type: 'turnComplete' }),
    onAgentLifecycle: (event) => {
      liveAgents.observe(event)
      composerContextChanges?.notify({
        sectionIds: ['agents'],
        scope: { threadId: event.threadId }
      })
    },
    onThreadBound: (conversationId, threadId) => {
      rightWorkspaceIpc?.terminalManager.bindThread(conversationId, threadId)
      chatImageIpc?.service.bindThread(conversationId, threadId)
    },
    hostCapabilities
  })
  return {
    runtime,
    readNativeCapabilities,
    workbenchThread,
    codexHome,
    pageSources,
    projectStore: projectRuntimeServices.projectStore
  }
}

type DesktopToolBridge = {
  descriptors: readonly BundledPluginDescriptor[]
}

async function startDesktopToolBridge(
  hostCapabilities: DesktopHostCapabilityRuntime
): Promise<DesktopToolBridge> {
  let descriptors: BundledPluginDescriptor[] = []
  try {
    descriptors = await readAppBundledPluginDescriptors(
      app.isPackaged
        ? { isPackaged: true, resourcesPath: process.resourcesPath }
        : { isPackaged: false, appPath: app.getAppPath() }
    )
    const appTools = descriptors.find((descriptor) => descriptor.pluginName === 'daswork-app-tools')
    if (!appTools) {
      console.warn('[daswork-app-tools] bundled daswork-app-tools descriptor is missing')
      return { descriptors }
    }

    const pipe = new DasWorkAppToolsNativePipeServer({
      registry: hostCapabilities.registry,
      onUnavailable: (error) => {
        console.warn('[daswork-app-tools] native Pipe became unavailable', error)
        hostCapabilities.setDasWorkAppMcp({ status: 'unavailable' })
      }
    })
    const { pipePath } = await pipe.start()
    dasWorkAppToolsPipe = pipe
    const threadConfig = new DesktopThreadConfigSource({
      pipePath,
      pluginRoot: appTools.pluginRoot
    }).snapshot()
    hostCapabilities.setDasWorkAppMcp({ status: 'ready', threadConfig })
    return { descriptors }
  } catch (error) {
    console.warn('[daswork-app-tools] desktop tool bridge is unavailable', error)
    await dasWorkAppToolsPipe?.shutdown().catch(() => undefined)
    dasWorkAppToolsPipe = undefined
    hostCapabilities.setDasWorkAppMcp({ status: 'unavailable' })
    return { descriptors }
  }
}

async function createPrimaryRuntimeManifestProvider(
  config: NonNullable<DesktopRuntimeConfig['primaryRuntimeManifest']>,
  cacheRoot: string
): Promise<SignedPrimaryRuntimeReleaseProvider> {
  const packagedLoopbackTestCaPath = resolvePackagedLoopbackTestCaPath(config)
  const localTestCaPath = app.isPackaged ? packagedLoopbackTestCaPath : config.localTestCaPath
  const tlsPolicy = await PrimaryRuntimeTlsPolicy.create({
    production: app.isPackaged,
    allowPackagedLoopbackTestCa: packagedLoopbackTestCaPath !== undefined,
    localTestCaPath,
    allowedOrigins: config.allowedOrigins
  })
  const httpClient = new PrimaryRuntimeHttpClient({
    allowedOrigins: config.allowedOrigins,
    production: app.isPackaged,
    ...(tlsPolicy ? { fetchImpl: tlsPolicy.fetchImpl } : {})
  })
  return new SignedPrimaryRuntimeReleaseProvider({
    manifestUrl: config.manifestUrl,
    allowedOrigins: config.allowedOrigins,
    channel: config.channel,
    publicKeys: config.publicKeys,
    trustState: new FilePrimaryRuntimeTrustStateStore(join(cacheRoot, 'trust-state.json')),
    httpClient
  })
}

function resolvePackagedLoopbackTestCaPath(
  config: NonNullable<DesktopRuntimeConfig['primaryRuntimeManifest']>
): string | undefined {
  if (!app.isPackaged) return undefined

  const certificatePath = process.env.DASWORK_PRIMARY_RUNTIME_PACKAGED_E2E_LOCAL_CA_PATH?.trim()
  if (!certificatePath) return undefined
  if (process.env.DASWORK_PRIMARY_RUNTIME_FEED_E2E !== '1') {
    throw new Error('Packaged Primary Runtime test CA requires the feed E2E opt-in.')
  }
  if (![config.manifestUrl, ...config.allowedOrigins].every(isLoopbackHttpsUrl)) {
    throw new Error('Packaged Primary Runtime test CA requires a loopback HTTPS feed.')
  }
  return certificatePath
}

function isLoopbackHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value)
    const hostname = url.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (hostname === '127.0.0.1' || hostname === '::1' || hostname === 'localhost')
    )
  } catch {
    return false
  }
}

async function reconcileBundledPlugins(input: {
  catalogClient: NonNullable<typeof composerContextClient>
  appDescriptors: readonly BundledPluginDescriptor[]
  hostCapabilities: DesktopHostCapabilityRuntime
  retiredPrimaryRuntimeDescriptors: readonly BundledPluginDescriptor[]
  diagnostic: PrimaryRuntimeDiagnostic
  primaryRuntimeCacheRoot?: string
  codexHome: string
}): Promise<{
  descriptors: BundledPluginDescriptor[]
  status: 'ready' | 'degraded' | 'unavailable'
  failureStage?: 'sync_plugins' | 'sync_skills' | 'reload_skills'
}> {
  const { diagnostic } = input
  const primaryDescriptors = await readPrimaryRuntimeBundledPluginDescriptors(diagnostic)
  const descriptors = uniqueBundledPluginDescriptors([
    ...input.appDescriptors,
    ...primaryDescriptors
  ])
  const retiredDescriptors = await retiredPrimaryRuntimeDescriptorsForReconcile({
    catalogClient: input.catalogClient,
    cacheRoot: input.primaryRuntimeCacheRoot,
    activeDescriptors: descriptors,
    committedDescriptors: input.retiredPrimaryRuntimeDescriptors
  })

  const result = await new BundledPluginManager({
    catalogClient: input.catalogClient,
    descriptors,
    retiredDescriptors,
    retiredPluginIds: ['codex-app-tools@dascowork-bundled'],
    invalidateCaches: () => input.hostCapabilities.refresh(),
    syncRuntimeSkills: async () => {
      const runtime =
        diagnostic.status === 'ready' && diagnostic.root && diagnostic.manifest
          ? {
              runtimeRoot: diagnostic.root,
              bundleVersion: diagnostic.manifest.bundleVersion,
              manifest: diagnostic.manifest
            }
          : {
              runtimeRoot: input.codexHome,
              bundleVersion: 'unavailable',
              manifest: { bundledSkills: [] }
            }
      const result = await new RuntimeOwnedSkillManager({
        codexHome: input.codexHome,
        ...runtime
      }).reconcile()
      return result.skillPaths
    }
  }).reconcile()
  input.hostCapabilities.setBundledPluginsStatus(
    result.status === 'ready' ? 'ready' : result.status === 'degraded' ? 'degraded' : 'unavailable'
  )
  if (result.status !== 'ready') {
    console.warn('[bundled-plugins] reconcile degraded', result.failures)
  }
  return {
    descriptors,
    status: result.status,
    ...(result.failures[0]?.stage ? { failureStage: result.failures[0].stage } : {})
  }
}

async function retiredPrimaryRuntimeDescriptorsForReconcile(input: {
  catalogClient: NonNullable<typeof composerContextClient>
  cacheRoot?: string
  activeDescriptors: readonly BundledPluginDescriptor[]
  committedDescriptors: readonly BundledPluginDescriptor[]
}): Promise<BundledPluginDescriptor[]> {
  if (!input.cacheRoot) return [...input.committedDescriptors]

  try {
    const installed = await readInstalledPrimaryRuntimePluginCatalog({
      cacheRoot: input.cacheRoot,
      listInstalledPluginsForManagement: (query) =>
        input.catalogClient.listInstalledPluginsForManagement(query)
    })
    return uniqueBundledPluginDescriptors([
      ...input.committedDescriptors,
      ...(await readRetiredPrimaryRuntimeBundledPluginDescriptors({
        installed,
        cacheRoot: input.cacheRoot,
        activeDescriptors: input.activeDescriptors
      }))
    ])
  } catch (error) {
    console.warn('[bundled-plugins] failed to recover retired primary runtime descriptors', error)
    return [...input.committedDescriptors]
  }
}

function uniqueBundledPluginDescriptors(
  descriptors: readonly BundledPluginDescriptor[]
): BundledPluginDescriptor[] {
  const unique = new Map<string, BundledPluginDescriptor>()
  for (const descriptor of descriptors) {
    const key = `${descriptor.marketplaceName}\u0000${descriptor.pluginName}`
    if (!unique.has(key)) unique.set(key, descriptor)
  }
  return [...unique.values()]
}

async function pickWorkspaceRootPath(): Promise<string | null> {
  return (await pickWorkspacePaths(false))[0] ?? null
}

async function pickWorkspacePaths(multiple: boolean): Promise<string[]> {
  const result = await dialog.showOpenDialog({
    properties: multiple ? ['openDirectory', 'multiSelections'] : ['openDirectory']
  })
  return result.canceled ? [] : result.filePaths
}

async function chooseLocalContextPickerKind(): Promise<'files' | 'folders' | null> {
  const result = await dialog.showMessageBox({
    type: 'question',
    title: '选择文件文件夹',
    message: '请选择要添加的内容',
    buttons: ['选择文件', '选择文件夹', '取消'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  })

  if (result.response === 0) return 'files'
  if (result.response === 1) return 'folders'
  return null
}

async function openExternalHttpUrl(url: string): Promise<void> {
  if (!isExternalHttpUrl(url)) throw new Error('external URL must be http(s)')
  await shell.openExternal(url)
}

function requireProjectApi(): ProjectApiService {
  if (!projectApi) throw new Error('Project API is not initialized')
  return projectApi
}

function requireWorkspaceRecovery(): WorkspaceRecoveryService {
  if (!workspaceRecovery) throw new Error('Workspace recovery is not initialized')
  return workspaceRecovery
}

function requireProjectService(): ProjectService {
  if (!projectService) throw new Error('Project service is not initialized')
  return projectService
}

function requireConversationApi(): ConversationApiService {
  if (!conversationApi) throw new Error('Conversation API is not initialized')
  return conversationApi
}

function requireComposerContextCatalog(): ComposerContextCatalogService {
  if (!composerContextCatalog) throw new Error('Composer context catalog is not initialized')
  return composerContextCatalog
}

function requireComposerContextSearch(): ComposerContextSearchService {
  if (!composerContextSearch) throw new Error('Composer context search is not initialized')
  return composerContextSearch
}

function requireComposerContextClient(): CodexContextCatalogClient {
  if (!composerContextClient) throw new Error('Composer context client is not initialized')
  return composerContextClient
}

function requireMcpServerStatus(): McpServerStatusService {
  if (!mcpServerStatus) throw new Error('MCP server status service is not initialized')
  return mcpServerStatus
}

function requirePluginCenterService(): PluginCenterService {
  if (!pluginCenterService) throw new Error('Plugin Center service is not initialized')
  return pluginCenterService
}

function requirePrimaryRuntimeService(): PrimaryRuntimeService {
  if (!primaryRuntimeService) throw new Error('Primary Runtime service is not initialized')
  return primaryRuntimeService
}

function requireFollowUpQueue(): ConversationFollowUpQueueService {
  if (!followUpQueue) throw new Error('Follow-up queue is not initialized')
  return followUpQueue
}

function broadcastStatus(): void {
  if (!codexRuntime) return
  const status = codexRuntime.getStatus()
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, 'codex:status-change', status)
    }
  }
}

function broadcastPrimaryRuntimeStatus(
  status: Awaited<ReturnType<PrimaryRuntimeService['getUserStatus']>>
): void {
  const payload = { version: PLUGIN_CENTER_API_VERSION, runtime: status }
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, pluginCenterIpcEvents.primaryRuntimeStatus, payload)
    }
  }
}

function broadcastFollowUpChange(event: FollowUpQueueChangeEvent): void {
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, 'codex:follow-ups:changed', event)
    }
  }
}

async function broadcastProjectState(
  stateOverride?: ProjectState,
  conversations: 'apply' | 'refresh' = 'apply'
): Promise<void> {
  if (!projectApi) return
  const api = projectApi
  const state = stateOverride ?? (await api.getState())
  if (api !== projectApi) return
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, 'codex:projects-state-change', state)
      if (state.sidebarPreferences) {
        sendToActiveRenderer(
          window.webContents,
          'codex:sidebar-preferences-change',
          state.sidebarPreferences
        )
      }
    }
  }
  if (conversations === 'refresh') return
  const conversationState = conversationApi?.applyProjectState(state)
  if (conversationState?.loaded) sendConversationState(conversationState)
}

function broadcastComposerContextChange(event: ComposerContextCatalogChangeEvent): void {
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, 'codex:composer-context-change', event)
    }
  }
}

async function broadcastConversationState(
  options: {
    awaitThreadId?: string
    discardStartedObservationOnConvergenceFailure?: boolean
  } = {}
): Promise<void> {
  if (!conversationApi) return
  const api = conversationApi
  if (options.awaitThreadId) {
    // Immediately broadcast with ensure so the sidebar shows the thread right away,
    // even if thread/list hasn't caught up yet.
    const ensuredState = await conversationApi.refreshConversationList({
      ensureThreadIds: [options.awaitThreadId]
    })
    if (api !== conversationApi) return
    sendConversationState(ensuredState)
    // In the background, wait for thread/list to converge (include the thread
    // naturally), then broadcast the converged state.
    startConversationListConvergence(options.awaitThreadId, {
      discardStartedObservationOnFailure:
        options.discardStartedObservationOnConvergenceFailure ?? false
    })
  } else {
    const state = await api.refreshConversationList()
    if (api === conversationApi) sendConversationState(state)
  }
}

function broadcastStartedConversation(threadId: string, thread: ObservedStartedThread): void {
  if (!conversationApi) return
  const api = conversationApi
  sendConversationState(api.observeStartedThreadSnapshot(thread))
  void api
    .observeStartedThread(thread)
    .then((state) => {
      if (api === conversationApi) sendConversationState(state)
    })
    .catch((error: unknown) => {
      if (api !== conversationApi) return
      console.error(`failed to publish started thread ${threadId}`, error)
      void broadcastConversationState({ awaitThreadId: threadId })
    })
  startConversationListConvergence(threadId, { discardStartedObservationOnFailure: false })
}

function sendConversationState(
  state: Awaited<ReturnType<ConversationApiService['refreshConversationList']>>
): void {
  for (const window of workbenchScope?.activeWindows() ?? []) {
    if (readyWorkbenchEpoch === workbenchEpoch && !window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, 'codex:conversations-state-change', state)
    }
  }
  composerContextChanges?.notify({ sectionIds: ['chats'] })
}

function startConversationListConvergence(
  threadId: string,
  options: { discardStartedObservationOnFailure: boolean }
): void {
  if (convergingConversationThreadIds.has(threadId)) return
  convergingConversationThreadIds.add(threadId)
  void convergeConversationList(threadId, options)
    .catch((error: unknown) => {
      console.error(`failed to converge thread/list for ${threadId}`, error)
    })
    .finally(() => {
      convergingConversationThreadIds.delete(threadId)
    })
}

async function convergeConversationList(
  awaitThreadId: string,
  options: { discardStartedObservationOnFailure: boolean }
): Promise<void> {
  if (!conversationApi) return
  const api = conversationApi
  const maxAttempts = 8
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await delay(150 * attempt)
    if (api !== conversationApi) return
    if (await api.hasThreadInList(awaitThreadId)) {
      const state = await api.refreshConversationList()
      if (api !== conversationApi) return
      sendConversationState(state)
      return
    }
  }
  console.warn(`thread/list did not include ${awaitThreadId} after ${maxAttempts} attempts`)
  if (!options.discardStartedObservationOnFailure) return
  const state = await api.discardStartedThreadObservation(awaitThreadId)
  if (api === conversationApi) sendConversationState(state)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function preferredWindow(windows: Iterable<BrowserWindow>): BrowserWindow | undefined {
  const available = [...windows].filter((window) => !window.isDestroyed())
  return available.find((window) => window.isFocused()) ?? available[0]
}

function activateWorkspace(link?: string): void {
  let window = preferredWindow(workbenchWindows.values())
  if (!window && authIpc) window = createWindow()
  if (link !== undefined) {
    pendingLinks.queue(link, window?.webContents.id)
    if (window && workbenchScope?.activeWindows().includes(window)) {
      sendToActiveRenderer(window.webContents, 'codex:conversations:navigate')
    }
  }
  if (window?.isMinimized()) window.restore()
  window?.focus()
}

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow(
    createMainWindowOptions({
      preloadPath: join(__dirname, '../preload/index.js'),
      icon
    })
  )
  const contents = mainWindow.webContents
  const ownerWebContentsId = contents.id
  workbenchWindows.set(contents, mainWindow)
  pendingLinks.register(ownerWebContentsId)
  if (rightWorkspaceIpc && readyWorkbenchEpoch === workbenchEpoch && workbenchScope) {
    bindRightWorkspaceWindowLifecycle(mainWindow, rightWorkspaceIpc, workbenchScope.signal)
  }

  mainWindow.on('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.on('will-frame-navigate', (event) => {
    if (event.frame?.url.startsWith(pluginPageScheme + '://')) event.preventDefault()
  })
  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isExternalHttpUrl(details.url)) {
      void shell.openExternal(details.url).catch(() => console.error('failed to open external URL'))
    }
    return { action: 'deny' }
  })
  installWindowContextMenu(mainWindow, Menu)

  mainWindow.on('closed', () => {
    workbenchWindows.delete(contents)
    pendingLinks.take(ownerWebContentsId)
    if (workbenchWindows.size === 0) authService?.cancelPending()
  })
  mainWindow.webContents.once('destroyed', () => {
    pluginPages?.dropWindow(ownerWebContentsId)
    void composerContextSearch?.stopOwnedBy(ownerWebContentsId)
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadURL(createAppRendererUrl())
  }
  return mainWindow
}

app.whenReady().then(async () => {
  if (!profileOwned) {
    app.quit()
    return
  }
  app.setName('DasWork')
  if (app.isPackaged && !app.isDefaultProtocolClient('daswork')) {
    app.setAsDefaultProtocolClient('daswork')
  }
  if (!app.isPackaged) app.dock?.setIcon(icon)
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
  protocol.handle(
    pluginPageScheme,
    (request) => pluginPages?.document(request) ?? new Response(null, { status: 404 })
  )
  registerAppProtocol({
    protocol,
    session: session.defaultSession,
    rendererRoot: join(__dirname, '../renderer'),
    devRendererUrl: is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined,
    enterpriseImage: (url) => pluginCenterService?.enterpriseImage(url),
    netFetch: (url, init) => net.fetch(url, init),
    logger: console
  })
  executionIdentity = new ExecutionIdentity({
    allowLoopback: !app.isPackaged,
    legacyMaintenanceOnly: true
  })
  modelCatalog = new ModelCatalogService({
    allowLoopback: !app.isPackaged,
    verifySession: async () => {
      const result = await authService?.execute('getState', {}, randomUUID())
      return result?.ok === true && result.state.status === 'authenticated'
    }
  })
  const enterpriseNativeResources = app.isPackaged
    ? join(process.resourcesPath, 'enterprise-native')
    : join(app.getAppPath(), 'resources', 'enterprise-native')
  taskService = new TaskService(
    new ThreadOwnerStore(app.getPath('userData'), safeStorage),
    new NativeThreadHost(app.getPath('userData'), process.env, {
      helperPath: join(enterpriseNativeResources, 'credential-helper.mjs'),
      localInferenceCaPath: app.isPackaged
        ? undefined
        : join(app.getAppPath(), '../deployments/daswork/.local/tls/ca.crt'),
      appServerSupervisor: new CodexAppServerSupervisor(
        join(enterpriseNativeResources, 'app-server-supervisor.mjs')
      )
    }),
    executionIdentity,
    async () => {
      const result = await authService?.execute('getState', {}, randomUUID())
      return result?.ok === true && result.state.status === 'authenticated'
    },
    modelCatalog,
    {
      allowLoopback: !app.isPackaged,
      approvedEnvironment: async (id, requestId) =>
        approvedEnvironment(await requireProjectApi().getState(), id, requestId),
      managedAliases: async () => pluginCenterService?.managedAliases() ?? []
    }
  )
  authService = new AuthService({
    baseUrl: process.env.DASWORK_ENTERPRISE_API_BASE_URL,
    sitePublicKey: process.env.DASWORK_DESKTOP_SITE_PUBLIC_KEY,
    installerName: app.isPackaged ? await readInstallerSource(process.execPath) : undefined,
    allowLoopback: !app.isPackaged,
    store: new SessionStore(app.getPath('userData'), safeStorage),
    onSession: (session) => {
      updateWorkbenchSession(session)
      executionIdentity?.updateSession(session)
      taskService?.updateSession(session)
      modelCatalog?.updateSession(session)
    }
  })
  authIpc = registerAuthIpc({
    ipcMain,
    service: authService,
    prepareWorkbench: ensureWorkbenchReady,
    windowForSender: (event) => workbenchWindows.get(event.sender) ?? null,
    devRendererUrl: is.dev ? process.env.ELECTRON_RENDERER_URL : undefined
  })
  createWindow()
  app.on('activate', () => {
    if (workbenchWindows.size === 0) createWindow()
  })
})

async function initializeWorkbench(accountRoot: string, scope: AccountIpcScope): Promise<void> {
  const accountIpc = scope.ipc
  const runtimeConfig = await loadPrimaryRuntimeStartupConfig({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    env: process.env,
    logError: console.error
  })
  const hosts = new GitHostRegistry({
    remoteCodexCommand: runtimeConfig.remoteCodexCommand
  })
  const manager = new GitManager()
  gitHostRegistry = hosts
  const terminalHosts = new CodexHostConnectionRegistry({
    remoteCodexCommand: runtimeConfig.remoteCodexCommand
  })
  codexHostConnectionRegistry = terminalHosts
  const turnDiffStore = new TurnDiffStore(join(accountRoot, 'turn-diffs'))
  const { runtime, readNativeCapabilities, workbenchThread, codexHome, pageSources, projectStore } =
    await createCodexRuntime(
      hosts,
      manager,
      turnDiffStore,
      runtimeConfig,
      accountRoot,
      scope.signal
    )
  codexRuntime = runtime
  const pluginWindow = (owner: number): BrowserWindow => {
    const window = scope.activeWindows().find((candidate) => candidate.webContents.id === owner)
    if (!window) throw Error('PLUGIN_INACTIVE')
    return window
  }
  const pages = new PluginPageHost({
    pageSources,
    native: new NativePluginPages(taskService!, runtime, readNativeCapabilities, workbenchThread),
    resetWorkbench: () => workbenchThread.invalidate(),
    refreshWorkbench: () => workbenchThread.refresh(),
    verifiedReview: (id, version) => verifiedReviewPackage(codexHome, id, version),
    openFile: (input) => rightWorkspaceIpc!.openPluginFile(input),
    actions: pageActions(pluginWindow, dialog, shell),
    automation: pageAutomation(pluginWindow, dialog),
    notify: (owner, event) => {
      const window = scope.activeWindows().find((candidate) => candidate.webContents.id === owner)
      if (window) sendToActiveRenderer(window.webContents, pluginPageChannels.notification, event)
    },
    installed: async (_threadId, signal, cwd) => {
      const result = await requireComposerContextClient().listInstalledPluginsForManagement(
        cwd ? { cwd } : {},
        { signal }
      )
      return result.marketplaces.flatMap((m) => m.plugins)
    },
    invalidated: (owner, ids) => {
      const window = scope.activeWindows().find((candidate) => candidate.webContents.id === owner)
      if (window) sendToActiveRenderer(window.webContents, pluginPageChannels.invalidate, ids)
    }
  })
  pluginPages = pages
  registerPluginPages(accountIpc, pages)
  scope.signal.addEventListener('abort', () => pages.dispose(), { once: true })
  chatImageIpc = registerChatImageIpc({
    ipcMain: accountIpc,
    projectService: requireProjectService(),
    windowForSender: (event) => scope.windowFor(event.sender) ?? null,
    showSaveDialog: (window, fileName) =>
      dialog.showSaveDialog(window, { title: '保存图片', defaultPath: fileName }),
    devRendererUrl: is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  })
  const targetResolver = new GitRepositoryTargetResolver({
    projectService: requireProjectService(),
    gitManager: manager,
    hosts
  })
  const localGit = new LocalGitService({ targetResolver, turnDiffStore })
  localGitWatchBroker = new LocalGitWatchBroker({
    getState: (target) => localGit.getWatchState(target),
    onRepositoryChange: (target, event) =>
      invalidateLocalGitWatchCaches(manager, hosts, target, event)
  })
  const commitMessages = new ManagedGitCommitMessageService(taskService!)
  registerLocalGitIpc(accountIpc, {
    localGit,
    targetResolver,
    commits: new LocalCommitService(localGit, commitMessages.generate),
    pushes: new LocalPushService(localGit),
    watchBroker: localGitWatchBroker,
    generationSignal: scope.signal
  })
  rightWorkspaceIpc = registerRightWorkspaceIpc({
    onVisibility: (owner, id, visible) => pages.setWorkspace(owner, id, visible),
    readBrowserPolicy: browserPolicyReader(requireComposerContextClient()),
    accountRoot,
    ipcMain: accountIpc,
    projectService: requireProjectService(),
    redeemAuthorizedLocalPreview: (token) => artifactPreviewCapabilities.redeem(token),
    issueArtifactComposerAttachment: (input) => artifactComposerAttachments.issue(input),
    artifactPreviewManifest,
    loadPrimaryRuntimeDependencies: () => requirePrimaryRuntimeService().loadDependencies(),
    fileSearchProvider: requireComposerContextClient(),
    terminalBackendFactory: new TerminalBackendFactory(terminalHosts),
    terminalCommand: runtimeConfig.terminalCommand
  })

  electronApp.setAppUserModelId('com.daswork.desktop')
  nativeTheme.themeSource = 'system'

  const onBlur = (): void => manager.handleAppEvent({ type: 'background' })
  const onFocus = (): void => manager.handleAppEvent({ type: 'foreground' })
  app.on('browser-window-blur', onBlur)
  app.on('browser-window-focus', onFocus)

  accountIpc.handle('codex:get-status', () => runtime.getStatus())
  const menuIcons = nativeImage.createFromPath(sidebarMenuIcons)
  accountIpc.handle(
    nativeContextMenuIpcChannels.show,
    createNativeContextMenuHandler(
      Menu,
      (event) => scope.windowFor(event.sender),
      (key) => {
        const column = nativeMenuIcons.findIndex((name) => name === key)
        if (column < 0 || menuIcons.isEmpty()) return undefined
        const mac = process.platform === 'darwin'
        const image = menuIcons
          .crop({
            x: column * 32,
            y: !mac && nativeTheme.shouldUseDarkColors ? 32 : 0,
            width: 32,
            height: 32
          })
          .resize({ width: 16, height: 16 })
        if (mac) image.setTemplateImage(true)
        return image
      }
    )
  )
  accountIpc.handle('codex:list-models', () => runtime.listModels())
  accountIpc.handle('codex:add-local-model', (_, payload: unknown) =>
    runtime.addLocalModel(addLocalModelInputSchema.parse(payload))
  )
  accountIpc.handle('codex:list-mcp-servers', createListMcpServersHandler(requireMcpServerStatus()))
  for (const [channel, handler] of Object.entries(
    createPluginCenterIpcHandlers(requirePluginCenterService())
  )) {
    accountIpc.handle(channel, handler)
  }
  accountIpc.on(pluginCenterIpcChannels.cancelRequest, createPluginCenterCancelRequestHandler())
  accountIpc.handle('codex:set-selected-model', (_, payload: unknown) => {
    const request = codexSetSelectedModelPayloadSchema.parse(payload)
    return runtime.setSelectedModel(request.modelId)
  })
  accountIpc.handle('codex:list-pending-approvals', () => runtime.listPendingApprovals())
  accountIpc.handle('codex:respond-approval', (_, payload: unknown) => {
    const request = codexRespondApprovalPayloadSchema.parse(payload)
    return runtime.respondApproval(request.requestId, request.response)
  })
  accountIpc.handle('codex:snooze-approval-auto-resolution', (_, payload: unknown) => {
    const request = codexSnoozeApprovalAutoResolutionPayloadSchema.parse(payload)
    return runtime.snoozeApprovalAutoResolution(request.requestId)
  })
  accountIpc.handle('codex:open-external-http-url', (_, payload: unknown) => {
    const request = codexOpenExternalHttpUrlPayloadSchema.parse(payload)
    return openExternalHttpUrl(request.url)
  })
  accountIpc.handle(
    'codex:open-local-path',
    createOpenLocalPathHandler((path) => shell.openPath(path))
  )
  accountIpc.handle(
    'codex:reveal-local-path',
    createRevealLocalPathHandler((path) => shell.showItemInFolder(path))
  )
  accountIpc.handle(
    'codex:list-existing-local-paths',
    createListExistingLocalPathsHandler({ stat })
  )
  const pickerDependencies: LocalContextPickerDependencies = {
    choosePickerKind: process.platform === 'darwin' ? undefined : chooseLocalContextPickerKind,
    issueLocalImageCapability: (path, mediaType, identity) =>
      localImageCapabilities.issue(path, mediaType, identity),
    issueLocalPathCapability: (path, kind, identity) =>
      localPathCapabilities.issue(path, kind, identity),
    issueArtifactPreviewCapability: (path, identity) =>
      artifactPreviewCapabilities.issue(path, identity),
    showOpenDialog: (options) => dialog.showOpenDialog(options),
    stat
  }
  accountIpc.handle('codex:pick-local-context', createPickLocalContextHandler(pickerDependencies))
  accountIpc.handle('codex:resolve-dropped-files', (_event, payload: unknown) => {
    const { paths } = sidebarDropPayloadSchema.parse(payload)
    return resolveSelectedPaths(pickerDependencies, paths)
  })
  accountIpc.handle(
    'codex:composer-context:list',
    createListComposerContextHandler(requireComposerContextCatalog())
  )
  accountIpc.handle(
    'codex:composer-context:refresh',
    createRefreshComposerContextHandler(requireComposerContextCatalog())
  )
  accountIpc.handle(
    'codex:composer-context:validate-local-attachments',
    createValidateLocalAttachmentsHandler({ stat })
  )
  accountIpc.handle(
    'codex:composer-context-search:start',
    createStartComposerContextSearchHandler(requireComposerContextSearch())
  )
  accountIpc.handle(
    'codex:composer-context-search:update',
    createUpdateComposerContextSearchHandler(requireComposerContextSearch())
  )
  accountIpc.handle(
    'codex:composer-context-search:stop',
    createStopComposerContextSearchHandler(requireComposerContextSearch())
  )
  accountIpc.handle('codex:follow-ups:get-state', (_, payload: unknown) => {
    const request = followUpGetStatePayloadSchema.parse(payload)
    return requireFollowUpQueue().getState(request.conversationKey)
  })
  accountIpc.handle('codex:follow-ups:enqueue', (_, payload: unknown) => {
    const request = followUpEnqueuePayloadSchema.parse(payload)
    return requireFollowUpQueue().enqueue(
      request.conversationKey,
      request.snapshot,
      request.preferredMode
    )
  })
  accountIpc.handle('codex:follow-ups:edit', (_, payload: unknown) => {
    const request = followUpEditPayloadSchema.parse(payload)
    return requireFollowUpQueue().edit(
      request.conversationKey,
      request.itemId,
      request.replacementSnapshot
    )
  })
  accountIpc.handle('codex:follow-ups:begin-edit', (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().beginEdit(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:commit-edit', (_, payload: unknown) => {
    const request = followUpCommitEditPayloadSchema.parse(payload)
    return requireFollowUpQueue().commitEdit(
      request.conversationKey,
      request.itemId,
      request.replacementSnapshot
    )
  })
  accountIpc.handle('codex:follow-ups:cancel-edit', (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().cancelEdit(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:delete', (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().delete(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:reorder', (_, payload: unknown) => {
    const request = followUpReorderPayloadSchema.parse(payload)
    const position = request.beforeId
      ? { beforeId: request.beforeId }
      : { afterId: request.afterId! }
    return requireFollowUpQueue().reorder(request.conversationKey, request.itemId, position)
  })
  accountIpc.handle('codex:follow-ups:send-now', (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().requestSendNow(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:retry', (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().retry(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:resume', (_, payload: unknown) => {
    const request = followUpConversationActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().resume(request.conversationKey)
  })
  accountIpc.handle('codex:follow-ups:clear', (_, payload: unknown) => {
    const request = followUpConversationActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().clear(request.conversationKey)
  })
  accountIpc.handle('codex:follow-ups:set-default-mode', (_, payload: unknown) => {
    const request = followUpSetDefaultModePayloadSchema.parse(payload)
    return requireFollowUpQueue().setDefaultMode(request.mode)
  })
  accountIpc.handle('codex:follow-ups:prepare-next-turn', async (_, payload: unknown) => {
    const request = followUpClaimNextPayloadSchema.parse(payload)
    const queue = requireFollowUpQueue()
    const message = await queue.materializeQueuedMessage(request.conversationKey, request.itemId)
    return {
      request: {
        conversationKey: request.conversationKey,
        itemId: message.id
      },
      message
    }
  })
  accountIpc.handle('codex:follow-ups:materialize-item', async (_, payload: unknown) => {
    const request = followUpItemActionPayloadSchema.parse(payload)
    return requireFollowUpQueue().materializeItem(request.conversationKey, request.itemId)
  })
  accountIpc.handle('codex:follow-ups:steer-next', async (_, payload: unknown) => {
    const request = followUpClaimNextPayloadSchema.parse(payload)
    return steerQueuedFollowUp(requireFollowUpQueue(), runtime, request)
  })
  accountIpc.handle('codex:follow-ups:steer-item', async (_, payload: unknown) => {
    const request = followUpSteerItemPayloadSchema.parse(payload)
    return steerQueuedFollowUp(requireFollowUpQueue(), runtime, request)
  })
  accountIpc.handle('codex:projects:get-state', () => requireProjectApi().getState())
  accountIpc.handle('codex:projects:pick-workspace-root', async () => {
    const option = await requireProjectApi().pickWorkspaceRoot()
    if (option) await broadcastProjectState()
    return option ?? null
  })
  accountIpc.handle('codex:projects:pick-sources', async () => {
    const paths = await pickWorkspacePaths(true)
    return paths.length ? validateProjectSources(paths) : []
  })
  accountIpc.handle('codex:projects:edit-local', async (_, payload: unknown) => {
    const request = projectEditLocalPayloadSchema.parse(payload)
    const state = await requireProjectApi().editLocalProject(request)
    await broadcastProjectState(state)
    return state
  })
  accountIpc.handle('codex:projects:reveal', async (_, payload: unknown) => {
    const request = projectRevealPayloadSchema.parse(payload)
    const directory = await requireProjectApi().resolveProjectDirectory(request)
    scope.signal.throwIfAborted()
    const error = await shell.openPath(directory)
    if (error) throw new Error('无法打开项目文件夹，请检查文件夹是否可用。')
  })
  accountIpc.handle('codex:projects:create-blank', async (_, payload: unknown) => {
    const request = projectCreateBlankPayloadSchema.parse(payload)
    const result = await requireProjectApi().createBlankProject(
      request.name,
      request.operationId,
      request.icon
    )
    void broadcastProjectState(result.state).catch((error) => {
      console.warn('Blank project was created, but broadcasting project state failed', error)
    })
    return result
  })
  accountIpc.handle('codex:projects:create-local', async (_, payload: unknown) => {
    const request = projectCreateLocalPayloadSchema.parse(payload)
    const result = await requireProjectApi().createLocalProjectWithState(request)
    await broadcastProjectState(result.state)
    return result
  })
  accountIpc.handle('codex:projects:create-remote', async (_, payload: unknown) => {
    const request = projectCreateRemotePayloadSchema.parse(payload)
    const project = await requireProjectApi().createRemoteProject(request)
    await broadcastProjectState()
    return project
  })
  accountIpc.handle('codex:projects:select', async (_, payload: unknown) => {
    const request = projectSelectPayloadSchema.parse(payload)
    const state = await requireProjectApi().selectProject(request)
    await broadcastProjectState(state)
    return state
  })
  accountIpc.handle('codex:projects:remove', async (_, payload: unknown) => {
    const request = projectSelectPayloadSchema.parse(payload)
    const state = await requireProjectApi().removeProject(request)
    await broadcastProjectState(state)
    return state
  })
  accountIpc.handle('codex:projects:rename', async (_, payload: unknown) => {
    const request = projectRenamePayloadSchema.parse(payload)
    const state = await requireProjectApi().renameProject(request)
    await broadcastProjectState(state)
    return state
  })
  accountIpc.handle('codex:projects:get-workspace-recovery', (_, payload: unknown) => {
    const request = workspaceRecoveryPayloadSchema.parse(payload)
    return requireWorkspaceRecovery().inspect(request)
  })
  accountIpc.handle('codex:projects:restore-workspace', async (_, payload: unknown) => {
    const request = workspaceRecoveryPayloadSchema.parse(payload)
    const status = await requireWorkspaceRecovery().restore(request)
    await broadcastProjectState()
    return status
  })
  accountIpc.handle('codex:conversations:get-list', () =>
    requireConversationApi().getConversationList()
  )
  accountIpc.handle('codex:conversations:refresh-list', async () => {
    const api = requireConversationApi()
    const state = await api.refreshConversationList()
    if (api === conversationApi) sendConversationState(state)
    return state
  })
  accountIpc.handle('codex:conversations:get-archived', () =>
    requireConversationApi().getArchivedConversations()
  )
  accountIpc.handle('codex:conversations:search', (event, payload: unknown) => {
    const request = sidebarConversationSearchPayloadSchema.parse(payload)
    return requireConversationApi().searchConversations(
      event.sender.id,
      request.query,
      scope.signal
    )
  })
  registerConversationActions(
    accountIpc,
    new ConversationActions({
      tasks: taskService!,
      store: projectStore,
      signal: scope.signal,
      prepareWorktree: async (id, operationId, recovering) => {
        const git = await targetResolver.resolve({ conversationId: id, threadId: id })
        if (
          git.status !== 'ready' ||
          git.target.hostId !== 'local' ||
          git.target.gitRoot !== git.target.cwd
        )
          throw new Error('请先在本地 Git 仓库根目录中打开会话。')
        return requireWorkspaceRecovery().prepareForkWorktree({
          accountRoot,
          gitRoot: git.target.gitRoot,
          operationId,
          recovering,
          signal: scope.signal
        })
      },
      isRunning: (id) => runtime.getActiveChatRun(id)?.state === 'active',
      changed: async (action, ids, projectState) => {
        scope.signal.throwIfAborted()
        const api = requireConversationApi()
        let cleanupFailed = false
        if (action === 'delete') {
          for (const window of scope.activeWindows()) {
            if (!window.isDestroyed())
              sendToActiveRenderer(window.webContents, 'codex:conversation-actions:deleted', ids)
          }
          const queue = requireFollowUpQueue()
          const workspace = rightWorkspaceIpc
          api.discardDeletedConversations(ids)
          const cleaned = await Promise.allSettled(
            ids.flatMap((id) => {
              runtime.discardConversationRun(id)
              return [
                turnDiffStore.discardThread(id),
                workspace?.terminalManager.closeForConversation(id),
                Promise.resolve().then(() => workspace?.archiveConversation(id)),
                queue.setArchived(id, true).then(() => queue.clear(id))
              ]
            })
          )
          cleanupFailed = cleaned.some((item) => item.status === 'rejected')
          if (cleanupFailed) console.warn('[conversation-actions] DELETE_CACHE_CLEANUP_INCOMPLETE')
        }
        scope.signal.throwIfAborted()
        // Cleanup can overlap newer project edits. Publish the latest committed state.
        if (projectState) await broadcastProjectState(undefined, 'refresh')
        const state = await api.refreshConversationList(
          action === 'fork' ? { ensureThreadIds: ids } : {}
        )
        if (api === conversationApi) sendConversationState(state)
        if (cleanupFailed) throw new Error('会话已删除，部分本机缓存未能清理，请重新打开工作台。')
      }
    })
  )
  const links = new ConversationLinks(accountRoot, (id) =>
    requireConversationApi().readLinkTarget(id)
  )
  accountIpc.handle('codex:conversations:open-window', async (event, payload: unknown) => {
    const link = await links.forTarget(payload)
    scope.requireSender(event)
    const window = createWindow()
    pendingLinks.queue(link, window.webContents.id)
  })
  accountIpc.handle('codex:conversations:copy-link', async (event, payload: unknown) => {
    const link = await links.forTarget(payload)
    scope.requireSender(event)
    clipboard.writeText(link)
  })
  accountIpc.handle('codex:conversations:take-navigation', (event) => {
    const link = pendingLinks.take(event.sender.id)
    return link === undefined ? null : links.resolve(link)
  })
  accountIpc.handle('codex:conversations:open', (_, payload: unknown) => {
    const request = sidebarConversationOpenPayloadSchema.parse(payload)
    return requireConversationApi().openConversation(request)
  })
  accountIpc.handle('codex:conversations:get-goal', (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    return requireConversationApi().getConversationGoal(request.conversationId)
  })
  accountIpc.handle('codex:conversations:set-goal', async (_, payload: unknown) => {
    const request = sidebarConversationGoalSetPayloadSchema.parse(payload)
    const activeGoal = await codexRuntime?.setThreadGoalOnActiveSession(
      request.conversationId,
      request.objective
    )
    if (activeGoal) return activeGoal
    throw new Error('目标只能通过当前对话的连续会话设置')
  })
  accountIpc.handle('codex:conversations:clear-goal', async (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    const clearedOnActiveSession = await codexRuntime?.clearThreadGoalOnActiveSession(
      request.conversationId
    )
    if (clearedOnActiveSession !== undefined) return clearedOnActiveSession
    return requireConversationApi().clearConversationGoal(request.conversationId)
  })
  accountIpc.handle('codex:conversations:archive', async (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    const api = requireConversationApi()
    const state = await api.archiveConversation(request)
    if (api === conversationApi) sendConversationState(state)
    return state
  })
  accountIpc.handle('codex:conversations:archive-batch', async (_, payload: unknown) => {
    const request = sidebarBatchArchivePayloadSchema.parse(payload)
    const api = requireConversationApi()
    const result = await api.archiveConversations(request.conversationIds, scope.signal)
    if (api === conversationApi) sendConversationState(result.state)
    return result
  })
  accountIpc.handle('codex:conversations:unarchive', async (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    const api = requireConversationApi()
    const state = await api.unarchiveConversation(request)
    if (api === conversationApi) {
      sendConversationState(state)
      await requireFollowUpQueue().setArchived(request.conversationId, false)
    }
    return state
  })
  accountIpc.handle('codex:conversations:rename', async (_, payload: unknown) => {
    const request = sidebarConversationRenamePayloadSchema.parse(payload)
    const api = requireConversationApi()
    const state = await api.renameConversation(request)
    if (api === conversationApi) sendConversationState(state)
    return state
  })
  accountIpc.handle('codex:conversations:interrupt', async (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    if (runtime.getActiveChatRun(request.conversationId)?.state === 'active') {
      runtime.interruptConversation(request.conversationId)
      return runtime.waitForConversationSettlement(request.conversationId)
    }
    await taskService!.stopWorkbenchThread(request.conversationId)
  })
  accountIpc.handle('codex:conversations:get-preferences', () =>
    requireConversationApi().getPreferences()
  )
  accountIpc.handle('codex:conversations:set-preferences', async (_, payload: unknown) => {
    const request = sidebarPreferencesPatchSchema.parse(payload)
    const api = requireConversationApi()
    const preferences = await api.setPreferences(request)
    if (api === conversationApi && readyWorkbenchEpoch === workbenchEpoch) {
      for (const window of scope.activeWindows()) {
        sendToActiveRenderer(window.webContents, 'codex:sidebar-preferences-change', preferences)
      }
    }
    return preferences
  })
  accountIpc.on('codex-chat:port-detached', (event, payload: unknown) => {
    const request = codexChatPortDetachedPayloadSchema.parse(payload)
    runtime.handleChatStreamPortClosed(request.chatId, `${event.sender.id}:${request.streamId}`)
  })
  accountIpc.on('codex-chat:start', (event, payload: unknown) => {
    const port = event.ports[0]
    if (!port) return
    const { request, streamId } = codexChatStartPayloadSchema.parse(payload)
    const ownerId = event.sender.id
    const subscriberId = `${ownerId}:${streamId}`
    port.once('close', () => {
      runtime.handleChatStreamPortClosed(request.chatId, subscriberId)
    })
    void runtime
      .startChatStream(
        request,
        port,
        {
          browserWorkspace: rightWorkspaceIpc?.browserForOwner(ownerId),
          ownerWebContentsId: ownerId,
          onRunStarted: ({ conversationId, threadId, runId }) => {
            if (scope.signal.aborted) return
            rightWorkspaceIpc?.terminalManager.bindConversationOwner(request.chatId, ownerId)
            for (const window of scope.activeWindows()) {
              if (window.webContents !== event.sender)
                sendToActiveRenderer(window.webContents, 'codex:conversations:run-started', {
                  conversationId,
                  threadId,
                  runId
                })
            }
          },
          onThreadIdAvailable: async (threadId, thread) => {
            if (scope.signal.aborted) return
            if (thread?.originConversationId) {
              await requireFollowUpQueue().migrateConversationKey(
                thread.originConversationId,
                threadId
              )
              if (scope.signal.aborted) return
            }
            if (thread) {
              broadcastStartedConversation(threadId, thread)
              return
            }
            void broadcastConversationState({ awaitThreadId: threadId })
          },
          onTerminal: (terminal) => {
            if (scope.windowFor(event.sender))
              sendToActiveRenderer(event.sender, 'codex-chat:terminal', { streamId, terminal })
          }
        },
        subscriberId
      )
      .then((result) =>
        scope.signal.aborted
          ? undefined
          : broadcastConversationState({
              awaitThreadId: result.threadId,
              discardStartedObservationOnConvergenceFailure: true
            })
      )
      .catch((error: unknown) => {
        console.error('failed to complete codex chat stream', error)
      })
      .finally(() => {
        broadcastStatus()
      })
    broadcastStatus()
  })
  accountIpc.on('codex-chat:attach', (event, payload: unknown) => {
    const port = event.ports[0]
    if (!port) return
    const { conversationId, streamId, runId, afterSequence } =
      codexChatAttachPayloadSchema.parse(payload)
    const subscriberId = `${event.sender.id}:${streamId}`
    port.once('close', () => runtime.handleChatStreamPortClosed(conversationId, subscriberId))
    const attachResult = runtime.attachChatStream(
      conversationId,
      subscriberId,
      port,
      runId,
      afterSequence
    )
    if (attachResult.status !== 'attached') {
      port.start()
      port.postMessage({ type: 'error', error: chatAttachFailure(attachResult) })
      port.close()
    }
  })
  accountIpc.handle('codex-chat:has-active-run', (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    return runtime.hasActiveChatStream(request.conversationId)
  })
  accountIpc.handle('codex-chat:get-active-run', (_, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    return runtime.getActiveChatRun(request.conversationId) ?? null
  })
  accountIpc.handle('codex-chat:get-active-runs', () => runtime.getActiveChatRuns())
  accountIpc.handle('codex-chat:get-active-snapshot', (event, payload: unknown) => {
    const request = sidebarConversationActionPayloadSchema.parse(payload)
    return runtime.getActiveChatSnapshot(request.conversationId, event.sender.id) ?? null
  })

  for (const window of workbenchWindows.values()) {
    bindRightWorkspaceWindowLifecycle(window, rightWorkspaceIpc, scope.signal)
  }
  const offRequest = runtime.onApprovalRequest((request) => {
    for (const window of scope.activeWindows())
      sendToActiveRenderer(window.webContents, 'codex:approval-request', request)
  })
  const offSettled = runtime.onApprovalSettled((requestId) => {
    for (const window of scope.activeWindows())
      sendToActiveRenderer(window.webContents, 'codex:approval-settled', requestId)
  })
  removeWorkbenchWindowListeners = () => {
    offRequest()
    offSettled()
    app.removeListener('browser-window-blur', onBlur)
    app.removeListener('browser-window-focus', onFocus)
  }
}

function usableSession(session: PrivateSession | null): session is PrivateSession {
  return (
    !!session &&
    session.purpose === 'NORMAL' &&
    session.user.state === 'ACTIVE' &&
    Date.parse(session.expiresAt) > Date.now()
  )
}

function sessionIdentity(session: PrivateSession | null): string | null {
  return session && session.purpose === 'NORMAL' && session.user.state === 'ACTIVE'
    ? JSON.stringify([
        session.baseUrl,
        session.enterpriseId,
        session.user.id,
        session.sessionRef,
        session.expiresAt
      ])
    : null
}

function updateWorkbenchSession(session: PrivateSession | null): void {
  const previous = sessionIdentity(workbenchSession)
  const changed = previous !== sessionIdentity(session)
  workbenchSession = session
  if (!changed) return
  clearTimeout(workbenchExpiryTimer)
  workbenchExpiryTimer = undefined
  workbenchEpoch++
  readyWorkbenchEpoch = undefined
  const scope = workbenchScope
  scope?.dispose()
  if (previous !== null) {
    pendingLinks.clear()
    // Never carry a secondary window's Renderer state into another account.
    const retained = preferredWindow(workbenchWindows.values())
    const multiple = workbenchWindows.size > 1
    for (const window of workbenchWindows.values()) {
      if (window !== retained && !window.isDestroyed()) window.destroy()
    }
    if (multiple && retained && !session) retained.reload()
  }
  // Close native views immediately; finish old operations before another account can initialize.
  rightWorkspaceIpc?.dispose()
  workbenchQueue = workbenchQueue
    .catch(() => undefined)
    .then(async () => {
      await stopWorkbench()
      await scope?.drain()
    })
  if (usableSession(session)) {
    const epoch = workbenchEpoch
    const expire = (): void => {
      if (epoch !== workbenchEpoch) return
      const remaining = Date.parse(session.expiresAt) - Date.now()
      if (remaining > 0) {
        workbenchExpiryTimer = setTimeout(expire, Math.min(remaining, 2_147_483_647))
        workbenchExpiryTimer.unref()
        return
      }
      updateWorkbenchSession(null)
      taskService?.updateSession(null)
      modelCatalog?.updateSession(null)
      executionIdentity?.updateSession(null)
      void authService?.execute('getState', {}, randomUUID()).catch(() => undefined)
    }
    expire()
  }
}

async function ensureWorkbenchReady(): Promise<void> {
  const epoch = workbenchEpoch
  const current = (): boolean => epoch === workbenchEpoch && usableSession(workbenchSession)
  const operation = workbenchQueue
    .catch(() => undefined)
    .then(async () => {
      if (!current()) throw new Error('账户会话已变化，请重新登录。')
      if (readyWorkbenchEpoch === epoch) return
      const root = workbenchProfilePath(app.getPath('userData'), workbenchSession!)
      await mkdir(root, { recursive: true, mode: 0o700 })
      if (!current()) throw new Error('账户会话已变化，请重新登录。')
      const scope = new AccountIpcScope({
        ipcMain,
        windows: workbenchWindows,
        isCurrent: current,
        devRendererUrl: is.dev ? process.env.ELECTRON_RENDERER_URL : undefined
      })
      workbenchScope = scope
      artifactPreviewManifest = new ArtifactPreviewSourceManifest(
        join(root, 'artifact-preview-sources.json')
      )
      try {
        await initializeWorkbench(root, scope)
        if (!current()) throw new Error('账户会话已变化，请重新登录。')
        readyWorkbenchEpoch = epoch
      } catch (error) {
        scope.dispose()
        await stopWorkbench()
        console.error('[workbench] initialization failed', error)
        throw new Error('工作台暂时无法初始化，请重试。')
      }
    })
  workbenchQueue = operation
  await operation
}

async function stopWorkbench(): Promise<void> {
  readyWorkbenchEpoch = undefined
  pluginCenterService?.dispose()
  pluginPages = undefined
  workbenchScope?.dispose()
  workbenchScope = undefined
  removeWorkbenchWindowListeners?.()
  removeWorkbenchWindowListeners = undefined
  localGitWatchBroker?.dispose()
  rightWorkspaceIpc?.dispose()
  chatImageIpc?.dispose()
  composerContextChanges?.dispose()
  await composerContextSearch?.shutdown()
  await Promise.allSettled([
    codexRuntime?.stop(),
    composerContextClient?.shutdown(),
    gitHostRegistry?.shutdown(),
    codexHostConnectionRegistry?.shutdown(),
    primaryRuntimeUpdateCoordinator?.stop()
  ])
  primaryRuntimeService?.dispose()
  await dasWorkAppToolsPipe?.shutdown()
  await codexAppServerConnection?.shutdown()
  codexRuntime = undefined
  projectApi = undefined
  projectService = undefined
  workspaceRecovery = undefined
  conversationApi = undefined
  composerContextCatalog = undefined
  composerContextSearch = undefined
  composerContextChanges = undefined
  composerContextClient = undefined
  mcpServerStatus = undefined
  pluginCenterService = undefined
  followUpQueue = undefined
  localGitWatchBroker = undefined
  rightWorkspaceIpc = undefined
  chatImageIpc = undefined
  primaryRuntimeService = undefined
  primaryRuntimeUpdateCoordinator = undefined
  dasWorkAppToolsPipe = undefined
  codexAppServerConnection = undefined
  gitHostRegistry = undefined
  codexHostConnectionRegistry = undefined
  localImageCapabilities = new LocalImageCapabilityStore()
  localPathCapabilities = new LocalPathCapabilityStore()
  artifactPreviewCapabilities = new ArtifactPreviewCapabilityStore()
  artifactComposerAttachments = new ArtifactComposerAttachmentStore()
  convergingConversationThreadIds.clear()
}

function chatAttachFailure(result: Exclude<CodexChatAttachResult, { status: 'attached' }>): {
  code: Exclude<CodexChatAttachResult['status'], 'attached'>
  message: string
} {
  switch (result.status) {
    case 'run-unavailable':
      return { code: result.status, message: '任务运行已结束，无法恢复连接。' }
    case 'run-mismatch':
      return { code: result.status, message: '恢复的数据流不属于当前任务，请重新打开任务。' }
    case 'journal-unavailable':
      return {
        code: result.status,
        message: '恢复日志已超出可补发范围，请等待任务结束后重新打开任务。'
      }
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on(
  'before-quit',
  createBeforeQuitHandler({
    shutdown: async () => {
      authIpc?.dispose()
      await authService?.shutdown()
      await workbenchQueue.catch(() => undefined)
      await stopWorkbench()
      await taskService?.shutdown()
      await modelCatalog?.shutdown()
      await executionIdentity?.shutdown()
    },
    quit: () => app.quit(),
    onError: (error) => console.error('[app-shutdown] cleanup failed', error)
  })
)
