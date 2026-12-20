import { CodexMcpPageClient, type McpServerStatus } from '@daswork/codex-app-server-client'
import type { NativePluginOrigin } from './NativePluginPages'
import type { PluginSourceSnapshot } from './PluginPageSources'

export type NativePluginConnection = {
  retainSubscription?: () => () => void
  managedAliases?: string[]
  cwd?: string
  allowFileWrite?: boolean
  sources?: PluginSourceSnapshot
  recordOrigin(turnId: string, item: NativePluginOrigin): Promise<void>
  sourceKey(server: McpServerStatus): string
  client: CodexMcpPageClient
  requireTool(server: McpServerStatus, tool: string): void
}

export function bindPageClient(
  client: ConstructorParameters<typeof CodexMcpPageClient>[0],
  threadId: string,
  config: unknown,
  {
    cwd,
    allowFileWrite = false,
    sources
  }: Pick<NativePluginConnection, 'cwd' | 'allowFileWrite' | 'sources'>
): NativePluginConnection {
  function sourceKey(server: Pick<McpServerStatus, 'name' | 'pluginId'>): string {
    if (!sources) throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    const settings = server.pluginId
      ? field(field(config, 'plugins'), server.pluginId)
      : field(field(config, 'mcp_servers'), server.name)
    return sources.key(server, cwd, settings)
  }
  const managed = field(field(config, 'mcp_servers'), 'daswork_managed')
  const aliases = field(field(managed, 'http_headers'), 'x-mcp-servers')
  return {
    ...(typeof aliases === 'string' ? { managedAliases: aliases.split(',') } : {}),
    cwd,
    allowFileWrite,
    sources,
    client: new CodexMcpPageClient(client, threadId),
    sourceKey,
    async recordOrigin(turnId, item) {
      const service = { name: item.server, pluginId: item.pluginId }
      if (sources && (await sources.prepare(service)))
        await sources.record(threadId, turnId, item, sourceKey(service))
    },
    requireTool(server, tool) {
      if (!sources?.current(server)) throw Error('PLUGIN_SOURCE_UNAVAILABLE')
      requirePageTool(config, server, tool, sources.declaration(server))
    }
  }
}

function field(record: unknown, key: string): unknown {
  if (!record || typeof record !== 'object' || !Object.hasOwn(record, key)) return undefined
  return (record as Record<string, unknown>)[key]
}

/** Direct MCP requests do not run the model's approval step. Consult this thread's launch settings. */
export function requirePageTool(
  config: unknown,
  server: McpServerStatus,
  tool: string,
  declaration?: Record<string, unknown>
): void {
  const descriptor = Object.hasOwn(server.tools, tool) ? server.tools[tool] : undefined
  if (server.runtimeStatus !== 'connected' || !descriptor || descriptor.name !== tool)
    throw new Error('PLUGIN_TOOL_UNAVAILABLE')

  const plugin = server.pluginId ? field(field(config, 'plugins'), server.pluginId) : undefined
  const settings = field(field(server.pluginId ? plugin : config, 'mcp_servers'), server.name)
  const overrides = field(field(settings, 'tools'), tool)
  // Native plugin overrides are field-by-field. A declared tool policy still
  // has precedence over a server-wide default supplied by the user.
  const declaredTool = field(field(declaration, 'tools'), tool)
  const allowed = field(settings, 'enabled_tools') ?? declaration?.enabled_tools
  const disabled = field(settings, 'disabled_tools') ?? declaration?.disabled_tools
  if (
    (server.pluginId ? !declaration : !settings) ||
    field(plugin, 'enabled') === false ||
    (field(settings, 'enabled') ?? declaration?.enabled) === false ||
    (field(overrides, 'enabled') ?? field(declaredTool, 'enabled')) === false ||
    (Array.isArray(allowed) && !allowed.includes(tool)) ||
    (Array.isArray(disabled) && disabled.includes(tool))
  )
    throw new Error('PLUGIN_TOOL_UNAVAILABLE')

  const mode =
    field(overrides, 'approval_mode') ??
    field(declaredTool, 'approval_mode') ??
    field(settings, 'default_tools_approval_mode') ??
    declaration?.default_tools_approval_mode ??
    'auto'
  if (mode === 'approve' || mode === 'auto') return
  if (
    mode === 'writes' &&
    field(descriptor.annotations, 'readOnlyHint') === true &&
    field(descriptor.annotations, 'destructiveHint') !== true
  )
    return
  throw new Error('PLUGIN_TOOL_APPROVAL_REQUIRED')
}
