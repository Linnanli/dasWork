import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import { readPluginHooks } from './PluginHooks'
import { realpath, rm as removeDirectory } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  PLUGIN_CENTER_API_VERSION,
  PLUGIN_CENTER_DISPLAY_TEXT_MAX_LENGTH,
  PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES,
  pluginCenterAddMarketplaceResultSchema,
  pluginCenterGetAppToolsResultSchema,
  pluginCenterGetPluginDetailResultSchema,
  pluginCenterGetRecommendedSkillsResultSchema,
  pluginCenterGetSkillContentsResultSchema,
  pluginCenterInstalledPluginsResultSchema,
  pluginCenterMutationResultSchema,
  pluginCenterSnapshotResultSchema,
  type PluginCenterChangeMarketplaceRequest,
  type PluginCenterTrustPluginHooksRequest,
  type PluginCenterAddMarketplaceRequest,
  type PluginCenterAddMarketplaceResult,
  type PluginCenterApp,
  type PluginCenterAppToolRestriction,
  type PluginCenterAppToolSummary,
  type PluginCenterChangedSection,
  type PluginCenterConfigRestrictionSource,
  type PluginCenterGetAppToolsRequest,
  type PluginCenterGetAppToolsResult,
  type PluginCenterGetPluginDetailRequest,
  type PluginCenterGetPluginDetailResult,
  type PluginCenterGetRecommendedSkillsRequest,
  type PluginCenterGetRecommendedSkillsResult,
  type PluginCenterGetSkillContentsRequest,
  type PluginCenterGetSkillContentsResult,
  type PluginCenterUninstallSkillRequest,
  type PluginCenterHttpMcpServer,
  type PluginCenterManageConnectorRequest,
  type PluginCenterLoginMcpServerRequest,
  type PluginCenterInstalledPluginsRequest,
  type PluginCenterInstalledPluginsResult,
  type PluginCenterInstallLocalPluginRequest,
  type PluginCenterMcpServerInput,
  type PluginCenterMutationResult,
  type PluginCenterPrimaryRuntimeResult,
  type PluginCenterPrimaryRuntimeStatus,
  type PluginCenterPlugin,
  type PluginCenterPluginDetail,
  type PluginCenterPluginMcpServer,
  type PluginCenterRequestContext,
  type PluginCenterSkill,
  type PluginCenterSnapshot,
  type PluginCenterSnapshotSection,
  type PluginCenterSnapshotRequest,
  type PluginCenterSnapshotResult,
  type PluginCenterStdioMcpServer,
  type PluginCenterUpsertMcpServerRequest
} from '../../shared/pluginCenterApi'
import { toAppMediaUrl } from '../localMediaProtocol'
import { RecommendedSkillsService } from './RecommendedSkillsService'
import {
  LOCAL_MARKETPLACE,
  HUB,
  ManagedPluginMarketplace,
  PackageError,
  stagePlugin,
  confirmPlugin,
  type StagedPlugin
} from './ManagedPluginPackages'
import type {
  MarketListInput,
  MarketListResult,
  MarketDetailInput,
  MarketDetailResult,
  MarketActionInput,
  MarketActionResult
} from '../../shared/enterpriseMarketApi'
import type { EnterpriseMarket } from './enterprise/EnterpriseMarket'
import { enterpriseReference, isHubPlugin } from './enterprise/MarketReferences'
import { PluginMcpOAuth } from './PluginMcpOAuth'
import type { PluginInstallPrompts } from './PluginInstallPrompts'

type JsonRecord = Record<string, unknown>
type PluginChange = 'disabled' | 'enabled' | 'installed' | 'uninstalled' | 'updated'

/**
 * A deliberately narrow view of the provider client.  The renderer never gets
 * this object, raw config, config paths, or arbitrary JSON-RPC access.
 */
export type PluginCenterProvider = {
  listPluginCatalog(
    input: { cwd?: string; forceRefetch?: boolean },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  listInstalledPluginsForManagement?(
    input: { cwd?: string },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  readPluginDetailsForManagement?(input: { cwd?: string; forceRefetch?: boolean }): Promise<unknown>
  readPluginDetailForManagement?(
    input: {
      marketplacePath?: string
      remoteMarketplaceName?: string
      pluginName: string
    },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  readSkillFileContents?(
    input: { path: string; maxBytes?: number },
    context?: PluginCenterExecutionContext
  ): Promise<string>
  readRemotePluginSkillContents?(
    input: {
      remoteMarketplaceName: string
      remotePluginId: string
      skillName: string
      maxBytes?: number
    },
    context?: PluginCenterExecutionContext
  ): Promise<string | null>
  listSkillsForManagement(
    input: { cwd?: string; forceReload?: boolean },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  readAppsForManagement?(
    input: {
      appIds: string[]
      threadId?: string
      includeTools?: boolean
    },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  listAppsForManagement(
    input?: { forceRefetch?: boolean },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  readConfigForManagement?(
    input: { cwd?: string },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  readMcpManagementSnapshot(
    input: { cwd?: string },
    context?: PluginCenterExecutionContext
  ): Promise<unknown>
  installPlugin(input: {
    marketplacePath?: string | null
    remoteMarketplaceName?: string | null
    installAttemptId?: string | null
    pluginName: string
  }): Promise<unknown>
  uninstallPlugin(input: { pluginId: string }): Promise<unknown>
  setPluginEnabled(input: { cwd?: string; pluginId: string; enabled: boolean }): Promise<unknown>
  setSkillEnabled(input: {
    path?: string | null
    name?: string | null
    enabled: boolean
  }): Promise<unknown>
  setAppEnabled(input: { cwd?: string; appId: string; enabled: boolean }): Promise<unknown>
  loginMcpServer?: CodexContextCatalogClient['loginMcpServer']
  setMcpServerEnabled(input: {
    pluginId?: string
    cwd?: string
    serverName: string
    enabled: boolean
  }): Promise<unknown>
  upsertMcpServer(input: { cwd?: string; serverName: string; value: unknown }): Promise<unknown>
  removeMcpServer(input: { cwd?: string; serverName: string }): Promise<unknown>
  addMarketplace(input: {
    source: string
    refName?: string
    sparsePaths?: string[]
  }): Promise<unknown>
} & Partial<
  Pick<
    CodexContextCatalogClient,
    'removeMarketplace' | 'upgradeMarketplace' | 'listPluginHooks' | 'trustPluginHooks'
  >
>

type McpRawSnapshot = {
  config: JsonRecord
  userConfig: JsonRecord
  origins: JsonRecord
  servers: unknown[]
}

type ConfigReadSnapshot = {
  config: JsonRecord
  origins: JsonRecord
}

type SnapshotCapability = NonNullable<PluginCenterSnapshot['capabilities']>[keyof NonNullable<
  PluginCenterSnapshot['capabilities']
>]

type SafeResult<T> =
  | { ok: true; value: T }
  | { ok: false; restriction: SnapshotCapability['restriction'] }

type PluginCenterPerformanceLogger = (
  event: string,
  details: Record<string, string | number | boolean | undefined>
) => void

/** Main-owned control surface; no feed configuration or Runtime paths cross this boundary. */
export type PluginCenterPrimaryRuntimeController = {
  getUserStatus(): Promise<PluginCenterPrimaryRuntimeStatus>
  installOrRepair(): Promise<unknown>
  runUpdateNow(): Promise<unknown>
  cancelInstall(): Promise<void>
}

type SnapshotReadName =
  | 'plugin/list'
  | 'plugin/installed'
  | 'plugin-details'
  | 'skills/list'
  | 'recommended-skills'
  | 'app/list'
  | 'mcp'
type CachedReadName = 'catalog' | 'installed'

type SharedRequestEntry<T> = {
  key: string
  promise: Promise<T>
  pending: boolean
  ownerController?: AbortController
  consumers: Set<symbol>
}

type SharedCacheEntry<T> = SharedRequestEntry<T> & {
  freshUntil: number
  gcAt: number
  retainedByPrewarm: boolean
  value?: T
}

type SharedPluginDetailCacheEntry = SharedRequestEntry<PluginCenterPluginDetail> & {
  expiresAt: number
}

export type PluginCenterExecutionContext = {
  readonly signal?: AbortSignal
  readonly retainCacheOwner?: boolean
}

class PluginCenterAbortError extends Error {
  constructor() {
    super('Plugin Center request was cancelled')
    this.name = 'AbortError'
  }
}

type CacheFreshness<T> = number | ((value: T) => number)

type PluginCatalogCacheValue = {
  catalog: unknown
  degraded: boolean
  lastCompleteCatalog?: unknown
}

type PluginLocator = {
  plugin: JsonRecord
  marketplace: JsonRecord
  pluginName: string
  remotePluginId?: string
  marketplaceName: string
  marketplacePath?: string
  remoteMarketplaceName?: string
}

type PluginLocatorResult =
  | { status: 'ready'; locator: PluginLocator }
  | { status: 'missing'; missingReason: 'not_found' | 'ambiguous' }

function pluginReadOrInstallRequestName(locator: PluginLocator): string {
  return locator.remotePluginId ?? locator.pluginName
}

function pluginUninstallRequestId(locator: PluginLocator): string {
  return locator.remotePluginId ?? (stringValue(locator.plugin.id) || locator.pluginName)
}

const ALL_SNAPSHOT_SECTIONS: PluginCenterSnapshotSection[] = ['plugins', 'skills', 'apps', 'mcp']
const CATALOG_CACHE_FRESH_MS = 6 * 60 * 60 * 1_000
const INSTALLED_CACHE_FRESH_MS = 60_000
const SHARED_CACHE_GC_MS = 5 * 60_000
const MAX_CATALOG_CWD_KEYS = 3
const REMOTE_PLUGIN_MARKETPLACE_NAME = 'openai-curated-remote'
const LEGACY_REMOTE_PLUGIN_MARKETPLACE_NAME = 'openai-curated'
const OFFICIAL_LOCAL_MARKETPLACE_NAMES = new Set(['officecli', 'openai-bundled'])
const REMOTE_CATALOG_FALLBACK_MESSAGE =
  '远程插件市场暂时不可用，正在显示最近一次成功加载的目录。请稍后刷新重试。'
const REMOTE_CATALOG_LOCAL_ONLY_MESSAGE =
  '远程插件市场暂时不可用，当前仅显示本地插件。请稍后刷新重试。'

/**
 * Translates the app-server catalog into the safe, product-facing Plugin
 * Center DTO. Mutations are serialized per target so repeated writes cannot
 * race each other.
 */
export class PluginCenterService {
  private readonly oauth = new PluginMcpOAuth()
  private readonly mutationQueues = new Map<string, Promise<unknown>>()
  private readonly pluginDetailCache = new Map<
    string,
    { expiresAt: number; promise: Promise<unknown[]> }
  >()
  private readonly singlePluginDetailCache = new Map<string, SharedPluginDetailCacheEntry>()
  private readonly catalogCache = new Map<string, SharedCacheEntry<PluginCatalogCacheValue>>()
  private readonly installedCache = new Map<string, SharedCacheEntry<PluginCenterPlugin[]>>()
  private snapshotRequestSequence = 0

  constructor(
    private readonly dependencies: {
      provider: PluginCenterProvider
      defaultCwd: () => string | undefined
      now?: () => Date
      nowMs?: () => number
      logger?: PluginCenterPerformanceLogger
      removeSkillDirectory?: (path: string) => Promise<void>
      enterprise?: EnterpriseMarket
      recommendedSkills?: RecommendedSkillsService
      codexHome?: string
      installPrompts?: PluginInstallPrompts
      managed?: import('./ManagedConnectors').ManagedConnectors
      openOAuthUrl?: (url: string) => Promise<void>
      onMcpInvalidated?: (name: string) => void
      onPluginInvalidated?: (pluginId: string, reason: PluginChange) => void
      isInternalPlugin?: (plugin: { id: string; name?: string; marketplaceId?: string }) => boolean
      primaryRuntime?: PluginCenterPrimaryRuntimeController
    }
  ) {}

  private canUsePlugin(id?: string): boolean {
    return (
      !id ||
      !isHubPlugin(id) ||
      this.dependencies.enterprise?.policy.references().allowsPlugin(id) === true
    )
  }

  private canReadSkill(path: string, pluginId?: string): boolean {
    const input = { type: 'skill', path }
    if (!enterpriseReference(input)) return this.canUsePlugin(pluginId)
    const allowed = this.dependencies.enterprise?.policy.references()
    return (pluginId ? allowed?.allowsPluginSkill(path, pluginId) : allowed?.allows(input)) === true
  }

  enterpriseChanged(id?: string): void {
    this.invalidateCatalogCaches()
    if (id) this.notifyPluginChange(id, this.canUsePlugin(id) ? 'updated' : 'disabled')
  }

  enterpriseImage(url: string): Promise<Response> | undefined {
    return this.dependencies.enterprise?.client.serve(url)
  }

  async listEnterpriseMarket(
    input: MarketListInput,
    context?: PluginCenterExecutionContext
  ): Promise<MarketListResult> {
    const market = this.dependencies.enterprise
    if (this.disposed || !market) return { ok: false, message: '请先登录企业账号。' }
    return market.list(input, context?.signal)
  }

  async getEnterpriseDetail(
    input: MarketDetailInput,
    context?: PluginCenterExecutionContext
  ): Promise<MarketDetailResult> {
    const market = this.dependencies.enterprise
    if (this.disposed || !market) return { ok: false, message: '请先登录企业账号。' }
    return market.detail(input, context?.signal)
  }

  async changeEnterpriseItem(input: MarketActionInput): Promise<MarketActionResult> {
    const market = this.dependencies.enterprise
    if (this.disposed || !market) return { ok: false, message: '请先登录企业账号。' }
    return market.act(input)
  }

  async getPrimaryRuntimeStatus(_input: unknown): Promise<PluginCenterPrimaryRuntimeResult> {
    void _input
    return {
      version: PLUGIN_CENTER_API_VERSION,
      runtime: await this.primaryRuntimeStatus()
    }
  }

  async installOrRepairPrimaryRuntime(_input: unknown): Promise<PluginCenterPrimaryRuntimeResult> {
    void _input
    const runtime = this.dependencies.primaryRuntime
    if (runtime) await runtime.installOrRepair().catch(() => undefined)
    return this.getPrimaryRuntimeStatus(undefined)
  }

  async runPrimaryRuntimeUpdate(_input: unknown): Promise<PluginCenterPrimaryRuntimeResult> {
    void _input
    const runtime = this.dependencies.primaryRuntime
    if (runtime) await runtime.runUpdateNow().catch(() => undefined)
    return this.getPrimaryRuntimeStatus(undefined)
  }

  async cancelPrimaryRuntime(_input: unknown): Promise<PluginCenterPrimaryRuntimeResult> {
    void _input
    await this.dependencies.primaryRuntime?.cancelInstall()
    return this.getPrimaryRuntimeStatus(undefined)
  }

  async getSnapshot(
    input: PluginCenterSnapshotRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterSnapshotResult> {
    const requestId = ++this.snapshotRequestSequence
    const snapshotStartedAt = this.nowMs()
    const cwd = this.cwdFor(input)
    const sections = new Set(input.sections ?? ALL_SNAPSHOT_SECTIONS)
    const includePlugins = sections.has('plugins')
    const includeSkills = sections.has('skills')
    const includeApps = sections.has('apps')
    const includeMcp = sections.has('mcp')
    const isManagedSkillList = input.skillListMode === 'manage'
    const needsManagedRecommendedSkills = isManagedSkillList && includeSkills
    const includePluginDetails =
      !isManagedSkillList &&
      (input.includePluginDetails ?? (input.sections === undefined || includeSkills))
    this.logPerformance('snapshot:start', {
      requestId,
      sections: [...sections].join(','),
      includePluginDetails,
      forceRefresh: input.forceRefresh === true,
      hasCwd: Boolean(cwd),
      hasThreadId: Boolean(input.threadId)
    })
    const [
      catalogResult,
      installedResult,
      catalogPluginDetails,
      skillsResult,
      recommendedSkillsResult,
      appsResult,
      mcpResult
    ] = await Promise.all([
      includePlugins
        ? this.readSnapshotSection(requestId, 'plugin/list', () =>
            this.readPluginCatalog(cwd, input.forceRefresh === true, requestId, context)
          )
        : Promise.resolve({ ok: true, value: {} } satisfies SafeResult<unknown>),
      includePlugins
        ? this.readSnapshotSection(requestId, 'plugin/installed', () =>
            this.readInstalledPlugins(cwd, input.forceRefresh === true, requestId, context)
          )
        : Promise.resolve({ ok: true, value: [] } satisfies SafeResult<PluginCenterPlugin[]>),
      includePluginDetails && this.dependencies.provider.readPluginDetailsForManagement
        ? this.readSnapshotSection(requestId, 'plugin-details', () =>
            this.readCachedPluginDetails(cwd, input.forceRefresh, requestId)
          )
        : Promise.resolve({ ok: true, value: [] } satisfies SafeResult<unknown[]>),
      includeSkills
        ? this.readSnapshotSection(requestId, 'skills/list', () =>
            this.dependencies.provider.listSkillsForManagement(
              {
                cwd,
                forceReload: input.forceRefresh
              },
              ...pluginCenterProviderContextArgs(context)
            )
          )
        : Promise.resolve({ ok: true, value: [] } satisfies SafeResult<unknown>),
      needsManagedRecommendedSkills && this.dependencies.recommendedSkills
        ? this.readSnapshotSection(requestId, 'recommended-skills', () =>
            this.dependencies.recommendedSkills!.getRecommendedSkills(input.forceRefresh === true)
          )
        : Promise.resolve({
            ok: true,
            value: null
          } satisfies SafeResult<PluginCenterGetRecommendedSkillsResult | null>),
      includeApps
        ? this.readSnapshotSection(requestId, 'app/list', () =>
            this.dependencies.provider.listAppsForManagement(
              { forceRefetch: input.forceRefresh },
              ...pluginCenterProviderContextArgs(context)
            )
          )
        : Promise.resolve({ ok: true, value: [] } satisfies SafeResult<unknown>),
      includeMcp
        ? this.readSnapshotSection(requestId, 'mcp', () =>
            this.dependencies.provider.readMcpManagementSnapshot(
              {
                cwd
              },
              ...pluginCenterProviderContextArgs(context)
            )
          )
        : Promise.resolve({ ok: true, value: {} } satisfies SafeResult<unknown>)
    ])
    const catalog = catalogResult.ok ? objectValue(catalogResult.value) : {}
    const mcp = mcpResult.ok
      ? normalizeMcpSnapshot(mcpResult.value)
      : { config: {}, userConfig: {}, origins: {}, servers: [] }
    const pluginDetails = arrayValue(
      catalogResult.ok && catalogPluginDetails.ok ? catalogPluginDetails.value : []
    ).filter((detail) => !isHubPlugin(stringValue(objectValue(objectValue(detail).summary).id)))
    let recommendedSkills: PluginCenterGetRecommendedSkillsResult['skills'] | null = null
    if (needsManagedRecommendedSkills && recommendedSkillsResult.ok) {
      const recommendedCatalog = recommendedSkillsResult.value
      if (recommendedCatalog !== null && !recommendedCatalog.error) {
        recommendedSkills = recommendedCatalog.skills
      }
    }
    const rawSkills = skillsResult.ok ? skillsResult.value : []
    const skills = isManagedSkillList
      ? preferredManagedRawSkills(rawSkills, recommendedSkills)
      : rawSkills
    const plugins = mergePluginsWithInstalled(
      normalizePlugins(catalog, pluginDetails),
      installedResult.ok ? installedResult.value : []
    ).filter((plugin) => !this.isInternalPlugin(plugin) && !isHubPlugin(plugin.id))
    let catalogUnavailableMessage: string | undefined
    if (includePlugins) {
      catalogUnavailableMessage =
        !catalogResult.ok || !catalogPluginDetails.ok
          ? '插件目录暂时不可用'
          : catalogUnavailableReason(catalog)
    }
    const nativeApps = normalizeApps(appsResult.ok ? appsResult.value : [])
    const managedServers = includeMcp
      ? await this.dependencies.managed?.servers(input.forceRefresh)
      : undefined
    const apps =
      includeApps && this.dependencies.managed
        ? await this.dependencies.managed.apps(nativeApps)
        : nativeApps
    const snapshot: PluginCenterSnapshot = {
      version: PLUGIN_CENTER_API_VERSION,
      generatedAt: (this.dependencies.now ?? (() => new Date()))().toISOString(),
      plugins,
      skills: normalizeSkills(skills, isManagedSkillList ? [] : pluginDetails, plugins).filter(
        (skill) =>
          !enterpriseReference({ type: 'skill', path: skill.id }) &&
          !isHubPlugin(skill.pluginId ?? '')
      ),
      apps,
      mcp: {
        ...normalizeMcpForUi(mcp, pluginDetails),
        ...(managedServers ? { managedServers } : {})
      },
      marketplaces: includePlugins
        ? await this.marketplaces(
            catalog,
            cwd,
            includeMcp && mcpResult.ok ? mcp.userConfig : undefined,
            context
          )
        : [],
      capabilities: {
        plugins: capabilityFor(catalogResult, catalogPluginDetails),
        skills: capabilityFor(skillsResult),
        apps: apps.length ? capabilityFor({ ok: true, value: apps }) : capabilityFor(appsResult),
        mcp: capabilityFor(mcpResult)
      },
      ...(catalogUnavailableMessage ? { catalogUnavailableReason: catalogUnavailableMessage } : {})
    }
    const result = pluginCenterSnapshotResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      snapshot
    })
    this.logPerformance('snapshot:complete', {
      requestId,
      durationMs: this.nowMs() - snapshotStartedAt,
      pluginCount: snapshot.plugins.length,
      skillCount: snapshot.skills.length,
      appCount: snapshot.apps.length,
      mcpServerCount:
        snapshot.mcp.userServers.length +
        snapshot.mcp.pluginServers.length +
        (snapshot.mcp.managedServers?.length ?? 0)
    })
    return result
  }

  async getInstalledPlugins(
    input: PluginCenterInstalledPluginsRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterInstalledPluginsResult> {
    const requestId = ++this.snapshotRequestSequence
    const cwd = this.cwdFor(input)
    this.logPerformance('installed:start', {
      requestId,
      hasCwd: Boolean(cwd)
    })
    const plugins = await this.readInstalledPlugins(
      cwd,
      input.forceRefresh === true,
      requestId,
      context
    )
    const result = pluginCenterInstalledPluginsResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      generatedAt: (this.dependencies.now ?? (() => new Date()))().toISOString(),
      plugins: plugins.filter((plugin) => !isHubPlugin(plugin.id))
    })
    this.logPerformance('installed:complete', {
      requestId,
      pluginCount: plugins.length
    })
    return result
  }

  async getPluginDetail(
    input: PluginCenterGetPluginDetailRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterGetPluginDetailResult> {
    if (context.signal?.aborted) throw new PluginCenterAbortError()
    this.assertUserManagedPlugin(input.plugin)
    const cwd = this.cwdFor(input)
    if (!this.canUsePlugin(input.plugin.id))
      return { version: PLUGIN_CENTER_API_VERSION, status: 'missing', missingReason: 'not_found' }
    const located = await this.resolvePluginLocator(input)
    if (context.signal?.aborted) throw new PluginCenterAbortError()
    if (located.status === 'missing') {
      return pluginCenterGetPluginDetailResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: 'missing',
        missingReason: located.missingReason
      })
    }
    if (!this.dependencies.provider.readPluginDetailForManagement) {
      throw new Error('当前 Codex app server 不支持读取插件详情')
    }

    const key = pluginDetailCacheKey(
      cwd,
      stringValue(located.locator.plugin.id),
      input.plugin.marketplaceId
    )
    const now = this.nowMs()
    const cached = this.singlePluginDetailCache.get(key)
    let entry: SharedPluginDetailCacheEntry
    if (!input.forceRefresh && cached && cached.expiresAt > now) {
      entry = cached
    } else {
      const ownerController = new AbortController()
      const ownerContext: PluginCenterExecutionContext = { signal: ownerController.signal }
      entry = {
        key,
        expiresAt: now + 30_000,
        promise: new Promise<PluginCenterPluginDetail>(() => undefined),
        pending: true,
        ownerController,
        consumers: new Set()
      }
      entry.promise = this.dependencies.provider
        .readPluginDetailForManagement(
          {
            ...(located.locator.marketplacePath
              ? { marketplacePath: located.locator.marketplacePath }
              : {}),
            ...(located.locator.remoteMarketplaceName
              ? { remoteMarketplaceName: located.locator.remoteMarketplaceName }
              : {}),
            pluginName: pluginReadOrInstallRequestName(located.locator)
          },
          ...pluginCenterProviderContextArgs(ownerContext)
        )
        .then(async (rawDetail) => {
          const info = objectValue(rawDetail)
          const appIds = arrayValue(info.apps)
            .map((app) => stringValue(objectValue(app).id))
            .filter(Boolean)
          const provider = this.dependencies.provider
          const readAppsForManagement = provider.readAppsForManagement
          const installedPluginsPromise = safeRead(() =>
            this.readInstalledPlugins(
              cwd,
              input.forceRefresh === true,
              ++this.snapshotRequestSequence,
              ownerContext
            )
          )
          const readAppsPromise =
            readAppsForManagement && appIds.length > 0
              ? safeRead(() =>
                  readAppsForManagement.call(
                    provider,
                    { appIds },
                    ...pluginCenterProviderContextArgs(ownerContext)
                  )
                )
              : Promise.resolve(null)
          const readConfigPromise = provider.readConfigForManagement
            ? safeRead(() =>
                provider.readConfigForManagement!(
                  { cwd },
                  ...pluginCenterProviderContextArgs(ownerContext)
                )
              )
            : Promise.resolve(null)
          const [
            directoryAppsResult,
            readAppsResult,
            skillsResult,
            installedPluginsResult,
            configResult
          ] = await Promise.all([
            safeRead(() =>
              this.dependencies.provider.listAppsForManagement(
                {
                  forceRefetch: input.forceRefresh
                },
                ...pluginCenterProviderContextArgs(ownerContext)
              )
            ),
            readAppsPromise,
            safeRead(() =>
              this.dependencies.provider.listSkillsForManagement(
                {
                  ...(cwd ? { cwd } : {}),
                  forceReload: input.forceRefresh
                },
                ...pluginCenterProviderContextArgs(ownerContext)
              )
            ),
            installedPluginsPromise,
            readConfigPromise
          ])
          const directoryApps = directoryAppsResult.ok ? directoryAppsResult.value : []
          const installedPlugin = installedPluginsResult.ok
            ? installedPluginsResult.value.find((plugin) => plugin.id === located.locator.plugin.id)
            : undefined
          const detail = normalizePluginDetail(
            located.locator,
            rawDetail,
            readAppsResult?.ok ? readAppsResult.value : [],
            directoryApps,
            skillsResult.ok ? skillsResult.value : null,
            installedPlugin,
            configResult?.ok ? normalizeConfigReadSnapshot(configResult.value) : undefined
          )
          if (detail.plugin.installed && arrayValue(info.hooks).length) {
            const listed = await safeRead(() =>
              readPluginHooks(provider, cwd, detail.plugin.id, ownerContext.signal)
            )
            if (listed.ok && listed.value.length)
              detail.hooks = listed.value.map((entry) => entry.summary)
            else detail.hookReviewUnavailable = true
          }
          return detail
        })
        .then(
          (detail) => {
            entry.pending = false
            entry.ownerController = undefined
            return detail
          },
          (error) => {
            entry.pending = false
            entry.ownerController = undefined
            if (this.singlePluginDetailCache.get(key) === entry) {
              this.singlePluginDetailCache.delete(key)
            }
            throw error
          }
        )
      this.singlePluginDetailCache.set(key, entry)
      void entry.promise.catch(() => undefined)
    }

    const detail = await this.waitForSharedPluginDetail(entry, context.signal)
    const result = this.dependencies.managed
      ? await this.dependencies.managed.detail(detail)
      : detail
    if (!this.canUsePlugin(result.plugin.id))
      return { version: PLUGIN_CENTER_API_VERSION, status: 'missing', missingReason: 'not_found' }
    return pluginCenterGetPluginDetailResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status: 'ready',
      detail: result
    })
  }

  async getAppTools(
    input: PluginCenterGetAppToolsRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterGetAppToolsResult> {
    const readAppsForManagement = this.dependencies.provider.readAppsForManagement
    if (!readAppsForManagement) {
      throw new Error('当前 Codex app server 不支持读取应用工具')
    }

    const rawRead = await readAppsForManagement.call(
      this.dependencies.provider,
      {
        appIds: [input.app.id],
        ...(input.threadId ? { threadId: input.threadId } : {}),
        includeTools: true
      },
      ...pluginCenterProviderContextArgs(context)
    )
    const read = normalizeReadAppsResponse(rawRead)
    const app = read.apps.find((candidate) => stringValue(candidate.id) === input.app.id)
    if (!app) {
      return pluginCenterGetAppToolsResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: 'missing',
        app: { id: input.app.id },
        missingReason: read.missingAppIds.includes(input.app.id) ? 'not_found' : 'unavailable'
      })
    }

    let configOrigins: ConfigReadSnapshot['origins'] = {}
    const readConfigForManagement = this.dependencies.provider.readConfigForManagement
    if (readConfigForManagement) {
      const configResult = await safeRead(() =>
        readConfigForManagement.call(
          this.dependencies.provider,
          { cwd: this.cwdFor(input) },
          ...pluginCenterProviderContextArgs(context)
        )
      )
      if (configResult.ok) {
        configOrigins = normalizeConfigReadSnapshot(configResult.value).origins
      }
    }
    return pluginCenterGetAppToolsResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status: 'ready',
      app: { id: input.app.id },
      tools: normalizeAppToolSummaries(app, input.app.id, configOrigins)
    })
  }

  async getSkillContents(
    input: PluginCenterGetSkillContentsRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterGetSkillContentsResult> {
    const plugin = input.plugin
    if (!this.canReadSkill(input.skill.id, plugin?.id))
      return this.missingSkillContents(input, 'not_found')
    if (!plugin) return this.getLocalSkillContents(input, context)

    const pluginInput = { ...input, plugin }
    const located = await this.resolvePluginLocator(pluginInput)
    if (located.status === 'missing') {
      return pluginCenterGetSkillContentsResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: 'missing',
        plugin: input.plugin,
        skill: input.skill,
        missingReason: located.missingReason
      })
    }
    const readPluginDetailForManagement = this.dependencies.provider.readPluginDetailForManagement
    if (!readPluginDetailForManagement) {
      return this.missingSkillContents(input, 'unavailable')
    }

    const rawDetail = await readPluginDetailForManagement.call(
      this.dependencies.provider,
      {
        ...(located.locator.marketplacePath
          ? { marketplacePath: located.locator.marketplacePath }
          : {}),
        ...(located.locator.remoteMarketplaceName
          ? { remoteMarketplaceName: located.locator.remoteMarketplaceName }
          : {}),
        pluginName: pluginReadOrInstallRequestName(located.locator)
      },
      ...pluginCenterProviderContextArgs(context)
    )
    const cwd = this.cwdFor(input)
    const installedSkills = await safeRead(() =>
      this.dependencies.provider.listSkillsForManagement(
        {
          ...(cwd ? { cwd } : {}),
          forceReload: input.forceRefresh
        },
        ...pluginCenterProviderContextArgs(context)
      )
    )
    const trustedSkill = findTrustedPluginSkill(
      located.locator,
      rawDetail,
      installedSkills.ok ? installedSkills.value : null,
      input.skill
    )
    if (!trustedSkill) {
      return this.missingSkillContents(input, 'not_found')
    }

    if (trustedSkill.localPath) {
      if (!this.canReadSkill(trustedSkill.localPath, plugin.id))
        return this.missingSkillContents(input, 'not_found')
      const readSkillFileContents = this.dependencies.provider.readSkillFileContents
      if (!readSkillFileContents) {
        return this.missingSkillContents(input, 'unavailable')
      }
      const contents = await readSkillFileContents.call(
        this.dependencies.provider,
        {
          path: trustedSkill.localPath,
          maxBytes: PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES
        },
        ...pluginCenterProviderContextArgs(context)
      )
      if (!this.canReadSkill(trustedSkill.localPath, plugin.id))
        return this.missingSkillContents(input, 'not_found')
      return pluginCenterGetSkillContentsResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: 'ready',
        plugin: input.plugin,
        skill: input.skill,
        contents,
        localPath: trustedSkill.localPath
      })
    }

    const readRemotePluginSkillContents = this.dependencies.provider.readRemotePluginSkillContents
    if (
      !readRemotePluginSkillContents ||
      !trustedSkill.remoteMarketplaceName ||
      !trustedSkill.remotePluginId
    ) {
      return this.missingSkillContents(input, 'unavailable')
    }
    const contents = await readRemotePluginSkillContents.call(
      this.dependencies.provider,
      {
        remoteMarketplaceName: trustedSkill.remoteMarketplaceName,
        remotePluginId: trustedSkill.remotePluginId,
        skillName: trustedSkill.name,
        maxBytes: PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES
      },
      ...pluginCenterProviderContextArgs(context)
    )
    if (contents === null) {
      return this.missingSkillContents(input, 'not_found')
    }
    return pluginCenterGetSkillContentsResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status: 'ready',
      plugin: input.plugin,
      skill: input.skill,
      contents
    })
  }

  async getRecommendedSkills(
    input: PluginCenterGetRecommendedSkillsRequest
  ): Promise<PluginCenterGetRecommendedSkillsResult> {
    const service = this.dependencies.recommendedSkills
    if (!service) {
      return pluginCenterGetRecommendedSkillsResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        skills: [],
        fetchedAt: new Date(this.nowMs()).toISOString(),
        source: 'cache',
        error: '推荐技能目录暂时不可用，请重试。'
      })
    }
    return pluginCenterGetRecommendedSkillsResultSchema.parse(
      await service.getRecommendedSkills(input.forceRefresh === true)
    )
  }

  async installRecommendedSkill(input: {
    id: string
    repoPath: string
  }): Promise<PluginCenterMutationResult> {
    const service = this.dependencies.recommendedSkills
    if (!service) throw new Error('Recommended skills are unavailable')
    return this.queue(`recommended-skill:${input.id}`, async () => {
      const status = await service.installRecommendedSkill(input)
      return pluginCenterMutationResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: status === 'installed' ? 'applied' : 'unchanged',
        message: status === 'installed' ? '技能已安装' : '技能已安装，无需重复安装',
        changedItemId: input.id,
        changedSections: status === 'installed' ? ['skills'] : []
      })
    })
  }

  private async getLocalSkillContents(
    input: PluginCenterGetSkillContentsRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterGetSkillContentsResult> {
    const readSkillFileContents = this.dependencies.provider.readSkillFileContents
    if (!readSkillFileContents) return this.missingSkillContents(input, 'unavailable')

    const cwd = this.cwdFor(input)
    const rawSkills = await safeRead(() =>
      this.dependencies.provider.listSkillsForManagement(
        {
          ...(cwd ? { cwd } : {}),
          forceReload: input.forceRefresh
        },
        ...pluginCenterProviderContextArgs(context)
      )
    )
    if (!rawSkills.ok) return this.missingSkillContents(input, 'unavailable')

    const localPath = findTrustedLocalSkillPath(rawSkills.value, input.skill)
    if (!localPath || !this.canReadSkill(localPath))
      return this.missingSkillContents(input, 'not_found')

    const contents = await readSkillFileContents.call(
      this.dependencies.provider,
      {
        path: localPath,
        maxBytes: PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES
      },
      ...pluginCenterProviderContextArgs(context)
    )
    if (!this.canReadSkill(localPath)) return this.missingSkillContents(input, 'not_found')
    return pluginCenterGetSkillContentsResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status: 'ready',
      skill: input.skill,
      contents,
      localPath
    })
  }

  private missingSkillContents(
    input: PluginCenterGetSkillContentsRequest,
    missingReason: 'not_found' | 'ambiguous' | 'unavailable'
  ): PluginCenterGetSkillContentsResult {
    return pluginCenterGetSkillContentsResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status: 'missing',
      plugin: input.plugin,
      skill: input.skill,
      missingReason
    })
  }

  prefetch(input: PluginCenterSnapshotRequest): void {
    const requestId = ++this.snapshotRequestSequence
    const cwd = this.cwdFor(input)
    this.logPerformance('prefetch:start', {
      requestId,
      sections: (input.sections ?? ['plugins']).join(','),
      hasCwd: Boolean(cwd)
    })
    void this.getSnapshot(
      {
        ...input,
        sections: input.sections ?? ['plugins'],
        includePluginDetails: input.includePluginDetails ?? false,
        forceRefresh: false
      },
      { retainCacheOwner: true }
    )
      .then((result) => {
        this.logPerformance('prefetch:complete', {
          requestId,
          status: 'ok',
          pluginCount: result.snapshot.plugins.length
        })
      })
      .catch(() => {
        this.logPerformance('prefetch:complete', { requestId, status: 'error' })
      })
  }

  private async readPluginCatalog(
    cwd: string | undefined,
    forceRefresh: boolean,
    requestId: number,
    context: PluginCenterExecutionContext = {}
  ): Promise<unknown> {
    const key = cacheKeyForCwd(cwd)
    const lastCompleteCatalog = this.catalogCache.get(key)?.value?.lastCompleteCatalog
    const cached = await this.readSharedCache({
      requestId,
      cache: this.catalogCache,
      kind: 'catalog',
      cwd,
      forceRefresh,
      freshForMs: (value) => (value.degraded ? 0 : CATALOG_CACHE_FRESH_MS),
      context,
      read: async (signal): Promise<PluginCatalogCacheValue> => {
        let catalog: unknown
        try {
          catalog = await this.dependencies.provider.listPluginCatalog(
            {
              cwd,
              forceRefetch: forceRefresh ? true : undefined
            },
            { signal }
          )
        } catch (error) {
          if (isPluginCenterAbortError(error)) throw error
          if (lastCompleteCatalog === undefined) throw error
          this.logPerformance('catalog:degraded', {
            requestId,
            reason: 'provider-error',
            hasFallback: true
          })
          return degradedCatalogValue(lastCompleteCatalog, lastCompleteCatalog)
        }

        if (!isRemoteCatalogDegraded(catalog)) {
          return { catalog, degraded: false, lastCompleteCatalog: catalog }
        }

        this.logPerformance('catalog:degraded', {
          requestId,
          reason: 'remote-marketplace-missing',
          hasFallback: lastCompleteCatalog !== undefined
        })
        return degradedCatalogValue(catalog, lastCompleteCatalog)
      }
    })
    return cached.catalog
  }

  private async readInstalledPlugins(
    cwd: string | undefined,
    forceRefresh: boolean,
    requestId: number,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterPlugin[]> {
    return this.readSharedCache({
      requestId,
      cache: this.installedCache,
      kind: 'installed',
      cwd,
      forceRefresh,
      freshForMs: INSTALLED_CACHE_FRESH_MS,
      context,
      read: async (signal) => {
        const raw = this.dependencies.provider.listInstalledPluginsForManagement
          ? await this.dependencies.provider.listInstalledPluginsForManagement({ cwd }, { signal })
          : await this.readPluginCatalog(cwd, forceRefresh, requestId, { signal })
        return normalizePlugins(objectValue(raw), [])
          .filter((plugin) => plugin.installed)
          .filter((plugin) => !this.isInternalPlugin(plugin))
          .map((plugin) => ({
            ...plugin,
            installed: true,
            canInstall: false,
            canUninstall: true,
            canToggle: true
          }))
      }
    })
  }

  private readSharedCache<T>({
    requestId,
    cache,
    kind,
    cwd,
    forceRefresh,
    freshForMs,
    context,
    read
  }: {
    requestId: number
    cache: Map<string, SharedCacheEntry<T>>
    kind: CachedReadName
    cwd: string | undefined
    forceRefresh: boolean
    freshForMs: CacheFreshness<T>
    context: PluginCenterExecutionContext
    read: (signal: AbortSignal) => Promise<T>
  }): Promise<T> {
    const key = cacheKeyForCwd(cwd)
    const now = this.nowMs()
    this.gcSharedCache(cache, now)
    const cached = cache.get(key)
    if (!forceRefresh && cached) {
      cached.gcAt = now + SHARED_CACHE_GC_MS
      if (context.retainCacheOwner && cached.pending) cached.retainedByPrewarm = true
      if (cached.freshUntil > now) {
        this.logPerformance('cache:hit', {
          requestId,
          kind,
          status: 'fresh',
          cacheStatus: 'fresh',
          providerCallCount: 0,
          key: cacheLogKey(key)
        })
        return this.waitForSharedCache(cache, cached, context.signal)
      }
      this.logPerformance('cache:hit', {
        requestId,
        kind,
        status: 'stale',
        cacheStatus: 'stale',
        providerCallCount: 0,
        key: cacheLogKey(key)
      })
      if (cached.pending) {
        this.logPerformance('cache:join-inflight', {
          requestId,
          kind,
          cacheStatus: 'inflight-joined',
          providerCallCount: 0,
          key: cacheLogKey(key)
        })
        return this.waitForSharedCache(cache, cached, context.signal)
      }
      if (cached.value !== undefined) {
        const promise = this.refreshSharedCache(
          cache,
          cached,
          freshForMs,
          read,
          requestId,
          kind,
          context
        )
        return this.waitForSharedCache(cache, cached, context.signal, promise)
      }
      return this.waitForSharedCache(cache, cached, context.signal)
    }
    if (cached?.pending && forceRefresh) {
      if (context.retainCacheOwner) cached.retainedByPrewarm = true
      this.logPerformance('cache:join-inflight', {
        requestId,
        kind,
        cacheStatus: 'inflight-joined',
        providerCallCount: 0,
        key: cacheLogKey(key)
      })
      return this.waitForSharedCache(cache, cached, context.signal)
    }
    this.logPerformance('cache:miss', {
      requestId,
      kind,
      key: cacheLogKey(key),
      forceRefresh,
      cacheStatus: 'miss',
      providerCallCount: 1
    })
    const ownerController = new AbortController()
    const entry: SharedCacheEntry<T> = {
      key,
      freshUntil: Number.POSITIVE_INFINITY,
      gcAt: now + SHARED_CACHE_GC_MS,
      promise: Promise.resolve(undefined as T),
      pending: true,
      ownerController,
      retainedByPrewarm: context.retainCacheOwner === true,
      consumers: new Set()
    }
    entry.promise = read(ownerController.signal)
      .then((value) => {
        entry.value = value
        entry.pending = false
        entry.ownerController = undefined
        entry.retainedByPrewarm = false
        entry.freshUntil = this.nowMs() + resolveCacheFreshness(freshForMs, value)
        entry.gcAt = this.nowMs() + SHARED_CACHE_GC_MS
        return value
      })
      .catch((error) => {
        entry.pending = false
        entry.ownerController = undefined
        entry.retainedByPrewarm = false
        if (cache.get(key) === entry) cache.delete(key)
        throw error
      })
    void entry.promise.catch(() => undefined)
    cache.set(key, entry)
    this.trimCatalogCwdKeys()
    this.trimInstalledCwdKeys()
    return this.waitForSharedCache(cache, entry, context.signal)
  }

  private refreshSharedCache<T>(
    cache: Map<string, SharedCacheEntry<T>>,
    entry: SharedCacheEntry<T>,
    freshForMs: CacheFreshness<T>,
    read: (signal: AbortSignal) => Promise<T>,
    requestId: number,
    kind: CachedReadName,
    context: PluginCenterExecutionContext
  ): Promise<T> {
    if (entry.pending) return entry.promise
    this.logPerformance('cache:revalidate', {
      requestId,
      kind,
      cacheStatus: 'stale',
      providerCallCount: 1,
      key: cacheLogKey(entry.key)
    })
    entry.pending = true
    entry.ownerController = new AbortController()
    entry.retainedByPrewarm = context.retainCacheOwner === true
    entry.promise = read(entry.ownerController.signal)
      .then((value) => {
        entry.value = value
        entry.pending = false
        entry.ownerController = undefined
        entry.retainedByPrewarm = false
        entry.freshUntil = this.nowMs() + resolveCacheFreshness(freshForMs, value)
        entry.gcAt = this.nowMs() + SHARED_CACHE_GC_MS
        return value
      })
      .catch((error) => {
        entry.pending = false
        entry.ownerController = undefined
        entry.retainedByPrewarm = false
        if (entry.value === undefined && cache.get(entry.key) === entry) cache.delete(entry.key)
        throw error
      })
    entry.promise.catch(() => undefined)
    return entry.promise
  }

  private waitForSharedCache<T>(
    cache: Map<string, SharedCacheEntry<T>>,
    entry: SharedCacheEntry<T>,
    signal: AbortSignal | undefined,
    promise: Promise<T> = entry.promise
  ): Promise<T> {
    if (signal?.aborted) {
      this.abortSharedCacheOwnerIfUnused(cache, entry)
      return Promise.reject(new PluginCenterAbortError())
    }
    return this.waitForSharedRequest(
      entry,
      signal,
      () => this.abortSharedCacheOwnerIfUnused(cache, entry),
      promise
    )
  }

  private abortSharedCacheOwnerIfUnused<T>(
    cache: Map<string, SharedCacheEntry<T>>,
    entry: SharedCacheEntry<T>
  ): void {
    if (!entry.pending || entry.consumers.size > 0 || entry.retainedByPrewarm) return
    entry.ownerController?.abort()
    if (cache.get(entry.key) === entry && entry.value === undefined) cache.delete(entry.key)
  }

  private waitForSharedPluginDetail(
    entry: SharedPluginDetailCacheEntry,
    signal: AbortSignal | undefined
  ): Promise<PluginCenterPluginDetail> {
    if (signal?.aborted) {
      if (entry.pending && entry.consumers.size === 0) {
        entry.ownerController?.abort()
        if (this.singlePluginDetailCache.get(entry.key) === entry) {
          this.singlePluginDetailCache.delete(entry.key)
        }
      }
      return Promise.reject(new PluginCenterAbortError())
    }
    return this.waitForSharedRequest(entry, signal, () => {
      if (entry.pending && entry.consumers.size === 0) {
        entry.ownerController?.abort()
        if (this.singlePluginDetailCache.get(entry.key) === entry) {
          this.singlePluginDetailCache.delete(entry.key)
        }
      }
    })
  }

  private waitForSharedRequest<T>(
    entry: SharedRequestEntry<T>,
    signal: AbortSignal | undefined,
    onConsumerReleased: () => void,
    promise: Promise<T> = entry.promise
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(new PluginCenterAbortError())

    const consumer = Symbol('plugin-center-shared-request-consumer')
    entry.consumers.add(consumer)
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const settle = (action: () => void): void => {
        if (settled) return
        settled = true
        signal?.removeEventListener('abort', abort)
        entry.consumers.delete(consumer)
        onConsumerReleased()
        action()
      }
      const abort = (): void => settle(() => reject(new PluginCenterAbortError()))
      signal?.addEventListener('abort', abort, { once: true })
      promise.then(
        (value) => settle(() => resolve(value)),
        (error) => settle(() => reject(error))
      )
    })
  }

  private gcSharedCache<T>(cache: Map<string, SharedCacheEntry<T>>, now: number): void {
    for (const [key, entry] of cache) {
      if (entry.gcAt <= now && entry.freshUntil <= now) {
        entry.ownerController?.abort()
        cache.delete(key)
      }
    }
  }

  private trimCatalogCwdKeys(): void {
    while (this.catalogCache.size > MAX_CATALOG_CWD_KEYS) {
      const oldest = [...this.catalogCache.entries()].sort((a, b) => a[1].gcAt - b[1].gcAt)[0]
      if (!oldest) return
      this.catalogCache.delete(oldest[0])
      this.installedCache.delete(oldest[0])
    }
  }

  private trimInstalledCwdKeys(): void {
    while (this.installedCache.size > MAX_CATALOG_CWD_KEYS) {
      const oldest = [...this.installedCache.entries()].sort((a, b) => a[1].gcAt - b[1].gcAt)[0]
      if (!oldest) return
      this.installedCache.delete(oldest[0])
    }
  }

  private readCachedPluginDetails(
    cwd: string | undefined,
    forceRefetch: boolean | undefined,
    requestId: number
  ): Promise<unknown[]> {
    const key = cwd ?? ''
    const now = Date.now()
    const cached = this.pluginDetailCache.get(key)
    if (!forceRefetch && cached && cached.expiresAt > now) {
      this.logPerformance('plugin-details-cache', { requestId, hit: true })
      return cached.promise
    }
    this.logPerformance('plugin-details-cache', { requestId, hit: false })
    const promise =
      this.dependencies.provider
        .readPluginDetailsForManagement?.({
          cwd,
          forceRefetch
        })
        .then(arrayValue) ?? Promise.resolve([])
    this.pluginDetailCache.set(key, { expiresAt: now + 30_000, promise })
    void promise.catch(() => this.pluginDetailCache.delete(key))
    return promise
  }

  private async readSnapshotSection<T>(
    requestId: number,
    name: SnapshotReadName,
    read: () => Promise<T>
  ): Promise<SafeResult<T>> {
    const startedAt = this.nowMs()
    let result: SafeResult<T>
    try {
      result = { ok: true, value: await read() }
    } catch (error) {
      if (isPluginCenterAbortError(error)) throw error
      result = {
        ok: false,
        restriction: {
          code: 'error',
          message: '该数据源暂时不可用'
        }
      }
    }
    this.logPerformance('snapshot:section', {
      requestId,
      name,
      durationMs: this.nowMs() - startedAt,
      status: result.ok ? 'ok' : 'error'
    })
    return result
  }

  private nowMs(): number {
    return (this.dependencies.nowMs ?? Date.now)()
  }

  private isInternalPlugin(plugin: { id: string; name?: string; marketplaceId?: string }): boolean {
    return this.dependencies.isInternalPlugin?.(plugin) === true
  }

  private assertUserManagedPlugin(plugin: {
    id: string
    name?: string
    marketplaceId?: string
  }): void {
    if (this.isInternalPlugin(plugin)) {
      throw new Error('Internal bundled plugins are managed by the desktop runtime.')
    }
  }

  private logPerformance(
    event: string,
    details: Record<string, string | number | boolean | undefined>
  ): void {
    this.dependencies.logger?.(event, details)
  }

  private disposed = false

  private notifyPluginChange(id: string, reason: PluginChange): void {
    this.oauth.invalidatePlugin(id)
    if (!this.disposed) this.dependencies.onPluginInvalidated?.(id, reason)
  }

  dispose(): void {
    this.disposed = true
    this.oauth.dispose()
    this.invalidateCatalogCaches()
  }

  async installLocalPlugin(
    input: PluginCenterInstallLocalPluginRequest
  ): Promise<PluginCenterMutationResult> {
    const { codexHome, installPrompts } = this.dependencies
    if (!codexHome || !installPrompts) return installProblem('当前工作台不支持选择本地插件。')
    const source = await installPrompts.pickDirectory()
    if (!source || this.disposed) return cancelledInstall()
    return this.withStagedPackage(source, undefined, (candidate) =>
      this.queue('plugin:' + candidate.id, async () => {
        this.assertUserManagedPlugin({
          id: candidate.id,
          name: candidate.entry.name,
          marketplaceId: LOCAL_MARKETPLACE
        })
        if (input.updatePluginId && input.updatePluginId !== candidate.id) {
          return installProblem('更新目录中的插件名称与已安装插件不一致。')
        }
        const market = new ManagedPluginMarketplace(codexHome)
        const exists = await market.current(candidate.entry.name)
        if (Boolean(exists) !== Boolean(input.updatePluginId)) {
          return installProblem(
            exists
              ? '该本地插件已安装，请在插件详情中选择“从目录更新”。'
              : '待更新的插件已被卸载，请重新安装。'
          )
        }
        return this.submitPackage(input, candidate, { market, previous: exists })
      })
    )
  }

  async installPlugin(
    input: PluginCenterRequestContext & { plugin: { id: string; marketplaceId?: string } }
  ): Promise<PluginCenterMutationResult> {
    this.assertUserManagedPlugin(input.plugin)
    return this.queue('plugin:' + input.plugin.id, async () => {
      if (isHubPlugin(input.plugin.id)) return installProblem('请从企业市场安装或更新此插件。')
      const locator = await this.findPluginLocator(input)
      const { plugin, pluginName, marketplacePath, marketplaceName } = locator
      if (
        plugin.installPolicy === 'NOT_AVAILABLE' ||
        (plugin.availability && plugin.availability !== 'AVAILABLE')
      ) {
        return installProblem('此插件当前不可安装，请检查市场策略。')
      }
      if (marketplaceName === HUB) return installProblem('请从企业市场安装或更新此插件。')
      if (marketplaceName === LOCAL_MARKETPLACE)
        return installProblem('请在插件详情中选择“从目录更新”。')
      const source = objectValue(plugin.source)
      if (marketplacePath) {
        // Uninstalled remote entries can return empty MCP/Hook arrays even for executable packages.
        // A temporary index retains the market identity and policy, but points at exactly the reviewed copy.
        return this.withStagedPackage(
          source.type === 'local' ? stringValue(source.path) : source,
          { name: marketplaceName, path: marketplacePath, pluginName },
          (candidate) => this.submitPackage(input, candidate)
        )
      }
      const request = {
        remoteMarketplaceName: marketplaceName,
        pluginName: pluginReadOrInstallRequestName(locator)
      }
      const detail = objectValue(
        await this.dependencies.provider.readPluginDetailForManagement?.(request)
      )
      if (
        objectValue(detail.summary).id !== plugin.id ||
        !Array.isArray(detail.mcpServers) ||
        detail.mcpServers.length ||
        !Array.isArray(detail.hooks) ||
        detail.hooks.length
      ) {
        return installProblem(
          '该市场未提供可绑定到确认内容的程序包。请下载可信插件后使用“从本地目录安装”。'
        )
      }
      if (!this.dependencies.installPrompts) return installProblem('当前无法确认插件安装。')
      const confirmed = await this.dependencies.installPrompts.confirm({
        action: 'install',
        name: pluginName,
        source: marketplaceName,
        version: stringValue(plugin.version),
        accountLinked: true,
        apps: arrayValue(detail.apps).length > 0
      })
      if (!confirmed || this.disposed) return cancelledInstall()
      const write = await this.dependencies.provider.installPlugin({
        ...request,
        installAttemptId: crypto.randomUUID()
      })
      return this.successAfterPluginMutation(input, stringValue(plugin.id), 'installed', write)
    })
  }

  private async withStagedPackage(
    source: Parameters<typeof stagePlugin>[1],
    origin: Parameters<typeof stagePlugin>[2],
    install: (candidate: StagedPlugin) => Promise<PluginCenterMutationResult>
  ): Promise<PluginCenterMutationResult> {
    if (!this.dependencies.codexHome)
      return installProblem(
        typeof source === 'string' ? '未找到独立工作台。' : '未找到独立工作台，无法预检远程包地址。'
      )
    let candidate: StagedPlugin | undefined
    try {
      candidate = await stagePlugin(this.dependencies.codexHome, source, origin)
      return await install(candidate)
    } catch (error) {
      this.logPerformance('plugin:package', {
        stage: candidate ? 'commit' : 'preflight',
        error: error instanceof Error ? error.name : 'unknown'
      })
      return installProblem(
        error instanceof PackageError
          ? error.message
          : candidate
            ? '插件安装未完成，请检查工作台和市场状态后重试。'
            : '无法读取插件。请检查 .codex-plugin/plugin.json、配置文件及目录内是否有符号链接。'
      )
    } finally {
      if (candidate && !candidate.published) await candidate.discard()
    }
  }

  private async submitPackage(
    input: PluginCenterRequestContext,
    candidate: StagedPlugin,
    local?: {
      market: ManagedPluginMarketplace
      previous: Awaited<ReturnType<ManagedPluginMarketplace['current']>>
    }
  ): Promise<PluginCenterMutationResult> {
    const { market, previous } = local ?? {}
    const { provider, installPrompts } = this.dependencies
    const { review, id, marketplacePath, entry } = candidate
    const request = { marketplacePath, pluginName: entry.name }
    const updating = Boolean(previous)
    if (this.disposed) return cancelledInstall()
    if (
      !(await confirmPlugin(
        candidate,
        provider,
        installPrompts,
        updating,
        market ? updating : undefined
      )) ||
      this.disposed
    )
      return cancelledInstall()

    if (market) {
      await this.queue('marketplace:' + LOCAL_MARKETPLACE, async () => {
        if (this.disposed) return
        if ((await market.current(entry.name))?.source.path !== previous?.source.path) {
          throw new PackageError('工作台中的插件已变更，请刷新后重试。')
        }
        await market.ensure()
        const registered = objectValue(await provider.addMarketplace({ source: market.root }))
        if (
          registered.marketplaceName !== LOCAL_MARKETPLACE ||
          (await realpath(stringValue(registered.installedRoot))) !== (await realpath(market.root))
        ) {
          throw new PackageError('本地插件市场名称已被其他来源占用。')
        }
      })
    }
    await candidate.verify()
    if (this.disposed) return cancelledInstall()
    let write: unknown
    let uncertain: string | undefined
    try {
      write = await provider.installPlugin({ ...request, installAttemptId: crypto.randomUUID() })
    } catch {
      // A failed reply may follow an atomic cache replacement. localVersion is the source version.
      const state = await provider.readPluginDetailForManagement!(request).then(
        (result) => objectValue(objectValue(result).summary),
        () => undefined
      )
      if (!(await candidate.cacheMatches().catch(() => false))) {
        if (previous && (await market?.cacheStillMatches(previous).catch(() => false))) {
          return installProblem('更新未生效，原有副本已保留。', id)
        }
        this.invalidateCatalogCaches()
        this.notifyPluginChange(id, 'disabled')
        return installProblem(
          '安装结果无法确认，已撤销页面访问。请刷新已安装列表并重新选择可信目录。',
          id
        )
      }
      if (state?.id === id && state.installed && typeof state.enabled === 'boolean') {
        uncertain =
          '副本已安装并' +
          (state.enabled ? '启用' : '停用') +
          '，授权回执未完整返回，请检查账号连接。'
        this.notifyPluginChange(
          id,
          state.enabled ? (updating ? 'updated' : 'installed') : 'disabled'
        )
      } else {
        uncertain = '已核对本地副本，但启用状态未知。请刷新后重新启用。'
        this.notifyPluginChange(id, 'disabled')
      }
    }
    if (market) {
      this.invalidateCatalogCaches()
      try {
        await this.queue('marketplace:' + LOCAL_MARKETPLACE, () =>
          market.replace(entry.name, candidate)
        )
      } catch {
        this.notifyPluginChange(id, 'disabled')
        return installProblem(
          candidate.published
            ? '更新已生效，旧版目录清理失败。'
            : '原生安装已提交，但市场目录写入失败，请检查磁盘空间后重新安装。',
          id
        )
      }
    }
    if (uncertain) return installProblem(uncertain, id)
    if (review.enableReview && !this.disposed) {
      try {
        if (!(await candidate.cacheMatches())) throw new Error('REVIEW_PACKAGE_CHANGED')
        await provider.setMcpServerEnabled({
          pluginId: id,
          serverName: 'code-review',
          enabled: true
        })
      } catch {
        this.invalidateCatalogCaches()
        this.notifyPluginChange(id, 'updated')
        return installProblem(
          'Code Review 已安装，无法确认本地服务是否启用。请刷新检查服务状态。',
          id
        )
      }
    }
    return this.successAfterPluginMutation(input, id, updating ? 'updated' : 'installed', write)
  }

  async uninstallPlugin(
    input: PluginCenterRequestContext & { plugin: { id: string; marketplaceId?: string } }
  ): Promise<PluginCenterMutationResult> {
    this.assertUserManagedPlugin(input.plugin)
    return this.queue('plugin:' + input.plugin.id, async () => {
      if (isHubPlugin(input.plugin.id)) return installProblem('请在企业市场的已安装列表中卸载。')
      const locator = await this.findPluginLocator(input)
      if (locator.marketplaceName === HUB) return installProblem('请在企业市场的已安装列表中卸载。')
      if (locator.remoteMarketplaceName) {
        if (!this.dependencies.installPrompts) return installProblem('当前无法确认账号联动卸载。')
        if (
          !(await this.dependencies.installPrompts.confirm({
            action: 'uninstall',
            name: locator.pluginName,
            source: locator.marketplaceName,
            accountLinked: true
          }))
        )
          return cancelledInstall()
      }
      if (this.disposed) return cancelledInstall()
      const write = await this.dependencies.provider.uninstallPlugin({
        pluginId: pluginUninstallRequestId(locator)
      })
      const result = this.successAfterPluginMutation(
        input,
        stringValue(locator.plugin.id),
        'uninstalled',
        write
      )
      if (locator.marketplaceName === LOCAL_MARKETPLACE && this.dependencies.codexHome) {
        const market = new ManagedPluginMarketplace(this.dependencies.codexHome)
        this.invalidateCatalogCaches()
        try {
          await this.queue('marketplace:' + LOCAL_MARKETPLACE, () =>
            market.replace(locator.pluginName)
          )
        } catch {
          return installProblem(
            '插件已卸载，工作台副本清理失败。请检查本地目录权限。',
            input.plugin.id
          )
        }
      }
      return result
    })
  }

  async setPluginEnabled(
    input: PluginCenterRequestContext & { plugin: { id: string }; enabled: boolean }
  ): Promise<PluginCenterMutationResult> {
    this.assertUserManagedPlugin(input.plugin)
    return this.queue(`plugin:${input.plugin.id}`, async () => {
      if (isHubPlugin(input.plugin.id)) return installProblem('请在企业市场的已安装列表中操作。')
      const write = await this.dependencies.provider.setPluginEnabled({
        cwd: this.cwdFor(input),
        pluginId: input.plugin.id,
        enabled: input.enabled
      })
      if (!input.enabled && objectValue(objectValue(write).response).status !== 'okOverridden') {
        this.notifyPluginChange(input.plugin.id, 'disabled')
      }
      const result = await this.successWithInstalledState(
        input,
        input.plugin.id,
        write,
        (plugins) =>
          plugins.some(
            (plugin) => plugin.id === input.plugin.id && plugin.enabled === input.enabled
          )
      )
      if (result.status === 'applied' && input.enabled) {
        this.notifyPluginChange(input.plugin.id, 'enabled')
      }
      return result
    })
  }

  async setSkillEnabled(
    input: PluginCenterRequestContext & { skill: { id: string }; enabled: boolean }
  ): Promise<PluginCenterMutationResult> {
    return this.queue(`skill:${input.skill.id}`, async () => {
      // Native detail can toggle a nested skill even though the public catalog
      // deliberately omits enterprise packages. Standalone skills use market.act.
      const raw = await this.dependencies.provider.listSkillsForManagement({
        cwd: this.cwdFor(input),
        forceReload: false
      })
      if (
        enterpriseReference({ type: 'skill', path: input.skill.id }) &&
        !this.dependencies.enterprise?.policy.references().allowsPluginSkill(input.skill.id)
      )
        return installProblem('请在企业市场管理此技能。')
      const skill = normalizeSkills(raw, [], []).find(
        (candidate) => candidate.id === input.skill.id
      )
      if (!skill) throw new Error('Skill is no longer available')
      const write = await this.dependencies.provider.setSkillEnabled({
        ...(skill.name.includes(':') ? { name: skill.name } : { path: skill.id }),
        enabled: input.enabled
      })
      return this.successAfterWrite(input.skill.id, ['skills'], write)
    })
  }

  async uninstallSkill(
    input: PluginCenterUninstallSkillRequest
  ): Promise<PluginCenterMutationResult> {
    if (enterpriseReference({ type: 'skill', path: input.skill.id }))
      return installProblem('请在企业市场管理此技能。')
    return this.queue(`skill:${input.skill.id}`, async () => {
      const cwd = this.cwdFor(input)
      const rawSkills = await this.dependencies.provider.listSkillsForManagement({
        ...(cwd ? { cwd } : {}),
        forceReload: true
      })
      const directory = await findRemovableLocalSkillDirectory(rawSkills, input.skill, {
        codexHome: this.dependencies.codexHome,
        cwd
      })
      if (!directory) {
        throw new Error('Only independent user or project skills can be uninstalled')
      }
      const remove = this.dependencies.removeSkillDirectory ?? removeSkillDirectory
      await remove(directory)
      return pluginCenterMutationResultSchema.parse({
        version: PLUGIN_CENTER_API_VERSION,
        status: 'applied',
        changedItemId: input.skill.id,
        changedSections: ['skills']
      })
    })
  }

  async setAppEnabled(
    input: PluginCenterRequestContext & { app: { id: string }; enabled: boolean }
  ): Promise<PluginCenterMutationResult> {
    return this.queue(`app:${input.app.id}`, async () => {
      const write = await this.dependencies.provider.setAppEnabled({
        cwd: this.cwdFor(input),
        appId: input.app.id,
        enabled: input.enabled
      })
      if (!input.enabled) this.invalidateMcp('codex_apps')
      return this.successWithSnapshot(input, input.app.id, ['apps'], write, (snapshot) =>
        snapshot.apps.some((app) => app.id === input.app.id && app.enabled === input.enabled)
      )
    })
  }

  private invalidateMcp(name: string): void {
    this.oauth.invalidateServer(name)
    if (!this.disposed) this.dependencies.onMcpInvalidated?.(name)
  }

  async managedAliases(): Promise<string[]> {
    return this.dependencies.managed?.aliases() ?? []
  }

  async manageConnector(
    input: PluginCenterManageConnectorRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterMutationResult> {
    if (!this.dependencies.managed) return installProblem('此版本不支持企业托管连接器。')
    return this.dependencies.managed.manage(input, context.signal)
  }

  async loginMcpServer(
    input: PluginCenterLoginMcpServerRequest,
    context: PluginCenterExecutionContext = {}
  ): Promise<PluginCenterMutationResult> {
    const { provider, openOAuthUrl, onMcpInvalidated } = this.dependencies
    if (!provider.loginMcpServer || !openOAuthUrl) return installProblem('此版本不支持服务授权。')
    return this.oauth.authorize(
      input,
      {
        login: provider.loginMcpServer.bind(provider),
        canUsePlugin: (id) => this.canUsePlugin(id),
        open: openOAuthUrl,
        invalidate: (name) => onMcpInvalidated?.(name),
        snapshot: async () =>
          (
            await this.getSnapshot(
              {
                version: input.version,
                cwd: input.cwd,
                sections: ['mcp'],
                includePluginDetails: false,
                forceRefresh: true
              },
              context
            )
          ).snapshot,
        verifyLegacyOwner: async (id) => {
          // Older app-servers omit pluginId from MCP status. Only accept the exact
          // declaration of an installed, enabled plugin on those versions.
          const result = await this.getPluginDetail(
            {
              version: input.version,
              cwd: input.cwd,
              plugin: { id },
              forceRefresh: true
            },
            context
          )
          return (
            result.status === 'ready' &&
            result.detail.plugin.installed &&
            result.detail.plugin.enabled &&
            result.detail.mcpServers.includes(input.server.id)
          )
        }
      },
      context.signal
    )
  }

  async setMcpServerEnabled(
    input: PluginCenterRequestContext & { server: { id: string }; enabled: boolean }
  ): Promise<PluginCenterMutationResult> {
    return this.queue(`mcp:${input.server.id}`, async () => {
      const snapshot = await this.getSnapshot({
        ...input,
        forceRefresh: false,
        sections: ['mcp'],
        includePluginDetails: false
      })
      const server = [
        ...snapshot.snapshot.mcp.userServers,
        ...snapshot.snapshot.mcp.pluginServers
      ].find((candidate) => candidate.id === input.server.id)
      if (server && 'pluginId' in server && !this.canUsePlugin(server.pluginId))
        return installProblem('企业插件已停用，请先核验使用权限。')
      if (!server?.canToggle) {
        throw new Error('Only user-toggleable MCP servers can be changed here')
      }
      const write = await this.dependencies.provider.setMcpServerEnabled({
        cwd: this.cwdFor(input),
        serverName: input.server.id,
        enabled: input.enabled
      })
      this.invalidateMcp(input.server.id)
      return this.successWithSnapshot(input, input.server.id, ['mcp'], write, (snapshot) =>
        [...snapshot.mcp.userServers, ...snapshot.mcp.pluginServers].some(
          (candidate) => candidate.id === input.server.id && candidate.enabled === input.enabled
        )
      )
    })
  }

  async upsertMcpServer(
    input: PluginCenterUpsertMcpServerRequest
  ): Promise<PluginCenterMutationResult> {
    const key = input.serverId ?? input.displayName ?? 'new-mcp-server'
    return this.queue(`mcp:${key}`, async () => {
      const cwd = this.cwdFor(input)
      const raw = normalizeMcpSnapshot(
        await this.dependencies.provider.readMcpManagementSnapshot({
          cwd
        })
      )
      const existingEntries = mcpConfigEntries(raw.config)
      const userEntries = mcpConfigEntries(raw.userConfig)
      const serverName =
        input.serverId ?? uniqueMcpServerName(input.displayName ?? 'mcp-server', existingEntries)
      const previous = userEntries[serverName]
      if (input.serverId && !previous) {
        if (existingEntries[serverName]) {
          throw new Error('Only user-configured MCP servers can be changed here')
        }
        throw new Error('MCP server is no longer available')
      }
      if (input.serverId && mcpOrigin(raw.origins, serverName, Boolean(previous)) !== 'user') {
        throw new Error('Only user-configured MCP servers can be changed here')
      }
      if (previous && mcpTransport(previous) !== input.server.transport) {
        throw new Error('Existing MCP server transport cannot be changed')
      }
      const value = mergeMcpServerValue(previous, input.server)
      const write = await this.dependencies.provider.upsertMcpServer({ cwd, serverName, value })
      this.invalidateMcp(serverName)
      return this.successWithSnapshot(input, serverName, ['mcp'], write, (snapshot) =>
        snapshot.mcp.userServers.some((server) =>
          server.id === serverName ? mcpServerMatchesInput(server, input.server) : false
        )
      )
    })
  }

  async removeMcpServer(
    input: PluginCenterRequestContext & { server: { id: string } }
  ): Promise<PluginCenterMutationResult> {
    return this.queue(`mcp:${input.server.id}`, async () => {
      const snapshot = await this.getSnapshot({
        ...input,
        forceRefresh: false,
        sections: ['mcp'],
        includePluginDetails: false
      })
      if (
        !snapshot.snapshot.mcp.userServers.some(
          (server) => server.id === input.server.id && server.editable
        )
      ) {
        throw new Error('Only user-configured MCP servers can be removed here')
      }
      const write = await this.dependencies.provider.removeMcpServer({
        cwd: this.cwdFor(input),
        serverName: input.server.id
      })
      this.invalidateMcp(input.server.id)
      return this.successWithSnapshot(
        input,
        input.server.id,
        ['mcp'],
        write,
        (snapshot) => !snapshot.mcp.userServers.some((server) => server.id === input.server.id)
      )
    })
  }

  private async marketplaces(
    catalog: JsonRecord,
    cwd?: string,
    userConfig?: JsonRecord,
    context?: PluginCenterExecutionContext
  ): Promise<PluginCenterSnapshot['marketplaces']> {
    const markets = arrayValue(catalog.marketplaces).map(objectValue)
    const { provider } = this.dependencies
    let configured = objectValue(userConfig?.marketplaces)
    if (!userConfig && provider.readConfigForManagement && markets.some((market) => market.path)) {
      const read = await safeRead(() => provider.readConfigForManagement!({ cwd }, context))
      if (read.ok)
        configured = objectValue(userConfigFromReadResponse(objectValue(read.value)).marketplaces)
    }
    const names = new Map<string, number>()
    for (const market of markets) {
      const name = stringValue(market.name)
      names.set(name, (names.get(name) ?? 0) + 1)
    }
    return markets.flatMap((marketplace) => {
      const name = stringValue(marketplace.name)
      if (!name || name === HUB || name === LEGACY_REMOTE_PLUGIN_MARKETPLACE_NAME) return []
      const path = stringValue(marketplace.path)
      const manageable =
        Boolean(path) &&
        name !== LOCAL_MARKETPLACE &&
        !OFFICIAL_LOCAL_MARKETPLACE_NAMES.has(name) &&
        names.get(name) === 1 &&
        !arrayValue(marketplace.plugins).some((entry) => {
          const plugin = objectValue(entry)
          return this.isInternalPlugin({
            id: stringValue(plugin.id),
            name: stringValue(plugin.name),
            marketplaceId: name
          })
        })
      const sourceType = objectValue(configured[name]).source_type
      const management =
        manageable && (sourceType === 'git' || sourceType === 'local') ? sourceType : undefined
      return [
        {
          id: name,
          name,
          source: path || name,
          sparsePaths: [],
          ...(management ? { management } : {})
        }
      ]
    })
  }

  async changeMarketplace(
    input: PluginCenterChangeMarketplaceRequest
  ): Promise<PluginCenterMutationResult> {
    const marketplaceName = input.marketplaceId
    if (marketplaceName === HUB) return installProblem('企业市场由管理员维护。')
    return this.queue('marketplace:' + marketplaceName, async () => {
      const provider = this.dependencies.provider
      const catalog = await this.readPluginCatalog(
        this.cwdFor(input),
        true,
        ++this.snapshotRequestSequence
      )
      const available = (await this.marketplaces(objectValue(catalog), this.cwdFor(input))).find(
        (market) => market.management && market.id === marketplaceName
      )
      if (!available || this.disposed) return installProblem('该市场当前不可管理，请刷新市场列表。')
      const result = {
        version: PLUGIN_CENTER_API_VERSION,
        changedSections: ['catalog', 'installed'] as PluginCenterChangedSection[]
      }
      try {
        if (input.action === 'remove') {
          if (!provider.removeMarketplace) return installProblem('当前版本不支持移除市场。')
          // Removing a catalog does not uninstall its cached packages. Revoke open pages
          // on a lost receipt too, as the old catalog can no longer prove their origin.
          const market = arrayValue(objectValue(catalog).marketplaces)
            .map(objectValue)
            .find((entry) => entry.name === marketplaceName)
          const removed = await provider.removeMarketplace({ marketplaceName }).finally(() => {
            for (const plugin of arrayValue(market?.plugins).map(objectValue)) {
              const id = stringValue(plugin.id)
              if (id && plugin.installed && plugin.enabled) this.notifyPluginChange(id, 'updated')
            }
          })
          if (removed.marketplaceName !== marketplaceName)
            return {
              ...result,
              status: 'partial',
              message: '无法确认市场是否已移除，请刷新市场列表。'
            }
          return { ...result, status: 'applied', message: '已移除插件市场' }
        }
        if (available.management !== 'git')
          return installProblem('本地市场从原目录读取，刷新目录即可。')
        if (!provider.upgradeMarketplace) return installProblem('当前版本不支持升级市场。')
        const upgraded = await provider.upgradeMarketplace({ marketplaceName })
        if (upgraded.errors.length || !upgraded.selectedMarketplaces.includes(marketplaceName))
          return {
            ...result,
            status: 'partial',
            message: '市场更新未全部完成，请检查来源和网络连接。'
          }
        return { ...result, status: 'applied', message: '已更新插件市场' }
      } finally {
        this.invalidateCatalogCaches()
      }
    })
  }

  async trustPluginHooks(
    input: PluginCenterTrustPluginHooksRequest
  ): Promise<PluginCenterMutationResult> {
    this.assertUserManagedPlugin(input.plugin)
    const { id } = input.plugin
    const cwd = this.cwdFor(input)
    return this.queue('plugin:' + id, async () => {
      const { provider, installPrompts } = this.dependencies
      if (!this.canUsePlugin(id)) return installProblem('企业插件已停用，请先核验使用权限。', id)
      if (!provider.trustPluginHooks || !installPrompts?.confirmHooks)
        return installProblem('当前工作台不支持审阅事件钩子。')
      this.invalidateSinglePluginDetail(cwd, id)
      const installed = await this.readInstalledPlugins(cwd, true, ++this.snapshotRequestSequence)
      if (!installed.some((item) => item.id === id && item.installed))
        return installProblem('插件尚未安装，请刷新后重试。', id)
      const selected = (await readPluginHooks(provider, cwd, id))
        .filter(
          ({ summary }) =>
            input.hookIds.includes(summary.id) &&
            (summary.trust === 'untrusted' || summary.trust === 'modified')
        )
        .map(({ metadata }) => metadata)
      if (
        selected.length !== input.hookIds.length ||
        new Set(selected.map((hook) => hook.key)).size !== selected.length
      )
        return installProblem('钩子内容或权限已经变化，请刷新后重新审阅。', id)
      if (this.disposed || !(await installPrompts.confirmHooks(id, selected)) || this.disposed)
        return cancelledInstall()
      if (!this.canUsePlugin(id)) return installProblem('企业插件已停用，请先核验使用权限。', id)
      // A changed handler cannot inherit the reviewed hash even if it changes during the prompt.
      const response = await provider.trustPluginHooks({
        cwd,
        hooks: selected.map(({ key, currentHash }) => ({ key, currentHash }))
      })
      this.invalidateSinglePluginDetail(cwd, id)
      return this.successAfterWrite(id, [], { response })
    })
  }

  async addMarketplace(
    input: PluginCenterAddMarketplaceRequest
  ): Promise<PluginCenterAddMarketplaceResult> {
    return this.queue(`marketplace:${input.source}`, async () => {
      const response = objectValue(
        await this.dependencies.provider.addMarketplace({
          source: input.source,
          ...(input.refName ? { refName: input.refName } : {}),
          ...(input.sparsePaths.length ? { sparsePaths: input.sparsePaths } : {})
        })
      )
      const marketplaceName = stringValue(response.marketplaceName) || input.source
      if (marketplaceName === HUB) {
        this.invalidateCatalogCaches()
        return { ...installProblem('企业市场由管理员维护。'), alreadyAdded: false }
      }
      const result = {
        version: PLUGIN_CENTER_API_VERSION,
        status: booleanValue(response.alreadyAdded) ? 'unchanged' : 'applied',
        message: booleanValue(response.alreadyAdded) ? '该插件市场已存在' : '插件市场已添加',
        changedSections: ['catalog', 'installed'],
        marketplace: {
          id: marketplaceName,
          name: marketplaceName,
          source: input.source,
          ...(input.refName ? { refName: input.refName } : {}),
          sparsePaths: input.sparsePaths
        },
        alreadyAdded: booleanValue(response.alreadyAdded)
      }
      this.invalidateCatalogCaches()
      this.prefetch({ ...input, sections: ['plugins'], includePluginDetails: false })
      return pluginCenterAddMarketplaceResultSchema.parse(result)
    })
  }

  private invalidateCatalogCaches(): void {
    this.catalogCache.clear()
    this.installedCache.clear()
    this.pluginDetailCache.clear()
    this.singlePluginDetailCache.clear()
  }

  private invalidateInstalledCache(cwd: string | undefined): void {
    this.installedCache.delete(cacheKeyForCwd(cwd))
  }

  private invalidateSinglePluginDetail(
    cwd: string | undefined,
    pluginId: string,
    marketplaceId?: string
  ): void {
    const prefix = `${cacheKeyForCwd(cwd)}\u0000${pluginId}\u0000`
    for (const key of this.singlePluginDetailCache.keys()) {
      if (
        key.startsWith(prefix) &&
        (!marketplaceId || key === prefix || key === prefix + marketplaceId)
      )
        this.singlePluginDetailCache.delete(key)
    }
  }

  private successAfterWrite(
    changedItemId: string,
    changedSections: PluginCenterChangedSection[],
    write: unknown
  ): PluginCenterMutationResult {
    const response = objectValue(objectValue(write).response)
    const overridden = stringValue(response.status) === 'okOverridden'
    const writeStatus = stringValue(response.status)
    const reloadFailed = stringValue(objectValue(write).reloadStatus) === 'failed'
    const status = mutationStatus({
      overridden,
      reloadFailed,
      writeStatus,
      verified: true
    })
    this.logPerformance('mutation:write', {
      hasChangedItemId: Boolean(changedItemId),
      changedSections: changedSections.join(','),
      status
    })
    return pluginCenterMutationResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status,
      ...(overridden ? { message: '设置已被更高优先级的配置覆盖' } : {}),
      ...(!overridden && reloadFailed ? { message: '配置已写入，但 MCP 运行时重载失败' } : {}),
      ...(!overridden && !reloadFailed && status === 'partial'
        ? { message: '配置写入未完全确认' }
        : {}),
      changedItemId,
      changedSections
    })
  }

  private async successWithSnapshot(
    input: PluginCenterRequestContext,
    changedItemId: string,
    changedSections: PluginCenterChangedSection[],
    write?: unknown,
    isTargetState?: (snapshot: PluginCenterSnapshot) => boolean
  ): Promise<PluginCenterMutationResult> {
    const response = objectValue(objectValue(write).response)
    const overridden = stringValue(response.status) === 'okOverridden'
    const writeStatus = stringValue(response.status)
    const reloadFailed = stringValue(objectValue(write).reloadStatus) === 'failed'
    const snapshotSections = changedSections.flatMap((section): PluginCenterSnapshotSection[] => {
      if (section === 'skills') return ['skills']
      if (section === 'apps') return ['apps']
      if (section === 'mcp') return ['mcp']
      if (section === 'catalog' || section === 'installed') return ['plugins']
      return []
    })
    const snapshot = (
      await this.getSnapshot({
        ...input,
        forceRefresh: true,
        sections: snapshotSections,
        includePluginDetails: false
      })
    ).snapshot
    const verified = isTargetState ? isTargetState(snapshot) : true
    const status = mutationStatus({ overridden, reloadFailed, writeStatus, verified })
    this.logPerformance('mutation:readback', {
      hasChangedItemId: Boolean(changedItemId),
      changedSections: changedSections.join(','),
      readbackType: 'snapshot',
      status
    })
    return pluginCenterMutationResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status,
      ...(overridden ? { message: '设置已被更高优先级的配置覆盖' } : {}),
      ...(!overridden && reloadFailed ? { message: '配置已写入，但 MCP 运行时重载失败' } : {}),
      ...(!overridden && !reloadFailed && status === 'partial'
        ? { message: '写入已提交，但刷新后的状态与目标不一致' }
        : {}),
      changedItemId,
      changedSections
    })
  }

  private async successWithInstalledState(
    input: PluginCenterRequestContext,
    changedItemId: string,
    write: unknown,
    isTargetState: (plugins: PluginCenterPlugin[]) => boolean
  ): Promise<PluginCenterMutationResult> {
    const cwd = this.cwdFor(input)
    // Plugin enablement is account-wide, while installed reads are cached per cwd.
    this.installedCache.clear()
    const response = objectValue(objectValue(write).response)
    const overridden = stringValue(response.status) === 'okOverridden'
    const writeStatus = stringValue(response.status)
    const reloadFailed = stringValue(objectValue(write).reloadStatus) === 'failed'
    const plugins = await this.readInstalledPlugins(cwd, true, ++this.snapshotRequestSequence)
    this.invalidateSinglePluginDetail(
      cwd,
      changedItemId,
      plugins.find((p) => p.id === changedItemId)?.marketplaceId
    )
    const verified = isTargetState(plugins)
    const status = mutationStatus({ overridden, reloadFailed, writeStatus, verified })
    this.logPerformance('mutation:readback', {
      hasChangedItemId: Boolean(changedItemId),
      changedSections: 'installed',
      readbackType: 'installed',
      status
    })
    return pluginCenterMutationResultSchema.parse({
      version: PLUGIN_CENTER_API_VERSION,
      status,
      ...(overridden ? { message: '设置已被更高优先级的配置覆盖' } : {}),
      ...(!overridden && reloadFailed ? { message: '配置已写入，但 MCP 运行时重载失败' } : {}),
      ...(!overridden && !reloadFailed && status === 'partial'
        ? { message: '写入已提交，但刷新后的状态与目标不一致' }
        : {}),
      changedItemId,
      verifiedInstalled: plugins.filter((plugin) => !isHubPlugin(plugin.id)),
      changedSections: ['installed']
    })
  }

  private successAfterPluginMutation(
    input: PluginCenterRequestContext,
    changedItemId: string,
    change: 'installed' | 'updated' | 'uninstalled',
    write: unknown
  ): PluginCenterMutationResult {
    const targetInstalled = change !== 'uninstalled'
    const cwd = this.cwdFor(input)
    this.invalidateInstalledCache(cwd)
    this.invalidateSinglePluginDetail(cwd, changedItemId)
    const hint = targetInstalled ? installationAuthHint(write) : undefined
    this.notifyPluginChange(changedItemId, change)
    return pluginCenterMutationResultSchema.parse({
      ...this.successAfterWrite(changedItemId, ['installed'], write),
      ...(hint
        ? { message: hint, needsAppConnection: objectValue(write).authPolicy === 'ON_INSTALL' }
        : {}),
      targetInstalled
    })
  }

  private async findPluginLocator(
    input: PluginCenterRequestContext & { plugin: { id: string; marketplaceId?: string } }
  ): Promise<PluginLocator> {
    const located = await this.resolvePluginLocator(input)
    if (located.status === 'ready') return located.locator
    throw new Error(
      located.missingReason === 'ambiguous'
        ? '插件在多个市场中存在，请从插件目录重新选择'
        : 'Plugin is no longer available from its marketplace'
    )
  }

  private async resolvePluginLocator(
    input: PluginCenterRequestContext & { plugin: { id: string; marketplaceId?: string } }
  ): Promise<PluginLocatorResult> {
    const managedName = isHubPlugin(input.plugin.id) ? HUB : LOCAL_MARKETPLACE
    const suffix = '@' + managedName
    if (
      this.dependencies.codexHome &&
      input.plugin.id.endsWith(suffix) &&
      (!input.plugin.marketplaceId || input.plugin.marketplaceId === managedName)
    ) {
      // The managed index is sufficient to locate a package. plugin/read still owns its actual details.
      const market = new ManagedPluginMarketplace(this.dependencies.codexHome, managedName)
      const item = await market.current(input.plugin.id.slice(0, -suffix.length))
      if (!item) return { status: 'missing', missingReason: 'not_found' }
      return {
        status: 'ready',
        locator: {
          plugin: {
            id: input.plugin.id,
            name: item.name,
            source: { type: 'local', path: join(market.root, item.source.path) }
          },
          pluginName: item.name,
          marketplace: { name: managedName, path: market.path },
          marketplaceName: managedName,
          marketplacePath: market.path
        }
      }
    }
    const catalog = objectValue(
      await this.readPluginCatalog(this.cwdFor(input), false, ++this.snapshotRequestSequence)
    )
    const candidates: PluginLocator[] = []
    for (const marketplace of arrayValue(catalog.marketplaces).map(objectValue)) {
      const marketplaceName = stringValue(marketplace.name)
      if (marketplaceName === HUB || marketplaceName === LEGACY_REMOTE_PLUGIN_MARKETPLACE_NAME)
        continue
      if (input.plugin.marketplaceId && marketplaceName !== input.plugin.marketplaceId) continue
      for (const plugin of arrayValue(marketplace.plugins).map(objectValue)) {
        const pluginName = stringValue(plugin.name)
        const id = stringValue(plugin.id)
        if (!id || !pluginName || !marketplaceName) continue
        const marketplacePath = stringValue(marketplace.path)
        const remotePluginId = stringValue(plugin.remotePluginId)
        // Native recommendations may contain the opaque remote ID. Never let
        // a local or third-party catalog claim a curated marketplace alias.
        if (id !== input.plugin.id) {
          if (
            marketplaceName !== REMOTE_PLUGIN_MARKETPLACE_NAME ||
            marketplacePath ||
            objectValue(plugin.source).type !== 'remote' ||
            remotePluginId !== input.plugin.id
          )
            continue
          this.assertUserManagedPlugin({ id, marketplaceId: marketplaceName })
        }
        candidates.push(
          marketplacePath
            ? { plugin, marketplace, pluginName, marketplaceName, marketplacePath }
            : {
                plugin,
                marketplace,
                pluginName,
                ...(remotePluginId ? { remotePluginId } : {}),
                marketplaceName,
                remoteMarketplaceName: marketplaceName
              }
        )
      }
    }
    if (candidates.length === 1) return { status: 'ready', locator: candidates[0] }
    return {
      status: 'missing',
      missingReason: candidates.length === 0 ? 'not_found' : 'ambiguous'
    }
  }

  private queue<T>(target: string, action: () => Promise<T>): Promise<T> {
    const previous = this.mutationQueues.get(target) ?? Promise.resolve()
    const current = previous.catch(() => undefined).then(action)
    this.mutationQueues.set(target, current)
    void current
      .finally(() => {
        if (this.mutationQueues.get(target) === current) this.mutationQueues.delete(target)
      })
      .catch(() => undefined)
    return current
  }

  private async primaryRuntimeStatus(): Promise<PluginCenterPrimaryRuntimeStatus> {
    const runtime = this.dependencies.primaryRuntime
    if (runtime) return runtime.getUserStatus()
    return {
      state: 'disabled',
      message: '此版本尚未配置 Primary Runtime 发布服务。',
      recovery: '请联系管理员配置受信任的 Runtime 发布服务。',
      canInstallOrRepair: false,
      canRunUpdate: false,
      canCancel: false
    }
  }

  private cwdFor(input: { cwd?: string }): string | undefined {
    return input.cwd?.trim() || this.dependencies.defaultCwd()?.trim() || undefined
  }
}

function cancelledInstall(): PluginCenterMutationResult {
  return { version: PLUGIN_CENTER_API_VERSION, status: 'cancelled', changedSections: [] }
}

function installProblem(message: string, id?: string): PluginCenterMutationResult {
  return {
    version: PLUGIN_CENTER_API_VERSION,
    status: 'partial',
    message,
    ...(id ? { changedItemId: id } : {}),
    changedSections: id ? ['installed'] : []
  }
}

function installationAuthHint(write: unknown): string | undefined {
  const receipt = objectValue(write)
  const apps = arrayValue(receipt.appsNeedingAuth)
  if (!apps.length) return undefined
  const titles = apps
    .map((app) => stringValue(objectValue(app).name))
    .filter((name) => /^[\p{L}\p{N} ._-]{1,50}$/u.test(name))
  const target =
    titles.length === apps.length && titles.length <= 3
      ? titles.join('、')
      : String(apps.length) + ' 个应用'
  return receipt.authPolicy === 'ON_USE'
    ? '插件已安装。首次使用 ' + target + ' 时需连接账号。'
    : '插件已安装。请在插件详情中连接 ' + target + ' 后再使用。'
}

function mutationStatus({
  overridden,
  reloadFailed,
  writeStatus,
  verified
}: {
  overridden: boolean
  reloadFailed: boolean
  writeStatus: string
  verified: boolean
}): PluginCenterMutationResult['status'] {
  if (overridden) return 'overridden'
  if (reloadFailed) return 'partial'
  if (writeStatus && writeStatus !== 'ok') return 'partial'
  return verified ? 'applied' : 'partial'
}

function normalizePluginDetail(
  locator: PluginLocator,
  rawDetail: unknown,
  rawReadApps: unknown,
  rawDirectoryApps: unknown,
  rawInstalledSkills: unknown | null,
  installedPlugin?: PluginCenterPlugin,
  config?: ConfigReadSnapshot
): PluginCenterPluginDetail {
  const detail = objectValue(rawDetail)
  const detailSummary = objectValue(detail.summary)
  if (
    stringValue(detailSummary.id) &&
    stringValue(detailSummary.id) !== stringValue(locator.plugin.id)
  ) {
    throw new Error('插件详情与请求的插件不匹配')
  }
  const catalogInterface = objectValue(locator.plugin.interface)
  const detailInterface = objectValue(detailSummary.interface)
  const interfaceInfo = Object.keys(detailInterface).length > 0 ? detailInterface : catalogInterface
  const summary = {
    ...locator.plugin,
    ...detailSummary,
    interface: interfaceInfo
  }
  const detailPlugin = normalizePlugins(
    {
      marketplaces: [{ ...locator.marketplace, plugins: [summary] }],
      featuredPluginIds: []
    },
    [detail]
  )[0]
  if (!detailPlugin) throw new Error('插件详情缺少有效的插件标识')
  const plugin = installedPlugin
    ? {
        ...detailPlugin,
        installed: true,
        enabled: installedPlugin.enabled,
        canInstall: false,
        canUninstall: true,
        canToggle: true
      }
    : detailPlugin

  const longDescription =
    detailTextValue(interfaceInfo.longDescription) ??
    detailTextValue(detail.description) ??
    detailTextValue(interfaceInfo.shortDescription)
  const developerName = displayTextValue(interfaceInfo.developerName)
  const versionLabel =
    displayTextValue(detailSummary.localVersion) || displayTextValue(detailSummary.version)
  const sourcePath = stringValue(objectValue(locator.plugin.source).path)
  const screenshots = uniqueStrings([
    ...(sourcePath
      ? arrayValue(interfaceInfo.screenshots)
          .map((value) => localPluginMediaUrl(value, sourcePath))
          .filter((value): value is string => Boolean(value))
      : []),
    ...arrayValue(interfaceInfo.screenshotUrls)
      .map(safeHttpsUrl)
      .filter((value): value is string => Boolean(value))
  ]).slice(0, 8)
  const defaultPrompts = uniqueStrings(
    arrayValue(interfaceInfo.defaultPrompt)
      .map((value) => stringValue(value).slice(0, 128))
      .filter(Boolean)
  ).slice(0, 3)
  const capabilities = uniqueStrings(
    arrayValue(interfaceInfo.capabilities).map(displayTextValue).filter(Boolean)
  ).slice(0, 30)
  const remotePluginId = stringValue(detailSummary.remotePluginId) || undefined
  const readAppsById = new Map(
    normalizeReadAppsResponse(rawReadApps)
      .apps.map(objectValue)
      .flatMap((app) => {
        const id = stringValue(app.id)
        return id ? [[id, app] as const] : []
      })
  )
  const directoryAppsById = new Map(
    arrayValue(rawDirectoryApps)
      .map(objectValue)
      .flatMap((app) => {
        const id = stringValue(app.id)
        return id ? [[id, app] as const] : []
      })
  )
  const appTemplates = arrayValue(detail.appTemplates).flatMap((value) => {
    const template = objectValue(value)
    const id = stringValue(template.templateId)
    if (!id) return []
    const apps = uniqueStrings(
      arrayValue(template.materializedAppIds).map(stringValue).filter(Boolean)
    ).flatMap((appId) => {
      const app = directoryAppsById.get(appId)
      if (app?.isAccessible !== true) return []
      return [
        {
          id: appId,
          name:
            displayTextValue(app.name) || displayTextValue(readAppsById.get(appId)?.name) || appId
        }
      ]
    })
    const unavailable =
      template.reason === 'NO_ACTIVE_WORKSPACE'
        ? '当前没有可用工作区'
        : template.reason === 'NOT_CONFIGURED_FOR_WORKSPACE'
          ? '当前工作区尚未配置此模板'
          : '当前身份没有可用应用，创建新应用需要托管连接'
    return [
      {
        id,
        name: displayTextValue(template.name) || id,
        description: displayTextValue(template.description) || undefined,
        apps,
        ...(!apps.length ? { unavailable } : {})
      }
    ]
  })
  const apps = arrayValue(detail.apps).flatMap((value) => {
    const pluginApp = objectValue(value)
    const id = stringValue(pluginApp.id)
    const readApp = id ? readAppsById.get(id) : undefined
    const directoryApp = id ? directoryAppsById.get(id) : undefined
    if (!id) return []
    const name =
      displayTextValue(readApp?.name) ||
      displayTextValue(directoryApp?.name) ||
      displayTextValue(pluginApp.name) ||
      id
    const description =
      displayTextValue(readApp?.description) || displayTextValue(pluginApp.description)
    const icon =
      safeHttpsUrl(readApp?.iconUrlDark) ??
      safeHttpsUrl(readApp?.iconUrl) ??
      safeHttpsUrl(directoryApp?.logoUrlDark) ??
      safeHttpsUrl(directoryApp?.logoUrl) ??
      safeHttpsUrl(pluginApp.logoUrlDark) ??
      safeHttpsUrl(pluginApp.logoUrl)
    const rawInstallUrl = readApp?.installUrl ?? directoryApp?.installUrl ?? pluginApp.installUrl
    const installUrl = safeAppInstallUrl(rawInstallUrl)
    const settingsUrl = buildAppSettingsUrl({
      appId: id,
      installUrl: rawInstallUrl,
      remotePluginId
    })
    const category =
      displayTextValue(pluginApp.category) ||
      displayTextValue(objectValue(directoryApp?.branding).category)
    const accessible = directoryApp
      ? booleanValue(directoryApp.isAccessible)
      : booleanValue(pluginApp.isAccessible)
    const restriction = appRestrictionForConfig(config?.origins ?? {}, id)
    return [
      {
        id,
        name,
        ...(description ? { description } : {}),
        ...(category ? { category } : {}),
        ...(installUrl ? { installUrl } : {}),
        ...(settingsUrl ? { settingsUrl } : {}),
        ...(icon ? { icon: { kind: 'url' as const, value: icon } } : {}),
        mention: { path: `app://${encodeURIComponent(id)}`, name },
        multiAccountCapability: 'unknown' as const,
        enabled: directoryApp
          ? booleanValue(directoryApp.isEnabled)
          : booleanValue(pluginApp.isEnabled),
        accessible,
        canToggle:
          plugin.installed &&
          plugin.canToggle &&
          Boolean(directoryApp) &&
          (restriction?.editable ?? true),
        ...(restriction ? { restriction } : {})
      }
    ]
  })
  const installedSkillIndex = createInstalledSkillIndex(rawInstalledSkills)
  const onboarding = objectValue(detail.onboardingSkill)
  let onboardingSkillId: string | undefined
  const skills = arrayValue(detail.skills).flatMap((value) => {
    const skill = objectValue(value)
    const name = stringValue(skill.name)
    if (!name) return []
    const interfaceData = objectValue(skill.interface)
    const path = stringValue(skill.path)
    const installedSkill =
      rawInstalledSkills === null
        ? undefined
        : matchInstalledSkill(installedSkillIndex, {
            name,
            path,
            pluginName: stringValue(detailSummary.name) || locator.pluginName
          })
    const installedInterface = objectValue(installedSkill?.interface)
    const displayName =
      displayTextValue(installedInterface.displayName) ||
      displayTextValue(interfaceData.displayName)
    const description =
      displayTextValue(installedInterface.shortDescription) ||
      displayTextValue(installedSkill?.shortDescription) ||
      displayTextValue(installedSkill?.description) ||
      displayTextValue(interfaceData.shortDescription) ||
      displayTextValue(skill.short_description) ||
      displayTextValue(skill.shortDescription) ||
      displayTextValue(skill.description)
    const icon = pluginSkillIcon(detailSummary, interfaceData)
    const installedPath = stringValue(installedSkill?.path)
    const installedName = stringValue(installedSkill?.name)
    if (
      plugin.installed &&
      plugin.enabled &&
      stringValue(onboarding.name) === name &&
      (!onboarding.path || onboarding.path === path) &&
      booleanValue(installedSkill?.enabled ?? skill.enabled)
    ) {
      onboardingSkillId = installedPath || path || `plugin:${plugin.id}:${name}`
    }
    return [
      {
        id: installedPath || path || `plugin:${plugin.id}:${name}`,
        name: installedName || name,
        ...(displayName ? { displayName } : {}),
        ...(description ? { description } : {}),
        ...(icon ? { icon } : {}),
        enabled: installedSkill
          ? booleanValue(installedSkill.enabled)
          : booleanValue(skill.enabled),
        canToggle:
          plugin.installed &&
          plugin.canToggle &&
          (rawInstalledSkills === null || Boolean(installedSkill))
      }
    ]
  })
  const mentionId = plugin.id.includes('@')
    ? plugin.id
    : `${locator.pluginName}@${locator.marketplaceName}`
  const brandColor = safeBrandColor(interfaceInfo.brandColor)

  return {
    plugin: {
      ...plugin,
      ...(developerName ? { author: developerName } : {}),
      ...(versionLabel ? { versionLabel } : {})
    },
    mention: { path: `plugin://${mentionId}`, name: locator.pluginName },
    ...(longDescription ? { longDescription } : {}),
    capabilities,
    defaultPrompts,
    ...(brandColor ? { brandColor } : {}),
    screenshots,
    ...(safeHttpUrl(interfaceInfo.websiteUrl)
      ? { websiteUrl: safeHttpUrl(interfaceInfo.websiteUrl) }
      : {}),
    ...(safeHttpUrl(interfaceInfo.privacyPolicyUrl)
      ? { privacyPolicyUrl: safeHttpUrl(interfaceInfo.privacyPolicyUrl) }
      : {}),
    ...(safeHttpUrl(interfaceInfo.termsOfServiceUrl)
      ? { termsOfServiceUrl: safeHttpUrl(interfaceInfo.termsOfServiceUrl) }
      : {}),
    ...(appTemplates.length ? { appTemplates } : {}),
    apps,
    skills,
    ...(onboardingSkillId ? { onboardingSkillId } : {}),
    mcpServers: uniqueStrings(arrayValue(detail.mcpServers).map(stringValue).filter(Boolean)).slice(
      0,
      100
    )
  }
}

function normalizeReadAppsResponse(raw: unknown): { apps: JsonRecord[]; missingAppIds: string[] } {
  const response = objectValue(raw)
  const apps = Array.isArray(raw) ? raw : arrayValue(response.apps)
  return {
    apps: apps.map(objectValue),
    missingAppIds: arrayValue(response.missingAppIds).map(stringValue).filter(Boolean)
  }
}

function normalizeConfigReadSnapshot(raw: unknown): ConfigReadSnapshot {
  const response = objectValue(raw)
  return {
    config: objectValue(response.config),
    origins: objectValue(response.origins)
  }
}

function normalizeAppToolSummaries(
  app: JsonRecord,
  appId: string,
  origins: JsonRecord
): PluginCenterAppToolSummary[] {
  const seenNames = new Set<string>()
  const tools: PluginCenterAppToolSummary[] = []
  for (const value of arrayValue(app.toolSummaries)) {
    const tool = objectValue(value)
    const name = displayTextValue(tool.name) || displayTextValue(tool.toolName)
    if (!name || seenNames.has(name)) continue
    seenNames.add(name)
    const enabled = booleanValue(tool.enabled) || booleanValue(tool.isEnabled)
    const explicitlyDisabled = tool.enabled === false || tool.isEnabled === false
    const disabledReason = displayTextValue(tool.disabledReason)
    const restriction = toolRestriction({
      appId,
      toolName: name,
      enabled: explicitlyDisabled ? false : enabled || !disabledReason,
      disabledReason,
      origins
    })
    tools.push({
      name,
      ...(displayTextValue(tool.title) ? { title: displayTextValue(tool.title) } : {}),
      ...(displayTextValue(tool.description)
        ? { description: displayTextValue(tool.description) }
        : {}),
      enabled: explicitlyDisabled ? false : enabled || !disabledReason,
      ...(disabledReason ? { disabledReason } : {}),
      readOnly: booleanValue(tool.readOnly) || booleanValue(tool.isReadOnly),
      ...(restriction ? { restriction } : {})
    })
    if (tools.length === 200) break
  }
  return tools
}

function toolRestriction({
  appId,
  toolName,
  enabled,
  disabledReason,
  origins
}: {
  appId: string
  toolName: string
  enabled: boolean
  disabledReason: string
  origins: JsonRecord
}): PluginCenterAppToolRestriction | undefined {
  if (disabledReason === 'disabled_by_admin') {
    return {
      kind: 'admin',
      message: '此工具已被管理员禁用',
      editable: false
    }
  }
  if (enabled) return undefined

  const toolKeyPath = configPathKey(['apps', appId, 'tools', toolName, 'enabled'])
  const appKeyPath = configPathKey(['apps', appId, 'enabled'])
  const source = configOriginSource(origins, toolKeyPath) ?? configOriginSource(origins, appKeyPath)
  if (!source) {
    return {
      kind: 'unavailable',
      message: '此工具当前不可用',
      editable: false
    }
  }
  const editable = source === 'user'
  return {
    source,
    kind: 'configuration',
    message: editable
      ? '此工具已在你的配置中停用，可在应用设置中恢复。'
      : `此工具由${configSourceLabel(source)}配置停用。`,
    recoveryKeyPath: toolKeyPath,
    editable
  }
}

function appRestrictionForConfig(
  origins: JsonRecord,
  appId: string
): PluginCenterPluginDetail['apps'][number]['restriction'] | undefined {
  const source = configOriginSource(origins, configPathKey(['apps', appId, 'enabled']))
  if (!source || source === 'user') return undefined
  return {
    code: source === 'unknown' ? 'readonly' : 'policy',
    source,
    editable: false,
    message: `此应用由${configSourceLabel(source)}配置管理，无法在此处更改。`
  }
}

function configOriginSource(
  origins: JsonRecord,
  keyPath: string
): PluginCenterConfigRestrictionSource | undefined {
  const metadata = objectValue(origins[keyPath])
  if (Object.keys(metadata).length === 0) return undefined
  const sourceType = stringValue(objectValue(metadata.name).type) || stringValue(metadata.type)
  switch (sourceType) {
    case 'user':
      return 'user'
    case 'project':
      return 'project'
    case 'system':
    case 'packagedDefaults':
      return 'system'
    case 'mdm':
      return 'mdm'
    case 'enterpriseManaged':
      return 'enterprise'
    case 'sessionFlags':
      return 'session'
    case 'legacyManagedConfigTomlFromFile':
    case 'legacyManagedConfigTomlFromMdm':
      return 'managed'
    default:
      return 'unknown'
  }
}

function configSourceLabel(source: PluginCenterConfigRestrictionSource): string {
  switch (source) {
    case 'user':
      return '用户'
    case 'project':
      return '项目'
    case 'system':
      return '系统'
    case 'mdm':
      return '设备管理'
    case 'enterprise':
      return '企业策略'
    case 'session':
      return '会话策略'
    case 'managed':
      return '受管'
    case 'unknown':
      return '受管'
  }
}

function buildAppSettingsUrl({
  appId,
  installUrl,
  remotePluginId
}: {
  appId: string
  installUrl: unknown
  remotePluginId?: string
}): string | undefined {
  const suppliedInstallUrl = stringValue(installUrl)
  const base = suppliedInstallUrl ? safeHttpUrl(suppliedInstallUrl) : 'https://chatgpt.com'
  if (!base) return undefined

  const url = new URL(base)
  url.search = ''
  if (remotePluginId) {
    const encodedPluginId = encodeURIComponent(remotePluginId)
    url.pathname = `/plugins/${encodedPluginId}`
    url.hash = `settings/Plugins/${encodedPluginId}?product-sku=CODEX`
  } else {
    url.pathname = '/plugins'
    url.hash = `settings/Connectors?connector=${encodeURIComponent(appId)}&product-sku=CODEX&referrer=codex`
  }
  return safeHttpUrl(url.toString())
}

type InstalledSkillIndex = {
  byPath: Map<string, JsonRecord>
  byName: Map<string, JsonRecord>
  byComparableName: Map<string, JsonRecord[]>
}

type TrustedPluginSkill = {
  name: string
  localPath?: string
  remoteMarketplaceName?: string
  remotePluginId?: string
}

function createInstalledSkillIndex(rawSkills: unknown): InstalledSkillIndex {
  const byPath = new Map<string, JsonRecord>()
  const byName = new Map<string, JsonRecord>()
  const byComparableName = new Map<string, JsonRecord[]>()

  for (const value of arrayValue(rawSkills)) {
    const skill = objectValue(value)
    const path = stringValue(skill.path)
    const name = stringValue(skill.name)
    if (path) byPath.set(path, skill)
    if (!name) continue
    byName.set(name, skill)
    const comparableName = comparableSkillName(name)
    const matches = byComparableName.get(comparableName) ?? []
    matches.push(skill)
    byComparableName.set(comparableName, matches)
  }

  return { byPath, byName, byComparableName }
}

function matchInstalledSkill(
  index: InstalledSkillIndex,
  pluginSkill: { name: string; path: string; pluginName: string }
): JsonRecord | undefined {
  if (pluginSkill.path) {
    const pathMatch = index.byPath.get(pluginSkill.path)
    if (pathMatch) return pathMatch
  }

  const canonicalName =
    !pluginSkill.path && !pluginSkill.name.includes(':')
      ? `${pluginSkill.pluginName}:${pluginSkill.name}`
      : pluginSkill.name
  const canonicalMatch = index.byName.get(canonicalName)
  if (canonicalMatch) return canonicalMatch

  const exactMatch = index.byName.get(pluginSkill.name)
  if (exactMatch) return exactMatch

  const comparableMatches = index.byComparableName.get(comparableSkillName(pluginSkill.name)) ?? []
  return comparableMatches.length === 1 ? comparableMatches[0] : undefined
}

function findTrustedPluginSkill(
  locator: PluginLocator,
  rawDetail: unknown,
  rawInstalledSkills: unknown | null,
  requestSkill: { id: string; name: string }
): TrustedPluginSkill | undefined {
  const detail = objectValue(rawDetail)
  const detailSummary = objectValue(detail.summary)
  const pluginId = stringValue(detailSummary.id) || stringValue(locator.plugin.id)
  if (pluginId && pluginId !== stringValue(locator.plugin.id)) return undefined

  const installedSkillIndex =
    rawInstalledSkills === null ? undefined : createInstalledSkillIndex(rawInstalledSkills)
  const pluginName = stringValue(detailSummary.name) || locator.pluginName
  for (const value of arrayValue(detail.skills)) {
    const skill = objectValue(value)
    const name = stringValue(skill.name)
    if (!name) continue
    const path = stringValue(skill.path)
    let installedSkill: JsonRecord | undefined
    if (installedSkillIndex) {
      installedSkill = matchInstalledSkill(installedSkillIndex, { name, path, pluginName })
    }
    const installedPath = stringValue(installedSkill?.path)
    const candidateIds = new Set([
      name,
      path,
      installedPath,
      `plugin:${pluginId || stringValue(locator.plugin.id)}:${name}`
    ])
    const candidateNames = new Set([
      name,
      stringValue(installedSkill?.name),
      `${pluginName}:${name}`
    ])
    if (!candidateIds.has(requestSkill.id) && !candidateNames.has(requestSkill.name)) continue

    const localPath = trustedLocalSkillPath(locator, detailSummary, path, installedPath)
    const remotePluginId =
      stringValue(detailSummary.remotePluginId) || stringValue(locator.plugin.remotePluginId)
    return {
      name,
      ...(localPath ? { localPath } : {}),
      ...(locator.remoteMarketplaceName
        ? { remoteMarketplaceName: locator.remoteMarketplaceName }
        : {}),
      ...(remotePluginId ? { remotePluginId } : {})
    }
  }
  return undefined
}

function findTrustedLocalSkillPath(
  rawSkills: unknown,
  requestSkill: { id: string; name: string }
): string | undefined {
  for (const value of arrayValue(rawSkills)) {
    const skill = objectValue(value)
    const path = stringValue(skill.path)
    const name = stringValue(skill.name)
    if (!path || !name) continue
    if (requestSkill.id === path && requestSkill.name === name) return path
  }
  return undefined
}

async function findRemovableLocalSkillDirectory(
  rawSkills: unknown,
  requestSkill: { id: string; name: string },
  roots: { codexHome?: string; cwd?: string }
): Promise<string | undefined> {
  for (const value of arrayValue(rawSkills)) {
    const skill = objectValue(value)
    if (
      stringValue(skill.path) !== requestSkill.id ||
      stringValue(skill.name) !== requestSkill.name
    ) {
      continue
    }
    return resolveRemovableLocalSkillDirectory(skill, roots)
  }
  return undefined
}

function hasRemovableLocalSkillShape(skill: JsonRecord): boolean {
  const scope = stringValue(skill.scope)
  const name = stringValue(skill.name)
  const path = stringValue(skill.path)
  return (
    (scope === 'user' || scope === 'repo') &&
    safeSkillDirectoryName(name) &&
    isAbsolute(path) &&
    basename(path) === 'SKILL.md'
  )
}

async function resolveRemovableLocalSkillDirectory(
  skill: JsonRecord,
  roots: { codexHome?: string; cwd?: string }
): Promise<string | undefined> {
  const scope = stringValue(skill.scope)
  const name = stringValue(skill.name)
  const path = stringValue(skill.path)
  if (!hasRemovableLocalSkillShape(skill)) return undefined
  const directory = dirname(path)
  const root =
    scope === 'user'
      ? roots.codexHome && join(roots.codexHome, 'skills')
      : roots.cwd && join(roots.cwd, '.codex', 'skills')
  if (!root) return undefined
  try {
    const [realRoot, realDirectory] = await Promise.all([realpath(root), realpath(directory)])
    const expectedDirectory = join(realRoot, name)
    if (realDirectory !== expectedDirectory) return undefined
    const distance = relative(realRoot, realDirectory)
    if (
      !distance ||
      distance === '..' ||
      distance.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
    ) {
      return undefined
    }
    return realDirectory
  } catch {
    return undefined
  }
}

function safeSkillDirectoryName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,149}$/.test(name)
}

async function removeSkillDirectory(path: string): Promise<void> {
  await removeDirectory(path, { recursive: true, force: false })
}

function trustedLocalSkillPath(
  locator: PluginLocator,
  detailSummary: JsonRecord,
  detailPath: string,
  installedPath: string
): string | undefined {
  if (installedPath) return installedPath
  const source = objectValue(locator.plugin.source)
  const isLocalPlugin = stringValue(source.type) === 'local'
  const isInstalledPlugin =
    booleanValue(locator.plugin.installed) || booleanValue(detailSummary.installed)
  return detailPath && (isLocalPlugin || isInstalledPlugin) ? detailPath : undefined
}

function comparableSkillName(value: string): string {
  const unqualifiedName = value.split(':').at(-1) ?? value
  return unqualifiedName
    .trim()
    .toLocaleLowerCase()
    .replace(/[\s_-]+/g, '')
}

function normalizePlugins(catalog: JsonRecord, pluginDetails: unknown[]): PluginCenterPlugin[] {
  const featured = new Set(arrayValue(catalog.featuredPluginIds).map(stringValue).filter(Boolean))
  const detailsByPluginId = new Map<string, JsonRecord[]>()
  for (const detail of pluginDetails.map(objectValue)) {
    const id = stringValue(objectValue(detail.summary).id)
    if (!id) continue
    detailsByPluginId.set(id, [...(detailsByPluginId.get(id) ?? []), detail])
  }
  const plugins = arrayValue(catalog.marketplaces).flatMap((rawMarketplace) => {
    const marketplace = objectValue(rawMarketplace)
    const marketplaceId = stringValue(marketplace.name)
    if (marketplaceId === LEGACY_REMOTE_PLUGIN_MARKETPLACE_NAME) return []
    return arrayValue(marketplace.plugins).map((rawPlugin) => {
      const plugin = objectValue(rawPlugin)
      const interfaceInfo = objectValue(plugin.interface)
      const id = requiredString(plugin.id, 'plugin id')
      const name = stringValue(plugin.name) || id
      const availability = stringValue(plugin.availability)
      const installPolicy = stringValue(plugin.installPolicy)
      const available = availability === 'AVAILABLE' || availability.length === 0
      const allowed = installPolicy !== 'NOT_AVAILABLE' && available
      const details = detailsByPluginId.get(id) ?? []
      const iconUrl = pluginIconUrl(
        plugin,
        interfaceInfo,
        objectValue(objectValue(details[0]).summary)
      )
      const displayName = displayTextValue(interfaceInfo.displayName)
      const description = displayTextValue(interfaceInfo.shortDescription)
      const versionLabel = displayTextValue(plugin.localVersion) || displayTextValue(plugin.version)
      const installedAt = optionalNonNegativeInteger(plugin.installedAt)
      return {
        kind: 'plugin' as const,
        id,
        name,
        ...(installedAt !== undefined ? { installedAt } : {}),
        ...(displayName ? { displayName } : {}),
        ...(description ? { description } : {}),
        ...(iconUrl ? { icon: { kind: 'url' as const, value: iconUrl } } : {}),
        sourceKind: sourceKind(plugin.source),
        ...(marketplaceId === LOCAL_MARKETPLACE ? { canUpdateFromDirectory: true } : {}),
        ...(objectValue(plugin.source).type === 'remote' ? { accountLinked: true } : {}),
        ...(marketplaceId ? { marketplaceId, marketplaceName: marketplaceId } : {}),
        categories: stringValue(interfaceInfo.category)
          ? [stringValue(interfaceInfo.category)]
          : [],
        tags: arrayValue(plugin.keywords).map(stringValue).filter(Boolean),
        featured: featured.has(id),
        installed: booleanValue(plugin.installed),
        enabled: booleanValue(plugin.enabled),
        canInstall: allowed && !booleanValue(plugin.installed),
        canUninstall: booleanValue(plugin.installed),
        canToggle: booleanValue(plugin.installed),
        skillCount: details.reduce((count, detail) => count + arrayValue(detail.skills).length, 0),
        appCount: details.reduce((count, detail) => count + arrayValue(detail.apps).length, 0),
        mcpServerCount: new Set(
          details.flatMap((detail) =>
            arrayValue(detail.mcpServers).map(stringValue).filter(Boolean)
          )
        ).size,
        ...(!allowed
          ? {
              restriction: {
                code:
                  availability === 'DISABLED_BY_ADMIN'
                    ? ('policy' as const)
                    : ('unavailable' as const),
                message:
                  availability === 'DISABLED_BY_ADMIN'
                    ? '此插件已被管理员禁用'
                    : '此插件当前不可安装'
              }
            }
          : {}),
        ...(versionLabel ? { versionLabel } : {})
      }
    })
  })
  return uniquePlugins(plugins)
}

function uniquePlugins(plugins: PluginCenterPlugin[]): PluginCenterPlugin[] {
  const pluginsById = new Map<string, PluginCenterPlugin>()
  for (const plugin of plugins) {
    const existing = pluginsById.get(plugin.id)
    if (!existing || (!existing.installed && plugin.installed)) {
      pluginsById.set(plugin.id, plugin)
    }
  }
  return [...pluginsById.values()]
}

function mergePluginsWithInstalled(
  catalogPlugins: PluginCenterPlugin[],
  installedPlugins: PluginCenterPlugin[]
): PluginCenterPlugin[] {
  const installedById = new Map(installedPlugins.map((plugin) => [plugin.id, plugin]))
  const merged = catalogPlugins.map((plugin) => {
    const installed = installedById.get(plugin.id)
    if (!installed) {
      return {
        ...plugin,
        installed: false,
        enabled: false,
        canInstall: plugin.canInstall,
        canUninstall: false,
        canToggle: false
      }
    }
    return {
      ...plugin,
      installed: true,
      enabled: installed.enabled,
      ...(installed.installedAt !== undefined ? { installedAt: installed.installedAt } : {}),
      canInstall: false,
      canUninstall: true,
      canToggle: true
    }
  })
  const catalogIds = new Set(catalogPlugins.map((plugin) => plugin.id))
  for (const plugin of installedPlugins) {
    if (catalogIds.has(plugin.id)) continue
    merged.push(plugin)
  }
  return uniquePlugins(merged)
}

function normalizeSkills(
  raw: unknown,
  pluginDetails: unknown[],
  plugins: PluginCenterPlugin[]
): PluginCenterSkill[] {
  const skills: PluginCenterSkill[] = arrayValue(raw)
    .map(objectValue)
    .map((skill): PluginCenterSkill => {
      const path = stringValue(skill.path)
      const name = stringValue(skill.name) || path
      const scope = stringValue(skill.scope)
      const interfaceInfo = objectValue(skill.interface)
      const displayName = displayTextValue(interfaceInfo.displayName)
      const description = displayTextValue(skill.description)
      const icons = localSkillIcons(interfaceInfo)
      return {
        id: path || name,
        name,
        ...(displayName ? { displayName } : {}),
        ...(description ? { description } : {}),
        ...icons,
        scope: normalizeSkillScope(scope),
        sourceKind: scope === 'system' ? 'builtin' : 'personal',
        enabled: booleanValue(skill.enabled),
        installed: true,
        recommended: false,
        canToggle: true,
        canUninstall: hasRemovableLocalSkillShape(skill),
        tags: []
      }
    })
  const existingSkillIds = new Set(skills.map((skill) => skill.id))
  for (const rawDetail of pluginDetails) {
    const detail = objectValue(rawDetail)
    const summary = objectValue(detail.summary)
    const pluginId = stringValue(summary.id)
    if (!pluginId) continue
    const pluginDisplayName =
      displayTextValue(objectValue(summary.interface).displayName) || displayTextValue(summary.name)
    const owningPlugin = plugins.find((plugin) => plugin.id === pluginId)
    for (const rawSkill of arrayValue(detail.skills)) {
      const skill = objectValue(rawSkill)
      const name = stringValue(skill.name)
      if (!name) continue
      const path = stringValue(skill.path)
      const id = path || `plugin:${pluginId}:${name}`
      const interfaceInfo = objectValue(skill.interface)
      const icons = pluginSkillIcons(summary, interfaceInfo)
      const existingIndex = skills.findIndex((candidate) => candidate.id === id)
      if (existingIndex >= 0) {
        skills[existingIndex] = {
          ...skills[existingIndex],
          ...icons,
          recommended: true,
          pluginId,
          pluginDisplayName
        }
        continue
      }
      if (existingSkillIds.has(id)) continue
      const installed = owningPlugin?.installed === true
      const displayName = displayTextValue(interfaceInfo.displayName)
      const description = displayTextValue(skill.description)
      skills.push({
        id,
        name,
        ...(displayName ? { displayName } : {}),
        ...(description ? { description } : {}),
        ...icons,
        scope: 'plugin',
        sourceKind: 'marketplace',
        pluginId,
        ...(pluginDisplayName ? { pluginDisplayName } : {}),
        enabled: installed && booleanValue(skill.enabled),
        installed,
        recommended: true,
        canToggle: installed,
        canUninstall: false,
        tags: [],
        ...(!installed
          ? {
              restriction: {
                code: 'unavailable' as const,
                message: '请先安装所属插件'
              }
            }
          : {})
      })
      existingSkillIds.add(id)
    }
  }
  return skills
}

/** Mirrors the Codex manage-skills projection before it renders cards. */
function preferredManagedRawSkills(
  raw: unknown,
  recommendedSkills: PluginCenterGetRecommendedSkillsResult['skills'] | null
): JsonRecord[] {
  if (recommendedSkills === null) return []

  const byName = new Map<string, JsonRecord>()
  for (const candidate of arrayValue(raw).map(objectValue)) {
    if (stringValue(candidate.scope) !== 'user') continue
    if (pluginIdFromRawSkillPath(stringValue(candidate.path)) !== null) continue

    const name = stringValue(candidate.name) || stringValue(candidate.path)
    if (!name) continue

    const existing = byName.get(name)
    if (!existing || rawSkillPrecedes(candidate, existing)) {
      byName.set(name, candidate)
    }
  }

  const recommendedKeys = new Set(
    recommendedSkills.flatMap((skill) => recommendedSkillMatchKeys(skill))
  )
  return [...byName.values()]
    .filter((skill) => !rawSkillMatchesRecommended(skill, recommendedKeys))
    .sort(
      (left, right) =>
        rawSkillDisplayName(left).localeCompare(rawSkillDisplayName(right)) ||
        stringValue(left.name).localeCompare(stringValue(right.name))
    )
}

function rawSkillPrecedes(candidate: JsonRecord, current: JsonRecord): boolean {
  return stringValue(candidate.path).localeCompare(stringValue(current.path)) < 0
}

function pluginIdFromRawSkillPath(path: string): string | null {
  const segments = path
    .trim()
    .replace(/^\.\/+/, '')
    .replaceAll('\\', '/')
    .replace(/\/+$/, '')
    .split('/')
    .filter(Boolean)

  for (let index = 0; index < segments.length; index += 1) {
    if (segments[index]?.toLowerCase() !== 'plugins') continue

    const isCachedPlugin = segments[index + 1]?.toLowerCase() === 'cache'
    const pluginIndex = index + (isCachedPlugin ? 3 : 1)
    const pluginId = segments[pluginIndex]
    if (!pluginId) continue

    const searchAfter = pluginIndex + Number(isCachedPlugin)
    const skillsIndex = segments.findIndex(
      (segment, segmentIndex) => segmentIndex > searchAfter && segment.toLowerCase() === 'skills'
    )
    const skillIndex = skillsIndex < 0 ? searchAfter : skillsIndex + 1
    const skillId = segments[skillIndex]
    const relativePath = segments.slice(skillIndex + 1)
    if (
      skillId &&
      (skillsIndex >= 0 ||
        (relativePath.length === 1 && relativePath[0]?.toLowerCase() === 'skill.md'))
    ) {
      return pluginId
    }
  }

  return null
}

function rawSkillDisplayName(skill: JsonRecord): string {
  return displayTextValue(objectValue(skill.interface).displayName) || stringValue(skill.name)
}

function rawSkillMatchesRecommended(skill: JsonRecord, recommendedKeys: Set<string>): boolean {
  return rawSkillMatchKeys(skill).some((key) => recommendedKeys.has(key))
}

function rawSkillMatchKeys(skill: JsonRecord): string[] {
  const path = stringValue(skill.path)
  return skillMatchKeys([
    rawSkillNameFromPath(path),
    stringValue(skill.name),
    formattedSkillName(stringValue(skill.name)),
    rawSkillDisplayName(skill)
  ])
}

function recommendedSkillMatchKeys(
  skill: PluginCenterGetRecommendedSkillsResult['skills'][number]
): string[] {
  return skillMatchKeys([skill.id, skill.name, formattedSkillName(skill.name)])
}

function skillMatchKeys(values: Array<string | undefined>): string[] {
  const keys = new Set<string>()
  for (const value of values) {
    const normalized = value?.trim().toLowerCase()
    if (!normalized) continue
    keys.add(normalized)
    const compact = normalized.replace(/[^a-z0-9]+/g, '')
    if (compact) keys.add(compact)
  }
  return [...keys]
}

function rawSkillNameFromPath(path: string): string | undefined {
  const segments = path.replaceAll('\\', '/').split('/').filter(Boolean)
  const lastSegment = segments.at(-1)
  if (!lastSegment) return undefined
  return lastSegment.toLowerCase() === 'skill.md' ? segments.at(-2) : lastSegment
}

function formattedSkillName(name: string): string {
  return name.replaceAll(/[-_]+/g, ' ')
}

function normalizeApps(raw: unknown): PluginCenterApp[] {
  return arrayValue(raw)
    .map(objectValue)
    .map((app) => {
      const logo = safeHttpsUrl(app.logoUrlDark) ?? safeHttpsUrl(app.logoUrl)
      const accessible = booleanValue(app.isAccessible)
      const description = displayTextValue(app.description)
      const labels = Object.fromEntries(
        Object.entries(objectValue(app.labels)).flatMap(([key, value]) => {
          const label = stringValue(value)
          return label ? [[key, label]] : []
        })
      )
      return {
        id: requiredString(app.id, 'app id'),
        name: stringValue(app.name) || requiredString(app.id, 'app id'),
        ...(description ? { description } : {}),
        ...(logo ? { icon: { kind: 'url' as const, value: logo } } : {}),
        sourceKind: 'marketplace',
        pluginIds: [],
        pluginDisplayNames: arrayValue(app.pluginDisplayNames).map(stringValue).filter(Boolean),
        ...(Object.keys(labels).length > 0 ? { labels } : {}),
        enabled: booleanValue(app.isEnabled),
        accessible,
        canToggle: true,
        ...(safeHttpUrl(app.installUrl) ? { installUrl: safeHttpUrl(app.installUrl) } : {})
      }
    })
}

function catalogUnavailableReason(catalog: JsonRecord): string | undefined {
  const errors = arrayValue(catalog.marketplaceLoadErrors).map(objectValue)
  if (errors.length > 0) return displayTextValue(errors[0]?.message) || '部分插件市场不可用'
  return arrayValue(catalog.marketplaces).length === 0 ? '暂无可用插件市场' : undefined
}

function isRemoteCatalogDegraded(rawCatalog: unknown): boolean {
  const marketplaces = arrayValue(objectValue(rawCatalog).marketplaces).map(objectValue)
  const hasOfficialLocalMarketplace = marketplaces.some((marketplace) =>
    OFFICIAL_LOCAL_MARKETPLACE_NAMES.has(stringValue(marketplace.name))
  )
  if (!hasOfficialLocalMarketplace) return false

  return !marketplaces.some(
    (marketplace) =>
      stringValue(marketplace.name) === REMOTE_PLUGIN_MARKETPLACE_NAME &&
      arrayValue(marketplace.plugins).length > 0
  )
}

function degradedCatalogValue(
  catalog: unknown,
  lastCompleteCatalog?: unknown
): PluginCatalogCacheValue {
  const hasFallback = lastCompleteCatalog !== undefined
  const visibleCatalog = hasFallback ? lastCompleteCatalog : catalog
  const message = hasFallback ? REMOTE_CATALOG_FALLBACK_MESSAGE : REMOTE_CATALOG_LOCAL_ONLY_MESSAGE
  const normalizedCatalog = objectValue(visibleCatalog)
  return {
    catalog: {
      ...normalizedCatalog,
      marketplaceLoadErrors: [
        {
          marketplacePath: REMOTE_PLUGIN_MARKETPLACE_NAME,
          message
        },
        ...arrayValue(normalizedCatalog.marketplaceLoadErrors)
      ]
    },
    degraded: true,
    ...(hasFallback ? { lastCompleteCatalog } : {})
  }
}

function resolveCacheFreshness<T>(freshness: CacheFreshness<T>, value: T): number {
  return typeof freshness === 'function' ? freshness(value) : freshness
}

function cacheKeyForCwd(cwd: string | undefined): string {
  const value = cwd?.trim()
  if (!value) return ''
  return resolve(value)
}

function pluginDetailCacheKey(
  cwd: string | undefined,
  pluginId: string,
  marketplaceId: string | undefined
): string {
  return `${cacheKeyForCwd(cwd)}\u0000${pluginId}\u0000${marketplaceId ?? ''}`
}

function cacheLogKey(key: string): string {
  if (!key) return 'global'
  return `cwd:${key.length}`
}

function normalizeMcpSnapshot(raw: unknown): McpRawSnapshot {
  const source = objectValue(raw)
  const configResponse = objectValue(source.config)
  return {
    config: objectValue(configResponse.config),
    userConfig: userConfigFromReadResponse(configResponse),
    origins: objectValue(configResponse.origins),
    servers: arrayValue(source.servers)
  }
}

function normalizeMcpForUi(
  raw: McpRawSnapshot,
  pluginDetails: unknown[] = []
): PluginCenterSnapshot['mcp'] {
  const statuses = new Map(
    raw.servers.map(objectValue).map((server) => [stringValue(server.name), server] as const)
  )
  const pluginMetadata = new Map<string, { pluginId: string; pluginDisplayName?: string }>()
  for (const rawDetail of pluginDetails) {
    const detail = objectValue(rawDetail)
    const summary = objectValue(detail.summary)
    const pluginId = stringValue(summary.id)
    if (!pluginId) continue
    const pluginDisplayName =
      displayTextValue(objectValue(summary.interface).displayName) || displayTextValue(summary.name)
    for (const name of arrayValue(detail.mcpServers).map(stringValue).filter(Boolean)) {
      pluginMetadata.set(name, {
        pluginId,
        ...(pluginDisplayName ? { pluginDisplayName } : {})
      })
    }
  }
  const configuredServerNames = mcpConfiguredServerNames(raw.config)
  const pluginServers: PluginCenterPluginMcpServer[] = []
  for (const rawServer of raw.servers) {
    const status = objectValue(rawServer)
    const name = stringValue(status.name)
    if (!name || name === 'daswork_app' || configuredServerNames.has(name)) continue
    const metadata = pluginMetadata.get(name)
    const owner = stringValue(status.pluginId)
    const origin = safeHttpUrl(status.httpOrigin)
    pluginServers.push({
      id: name,
      name,
      enabled: true,
      connected: booleanValue(status.connected),
      authStatus: normalizeAuthStatus(status.authStatus),
      toolCount: nonNegativeInteger(status.toolCount),
      origin: 'plugin',
      editable: false,
      canToggle: false,
      ...(owner && owner !== metadata?.pluginId ? { pluginId: owner } : metadata),
      ...(origin ? { httpOrigin: new URL(origin).origin } : {}),
      transport: origin ? 'streamable-http' : 'unknown',
      restriction: {
        code: 'readonly',
        editable: false,
        message: '此 MCP 服务器由插件提供，请通过所属插件管理。'
      }
    })
  }
  const userServers: PluginCenterSnapshot['mcp']['userServers'] = []
  const userEntries = mcpConfigEntries(raw.userConfig)
  for (const [id, value] of Object.entries(mcpConfigEntries(raw.config))) {
    const status = statuses.get(id) ?? statuses.get(stringValue(value.name)) ?? {}
    const enabled = value.enabled !== false
    const origin = mcpOrigin(raw.origins, id, Boolean(userEntries[id]))
    const editable = origin === 'user'
    const canToggle = editable
    const restriction = editable
      ? undefined
      : { code: 'readonly' as const, message: '此 MCP 服务器来自不可写配置层' }
    if (typeof value.url === 'string') {
      const httpOrigin = safeHttpUrl(status.httpOrigin)
      const server: PluginCenterHttpMcpServer = {
        ...(httpOrigin ? { httpOrigin: new URL(httpOrigin).origin } : {}),
        id,
        name: id,
        enabled,
        connected: booleanValue(status.connected),
        authStatus: normalizeAuthStatus(status.authStatus),
        toolCount: nonNegativeInteger(status.toolCount),
        origin,
        editable,
        canToggle,
        transport: 'streamable-http',
        ...(safeHttpUrl(value.url) ? { url: safeHttpUrl(value.url) } : {}),
        ...(stringValue(value.bearer_token_env_var)
          ? { bearerTokenEnvVar: stringValue(value.bearer_token_env_var) }
          : {}),
        httpHeaders: secretMetadata(value.http_headers),
        envHttpHeaders: envHeaderMetadata(value.env_http_headers),
        ...(restriction ? { restriction } : {})
      }
      userServers.push(server)
      continue
    }
    const server: PluginCenterStdioMcpServer = {
      id,
      name: id,
      enabled,
      connected: booleanValue(status.connected),
      authStatus: normalizeAuthStatus(status.authStatus),
      toolCount: nonNegativeInteger(status.toolCount),
      origin,
      editable,
      canToggle,
      transport: 'stdio',
      ...(stringValue(value.command) ? { command: stringValue(value.command) } : {}),
      args: arrayValue(value.args).map(stringValue).filter(Boolean),
      ...(stringValue(value.cwd) ? { cwd: stringValue(value.cwd) } : {}),
      env: secretMetadata(value.env),
      envVars: envVarMetadata(value.env_vars, editable),
      ...(restriction ? { restriction } : {})
    }
    userServers.push(server)
  }
  return { userServers, pluginServers }
}

function mcpConfiguredServerNames(config: JsonRecord): Set<string> {
  const names = new Set<string>()
  for (const [id, value] of Object.entries(mcpConfigEntries(config))) {
    names.add(id)
    const runtimeName = stringValue(value.name)
    if (runtimeName) names.add(runtimeName)
  }
  return names
}

function mcpConfigEntries(config: JsonRecord): Record<string, JsonRecord> {
  // Codex App Server may expose MCP configuration with either its protocol
  // field (`mcp_servers`) or the legacy/imported JSON field (`mcpServers`).
  // Keep the protocol form authoritative when both are present, matching the
  // reference desktop implementation.
  const entries = objectValue(config.mcp_servers ?? config.mcpServers)
  return Object.fromEntries(
    Object.entries(entries).flatMap(([name, value]) => {
      const entry = objectValue(value)
      return Object.keys(entry).length > 0 ? [[name, entry]] : []
    })
  )
}

function userConfigFromReadResponse(response: JsonRecord): JsonRecord {
  const userLayer = arrayValue(response.layers)
    .map(objectValue)
    .find((layer) => stringValue(objectValue(layer.name).type) === 'user')
  return objectValue(userLayer?.config)
}

function mergeMcpServerValue(
  previous: JsonRecord | undefined,
  input: PluginCenterMcpServerInput
): JsonRecord {
  const next: JsonRecord = { ...(previous ?? {}), enabled: previous?.enabled ?? true }
  if (input.transport === 'stdio') {
    delete next.url
    delete next.bearer_token_env_var
    delete next.http_headers
    delete next.env_http_headers
    next.command = input.command
    setOptional(next, 'args', input.args.length ? input.args : undefined)
    setOptional(next, 'cwd', input.cwd)
    next.env = applySecretPatches(objectValue(previous?.env), input.env)
    setOptional(next, 'env_vars', mergeEnvVars(previous?.env_vars, input.envVars))
  } else {
    delete next.command
    delete next.args
    delete next.cwd
    delete next.env
    delete next.env_vars
    next.url = input.url
    setOptional(next, 'bearer_token_env_var', input.bearerTokenEnvVar)
    next.http_headers = applySecretPatches(objectValue(previous?.http_headers), input.httpHeaders)
    next.env_http_headers = Object.fromEntries(
      input.envHttpHeaders.map((header) => [header.name, header.envVarName])
    )
  }
  return next
}

function mcpTransport(value: JsonRecord): PluginCenterMcpServerInput['transport'] {
  return typeof value.url === 'string' ? 'streamable-http' : 'stdio'
}

function applySecretPatches(
  previous: JsonRecord,
  patches: Array<{ name: string; value: { action: 'keep' | 'set' | 'remove'; value?: string } }>
): JsonRecord {
  const next = { ...previous }
  for (const patch of patches) {
    if (patch.value.action === 'remove') delete next[patch.name]
    if (patch.value.action === 'set') next[patch.name] = patch.value.value ?? ''
  }
  return next
}

function mcpServerMatchesInput(
  server: PluginCenterStdioMcpServer | PluginCenterHttpMcpServer,
  input: PluginCenterMcpServerInput
): boolean {
  if (server.transport !== input.transport) return false
  if (server.transport === 'stdio' && input.transport === 'stdio') {
    return (
      server.command === input.command &&
      orderedStringsEqual(server.args, input.args) &&
      (server.cwd ?? undefined) === (input.cwd ?? undefined) &&
      secretPatchesMatch(server.env, input.env) &&
      stringSetsEqual(
        server.envVars.filter((entry) => entry.editable).map((entry) => entry.name),
        input.envVars
      )
    )
  }
  if (server.transport === 'streamable-http' && input.transport === 'streamable-http') {
    return (
      server.url === input.url &&
      (server.bearerTokenEnvVar ?? undefined) === (input.bearerTokenEnvVar ?? undefined) &&
      secretPatchesMatch(server.httpHeaders, input.httpHeaders) &&
      keyValueSetsEqual(server.envHttpHeaders, input.envHttpHeaders)
    )
  }
  return false
}

function secretPatchesMatch(
  metadata: Array<{ name: string; hasValue: boolean }>,
  patches: Array<{ name: string; value: { action: 'keep' | 'set' | 'remove' } }>
): boolean {
  const byName = new Map(metadata.map((entry) => [entry.name, entry]))
  return patches.every((patch) => {
    const entry = byName.get(patch.name)
    if (patch.value.action === 'remove') return entry === undefined
    if (patch.value.action === 'set') return entry?.hasValue === true
    return entry !== undefined
  })
}

function orderedStringsEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function stringSetsEqual(left: string[], right: string[]): boolean {
  return (
    left.length === right.length &&
    left.every((value) => right.includes(value)) &&
    right.every((value) => left.includes(value))
  )
}

function keyValueSetsEqual(
  left: Array<{ name: string; envVarName: string }>,
  right: Array<{ name: string; envVarName: string }>
): boolean {
  return (
    left.length === right.length &&
    left.every((entry) =>
      right.some(
        (candidate) => candidate.name === entry.name && candidate.envVarName === entry.envVarName
      )
    )
  )
}

function uniqueMcpServerName(displayName: string, entries: Record<string, JsonRecord>): string {
  const base =
    displayName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/[-_]{2,}/g, '-')
      .replace(/^-|-$/g, '') || 'mcp-server'
  let candidate = base
  let suffix = 2
  while (entries[candidate]) candidate = `${base}-${suffix++}`
  return candidate
}

function secretMetadata(
  value: unknown
): Array<{ name: string; hasValue: boolean; editable: boolean }> {
  return Object.entries(objectValue(value)).map(([name, item]) => ({
    name,
    hasValue: typeof item === 'string' && item.length > 0,
    editable: true
  }))
}

function envVarMetadata(
  value: unknown,
  editable: boolean
): Array<{ name: string; source?: 'local' | 'remote'; editable: boolean }> {
  return arrayValue(value).flatMap((item) => {
    if (typeof item === 'string') {
      const name = stringValue(item)
      return name ? [{ name, source: 'local' as const, editable }] : []
    }
    const entry = objectValue(item)
    const name = stringValue(entry.name)
    if (!name) return []
    const source = stringValue(entry.source) === 'remote' ? ('remote' as const) : ('local' as const)
    return [{ name, source, editable: editable && source === 'local' }]
  })
}

function mergeEnvVars(previous: unknown, localNames: string[]): unknown[] | undefined {
  const remoteEntries = arrayValue(previous).filter((item) => {
    if (typeof item === 'string') return false
    return stringValue(objectValue(item).source) === 'remote'
  })
  const next = [
    ...remoteEntries,
    ...localNames
      .map((name) => name.trim())
      .filter(Boolean)
      .filter((name) =>
        remoteEntries.every((entry) => stringValue(objectValue(entry).name) !== name)
      )
      .map((name) => ({ name, source: 'local' as const }))
  ]
  return next.length ? next : undefined
}

function envHeaderMetadata(
  value: unknown
): Array<{ name: string; envVarName: string; editable: boolean }> {
  return Object.entries(objectValue(value)).flatMap(([name, envVarName]) => {
    const normalized = stringValue(envVarName)
    return normalized ? [{ name, envVarName: normalized, editable: true }] : []
  })
}

function mcpOrigin(
  origins: JsonRecord,
  serverId: string,
  hasUserEntry: boolean
): PluginCenterStdioMcpServer['origin'] {
  const serverKey = configPathKey(['mcp_servers', serverId])
  const enabledKey = configPathKey(['mcp_servers', serverId, 'enabled'])
  const metadata = objectValue(origins[serverKey] ?? origins[enabledKey])
  const sourceType = stringValue(objectValue(metadata.name).type)
  switch (sourceType) {
    case 'user':
      return hasUserEntry ? 'user' : 'project'
    case 'project':
      return 'project'
    case 'system':
    case 'packagedDefaults':
      return 'system'
    case 'enterpriseManaged':
    case 'mdm':
    case 'legacyManagedConfigTomlFromFile':
    case 'legacyManagedConfigTomlFromMdm':
    case 'sessionFlags':
      return 'managed'
    default:
      return hasUserEntry ? 'user' : 'project'
  }
}

function pluginIconUrl(
  plugin: JsonRecord,
  interfaceInfo: JsonRecord,
  detailSummary: JsonRecord
): string | undefined {
  const source = objectValue(plugin.source)
  const sourcePath = stringValue(source.path)
  if (stringValue(source.type) === 'local' && sourcePath) {
    return (
      localPluginMediaUrl(interfaceInfo.logoDark, sourcePath) ??
      localPluginMediaUrl(interfaceInfo.logo, sourcePath) ??
      localPluginMediaUrl(interfaceInfo.composerIcon, sourcePath) ??
      localPluginMediaUrl(objectValue(detailSummary.interface).logoDark, sourcePath) ??
      localPluginMediaUrl(objectValue(detailSummary.interface).logo, sourcePath) ??
      localPluginMediaUrl(objectValue(detailSummary.interface).composerIcon, sourcePath)
    )
  }
  return (
    safeHttpsUrl(interfaceInfo.logoUrlDark) ??
    safeHttpsUrl(interfaceInfo.logoUrl) ??
    safeHttpsUrl(interfaceInfo.composerIconUrl)
  )
}

function pluginSkillIcon(
  detailSummary: JsonRecord,
  interfaceInfo: JsonRecord
): { kind: 'url'; value: string } | undefined {
  const { iconSmall, iconLarge } = pluginSkillIcons(detailSummary, interfaceInfo)
  return iconSmall ?? iconLarge
}

type SkillIconFields = {
  iconSmall?: { kind: 'url'; value: string }
  iconLarge?: { kind: 'url'; value: string }
}

function pluginSkillIcons(detailSummary: JsonRecord, interfaceInfo: JsonRecord): SkillIconFields {
  const source = objectValue(detailSummary.source)
  const sourcePath = stringValue(source.path)
  if (stringValue(source.type) === 'local' && sourcePath) {
    return skillIconFields(interfaceInfo, (icon) => {
      const value = localPluginMediaUrl(icon, sourcePath)
      return value ? { kind: 'url', value } : undefined
    })
  }

  return skillIconFields(interfaceInfo, (icon) => {
    const value = safeHttpsUrl(icon)
    return value ? { kind: 'url', value } : undefined
  })
}

function localSkillIcons(interfaceInfo: JsonRecord): SkillIconFields {
  return skillIconFields(interfaceInfo, (icon) => {
    const value = toAppMediaUrl(stringValue(icon))
    return value ? { kind: 'url', value } : undefined
  })
}

function skillIconFields(
  interfaceInfo: JsonRecord,
  toIcon: (value: unknown) => { kind: 'url'; value: string } | undefined
): SkillIconFields {
  const iconSmall = toIcon(interfaceInfo.iconSmall)
  const iconLarge = toIcon(interfaceInfo.iconLarge)
  return {
    ...(iconSmall ? { iconSmall } : {}),
    ...(iconLarge ? { iconLarge } : {})
  }
}

function localPluginMediaUrl(value: unknown, sourcePath: string): string | undefined {
  const rawPath = stringValue(value)
  if (!rawPath) return undefined
  const candidatePath = pathFromFileUrl(rawPath) ?? rawPath
  const root = resolve(sourcePath)
  const absolutePath = isAbsolute(candidatePath)
    ? resolve(candidatePath)
    : resolve(root, candidatePath)
  const relativePath = relative(root, absolutePath)
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return undefined
  }
  return toAppMediaUrl(absolutePath) ?? undefined
}

function pathFromFileUrl(value: string): string | undefined {
  if (!value.startsWith('file:')) return undefined
  try {
    return fileURLToPath(value)
  } catch {
    return undefined
  }
}

function sourceKind(source: unknown): PluginCenterPlugin['sourceKind'] {
  const type = stringValue(objectValue(source).type)
  if (type === 'local') return 'local'
  if (type === 'remote' || type === 'git' || type === 'npm') return 'marketplace'
  return 'unknown'
}

function configPathKey(segments: string[]): string {
  return segments
    .map((segment, index) =>
      index === 0 || segment === 'enabled' ? segment : JSON.stringify(segment)
    )
    .join('.')
}

function normalizeSkillScope(scope: string): PluginCenterSkill['scope'] {
  switch (scope) {
    case 'user':
      return 'personal'
    case 'repo':
      return 'project'
    case 'system':
      return 'system'
    default:
      return 'unknown'
  }
}

function normalizeAuthStatus(value: unknown): PluginCenterStdioMcpServer['authStatus'] {
  const status = stringValue(value)
  return status === 'unsupported' ||
    status === 'notLoggedIn' ||
    status === 'bearerToken' ||
    status === 'oAuth'
    ? status
    : 'unknown'
}

async function safeRead<T>(read: () => Promise<T>): Promise<SafeResult<T>> {
  try {
    return { ok: true, value: await read() }
  } catch (error) {
    if (isPluginCenterAbortError(error)) throw error
    return {
      ok: false,
      restriction: {
        code: 'error',
        message: '该数据源暂时不可用'
      }
    }
  }
}

function isPluginCenterAbortError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : ''
  return (
    error instanceof PluginCenterAbortError ||
    (error instanceof Error && error.name === 'AbortError') ||
    (error instanceof Error && error.constructor.name === 'CodexRequestCancelledError') ||
    code === 'app_server_request_cancelled' ||
    (typeof DOMException !== 'undefined' &&
      error instanceof DOMException &&
      error.name === 'AbortError')
  )
}

function pluginCenterProviderContextArgs(
  context: PluginCenterExecutionContext
): [] | [PluginCenterExecutionContext] {
  return context.signal ? [{ signal: context.signal }] : []
}

function capabilityFor(...results: SafeResult<unknown>[]): SnapshotCapability {
  const failed = results.find((result) => !result.ok)
  return failed ? { available: false, restriction: failed.restriction } : { available: true }
}

function objectValue(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {}
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function displayTextValue(value: unknown): string {
  return stringValue(value).slice(0, PLUGIN_CENTER_DISPLAY_TEXT_MAX_LENGTH)
}

function detailTextValue(value: unknown): string | undefined {
  const text = stringValue(value).slice(0, 5_000)
  return text || undefined
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

function safeBrandColor(value: unknown): string | undefined {
  const color = stringValue(value)
  return /^(?:#[0-9a-fA-F]{3,8}|rgba?\([^()]{1,80}\))$/.test(color) ? color : undefined
}

function booleanValue(value: unknown): boolean {
  return value === true
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function optionalNonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

function requiredString(value: unknown, label: string): string {
  const result = stringValue(value)
  if (!result) throw new Error(`Invalid ${label} from Codex app server`)
  return result
}

function safeHttpUrl(value: unknown): string | undefined {
  const candidate = stringValue(value)
  if (!candidate || candidate.length > 4_000) return undefined
  try {
    const url = new URL(candidate)
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username.length > 0 ||
      url.password.length > 0
    ) {
      return undefined
    }
    return url.toString()
  } catch {
    return undefined
  }
}

function safeAppInstallUrl(value: unknown): string | undefined {
  const url = safeHttpUrl(value)
  if (!url) return undefined
  const parsed = new URL(url)
  parsed.hash = ''
  return parsed.toString()
}

function safeHttpsUrl(value: unknown): string | undefined {
  const url = safeHttpUrl(value)
  return url?.startsWith('https:') ? url : undefined
}

function setOptional(target: JsonRecord, key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') delete target[key]
  else target[key] = value
}
