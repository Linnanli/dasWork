import { describe, expect, it, vi } from 'vitest'
import { workbenchPluginThread, type PluginEntry } from '../../shared/pluginPages'
import {
  pluginSettingsRequest,
  type PluginSettingsForm,
  type PluginSettingsRequest
} from '../../shared/pluginSettings'
import type { McpServerStatus, NativePluginPages } from '../codexRun/NativePluginPages'
import { discoverSettings, pluginSettings } from './pluginSettings'

const capability = { readTool: 'read', updateTool: 'save' }
const declaration = { 'openai/settings': capability }
const tools = Object.fromEntries(
  ['read', 'save', 'refresh', 'other'].map((name) => [
    name,
    { name, inputSchema: { type: 'object' } }
  ])
)

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Tests mutate the settings schema and mock responses.
function harness() {
  const server: McpServerStatus = {
    name: 'demo',
    pluginId: 'demo@local',
    runtimeStatus: 'connected',
    httpOrigin: null,
    authStatus: 'unsupported',
    serverInfo: null,
    serverCapabilities: { extensions: declaration },
    tools: { ...tools },
    toolsError: null,
    resources: [],
    resourceTemplates: []
  }
  const settings = {
    schema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', title: '显示' },
        color: { type: 'string', enum: ['red', 'blue'] },
        count: { type: 'integer', minimum: 2, maximum: 10 },
        version: { type: 'string', readOnly: true }
      }
    },
    layout: [
      {
        kind: 'group',
        title: '外观',
        items: [
          { kind: 'property', property: 'enabled' },
          { kind: 'tool', tool: 'refresh', title: '更新内容' }
        ]
      }
    ],
    values: { enabled: true, color: 'blue', count: 2, version: 'v1', ignored: 'private' }
  }
  const signal = new AbortController()
  const native = {
    listServers: vi.fn(async () => [server]),
    callTool: vi
      .fn<NativePluginPages['callTool']>()
      .mockImplementation(async (_thread, { tool }) => {
        if (tool === 'read') return { content: [], structuredContent: settings }
        if (tool === 'save') return { content: [], structuredContent: { values: { count: 4 } } }
        return { content: [{ type: 'text', text: '已经更新' }] }
      })
  }
  const entries = (): PluginEntry[] => discoverSettings([server])
  const { id } = entries()[0]
  const request = (params: Omit<PluginSettingsRequest, 'id'> = {}): Promise<PluginSettingsForm> =>
    pluginSettings(native, { id, ...params }, signal.signal)
  return { native, server, settings, id, entries, signal, request }
}

describe('openai/settings', () => {
  it('discovers only enabled, plugin-owned declarations with two different app-visible tools', () => {
    const { entries, id, server } = harness()
    expect(entries()).toEqual([
      {
        id,
        title: 'demo',
        pluginId: 'demo@local',
        settingsForm: true,
        kind: 'settings'
      }
    ])
    server.serverCapabilities = { experimental: declaration }
    expect(entries()).toHaveLength(1)
    server.serverCapabilities = {
      experimental: declaration,
      extensions: { 'openai/settings': null }
    }
    expect(entries()).toEqual([])
    server.serverCapabilities = {
      extensions: { 'openai/settings': { readTool: 'read', updateTool: 'read' } }
    }
    expect(entries()).toEqual([])
    server.serverCapabilities = { extensions: declaration }
    expect(
      discoverSettings([
        { ...server, pluginId: null },
        { ...server, name: 'codex_apps' },
        { ...server, runtimeStatus: null },
        { ...server, authStatus: 'notLoggedIn' },
        {
          ...server,
          tools: { ...tools, save: { ...tools.save, _meta: { ui: { visibility: ['model'] } } } }
        }
      ])
    ).toEqual([])
  })

  it('projects only declared effective values and sends a scoped update with the server’s confirmed value', async () => {
    const { request, native, server, signal } = harness()
    const form = await request()
    expect(form.groups).toHaveLength(2)
    expect(form.groups[0]).toMatchObject({
      title: '外观',
      items: [
        { kind: 'property', key: 'enabled', value: true },
        { kind: 'tool', title: '更新内容' }
      ]
    })
    expect(JSON.stringify(form)).not.toContain('private')
    const saved = await request({ changes: { count: 5 } })
    expect(native.callTool).toHaveBeenLastCalledWith(
      workbenchPluginThread,
      {
        server: 'demo',
        tool: 'save',
        arguments: { set: { count: 5 } }
      },
      signal.signal,
      server
    )
    expect(saved.groups[1].items).toContainEqual(
      expect.objectContaining({ key: 'count', value: 4 })
    )
  })

  it('re-resolves declared actions before each request and rejects arbitrary tools or a changed origin', async () => {
    const { request, native, settings, server } = harness()
    const item = (await request()).groups[0].items[1]
    if (item.kind !== 'tool') throw Error('expected action')
    await expect(request({ action: item.id })).resolves.toMatchObject({ message: '已经更新' })
    await expect(request({ action: 'other' })).rejects.toThrow('PLUGIN_TOOL_UNAVAILABLE')
    settings.layout[0].items.pop()
    await expect(request({ action: item.id })).rejects.toThrow('PLUGIN_TOOL_UNAVAILABLE')
    server.httpOrigin = 'https://changed.test'
    await expect(request({ changes: { count: 3 } })).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    expect(native.callTool.mock.calls.map(([, { tool }]) => tool)).toEqual([
      'read',
      'read',
      'refresh',
      'read',
      'read'
    ])
  })

  it('rejects invalid edits and stale submissions before committing', async () => {
    const { request, native, signal } = harness()
    const edits: PluginSettingsRequest['changes'][] = [
      { hidden: 'x' },
      { version: 'v2' },
      { count: 0 },
      { count: 2.5 },
      { color: 'green' }
    ]
    for (const changes of edits)
      await expect(request({ changes })).rejects.toThrow('PLUGIN_INVALID_ARGUMENTS')
    native.callTool.mockImplementationOnce(async () => {
      signal.abort()
      return { content: [] }
    })
    await expect(request({ changes: { count: 3 } })).rejects.toMatchObject({ name: 'AbortError' })
    expect(native.callTool.mock.calls.every(([, { tool }]) => tool === 'read')).toBe(true)
    expect(pluginSettingsRequest.safeParse({ id: 'x', changes: {}, action: 'other' }).success).toBe(
      false
    )
    expect(pluginSettingsRequest.safeParse({ id: 'x', server: 'other' }).success).toBe(false)
  })

  it('rejects duplicate layout controls and invalid effective values', async () => {
    const { request, settings } = harness()
    settings.layout.push(settings.layout[0])
    await expect(request()).rejects.toThrow('PLUGIN_SETTINGS_INVALID')
    settings.layout.pop()
    settings.values.color = 'green'
    await expect(request()).rejects.toThrow('PLUGIN_SETTINGS_INVALID')
  })
})
