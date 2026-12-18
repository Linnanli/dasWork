import { createHash } from 'node:crypto'
import { z } from 'zod'
import { workbenchPluginThread, type PluginEntry } from '../../shared/pluginPages'
import {
  pluginSettingDefinition,
  type PluginSettingItem,
  type PluginSettingsForm,
  type PluginSettingsRequest
} from '../../shared/pluginSettings'
import type { McpServerStatus, NativePluginPages } from '../codexRun/NativePluginPages'
import { fields, findTool, isAppTool, usable, validateToolArguments } from './pageTargets'

const label = z.string().trim().min(1)
const capability = z.object({ readTool: label, updateTool: label })
const values = z.record(z.string(), z.union([z.boolean(), z.number(), z.string()]))
const readResult = z.object({
  schema: z.object({
    type: z.literal('object'),
    properties: z.record(label, pluginSettingDefinition)
  }),
  layout: z
    .array(
      z.object({
        kind: z.literal('group'),
        title: label,
        items: z.array(
          z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('property'), property: label }),
            z.object({
              kind: z.literal('tool'),
              tool: label,
              title: label.optional(),
              description: z.string().optional()
            })
          ])
        )
      })
    )
    .optional(),
  values
})
const updateResult = z.object({ values })
type Settings = z.infer<typeof readResult>
type Native = Pick<NativePluginPages, 'listServers' | 'callTool'>

function key(...parts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64url')
}

function entryFor(
  server: McpServerStatus
): (z.infer<typeof capability> & { id: string }) | undefined {
  if (!server.pluginId || server.name === 'codex_apps' || !usable(server)) return
  const meta = fields(server.serverCapabilities)
  const group = fields(meta.extensions)
  const parsed = capability.safeParse(
    (Object.hasOwn(group, 'openai/settings') ? group : fields(meta.experimental))['openai/settings']
  )
  if (!parsed.success) return
  const { readTool, updateTool } = parsed.data
  if (readTool === updateTool) return
  const read = findTool(server, readTool)
  const update = findTool(server, updateTool)
  if (!read || !update || !isAppTool(read) || !isAppTool(update)) return
  return {
    id: key(server.pluginId, server.name, server.httpOrigin, readTool, updateTool),
    readTool,
    updateTool
  }
}

export function discoverSettings(servers: McpServerStatus[]): PluginEntry[] {
  return servers.flatMap((server) => {
    const source = entryFor(server)
    return source
      ? [
          {
            id: source.id,
            title: server.serverInfo?.title || server.serverInfo?.name || server.name,
            pluginId: server.pluginId!,
            kind: 'settings' as const,
            settingsForm: true
          }
        ]
      : []
  })
}

function project(
  settings: Settings,
  server: McpServerStatus,
  id: string
): { groups: PluginSettingsForm['groups']; actions: Map<string, string> } {
  const actions = new Map<string, string>()
  const remaining = new Set(Object.keys(settings.schema.properties))
  const property = (name: string): PluginSettingItem => {
    if (!remaining.delete(name)) throw Error('PLUGIN_SETTINGS_INVALID')
    const field = settings.schema.properties[name]
    const value = settings.values[name]
    if (!z.fromJSONSchema(field).safeParse(value, { jitless: true }).success)
      throw Error('PLUGIN_SETTINGS_INVALID')
    return { kind: 'property', key: name, ...field, value }
  }
  const groups: PluginSettingsForm['groups'] = []
  for (const group of settings.layout ?? []) {
    const items: PluginSettingItem[] = []
    for (const item of group.items) {
      if (item.kind === 'property') {
        items.push(property(item.property))
      } else {
        const tool = findTool(server, item.tool)
        if (!tool || !isAppTool(tool)) continue
        const action = key(id, item.tool)
        actions.set(action, tool.name)
        items.push({
          kind: 'tool',
          id: action,
          title: item.title ?? tool.title ?? tool.name,
          description: item.description
        })
      }
    }
    if (items.length) groups.push({ title: group.title, items })
  }
  if (remaining.size) groups.push({ items: Array.from(remaining, property) })
  return { groups, actions }
}

/** Resolve declarations against the current, account-owned runtime. Renderer
 * supplies a form id and edits, never the server, tool or validation schema. */
export async function pluginSettings(
  native: Native,
  request: PluginSettingsRequest,
  signal: AbortSignal
): Promise<PluginSettingsForm> {
  const servers = await native.listServers(workbenchPluginThread, signal)
  for (const server of servers) {
    const source = entryFor(server)
    if (!source || source.id !== request.id) continue
    const call = async (name: string, args: unknown): ReturnType<Native['callTool']> => {
      signal.throwIfAborted()
      const tool = findTool(server, name)
      if (!tool) throw Error('PLUGIN_TOOL_UNAVAILABLE')
      validateToolArguments(tool, args)
      const result = await native.callTool(
        workbenchPluginThread,
        { server: server.name, tool: name, arguments: args },
        signal,
        server
      )
      signal.throwIfAborted()
      if (result.isError) throw Error('PLUGIN_SETTINGS_FAILED')
      return result
    }
    // The effective schema and action list can change while the form is open.
    const settings = readResult.parse((await call(source.readTool, {})).structuredContent)
    const { groups, actions } = project(settings, server, source.id)
    if (request.action) {
      const action = actions.get(request.action)
      if (!action) throw Error('PLUGIN_TOOL_UNAVAILABLE')
      const result = await call(action, {})
      const text = result.content.map(fields).find((part) => part.type === 'text')?.text
      return { groups, message: typeof text === 'string' ? text.slice(0, 500) : '已完成' }
    }
    if (!request.changes) return { groups }
    for (const [name, value] of Object.entries(request.changes)) {
      const properties = settings.schema.properties
      if (
        !Object.hasOwn(properties, name) ||
        properties[name].readOnly ||
        !z.fromJSONSchema(properties[name]).safeParse(value, { jitless: true }).success
      )
        throw Error('PLUGIN_INVALID_ARGUMENTS')
    }
    const response = await call(source.updateTool, { set: request.changes })
    const saved = updateResult.parse(response.structuredContent)
    if (Object.keys(request.changes).some((name) => !Object.hasOwn(saved.values, name)))
      throw Error('PLUGIN_SETTINGS_INVALID')
    const effective = { ...settings, values: { ...settings.values, ...saved.values } }
    return { groups: project(effective, server, source.id).groups, message: '设置已保存' }
  }
  throw Error('PLUGIN_SOURCE_UNAVAILABLE')
}
