import { z } from 'zod'
import type { PluginSettingsRequest, PluginSettingsForm } from './pluginSettings'
import type {
  PluginMentionSource,
  PluginMentionResult,
  PluginRecommendation
} from './pluginConversation'

export const pluginPageScheme = 'daswork-plugin'
export const workbenchPluginThread = '@workbench'
export const pluginPageChannels = {
  list: 'plugin-pages:list',
  open: 'plugin-pages:open',
  call: 'plugin-pages:call',
  read: 'plugin-pages:read',
  close: 'plugin-pages:close',
  cancel: 'plugin-pages:cancel',
  invalidate: 'plugin-pages:invalidate',
  request: 'plugin-pages:request',
  notification: 'plugin-pages:notification',
  active: 'plugin-pages:active',
  workbenchActive: 'plugin-pages:workbench-active',
  resultUi: 'plugin-pages:result-ui',
  settings: 'plugin-pages:settings',
  mentionSources: 'plugin-pages:mention-sources',
  searchMentions: 'plugin-pages:search-mentions',
  recommendations: 'plugin-pages:recommendations'
} as const

const id = z.string().min(1).max(512)
const uri = z.string().min(1).max(4096)
export const pageReference = z.union([
  z.strictObject({ kind: z.enum(['result', 'entry', 'quick']), id }),
  z.strictObject({ kind: z.literal('file'), id, relativePath: uri }),
  z.strictObject({ kind: z.literal('review'), id, pullRequestUrl: uri })
])
export type PageReference = z.infer<typeof pageReference>
export const pageThread = z.strictObject({ threadId: id })
export const pageList = pageThread.extend({
  kind: z.enum(['file', 'thread', 'global', 'settings']).optional()
})
export const pageOpen = pageThread.extend({
  ref: pageReference,
  resume: z.literal(true).optional()
})
export const pageHandle = z.strictObject({ pageId: z.string().uuid() })
export const pageCancel = pageHandle.extend({ requestId: z.number().int().positive() })
const operation = pageCancel.partial({ requestId: true })
const payload = z.record(z.string(), z.json())
export const pageTool = operation.extend({
  name: id,
  arguments: payload.refine((args) => JSON.stringify(args).length <= 256 * 1024)
})
export const pageResource = operation.extend({ uri, _meta: payload.optional() })
export const pageWorkbenchActive = z.strictObject({ active: z.boolean() })
export const pageActive = pageHandle.extend({ active: z.boolean(), expanded: z.boolean() })
export const pageResultUi = pageThread.extend({ ids: z.array(id).max(100) })
export const pageSearch = pageThread.extend({ sourceId: id, query: z.string().trim().max(1024) })
export const pageRecommendations = pageThread.extend({ callId: id })
export const pageRequest = operation.extend({
  method: z.enum([
    'tools/list',
    'resources/list',
    'resources/templates/list',
    'resources/subscribe',
    'resources/unsubscribe',
    'openai/events/subscribe',
    'openai/events/unsubscribe',
    'openai/resources/write',
    'ui/open-link',
    'ui/download-file'
  ]),
  params: payload
})
export type PluginPageRequest = z.infer<typeof pageRequest>
export type PluginNotification = {
  pageId: string
  method: 'notifications/resources/updated' | `notifications/events/${string}`
  params: Record<string, unknown>
}
export type PluginEntry = {
  id: string
  title: string
  kind?: 'thread' | 'global' | 'settings' | 'file'
  pluginId?: string
  quickAction?: { title: string }
  settingsForm?: boolean
  extensions?: string[]
  codeReview?: true
}
export type PluginDocument = {
  pageId: string
  url: string
  title?: string
  input?: unknown
  result?: unknown
  sessionKey?: string
  capabilities?: { fileWrite: boolean; events: boolean; resourceSubscribe: boolean }
}
export type PluginResultUi = Record<
  string,
  { resourceUri: string; preferredModelDisplayMode?: 'inline' | 'fullscreen' }
>
export type PluginPagesApi = {
  list(input: z.infer<typeof pageList>): Promise<PluginEntry[]>
  open(input: z.infer<typeof pageOpen>): Promise<PluginDocument>
  call(input: z.infer<typeof pageTool>): Promise<unknown>
  read(
    input: Omit<z.infer<typeof pageResource>, '_meta'> & { _meta?: Record<string, unknown> }
  ): Promise<unknown>
  cancel?(input: z.infer<typeof pageCancel>): Promise<void>
  close(input: z.infer<typeof pageHandle>): Promise<void>
  onInvalidate(callback: (pageIds: string[]) => void): () => void
  request?(
    input: Omit<PluginPageRequest, 'params'> & { params: Record<string, unknown> }
  ): Promise<unknown>
  onNotification?(callback: (event: PluginNotification) => void): () => void
  setWorkbenchActive?(input: z.infer<typeof pageWorkbenchActive>): Promise<void>
  setActive?(input: z.infer<typeof pageActive>): Promise<void>
  resultUi?(input: z.infer<typeof pageResultUi>): Promise<PluginResultUi>
  settings?(input: PluginSettingsRequest): Promise<PluginSettingsForm>
  mentionSources?(input: z.infer<typeof pageThread>): Promise<PluginMentionSource[]>
  searchMentions?(input: z.infer<typeof pageSearch>): Promise<PluginMentionResult[]>
  recommendations?(input: z.infer<typeof pageRecommendations>): Promise<PluginRecommendation[]>
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
export function validPluginUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4096 || !value.startsWith('ui://')) return false
  const url = URL.parse(value)
  return !!url?.hostname && !url.username && !url.password
}
export function pluginDeclaredResource(descriptor: unknown): unknown {
  const meta = record(record(descriptor)._meta)
  return record(meta.ui).resourceUri ?? meta['ui/resourceUri'] ?? meta['openai/outputTemplate']
}
// One resolution order for history, live results and renderer hints. Main still
// binds this URI to the original call and its current server before opening it.
export function pluginResourceUri(origin: unknown, tool?: unknown): string | undefined {
  const call = record(origin)
  const appUri = record(call.appContext).resourceUri
  const value =
    record(call.mcpAppUi).resourceUri ??
    (validPluginUri(appUri) ? appUri : undefined) ??
    call.mcpAppResourceUri ??
    pluginDeclaredResource(call.result) ??
    pluginDeclaredResource(call) ??
    pluginDeclaredResource(tool)
  return validPluginUri(value) ? value : undefined
}
