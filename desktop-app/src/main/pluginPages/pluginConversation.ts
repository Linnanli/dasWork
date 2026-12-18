import { createHash } from 'node:crypto'
import type {
  PluginMentionResult,
  PluginMentionSource,
  PluginRecommendation
} from '../../shared/pluginConversation'
import type {
  McpServerStatus,
  NativePluginOrigin,
  NativePluginPages
} from '../codexRun/NativePluginPages'
import { fields, usable } from './pageTargets'

function label(value: unknown, max = 180): string | undefined {
  if (typeof value !== 'string') return undefined
  return (
    value
      .trim()
      .replace(/\p{Cc}+/gu, ' ')
      .slice(0, max) || undefined
  )
}

type MentionProvider = {
  source: PluginMentionSource
  server: McpServerStatus
  tool: string
  legacy: boolean
}

function mentionProviders(servers: McpServerStatus[]): MentionProvider[] {
  return servers.flatMap((server) => {
    if (!usable(server) || server.name === 'codex_apps') return []
    const caps = fields(server.serverCapabilities)
    const declaration =
      fields(caps.extensions)['openai/mentions'] ?? fields(caps.experimental)['openai/mentions']
    return Object.values(server.tools).flatMap((tool) => {
      if (
        !tool ||
        fields(tool.annotations).readOnlyHint !== true ||
        fields(tool.annotations).destructiveHint === true
      )
        return []
      const meta = fields(tool._meta)
      const legacy = declaration == null
      if (legacy) {
        if (
          ![meta['openai/extensions'], meta['openai/capabilities']].some(
            (item) => fields(item)['mentions/search'] != null
          )
        )
          return []
      } else if (fields(declaration).searchTool !== tool.name) return []
      const id = createHash('sha256')
        .update(JSON.stringify([server.pluginId, server.httpOrigin, server.name, tool.name]))
        .digest('hex')
      const source: PluginMentionSource = {
        id,
        title:
          label(meta.connector_name) ??
          label(server.serverInfo?.title) ??
          label(server.serverInfo?.name) ??
          server.name,
        detail: label(tool.title) ?? label(tool.description)
      }
      return [{ source, server, tool: tool.name, legacy }]
    })
  })
}

export function mentionSources(servers: McpServerStatus[]): PluginMentionSource[] {
  return mentionProviders(servers).map((p) => p.source)
}

function mention(item: unknown): PluginMentionResult[] {
  const data = fields(item)
  const title = label(data.title) ?? label(data.name)
  if (!title) return []
  if (
    data.type === 'completion' &&
    typeof data.insertText === 'string' &&
    data.insertText.trim() &&
    data.insertText.length <= 512 &&
    !/[\r\n]/u.test(data.insertText)
  ) {
    return [
      {
        id: 'text:' + data.insertText,
        title,
        insertText: data.insertText,
        description: label(data.detail)
      }
    ]
  }
  const url =
    data.type === 'resource_link'
      ? data.uri
      : data.type === 'resource'
        ? data.resourceUri
        : undefined
  if (typeof url !== 'string' || url.length > 4096 || /[\s<>]/u.test(url)) return []
  const parsed = URL.parse(url)
  if (
    !parsed ||
    parsed.username ||
    parsed.password ||
    ['file:', 'data:', 'javascript:', 'app:', 'codex:', 'blob:'].includes(parsed.protocol)
  )
    return []
  return [
    { id: 'uri:' + url, title, url, description: label(data.description) ?? label(data.subtitle) }
  ]
}

export async function searchMentions(
  native: Pick<NativePluginPages, 'listServers' | 'callTool'>,
  { threadId, sourceId, query }: { threadId: string; sourceId: string; query: string },
  signal: AbortSignal
): Promise<PluginMentionResult[]> {
  // Only the immutable discovery ID crosses IPC. Resolve it against this connection at call time.
  const provider = mentionProviders(await native.listServers(threadId, signal)).find(
    (p) => p.source.id === sourceId
  )
  if (!provider) throw Error('PLUGIN_MENTION_SOURCE_UNAVAILABLE')
  const { server, tool, legacy } = provider
  const result = await native.callTool(
    threadId,
    {
      server: server.name,
      tool,
      arguments: legacy ? { query, path: [] } : { query }
    },
    signal,
    server
  )
  const content = fields(result.structuredContent)
  const items = content.items ?? fields(content.structuredContent).items
  if (result.isError || !Array.isArray(items)) throw Error('PLUGIN_MENTION_SEARCH_FAILED')
  const values = items.slice(0, 100).flatMap(mention)
  return [...new Map(values.map((entry) => [entry.id, entry])).values()]
}

export function recommendations(origin: NativePluginOrigin): PluginRecommendation[] {
  const uri =
    origin.mcpAppUi?.resourceUri ?? origin.appContext?.resourceUri ?? origin.mcpAppResourceUri
  if (
    origin.server !== 'codex_apps' ||
    origin.status !== 'completed' ||
    origin.error ||
    origin.appContext?.connectorId !== 'connector_openai_plugin_management' ||
    uri !== 'internal://plugin-management-suggestions'
  )
    return []
  const suggestions = fields(origin.result?.structuredContent).suggestions
  if (!Array.isArray(suggestions)) return []
  const unique = new Map<string, PluginRecommendation>()
  for (const item of suggestions.slice(0, 20)) {
    const { plugin_id, display_name, description } = fields(item)
    const title = label(display_name)
    if (typeof plugin_id !== 'string' || !/^[a-zA-Z0-9._-]{1,256}$/u.test(plugin_id) || !title)
      continue
    unique.set(plugin_id, {
      pluginId: plugin_id,
      marketplaceId: 'openai-curated-remote',
      title,
      description: label(description)
    })
  }
  return [...unique.values()]
}
