// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { McpServerStatus, NativePluginOrigin } from '../codexRun/NativePluginPages'
import { mentionSources, searchMentions, recommendations } from './pluginConversation'

const provider: McpServerStatus = {
  name: 'docs',
  httpOrigin: 'https://example.org',
  runtimeStatus: 'connected',
  authStatus: 'oAuth',
  pluginId: 'docs@local',
  serverInfo: null,
  serverCapabilities: { extensions: { 'openai/mentions': { searchTool: 'lookup' } } },
  toolsError: null,
  resources: [],
  resourceTemplates: [],
  tools: {
    lookup: { name: 'lookup', inputSchema: {}, annotations: { readOnlyHint: true } },
    ignored: { name: 'ignored', inputSchema: {}, annotations: { readOnlyHint: true } }
  }
}
const signal = new AbortController().signal
const origin: NativePluginOrigin = {
  type: 'mcpToolCall',
  id: 'origin',
  status: 'completed',
  error: null,
  readOnlyHint: true,
  durationMs: 1,
  server: 'codex_apps',
  tool: 'suggest_plugins',
  arguments: {},
  pluginId: null,
  mcpAppUi: null,
  appContext: {
    connectorId: 'connector_openai_plugin_management',
    linkId: null,
    appName: null,
    actionName: null,
    resourceUri: 'internal://plugin-management-suggestions'
  },
  result: {
    content: [],
    _meta: null,
    structuredContent: {
      suggestions: [
        { plugin_id: 'figma', display_name: 'Figma' },
        { plugin_id: '../script', display_name: 'invalid' }
      ]
    }
  }
}

describe('plugin conversation authority', () => {
  it('sends the query to the declared read-only tool only, scoped to the current server origin', async () => {
    const native = {
      listServers: vi.fn().mockResolvedValue([provider]),
      callTool: vi.fn().mockResolvedValue({
        structuredContent: {
          items: [
            { type: 'resource_link', name: 'Brief', uri: 'https://example.org/brief' },
            { type: 'resource', title: 'Document', resourceUri: 'docs://files/1' },
            { type: 'resource_link', name: 'Local file', uri: 'file:///etc/passwd' },
            { type: 'completion', title: 'Final', insertText: 'Final' }
          ]
        }
      })
    }
    const sources = mentionSources([provider])
    expect(sources).toHaveLength(1)
    const input = { threadId: 't', sourceId: sources[0].id, query: 'brief' }
    expect(await searchMentions(native, input, signal)).toMatchObject([
      { title: 'Brief' },
      { title: 'Document' },
      { insertText: 'Final' }
    ])
    expect(native.callTool).toHaveBeenCalledWith(
      't',
      { server: 'docs', tool: 'lookup', arguments: { query: 'brief' } },
      signal,
      provider
    )
    native.listServers.mockResolvedValue([{ ...provider, httpOrigin: 'https://other.example.org' }])
    await expect(searchMentions(native, input, signal)).rejects.toThrow('SOURCE_UNAVAILABLE')
    expect(native.callTool).toHaveBeenCalledOnce()
    expect(
      mentionSources([
        { ...provider, authStatus: 'notLoggedIn' },
        { ...provider, tools: { lookup: { name: 'lookup', inputSchema: {} } } }
      ])
    ).toEqual([])
  })

  it('supports legacy declared mentions search', async () => {
    const legacy: McpServerStatus = {
      ...provider,
      serverCapabilities: null,
      tools: {
        lookup: {
          name: 'lookup',
          inputSchema: {},
          annotations: { readOnlyHint: true },
          _meta: { 'openai/extensions': { 'mentions/search': {} } }
        }
      }
    }
    const native = {
      listServers: vi.fn().mockResolvedValue([legacy]),
      callTool: vi.fn().mockResolvedValue({ structuredContent: { items: [] } })
    }
    await searchMentions(
      native,
      { threadId: 't', sourceId: mentionSources([legacy])[0].id, query: 'x' },
      signal
    )
    expect(native.callTool).toHaveBeenCalledWith(
      't',
      expect.objectContaining({ arguments: { query: 'x', path: [] } }),
      signal,
      legacy
    )
  })

  it('does not treat copied markup, an unrelated server or an ordinary tool result as an install recommendation', () => {
    expect(recommendations(origin)).toMatchObject([
      { pluginId: 'figma', marketplaceId: 'openai-curated-remote' }
    ])
    expect(recommendations({ ...origin, server: 'third-party' })).toEqual([])
    expect(recommendations({ ...origin, appContext: null })).toEqual([])
    expect(
      recommendations({
        ...origin,
        mcpAppUi: { resourceUri: 'ui://other', preferredModelDisplayMode: 'inline' }
      })
    ).toEqual([])
    expect(recommendations({ ...origin, status: 'failed' })).toEqual([])
  })
})
