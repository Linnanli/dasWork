import { z } from 'zod'
import type {
  MarketListInput,
  MarketListResult,
  MarketDetailInput,
  MarketDetailResult,
  MarketActionInput,
  MarketActionResult
} from './enterpriseMarketApi'

export const PLUGIN_CENTER_API_VERSION = 1 as const
export const PLUGIN_CENTER_DISPLAY_TEXT_MAX_LENGTH = 500 as const
export const PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES = 512 * 1024

export const pluginCenterIpcChannels = {
  listEnterpriseMarket: 'codex:plugin-center:enterprise-list',
  getEnterpriseDetail: 'codex:plugin-center:enterprise-detail',
  changeEnterpriseItem: 'codex:plugin-center:enterprise-change',
  getSnapshot: 'codex:plugin-center:get-snapshot',
  getPrimaryRuntimeStatus: 'codex:plugin-center:get-primary-runtime-status',
  installOrRepairPrimaryRuntime: 'codex:plugin-center:install-or-repair-primary-runtime',
  runPrimaryRuntimeUpdate: 'codex:plugin-center:run-primary-runtime-update',
  cancelPrimaryRuntime: 'codex:plugin-center:cancel-primary-runtime',
  getInstalledPlugins: 'codex:plugin-center:get-installed-plugins',
  getPluginDetail: 'codex:plugin-center:get-plugin-detail',
  getAppTools: 'codex:plugin-center:get-app-tools',
  getSkillContents: 'codex:plugin-center:get-skill-contents',
  getRecommendedSkills: 'codex:plugin-center:get-recommended-skills',
  changeMarketplace: 'codex:plugin-center:change-marketplace',
  trustPluginHooks: 'codex:plugin-center:trust-plugin-hooks',
  addMarketplace: 'codex:plugin-center:add-marketplace',
  installPlugin: 'codex:plugin-center:install-plugin',
  installLocalPlugin: 'codex:plugin-center:install-local-plugin',
  installRecommendedSkill: 'codex:plugin-center:install-recommended-skill',
  uninstallPlugin: 'codex:plugin-center:uninstall-plugin',
  uninstallSkill: 'codex:plugin-center:uninstall-skill',
  setPluginEnabled: 'codex:plugin-center:set-plugin-enabled',
  setSkillEnabled: 'codex:plugin-center:set-skill-enabled',
  setAppEnabled: 'codex:plugin-center:set-app-enabled',
  manageConnector: 'codex:plugin-center:manage-connector',
  loginMcpServer: 'codex:plugin-center:login-mcp-server',
  setMcpServerEnabled: 'codex:plugin-center:set-mcp-server-enabled',
  upsertMcpServer: 'codex:plugin-center:upsert-mcp-server',
  removeMcpServer: 'codex:plugin-center:remove-mcp-server',
  cancelRequest: 'codex:plugin-center:cancel-request'
} as const

export const pluginCenterIpcEvents = {
  enterpriseChanged: 'codex:plugin-center:enterprise-changed',
  primaryRuntimeStatus: 'codex:plugin-center:primary-runtime-status'
} as const

const nonEmptyStringSchema = z.string().trim().min(1)
const optionalDisplayStringSchema = z
  .string()
  .trim()
  .min(1)
  .max(PLUGIN_CENTER_DISPLAY_TEXT_MAX_LENGTH)
  .optional()
const idSchema = z.string().trim().min(1).max(300)
export const pluginCenterIpcRequestIdSchema = z
  .string()
  .trim()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/)
export const pluginCenterIpcCancelRequestSchema = z
  .object({
    requestId: pluginCenterIpcRequestIdSchema
  })
  .strict()

export type PluginCenterIpcCancelRequest = z.infer<typeof pluginCenterIpcCancelRequestSchema>

export const pluginCenterIpcRequestEnvelopeBaseSchema = z
  .object({
    requestId: pluginCenterIpcRequestIdSchema,
    payload: z.unknown()
  })
  .strict()

export function parsePluginCenterIpcRequestEnvelope<T>(
  value: unknown,
  payloadSchema: { parse(value: unknown, options?: { jitless: boolean }): T },
  options?: { jitless: boolean }
): { requestId: string; payload: T } {
  const envelope = pluginCenterIpcRequestEnvelopeBaseSchema.parse(value, options)
  return {
    requestId: envelope.requestId,
    payload: payloadSchema.parse(envelope.payload, options)
  }
}

export type PluginCenterRequestOptions = {
  signal?: AbortSignal
  /** Renderer-owned request id used to relay cancellation across Electron's context bridge. */
  requestId?: string
}

const stringListSchema = z.array(nonEmptyStringSchema).default([])
const recommendedSkillRepoPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(1_000)
  .regex(/^(?!\/)(?!.*\/\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[A-Za-z0-9._/-]+$/, {
    message: 'Recommended skill path must be a relative POSIX path without traversal'
  })

const httpUrlSchema = z
  .string()
  .trim()
  .max(4_000)
  .url()
  .refine((value) => {
    const parsed = new URL(value)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    )
  }, 'URL must use http or https and must not contain credentials')

const safeImageUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    const protocol = new URL(value).protocol
    return protocol === 'app:' || protocol === 'http:' || protocol === 'https:'
  }, 'Image URL must use app, http, or https')

const detailDisplayStringSchema = z.string().trim().min(1).max(5_000)

const uniqueTrimmedListSchema = z
  .array(z.string().trim().min(1).max(500))
  .max(100)
  .transform((values) => [...new Set(values)])

const trimmedListSchema = z.array(z.string().trim().min(1).max(500)).max(100).default([])

export const pluginCenterSourceKindSchema = z.enum([
  'builtin',
  'personal',
  'marketplace',
  'local',
  'unknown'
])

export type PluginCenterSourceKind = z.infer<typeof pluginCenterSourceKindSchema>

export const pluginCenterIconSchema = z
  .object({
    kind: z.enum(['url', 'data', 'initials', 'lucide']),
    value: z.string().trim().min(1).max(4_000)
  })
  .strict()

export type PluginCenterIcon = z.infer<typeof pluginCenterIconSchema>

export const pluginCenterRestrictionSchema = z
  .object({
    code: z.enum(['policy', 'inaccessible', 'readonly', 'unavailable', 'unsupported', 'error']),
    message: z.string().trim().min(1).max(1_000),
    source: z
      .enum(['user', 'project', 'system', 'mdm', 'enterprise', 'session', 'managed', 'unknown'])
      .optional(),
    editable: z.boolean().optional()
  })
  .strict()

export type PluginCenterRestriction = z.infer<typeof pluginCenterRestrictionSchema>

const pluginCenterMentionSchema = z
  .object({
    path: z
      .string()
      .trim()
      .regex(/^(?:app|plugin):\/\/[^\s]+$/)
      .max(600),
    name: nonEmptyStringSchema.max(300)
  })
  .strict()

export const pluginCenterConfigRestrictionSourceSchema = z.enum([
  'user',
  'project',
  'system',
  'mdm',
  'enterprise',
  'session',
  'managed',
  'unknown'
])

export type PluginCenterConfigRestrictionSource = z.infer<
  typeof pluginCenterConfigRestrictionSourceSchema
>

export const pluginCenterToolRestrictionKindSchema = z.enum([
  'admin',
  'configuration',
  'unavailable',
  'unknown'
])

export type PluginCenterToolRestrictionKind = z.infer<typeof pluginCenterToolRestrictionKindSchema>

export const pluginCenterAppToolRestrictionSchema = z
  .object({
    source: pluginCenterConfigRestrictionSourceSchema.optional(),
    kind: pluginCenterToolRestrictionKindSchema,
    message: z.string().trim().min(1).max(1_000),
    recoveryKeyPath: z.string().trim().min(1).max(600).optional(),
    editable: z.boolean()
  })
  .strict()

export type PluginCenterAppToolRestriction = z.infer<typeof pluginCenterAppToolRestrictionSchema>

export const pluginCenterRequestContextSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    cwd: z.string().trim().min(1).optional(),
    threadId: z.string().trim().min(1).optional()
  })
  .strict()

export type PluginCenterRequestContext = z.infer<typeof pluginCenterRequestContextSchema>

export const pluginCenterInstalledPluginsRequestSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    cwd: z.string().trim().min(1).optional(),
    forceRefresh: z.boolean().optional()
  })
  .strict()

export type PluginCenterInstalledPluginsRequest = z.infer<
  typeof pluginCenterInstalledPluginsRequestSchema
>

export const pluginCenterSnapshotSectionSchema = z.enum(['plugins', 'skills', 'apps', 'mcp'])

export type PluginCenterSnapshotSection = z.infer<typeof pluginCenterSnapshotSectionSchema>

export const pluginCenterSkillListModeSchema = z.enum(['manage'])

export type PluginCenterSkillListMode = z.infer<typeof pluginCenterSkillListModeSchema>

export const pluginCenterSnapshotRequestSchema = pluginCenterRequestContextSchema.extend({
  forceRefresh: z.boolean().optional(),
  sections: z
    .array(pluginCenterSnapshotSectionSchema)
    .min(1)
    .max(4)
    .transform((sections) => [...new Set(sections)])
    .optional(),
  includePluginDetails: z.boolean().optional(),
  skillListMode: pluginCenterSkillListModeSchema.optional()
})

export type PluginCenterSnapshotRequest = z.infer<typeof pluginCenterSnapshotRequestSchema>

const catalogItemBaseSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema,
    displayName: optionalDisplayStringSchema,
    description: optionalDisplayStringSchema,
    icon: pluginCenterIconSchema.optional(),
    sourceKind: pluginCenterSourceKindSchema,
    marketplaceId: idSchema.optional(),
    marketplaceName: optionalDisplayStringSchema,
    categories: stringListSchema,
    tags: stringListSchema,
    featured: z.boolean().default(false),
    installed: z.boolean(),
    enabled: z.boolean(),
    canInstall: z.boolean().default(true),
    canUninstall: z.boolean().default(true),
    canToggle: z.boolean().default(true),
    restriction: pluginCenterRestrictionSchema.optional()
  })
  .strict()

export const pluginCenterPluginSchema = catalogItemBaseSchema.extend({
  kind: z.literal('plugin'),
  canUpdateFromDirectory: z.boolean().optional(),
  accountLinked: z.boolean().optional(),
  installedAt: z.number().int().nonnegative().optional(),
  versionLabel: optionalDisplayStringSchema,
  author: optionalDisplayStringSchema,
  skillCount: z.number().int().nonnegative().optional(),
  appCount: z.number().int().nonnegative().optional(),
  mcpServerCount: z.number().int().nonnegative().optional()
})

export type PluginCenterPlugin = z.infer<typeof pluginCenterPluginSchema>

export const pluginCenterSkillScopeSchema = z.enum([
  'personal',
  'workspace',
  'project',
  'plugin',
  'system',
  'unknown'
])

export type PluginCenterSkillScope = z.infer<typeof pluginCenterSkillScopeSchema>

export const pluginCenterSkillSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema,
    displayName: optionalDisplayStringSchema,
    description: optionalDisplayStringSchema,
    iconSmall: pluginCenterIconSchema.optional(),
    iconLarge: pluginCenterIconSchema.optional(),
    scope: pluginCenterSkillScopeSchema,
    sourceKind: pluginCenterSourceKindSchema,
    pluginId: idSchema.optional(),
    pluginDisplayName: optionalDisplayStringSchema,
    enabled: z.boolean(),
    installed: z.boolean().default(true),
    recommended: z.boolean().default(false),
    canToggle: z.boolean().default(true),
    canUninstall: z.boolean().default(false),
    restriction: pluginCenterRestrictionSchema.optional(),
    tags: stringListSchema
  })
  .strict()

export type PluginCenterSkill = z.infer<typeof pluginCenterSkillSchema>

/** A curated skill fetched and installed wholly by the main process. */
export const pluginCenterRecommendedSkillSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema,
    description: optionalDisplayStringSchema,
    shortDescription: optionalDisplayStringSchema,
    iconSmall: pluginCenterIconSchema.optional(),
    iconLarge: pluginCenterIconSchema.optional(),
    repoPath: recommendedSkillRepoPathSchema
  })
  .strict()

export type PluginCenterRecommendedSkill = z.infer<typeof pluginCenterRecommendedSkillSchema>

const managedAppSchema = z.strictObject({
  serverId: z.string().uuid(),
  oauth: z.boolean(),
  status: z.enum(['disconnected', 'authorizing', 'connected', 'reauthorize', 'paused', 'failed'])
})
export const pluginCenterAppSchema = z
  .object({
    managed: managedAppSchema.optional(),
    id: idSchema,
    name: nonEmptyStringSchema,
    displayName: optionalDisplayStringSchema,
    description: optionalDisplayStringSchema,
    icon: pluginCenterIconSchema.optional(),
    sourceKind: pluginCenterSourceKindSchema,
    pluginIds: z.array(idSchema).default([]),
    pluginDisplayNames: stringListSchema,
    labels: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean(),
    accessible: z.boolean(),
    canToggle: z.boolean().default(true),
    installUrl: httpUrlSchema.optional(),
    restriction: pluginCenterRestrictionSchema.optional()
  })
  .strict()

export type PluginCenterApp = z.infer<typeof pluginCenterAppSchema>

export const pluginCenterMcpAuthStatusSchema = z.enum([
  'unsupported',
  'notLoggedIn',
  'bearerToken',
  'oAuth',
  'unknown'
])

export type PluginCenterMcpAuthStatus = z.infer<typeof pluginCenterMcpAuthStatusSchema>

export const pluginCenterMcpOriginSchema = z.enum([
  'user',
  'project',
  'system',
  'managed',
  'plugin',
  'unknown'
])

export type PluginCenterMcpOrigin = z.infer<typeof pluginCenterMcpOriginSchema>

export const pluginCenterSecretMetadataSchema = z
  .object({
    name: nonEmptyStringSchema,
    hasValue: z.boolean(),
    editable: z.boolean().default(true)
  })
  .strict()

export type PluginCenterSecretMetadata = z.infer<typeof pluginCenterSecretMetadataSchema>

export const pluginCenterEnvVarMetadataSchema = z
  .object({
    name: nonEmptyStringSchema,
    source: z.enum(['local', 'remote']).optional(),
    editable: z.boolean().default(true)
  })
  .strict()

export type PluginCenterEnvVarMetadata = z.infer<typeof pluginCenterEnvVarMetadataSchema>

export const pluginCenterEnvHeaderMetadataSchema = z
  .object({
    name: nonEmptyStringSchema,
    envVarName: nonEmptyStringSchema,
    editable: z.boolean().default(true)
  })
  .strict()

export type PluginCenterEnvHeaderMetadata = z.infer<typeof pluginCenterEnvHeaderMetadataSchema>

const mcpServerBaseSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema,
    displayName: optionalDisplayStringSchema,
    enabled: z.boolean(),
    connected: z.boolean(),
    authStatus: pluginCenterMcpAuthStatusSchema,
    httpOrigin: z.string().url().optional(),
    toolCount: z.number().int().nonnegative(),
    origin: pluginCenterMcpOriginSchema,
    editable: z.boolean(),
    canToggle: z.boolean().default(false),
    restriction: pluginCenterRestrictionSchema.optional()
  })
  .strict()

export const pluginCenterStdioMcpServerSchema = mcpServerBaseSchema.extend({
  transport: z.literal('stdio'),
  command: nonEmptyStringSchema.optional(),
  args: stringListSchema,
  cwd: z.string().trim().min(1).optional(),
  env: z.array(pluginCenterSecretMetadataSchema).default([]),
  envVars: z.array(pluginCenterEnvVarMetadataSchema).default([])
})

export type PluginCenterStdioMcpServer = z.infer<typeof pluginCenterStdioMcpServerSchema>

export const pluginCenterHttpMcpServerSchema = mcpServerBaseSchema.extend({
  transport: z.literal('streamable-http'),
  url: httpUrlSchema.optional(),
  bearerTokenEnvVar: z.string().trim().min(1).optional(),
  httpHeaders: z.array(pluginCenterSecretMetadataSchema).default([]),
  envHttpHeaders: z.array(pluginCenterEnvHeaderMetadataSchema).default([])
})

export type PluginCenterHttpMcpServer = z.infer<typeof pluginCenterHttpMcpServerSchema>

export const pluginCenterUserMcpServerSchema = z.discriminatedUnion('transport', [
  pluginCenterStdioMcpServerSchema,
  pluginCenterHttpMcpServerSchema
])

export type PluginCenterUserMcpServer = z.infer<typeof pluginCenterUserMcpServerSchema>

export const pluginCenterPluginMcpServerSchema = mcpServerBaseSchema
  .extend({
    origin: z.literal('plugin'),
    editable: z.literal(false),
    pluginId: idSchema.optional(),
    pluginDisplayName: optionalDisplayStringSchema,
    transport: z.enum(['stdio', 'streamable-http', 'unknown'])
  })
  .strict()

export type PluginCenterPluginMcpServer = z.infer<typeof pluginCenterPluginMcpServerSchema>

const managedMcpServerSchema = managedAppSchema.extend({
  name: nonEmptyStringSchema,
  enabled: z.boolean()
})
export type ManagedMcpServer = z.infer<typeof managedMcpServerSchema>

export const pluginCenterMcpSnapshotSchema = z
  .object({
    managedServers: z.array(managedMcpServerSchema).optional(),
    userServers: z.array(pluginCenterUserMcpServerSchema),
    pluginServers: z.array(pluginCenterPluginMcpServerSchema)
  })
  .strict()

export type PluginCenterMcpSnapshot = z.infer<typeof pluginCenterMcpSnapshotSchema>

export const pluginCenterMarketplaceSchema = z
  .object({
    management: z.enum(['local', 'git']).optional(),
    id: idSchema,
    name: nonEmptyStringSchema,
    source: nonEmptyStringSchema,
    refName: z.string().trim().min(1).optional(),
    sparsePaths: uniqueTrimmedListSchema.default([])
  })
  .strict()

export type PluginCenterMarketplace = z.infer<typeof pluginCenterMarketplaceSchema>

export const pluginCenterSnapshotCapabilitySchema = z
  .object({
    available: z.boolean(),
    restriction: pluginCenterRestrictionSchema.optional()
  })
  .strict()

export type PluginCenterSnapshotCapability = z.infer<typeof pluginCenterSnapshotCapabilitySchema>

export const pluginCenterSnapshotCapabilitiesSchema = z
  .object({
    plugins: pluginCenterSnapshotCapabilitySchema,
    skills: pluginCenterSnapshotCapabilitySchema,
    apps: pluginCenterSnapshotCapabilitySchema,
    mcp: pluginCenterSnapshotCapabilitySchema
  })
  .strict()

export type PluginCenterSnapshotCapabilities = z.infer<
  typeof pluginCenterSnapshotCapabilitiesSchema
>

export const pluginCenterSnapshotSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    generatedAt: z.string().datetime({ offset: true }),
    plugins: z.array(pluginCenterPluginSchema),
    skills: z.array(pluginCenterSkillSchema),
    apps: z.array(pluginCenterAppSchema),
    mcp: pluginCenterMcpSnapshotSchema,
    marketplaces: z.array(pluginCenterMarketplaceSchema),
    capabilities: pluginCenterSnapshotCapabilitiesSchema.optional(),
    catalogUnavailableReason: optionalDisplayStringSchema
  })
  .strict()

export type PluginCenterSnapshot = z.infer<typeof pluginCenterSnapshotSchema>

export const pluginCenterSnapshotResultSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    snapshot: pluginCenterSnapshotSchema
  })
  .strict()

export type PluginCenterSnapshotResult = z.infer<typeof pluginCenterSnapshotResultSchema>

const pluginCenterPrimaryRuntimeStateSchema = z.enum([
  'disabled',
  'resolving',
  'checking',
  'missing',
  'downloading',
  'verifying',
  'extracting',
  'validating',
  'installing',
  'activating',
  'configuring',
  'committing',
  'rolling-back',
  'broken',
  'unsupported',
  'ready',
  'update-available',
  'failed'
])

export const pluginCenterPrimaryRuntimeStatusSchema = z
  .object({
    state: pluginCenterPrimaryRuntimeStateSchema,
    operationId: z.string().trim().min(1).max(200).optional(),
    callId: z.string().trim().min(1).max(200).optional(),
    currentVersion: optionalDisplayStringSchema,
    targetVersion: optionalDisplayStringSchema,
    manifestSequence: z.number().int().positive().optional(),
    downloadedBytes: z.number().int().nonnegative().optional(),
    downloadSizeBytes: z.number().int().positive().optional(),
    nextCheckAt: z.string().datetime({ offset: true }).optional(),
    failureKind: z
      .enum(['network', 'integrity', 'storage', 'unsupported', 'provenance', 'unavailable'])
      .optional(),
    failureCategory: z
      .enum([
        'aborted',
        'unsupported_host',
        'invalid_manifest',
        'disk_full',
        'permission_denied',
        'network_fetch_failed',
        'timeout',
        'checksum_mismatch',
        'http_client_error',
        'http_server_error',
        'archive_processing_failed',
        'validation_failed',
        'post_install_failed',
        'filesystem_error',
        'unknown'
      ])
      .optional(),
    failureStage: z
      .enum([
        'resolve_manifest',
        'create_staging_directory',
        'prepare_archive',
        'download_archive',
        'verify_checksum',
        'list_archive',
        'extract_archive',
        'validate_payload',
        'activate_runtime',
        'validate_cached_runtime',
        'sync_plugins',
        'sync_skills',
        'reload_skills',
        'cleanup'
      ])
      .optional(),
    failureDomain: z
      .enum([
        'metadata',
        'network',
        'archive',
        'payload',
        'activation',
        'post_install',
        'filesystem',
        'unknown'
      ])
      .optional(),
    errorCode: z.string().trim().min(1).max(120).optional(),
    retryable: z.boolean().optional(),
    runtimeActive: z.boolean().optional(),
    pluginReady: z.boolean().optional(),
    message: optionalDisplayStringSchema,
    recovery: optionalDisplayStringSchema,
    canInstallOrRepair: z.boolean(),
    canRunUpdate: z.boolean(),
    canCancel: z.boolean()
  })
  .strict()

export type PluginCenterPrimaryRuntimeStatus = z.infer<
  typeof pluginCenterPrimaryRuntimeStatusSchema
>

export const pluginCenterPrimaryRuntimeRequestSchema = z
  .object({ version: z.literal(PLUGIN_CENTER_API_VERSION) })
  .strict()

export type PluginCenterPrimaryRuntimeRequest = z.infer<
  typeof pluginCenterPrimaryRuntimeRequestSchema
>

export const pluginCenterPrimaryRuntimeResultSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    runtime: pluginCenterPrimaryRuntimeStatusSchema
  })
  .strict()

export type PluginCenterPrimaryRuntimeResult = z.infer<
  typeof pluginCenterPrimaryRuntimeResultSchema
>

export const pluginCenterInstalledPluginsResultSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    generatedAt: z.string().datetime({ offset: true }),
    plugins: z.array(pluginCenterPluginSchema)
  })
  .strict()

export type PluginCenterInstalledPluginsResult = z.infer<
  typeof pluginCenterInstalledPluginsResultSchema
>

export const pluginCenterItemRefSchema = z
  .object({
    id: idSchema
  })
  .strict()

export type PluginCenterItemRef = z.infer<typeof pluginCenterItemRefSchema>

export const pluginCenterPluginRefSchema = pluginCenterItemRefSchema
  .extend({
    marketplaceId: idSchema.optional()
  })
  .strict()

export type PluginCenterPluginRef = z.infer<typeof pluginCenterPluginRefSchema>

export const pluginCenterGetPluginDetailRequestSchema = pluginCenterRequestContextSchema
  .extend({
    plugin: pluginCenterPluginRefSchema,
    forceRefresh: z.boolean().optional()
  })
  .strict()

export type PluginCenterGetPluginDetailRequest = z.infer<
  typeof pluginCenterGetPluginDetailRequestSchema
>

const pluginCenterPluginDetailAppSchema = z
  .object({
    managed: managedAppSchema.optional(),
    id: idSchema,
    name: nonEmptyStringSchema,
    description: optionalDisplayStringSchema,
    category: optionalDisplayStringSchema,
    installUrl: httpUrlSchema.optional(),
    settingsUrl: httpUrlSchema.optional(),
    icon: pluginCenterIconSchema.optional(),
    mention: pluginCenterMentionSchema.refine(
      (mention) => mention.path.startsWith('app://'),
      'App mention path must use app://'
    ),
    multiAccountCapability: z.enum(['supported', 'unsupported', 'unknown']),
    enabled: z.boolean().default(true),
    accessible: z.boolean().default(true),
    canToggle: z.boolean().default(true),
    restriction: pluginCenterRestrictionSchema.optional()
  })
  .strict()

const pluginCenterPluginDetailSkillSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema,
    displayName: optionalDisplayStringSchema,
    description: optionalDisplayStringSchema,
    icon: pluginCenterIconSchema.optional(),
    enabled: z.boolean(),
    canToggle: z.boolean().default(true)
  })
  .strict()

const hookReviewId = z.string().regex(/^[0-9a-f]{64}$/u)
const pluginHook = z.strictObject({
  id: hookReviewId,
  event: nonEmptyStringSchema,
  handler: nonEmptyStringSchema,
  enabled: z.boolean(),
  trust: z.enum(['untrusted', 'trusted', 'modified', 'managed'])
})
const pluginTemplate = z.strictObject({
  id: idSchema,
  name: nonEmptyStringSchema,
  description: optionalDisplayStringSchema,
  apps: z.array(z.strictObject({ id: idSchema, name: nonEmptyStringSchema })),
  unavailable: optionalDisplayStringSchema
})

export const pluginCenterPluginDetailSchema = z
  .object({
    hooks: z.array(pluginHook).optional(),
    hookReviewUnavailable: z.boolean().optional(),
    appTemplates: z.array(pluginTemplate).optional(),
    plugin: pluginCenterPluginSchema,
    mention: pluginCenterMentionSchema.refine(
      (mention) => mention.path.startsWith('plugin://'),
      'Plugin mention path must use plugin://'
    ),
    longDescription: detailDisplayStringSchema.optional(),
    capabilities: z.array(optionalDisplayStringSchema.unwrap()).max(30).default([]),
    defaultPrompts: z
      .array(z.string().trim().min(1).max(128))
      .max(3)
      .transform((values) => [...new Set(values)]),
    brandColor: z
      .string()
      .trim()
      .regex(/^(?:#[0-9a-fA-F]{3,8}|rgba?\([^()]{1,80}\))$/)
      .optional(),
    screenshots: z.array(safeImageUrlSchema).max(8).default([]),
    websiteUrl: httpUrlSchema.optional(),
    privacyPolicyUrl: httpUrlSchema.optional(),
    termsOfServiceUrl: httpUrlSchema.optional(),
    apps: z.array(pluginCenterPluginDetailAppSchema).max(50).default([]),
    onboardingSkillId: idSchema.optional(),
    skills: z.array(pluginCenterPluginDetailSkillSchema).max(100).default([]),
    mcpServers: z.array(nonEmptyStringSchema.max(300)).max(100).default([])
  })
  .strict()

export type PluginCenterPluginDetail = z.infer<typeof pluginCenterPluginDetailSchema>

export const pluginCenterGetPluginDetailResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('ready'),
      detail: pluginCenterPluginDetailSchema
    })
    .strict(),
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('missing'),
      missingReason: z.enum(['not_found', 'ambiguous'])
    })
    .strict()
])

export type PluginCenterGetPluginDetailResult = z.infer<
  typeof pluginCenterGetPluginDetailResultSchema
>

export const pluginCenterGetAppToolsRequestSchema = pluginCenterRequestContextSchema
  .extend({
    app: pluginCenterItemRefSchema,
    forceRefresh: z.boolean().optional()
  })
  .strict()

export type PluginCenterGetAppToolsRequest = z.infer<typeof pluginCenterGetAppToolsRequestSchema>

export const pluginCenterAppToolSummarySchema = z
  .object({
    name: nonEmptyStringSchema.max(300),
    title: optionalDisplayStringSchema,
    description: optionalDisplayStringSchema,
    enabled: z.boolean().default(true),
    disabledReason: optionalDisplayStringSchema,
    readOnly: z.boolean().default(false),
    restriction: pluginCenterAppToolRestrictionSchema.optional()
  })
  .strict()

export type PluginCenterAppToolSummary = z.infer<typeof pluginCenterAppToolSummarySchema>

export const pluginCenterGetAppToolsResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('ready'),
      app: pluginCenterItemRefSchema,
      tools: z.array(pluginCenterAppToolSummarySchema).max(200)
    })
    .strict(),
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('missing'),
      app: pluginCenterItemRefSchema,
      missingReason: z.enum(['not_found', 'unavailable'])
    })
    .strict()
])

export type PluginCenterGetAppToolsResult = z.infer<typeof pluginCenterGetAppToolsResultSchema>

export const pluginCenterSkillRefSchema = z
  .object({
    id: idSchema,
    name: nonEmptyStringSchema
  })
  .strict()

export type PluginCenterSkillRef = z.infer<typeof pluginCenterSkillRefSchema>

export const pluginCenterGetSkillContentsRequestSchema = pluginCenterRequestContextSchema
  .extend({
    // Plugin context is required only for remote or uninstalled plugin skills.
    // Local skills are resolved from the server-owned skills/list result.
    plugin: pluginCenterPluginRefSchema.optional(),
    skill: pluginCenterSkillRefSchema,
    forceRefresh: z.boolean().optional()
  })
  .strict()

export type PluginCenterGetSkillContentsRequest = z.infer<
  typeof pluginCenterGetSkillContentsRequestSchema
>

export const pluginCenterGetSkillContentsResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('ready'),
      plugin: pluginCenterPluginRefSchema.optional(),
      skill: pluginCenterSkillRefSchema,
      contents: z.string().max(PLUGIN_CENTER_SKILL_CONTENTS_MAX_BYTES),
      localPath: z.string().trim().min(1).max(4_000).optional()
    })
    .strict(),
  z
    .object({
      version: z.literal(PLUGIN_CENTER_API_VERSION),
      status: z.literal('missing'),
      plugin: pluginCenterPluginRefSchema.optional(),
      skill: pluginCenterSkillRefSchema,
      missingReason: z.enum(['not_found', 'ambiguous', 'unavailable'])
    })
    .strict()
])

export type PluginCenterGetSkillContentsResult = z.infer<
  typeof pluginCenterGetSkillContentsResultSchema
>

export const pluginCenterGetRecommendedSkillsRequestSchema = pluginCenterRequestContextSchema
  .extend({ forceRefresh: z.boolean().optional() })
  .strict()

export type PluginCenterGetRecommendedSkillsRequest = z.infer<
  typeof pluginCenterGetRecommendedSkillsRequestSchema
>

export const pluginCenterGetRecommendedSkillsResultSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    skills: z.array(pluginCenterRecommendedSkillSchema).max(500),
    fetchedAt: z.string().datetime(),
    source: z.enum(['git', 'cache']),
    error: optionalDisplayStringSchema
  })
  .strict()

export type PluginCenterGetRecommendedSkillsResult = z.infer<
  typeof pluginCenterGetRecommendedSkillsResultSchema
>

export const pluginCenterInstallRecommendedSkillRequestSchema = pluginCenterRequestContextSchema
  .extend({
    id: idSchema,
    repoPath: recommendedSkillRepoPathSchema
  })
  .strict()

export type PluginCenterInstallRecommendedSkillRequest = z.infer<
  typeof pluginCenterInstallRecommendedSkillRequestSchema
>

export const pluginCenterUninstallSkillRequestSchema = pluginCenterRequestContextSchema
  .extend({
    skill: pluginCenterSkillRefSchema
  })
  .strict()

export type PluginCenterUninstallSkillRequest = z.infer<
  typeof pluginCenterUninstallSkillRequestSchema
>

export const pluginCenterInstallPluginRequestSchema = pluginCenterRequestContextSchema
  .extend({
    plugin: pluginCenterPluginRefSchema
  })
  .strict()

export type PluginCenterInstallPluginRequest = z.infer<
  typeof pluginCenterInstallPluginRequestSchema
>

// The native picker owns the source path. The renderer may only identify an existing update target.
export const pluginCenterInstallLocalPluginRequestSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    updatePluginId: idSchema.optional()
  })
  .strict()

export type PluginCenterInstallLocalPluginRequest = z.infer<
  typeof pluginCenterInstallLocalPluginRequestSchema
>

export const pluginCenterUninstallPluginRequestSchema = pluginCenterRequestContextSchema
  .extend({
    plugin: pluginCenterPluginRefSchema
  })
  .strict()

export type PluginCenterUninstallPluginRequest = z.infer<
  typeof pluginCenterUninstallPluginRequestSchema
>

export const pluginCenterSetPluginEnabledRequestSchema = pluginCenterRequestContextSchema
  .extend({
    plugin: pluginCenterItemRefSchema,
    enabled: z.boolean()
  })
  .strict()

export type PluginCenterSetPluginEnabledRequest = z.infer<
  typeof pluginCenterSetPluginEnabledRequestSchema
>

export const pluginCenterSetSkillEnabledRequestSchema = pluginCenterRequestContextSchema
  .extend({
    skill: pluginCenterItemRefSchema,
    enabled: z.boolean()
  })
  .strict()

export type PluginCenterSetSkillEnabledRequest = z.infer<
  typeof pluginCenterSetSkillEnabledRequestSchema
>

export const pluginCenterSetAppEnabledRequestSchema = pluginCenterRequestContextSchema
  .extend({
    app: pluginCenterItemRefSchema,
    enabled: z.boolean()
  })
  .strict()

export type PluginCenterSetAppEnabledRequest = z.infer<
  typeof pluginCenterSetAppEnabledRequestSchema
>

export const pluginCenterManageConnectorRequestSchema = pluginCenterRequestContextSchema
  .extend({
    serverId: z.string().uuid(),
    action: z.enum(['connect', 'disconnect', 'enable', 'disable'])
  })
  .strict()
export type PluginCenterManageConnectorRequest = z.infer<
  typeof pluginCenterManageConnectorRequestSchema
>

export const pluginCenterLoginMcpServerRequestSchema = pluginCenterRequestContextSchema
  .extend({
    server: pluginCenterItemRefSchema,
    pluginId: idSchema.optional(),
    httpOrigin: z.string().url().optional()
  })
  .strict()

export type PluginCenterLoginMcpServerRequest = z.infer<
  typeof pluginCenterLoginMcpServerRequestSchema
>

export const pluginCenterSetMcpServerEnabledRequestSchema = pluginCenterRequestContextSchema
  .extend({
    server: pluginCenterItemRefSchema,
    enabled: z.boolean()
  })
  .strict()

export type PluginCenterSetMcpServerEnabledRequest = z.infer<
  typeof pluginCenterSetMcpServerEnabledRequestSchema
>

export const pluginCenterChangeMarketplaceRequestSchema = pluginCenterRequestContextSchema
  .extend({
    action: z.enum(['upgrade', 'remove']),
    marketplaceId: idSchema
  })
  .strict()
export type PluginCenterChangeMarketplaceRequest = z.infer<
  typeof pluginCenterChangeMarketplaceRequestSchema
>

export const pluginCenterTrustPluginHooksRequestSchema = pluginCenterRequestContextSchema
  .extend({
    plugin: pluginCenterGetPluginDetailRequestSchema.shape.plugin,
    hookIds: z.array(hookReviewId).min(1).max(500)
  })
  .strict()
export type PluginCenterTrustPluginHooksRequest = z.infer<
  typeof pluginCenterTrustPluginHooksRequestSchema
>

export const pluginCenterAddMarketplaceRequestSchema = pluginCenterRequestContextSchema
  .extend({
    source: nonEmptyStringSchema,
    refName: z.string().trim().min(1).optional(),
    sparsePaths: uniqueTrimmedListSchema.default([])
  })
  .strict()

export type PluginCenterAddMarketplaceRequest = z.infer<
  typeof pluginCenterAddMarketplaceRequestSchema
>

export const pluginCenterSecretPatchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('keep') }).strict(),
  z.object({ action: z.literal('set'), value: z.string().min(1).max(8_000) }).strict(),
  z.object({ action: z.literal('remove') }).strict()
])

export type PluginCenterSecretPatch = z.infer<typeof pluginCenterSecretPatchSchema>

export const pluginCenterNamedSecretPatchSchema = z
  .object({
    name: nonEmptyStringSchema,
    value: pluginCenterSecretPatchSchema
  })
  .strict()

export type PluginCenterNamedSecretPatch = z.infer<typeof pluginCenterNamedSecretPatchSchema>

export const pluginCenterEnvHeaderPatchSchema = z
  .object({
    name: nonEmptyStringSchema,
    envVarName: nonEmptyStringSchema
  })
  .strict()

export type PluginCenterEnvHeaderPatch = z.infer<typeof pluginCenterEnvHeaderPatchSchema>

export const pluginCenterStdioMcpServerInputSchema = z
  .object({
    transport: z.literal('stdio'),
    command: nonEmptyStringSchema,
    args: trimmedListSchema,
    cwd: z.string().trim().min(1).optional(),
    env: z.array(pluginCenterNamedSecretPatchSchema).max(200).default([]),
    envVars: uniqueTrimmedListSchema.default([])
  })
  .strict()

export type PluginCenterStdioMcpServerInput = z.infer<typeof pluginCenterStdioMcpServerInputSchema>

export const pluginCenterHttpMcpServerInputSchema = z
  .object({
    transport: z.literal('streamable-http'),
    url: httpUrlSchema,
    bearerTokenEnvVar: z.string().trim().min(1).optional(),
    httpHeaders: z.array(pluginCenterNamedSecretPatchSchema).max(200).default([]),
    envHttpHeaders: z.array(pluginCenterEnvHeaderPatchSchema).max(200).default([])
  })
  .strict()

export type PluginCenterHttpMcpServerInput = z.infer<typeof pluginCenterHttpMcpServerInputSchema>

export const pluginCenterMcpServerInputSchema = z.discriminatedUnion('transport', [
  pluginCenterStdioMcpServerInputSchema,
  pluginCenterHttpMcpServerInputSchema
])

export type PluginCenterMcpServerInput = z.infer<typeof pluginCenterMcpServerInputSchema>

export const pluginCenterUpsertMcpServerRequestSchema = pluginCenterRequestContextSchema
  .extend({
    serverId: idSchema.optional(),
    displayName: nonEmptyStringSchema.optional(),
    server: pluginCenterMcpServerInputSchema
  })
  .strict()

export type PluginCenterUpsertMcpServerRequest = z.infer<
  typeof pluginCenterUpsertMcpServerRequestSchema
>

export const pluginCenterRemoveMcpServerRequestSchema = pluginCenterRequestContextSchema
  .extend({
    server: pluginCenterItemRefSchema
  })
  .strict()

export type PluginCenterRemoveMcpServerRequest = z.infer<
  typeof pluginCenterRemoveMcpServerRequestSchema
>

export const pluginCenterChangedSectionSchema = z.enum([
  'catalog',
  'installed',
  'skills',
  'apps',
  'mcp'
])

export type PluginCenterChangedSection = z.infer<typeof pluginCenterChangedSectionSchema>

export const pluginCenterChangedSectionsSchema = z
  .array(pluginCenterChangedSectionSchema)
  .max(5)
  .transform((sections) => [...new Set(sections)])
  .default([])

export const pluginCenterMutationResultSchema = z
  .object({
    version: z.literal(PLUGIN_CENTER_API_VERSION),
    status: z.enum(['applied', 'unchanged', 'overridden', 'partial', 'cancelled']),
    message: optionalDisplayStringSchema,
    changedItemId: idSchema.optional(),
    changedSections: pluginCenterChangedSectionsSchema,
    targetInstalled: z.boolean().optional(),
    changedConnectorId: z.string().uuid().optional(),
    verifiedInstalled: z.array(pluginCenterPluginSchema).optional(),
    needsAppConnection: z.boolean().optional(),
    snapshot: pluginCenterSnapshotSchema.optional()
  })
  .strict()

export type PluginCenterMutationResult = z.infer<typeof pluginCenterMutationResultSchema>

export const pluginCenterAddMarketplaceResultSchema = pluginCenterMutationResultSchema
  .extend({
    marketplace: pluginCenterMarketplaceSchema.optional(),
    alreadyAdded: z.boolean().default(false)
  })
  .strict()

export type PluginCenterAddMarketplaceResult = z.infer<
  typeof pluginCenterAddMarketplaceResultSchema
>

export type DesktopPluginCenterApi = {
  subscribeEnterpriseChanges(listener: () => void): () => void
  listEnterpriseMarket(
    input: MarketListInput,
    options?: PluginCenterRequestOptions
  ): Promise<MarketListResult>
  getEnterpriseDetail(
    input: MarketDetailInput,
    options?: PluginCenterRequestOptions
  ): Promise<MarketDetailResult>
  changeEnterpriseItem(
    input: MarketActionInput,
    options?: PluginCenterRequestOptions
  ): Promise<MarketActionResult>
  cancelRequest(requestId: string): void
  subscribePrimaryRuntimeStatus(
    listener: (status: PluginCenterPrimaryRuntimeStatus) => void
  ): () => void
  getSnapshot(
    input: PluginCenterSnapshotRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterSnapshotResult>
  getPrimaryRuntimeStatus(
    input: PluginCenterPrimaryRuntimeRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterPrimaryRuntimeResult>
  installOrRepairPrimaryRuntime(
    input: PluginCenterPrimaryRuntimeRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterPrimaryRuntimeResult>
  runPrimaryRuntimeUpdate(
    input: PluginCenterPrimaryRuntimeRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterPrimaryRuntimeResult>
  cancelPrimaryRuntime(
    input: PluginCenterPrimaryRuntimeRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterPrimaryRuntimeResult>
  getInstalledPlugins(
    input: PluginCenterInstalledPluginsRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterInstalledPluginsResult>
  getPluginDetail(
    input: PluginCenterGetPluginDetailRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterGetPluginDetailResult>
  getAppTools(
    input: PluginCenterGetAppToolsRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterGetAppToolsResult>
  getSkillContents(
    input: PluginCenterGetSkillContentsRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterGetSkillContentsResult>
  getRecommendedSkills(
    input: PluginCenterGetRecommendedSkillsRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterGetRecommendedSkillsResult>
  changeMarketplace(
    input: PluginCenterChangeMarketplaceRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  trustPluginHooks(
    input: PluginCenterTrustPluginHooksRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  addMarketplace(
    input: PluginCenterAddMarketplaceRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterAddMarketplaceResult>
  installPlugin(
    input: PluginCenterInstallPluginRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  installLocalPlugin(
    input: PluginCenterInstallLocalPluginRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  installRecommendedSkill(
    input: PluginCenterInstallRecommendedSkillRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  uninstallPlugin(
    input: PluginCenterUninstallPluginRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  uninstallSkill(
    input: PluginCenterUninstallSkillRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  setPluginEnabled(
    input: PluginCenterSetPluginEnabledRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  setSkillEnabled(
    input: PluginCenterSetSkillEnabledRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  setAppEnabled(
    input: PluginCenterSetAppEnabledRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  manageConnector(
    input: PluginCenterManageConnectorRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  loginMcpServer(
    input: PluginCenterLoginMcpServerRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  setMcpServerEnabled(
    input: PluginCenterSetMcpServerEnabledRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  upsertMcpServer(
    input: PluginCenterUpsertMcpServerRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
  removeMcpServer(
    input: PluginCenterRemoveMcpServerRequest,
    options?: PluginCenterRequestOptions
  ): Promise<PluginCenterMutationResult>
}
