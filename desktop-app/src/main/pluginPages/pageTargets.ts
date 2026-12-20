import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import type { JsonValue } from '@daswork/codex-app-server-client/protocol/app-server-protocol/serde_json/JsonValue'
import {
  pluginDeclaredResource,
  pluginResourceUri,
  validPluginUri,
  type PluginEntry
} from '../../shared/pluginPages'
import type { McpServerStatus, NativePluginOrigin } from '../codexRun/NativePluginPages'

type Installed = Awaited<ReturnType<CodexContextCatalogClient['listInstalledPluginsForManagement']>>
export type InstalledPlugin = Installed['marketplaces'][number]['plugins'][number]
export type PageTool = NonNullable<McpServerStatus['tools'][string]>
export type Resolution = { target: Target; status: McpServerStatus }
export type Target = {
  server: string
  tool: string
  pluginId?: string
  httpOrigin: string | null
  connectorId?: string
  uri: string
  origin?: NativePluginOrigin
}
type Kind = NonNullable<PluginEntry['kind']>
export type PageEntry = Resolution & {
  id: string
  title: string
  kind: Kind
  codeReview?: boolean
  extensions?: string[]
  quick?: { title: string; name: string; args: unknown }
}
type Directory = Map<string, PageEntry>
export function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
function label(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 180) : undefined
}
function connector(tool: PageTool): string | undefined {
  const meta = fields(tool._meta)
  const value = meta.connector_id ?? meta['openai/connectorId']
  return typeof value === 'string' ? value : undefined
}
export function usable(server: McpServerStatus): boolean {
  return (
    server.runtimeStatus === 'connected' &&
    server.authStatus !== 'notLoggedIn' &&
    !server.toolsError
  )
}
export function findTool(server: McpServerStatus, name: string): PageTool | undefined {
  return Object.values(server.tools).find((t) => t?.name === name)
}
export function isAppTool(tool: PageTool): boolean {
  const meta = fields(tool._meta)
  const visibility = fields(meta.ui).visibility
  const fileParams = meta['openai/fileParams']
  return (
    (visibility === undefined || (Array.isArray(visibility) && visibility.includes('app'))) &&
    !(Array.isArray(fileParams) && fileParams.length > 0)
  )
}
export function availableToView(server: McpServerStatus, target: Target, tool: PageTool): boolean {
  return (
    isAppTool(tool) &&
    connector(tool) === target.connectorId &&
    (server.name !== 'codex_apps' || !!target.connectorId)
  )
}
export function toolForView(server: McpServerStatus, target: Target, name: string): PageTool {
  const tool = findTool(server, name)
  if (!tool || !availableToView(server, target, tool)) throw Error('PLUGIN_TOOL_UNAVAILABLE')
  if (server.name === 'codex_apps' && target.origin?.appContext?.linkId != null)
    throw Error('PLUGIN_ACCOUNT_UNRESOLVED')
  return tool
}
export function validateToolArguments(
  tool: PageTool,
  args: unknown
): asserts args is Record<string, JsonValue> {
  try {
    if (
      !args ||
      typeof args !== 'object' ||
      Array.isArray(args) ||
      !z.fromJSONSchema(fields(tool.inputSchema)).safeParse(args, { jitless: true }).success
    )
      throw Error()
  } catch {
    throw Error('PLUGIN_INVALID_ARGUMENTS')
  }
}
export function sourceMatches(status: McpServerStatus, target: Target): boolean {
  const tool = findTool(status, target.tool)
  if (
    !usable(status) ||
    status.name !== target.server ||
    status.httpOrigin !== target.httpOrigin ||
    (status.pluginId ?? undefined) !== target.pluginId ||
    !tool
  )
    return false
  const declared = pluginDeclaredResource(tool)
  return (
    (declared == null || declared === target.uri) &&
    (connector(tool) === target.connectorId ||
      (!connector(tool) && target.origin?.appContext?.connectorId === target.connectorId)) &&
    (status.name !== 'codex_apps' || !!target.connectorId)
  )
}
export function resultTarget(
  origin: NativePluginOrigin,
  callId: string,
  servers: McpServerStatus[]
): Resolution {
  const status = servers.find((s) => s.name === origin.server)
  const tool = status && findTool(status, origin.tool)
  const uri = pluginResourceUri(origin, tool)
  if (
    origin.id !== callId ||
    origin.status !== 'completed' ||
    origin.error ||
    !origin.result ||
    !uri ||
    !status ||
    !tool ||
    (origin.pluginId ?? null) !== (status.pluginId ?? null)
  )
    throw Error('PLUGIN_SOURCE_UNAVAILABLE')
  const target: Target = {
    server: origin.server,
    tool: origin.tool,
    uri,
    origin,
    httpOrigin: status.httpOrigin,
    pluginId: status.pluginId ?? undefined,
    connectorId: origin.appContext?.connectorId ?? connector(tool)
  }
  if (!sourceMatches(status, target)) throw Error('PLUGIN_SOURCE_UNAVAILABLE')
  return { status, target }
}
export function reviewArguments(value: string): { input: Record<string, JsonValue>; url: string } {
  const url = URL.parse(value)
  const match = url?.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/pull\/([1-9]\d*)\/?$/u)
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.hostname !== 'github.com' ||
    url.username ||
    url.password ||
    url.port ||
    !match ||
    !Number.isSafeInteger(Number(match[3]))
  )
    throw Error('PLUGIN_INVALID_ARGUMENTS')
  return {
    input: {
      initialView: 'pull_request',
      pullRequest: {
        hostname: url.hostname,
        owner: match[1],
        repository: match[2],
        number: Number(match[3])
      }
    },
    url: url.origin + url.pathname
  }
}
export function presentEntry(e: PageEntry): PluginEntry {
  return {
    id: e.id,
    title: e.title,
    ...(e.kind === 'thread' ? {} : { kind: e.kind, pluginId: e.target.pluginId }),
    ...(e.extensions ? { extensions: e.extensions } : {}),
    ...(e.quick ? { quickAction: { title: e.quick.title } } : {}),
    ...(e.codeReview ? { codeReview: true } : {})
  }
}
export function discoverPages(
  servers: McpServerStatus[],
  plugins: InstalledPlugin[],
  kinds: readonly Kind[] = ['thread'],
  manifestExtensions: (server: McpServerStatus) => unknown = () => undefined
): Directory {
  const entries: Directory = new Map()
  const indexed = new Map(plugins.map((p) => [p.id, p]))
  for (const server of servers) {
    if (!usable(server)) continue
    const plugin = server.pluginId ? indexed.get(server.pluginId) : undefined
    if (
      plugin &&
      (!plugin.installed || !plugin.enabled || plugin.availability === 'DISABLED_BY_ADMIN')
    )
      continue
    // The locked 0.162 protocol no longer returns extensions in PluginSummary.
    const ext = fields(plugin && manifestExtensions(server))
    const declared = [
      'entrypoints',
      'threadEntrypoints',
      'settingsEntrypoints',
      'fileHandlers'
    ].flatMap((key) => {
      const list = ext[key]
      return Array.isArray(list) ? list.map(fields) : []
    })
    for (const tool of Object.values(server.tools)) {
      if (!tool || !isAppTool(tool)) continue
      const meta = fields(tool._meta)
      const list = fields(meta['openai/ui']).entrypoints
      const uri = pluginDeclaredResource(tool)
      const connectorId = connector(tool)
      if (server.name === 'codex_apps' && !connectorId) continue
      const add = (entry: Record<string, unknown>, fromCatalog: boolean): void => {
        const kind = kinds.find((k) => k === entry.type)
        const resource = entry.resourceUri ?? uri
        if (
          !kind ||
          !validPluginUri(resource) ||
          (entry.toolName != null && entry.toolName !== tool.name) ||
          ((!!connectorId || !fromCatalog) && entry.appId != null && entry.appId !== connectorId) ||
          (uri != null && uri !== resource)
        )
          return
        const target: Target = {
          server: server.name,
          tool: tool.name,
          uri: resource,
          pluginId: server.pluginId ?? undefined,
          httpOrigin: server.httpOrigin,
          connectorId
        }
        const extensions =
          kind === 'file' && Array.isArray(entry.extensions)
            ? [
                ...new Set(
                  entry.extensions.flatMap((v) =>
                    typeof v === 'string' && /^\.?[\w][\w.+-]{0,79}$/u.test(v)
                      ? [v.toLowerCase().replace(/^\./u, '')]
                      : []
                  )
                )
              ]
            : undefined
        if (kind === 'file' && !extensions?.length) return
        const action = fields(entry.quickAction),
          sub = fields(action.target)
        const quickTool =
          kind === 'global' && sub.type === 'tool' && typeof sub.name === 'string'
            ? findTool(server, sub.name)
            : undefined
        const title = label(action.title)
        const quick =
          title && quickTool && availableToView(server, target, quickTool)
            ? { title, name: quickTool.name, args: sub.arguments ?? {} }
            : undefined
        const id = createHash('sha256')
          .update(JSON.stringify([kind, target]))
          .digest('hex')
        const old = entries.get(id)
        entries.set(id, {
          id,
          status: server,
          kind,
          target,
          title: label(entry.title) ?? label(tool.title) ?? tool.name,
          quick: quick ?? old?.quick,
          extensions: extensions
            ? [...new Set([...(old?.extensions ?? []), ...extensions])]
            : undefined
        })
      }
      if (Array.isArray(list)) for (const raw of list) add(fields(raw), false)
      for (const entry of declared) if (entry.toolName === tool.name) add(entry, true)
    }
  }
  return entries
}
