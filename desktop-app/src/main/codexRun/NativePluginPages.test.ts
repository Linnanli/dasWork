// @vitest-environment node
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  CodexMcpPageClient,
  type CodexHistoryClient,
  type McpServerStatus
} from '@daswork/codex-app-server-client'
import { NativePluginPages, type NativePluginOrigin } from './NativePluginPages'
import { bindPageClient, requirePageTool, type NativePluginConnection } from './NativePluginPolicy'
import { PluginPageSources } from './PluginPageSources'
import { PluginPageHost } from '../pluginPages/PluginPageHost'
import type { InstalledPlugin } from '../pluginPages/pageTargets'

let home: string
let plugin: string
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'dw-sources-')))
  plugin = join(home, 'plugins/cache/local/demo/1.0')
  await mkdir(join(plugin, '.codex-plugin'), { recursive: true })
  await writeFile(join(plugin, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'demo' }))
  await writeFile(join(plugin, '.mcp.json'), JSON.stringify({ demo: { command: 'demo' } }))
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

function fixture(): {
  status: McpServerStatus
  rpc: { request: Mock; onRequest: Mock; onNotification: Mock }
  connection: NativePluginConnection
  pages: NativePluginPages
  listTurns: Mock
  settings: {
    enabled: boolean
    mcp_servers: { demo: { tools: { lookup: { approval_mode: string } } } }
  }
} {
  const status: McpServerStatus = {
    name: 'demo',
    runtimeStatus: 'connected',
    pluginId: 'demo@local',
    httpOrigin: null,
    serverInfo: null,
    serverCapabilities: null,
    tools: {
      lookup: { name: 'lookup', inputSchema: {}, annotations: { readOnlyHint: true } },
      change: { name: 'change', inputSchema: {}, annotations: { readOnlyHint: false } }
    },
    toolsError: null,
    resources: [],
    resourceTemplates: [],
    authStatus: 'unsupported'
  }
  const config = {
    plugins: {
      'demo@local': {
        enabled: true,
        mcp_servers: {
          demo: {
            default_tools_approval_mode: 'prompt',
            tools: { lookup: { approval_mode: 'approve' } }
          }
        }
      }
    }
  }
  const rpc = {
    onRequest: vi.fn(() => () => undefined),
    onNotification: vi.fn(() => () => undefined),
    request: vi
      .fn()
      .mockResolvedValueOnce({ data: [status], nextCursor: null })
      .mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] })
  }
  const connection = bindPageClient(rpc, 'original', config, {
    sources: new PluginPageSources(home).capture()
  })
  const authority = new AbortController()
  const listTurns = vi.fn()
  const pages = new NativePluginPages(
    {
      resumePluginThread: vi.fn(),
      withPluginThread: async (_id, operation) => operation(connection, authority.signal),
      withWorkbenchHistory: async (_id, operation) =>
        operation({ listTurns } as unknown as CodexHistoryClient)
    },
    { requestPageElicitation: vi.fn() },
    vi.fn()
  )
  return { settings: config.plugins['demo@local'], status, rpc, connection, pages, listTurns }
}

describe('NativePluginPages', () => {
  it('discovers declared page entries from the verified installed manifest', async () => {
    const uri = 'ui://demo/lookup.html'
    await writeFile(
      join(plugin, '.codex-plugin/plugin.json'),
      JSON.stringify({
        name: 'demo',
        extensions: {
          threadEntrypoints: [
            { type: 'thread', toolName: 'lookup', title: 'Lookup', resourceUri: uri },
            { type: 'thread', toolName: 'unknown', title: 'Unavailable', resourceUri: uri }
          ]
        }
      })
    )
    const { status, pages } = fixture()
    status.tools.lookup!._meta = { ui: { resourceUri: uri } }
    const host = new PluginPageHost({
      native: pages,
      installed: async () =>
        [{ id: status.pluginId, installed: true, enabled: true }] as InstalledPlugin[],
      invalidated: vi.fn()
    })
    host.setWorkspace(1, 'conversation:original', true)
    expect(await host.list(1, 'original')).toEqual([{ id: expect.any(String), title: 'Lookup' }])
  })

  it('retires a launch snapshot even when native reload still reports the old server', async () => {
    const { status, rpc, connection, pages } = fixture()
    status.pluginId = null
    const sources = new PluginPageSources(home)
    const bind = (): void => {
      Object.assign(
        connection,
        bindPageClient(
          rpc,
          'original',
          { mcp_servers: { demo: { command: 'demo' } } },
          { sources: sources.capture() }
        )
      )
    }
    bind()
    const host = new PluginPageHost({
      native: pages,
      pageSources: sources,
      installed: async () => [],
      invalidated: vi.fn()
    })
    const [server] = await pages.listServers('original')
    host.invalidateServer('demo')
    await pages.reload('original')
    rpc.request.mockResolvedValue({ data: [status], nextCursor: null })
    await expect(pages.listServers('original')).resolves.toEqual([])
    await expect(
      pages.readResource('original', { server: 'demo', uri: 'ui://demo' }, undefined, server)
    ).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
    await expect(
      pages.callTool('original', { server: 'demo', tool: 'lookup' }, undefined, server)
    ).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
    expect(rpc.request.mock.calls.map(([method]) => method)).toEqual([
      'mcpServerStatus/list',
      'config/mcpServer/reload',
      'mcpServerStatus/list'
    ])
    bind()
    host.invalidateServer('other')
    await expect(pages.listServers('original')).resolves.toEqual([status])
  })

  it('requires the original endpoint across restart and never learns it from replay', async () => {
    const { status, rpc, connection, pages, listTurns } = fixture()
    status.pluginId = null
    status.httpOrigin = 'https://example.org'
    const item: NativePluginOrigin = {
      type: 'mcpToolCall',
      id: 'call',
      status: 'completed',
      server: 'demo',
      tool: 'lookup',
      pluginId: null,
      appContext: null,
      arguments: { text: 'private' },
      readOnlyHint: true,
      durationMs: 5,
      mcpAppUi: { resourceUri: 'ui://demo/editor', preferredModelDisplayMode: 'inline' },
      result: { content: [], structuredContent: null, _meta: null },
      error: null
    }
    listTurns.mockResolvedValue({ data: [{ id: 'turn', items: [item] }], nextCursor: null })
    rpc.request.mockResolvedValue({ data: [status], nextCursor: null })
    const resume = async (url: string): Promise<McpServerStatus> => {
      const config = { mcp_servers: { demo: { url, http_headers: { token: 'private' } } } }
      Object.assign(
        connection,
        bindPageClient(rpc, 'original', config, { sources: new PluginPageSources(home).capture() })
      )
      return (await pages.listServers('original'))[0]
    }
    const first = await resume('https://example.org/old')
    const origin = await pages.readOrigin('original', 'call')
    await expect(pages.verifyOrigin('original', origin, first)).rejects.toThrow(
      'PLUGIN_SOURCE_UNAVAILABLE'
    )
    await connection.recordOrigin('turn', item)
    const restored = await resume('https://example.org/old')
    await expect(pages.verifyOrigin('original', origin, restored)).resolves.toBeUndefined()
    const replaced = await resume('https://example.org/new')
    await connection.recordOrigin('turn', item)
    await expect(pages.verifyOrigin('original', origin, replaced)).rejects.toThrow(
      'PLUGIN_SOURCE_UNAVAILABLE'
    )
    const root = join(home, 'daswork-page-sources')
    const directory = join(root, (await readdir(root))[0])
    expect(await readFile(join(directory, (await readdir(directory))[0]), 'utf8')).toMatch(
      /^[a-f0-9]{64}$/
    )
  })

  it('does not reuse an installation identity for a replacement with the same version and command', async () => {
    const previous = fixture()
    const [server] = await previous.pages.listServers('original')
    const key = previous.connection.sourceKey(server)
    const original = join(home, 'original')
    await rename(plugin, original)
    await cp(original, plugin, { recursive: true })
    const next = fixture()
    const [replacement] = await next.pages.listServers('original')
    expect(next.connection.sourceKey(replacement)).not.toBe(key)
  })

  it('applies package defaults and per-tool approvals before any direct call', async () => {
    const { status, rpc, connection, pages } = fixture()
    const declaration = {
      command: 'demo',
      default_tools_approval_mode: 'prompt',
      tools: { lookup: { approval_mode: 'prompt' } }
    }
    await writeFile(
      join(plugin, '.mcp.json'),
      JSON.stringify({ mcpServers: { demo: declaration } })
    )
    const sources = new PluginPageSources(home)
    const settings = { enabled: true }
    Object.assign(
      connection,
      bindPageClient(
        rpc,
        'original',
        { plugins: { 'demo@local': settings } },
        { sources: sources.capture() }
      )
    )
    const [server] = await pages.listServers('original')
    for (const tool of ['lookup', 'change'])
      await expect(
        pages.callTool('original', { server: 'demo', tool }, undefined, server)
      ).rejects.toThrow('PLUGIN_TOOL_APPROVAL_REQUIRED')
    expect(rpc.request).toHaveBeenCalledOnce()
    const overrides = {
      default_tools_approval_mode: 'approve',
      tools: {} as Record<string, unknown>
    }
    const config = { plugins: { 'demo@local': { mcp_servers: { demo: overrides } } } }
    expect(() => requirePageTool(config, status, 'lookup', declaration)).toThrow(
      'PLUGIN_TOOL_APPROVAL_REQUIRED'
    )
    expect(() => requirePageTool(config, status, 'change', declaration)).not.toThrow()
    overrides.tools.lookup = { approval_mode: 'approve' }
    expect(() => requirePageTool(config, status, 'lookup', declaration)).not.toThrow()
    expect(() => requirePageTool(config, status, 'lookup')).toThrow('PLUGIN_TOOL_UNAVAILABLE')
    sources.invalidatePlugin('demo@local')
    rpc.request.mockResolvedValue({ data: [status], nextCursor: null })
    expect(await pages.listServers('original')).toEqual([])
  })

  it('borrows the verified thread catalog and refuses to carry an old descriptor across resume', async () => {
    const { pages, rpc, connection } = fixture()
    const [server] = await pages.listServers('original')
    const params = { server: 'demo', tool: 'lookup', arguments: { query: 'test' } }
    await expect(pages.callTool('original', params, undefined, server)).resolves.toMatchObject({
      content: [{ text: 'ok' }]
    })
    expect(rpc.request.mock.calls.map(([method]) => method)).toEqual([
      'mcpServerStatus/list',
      'mcpServer/tool/call'
    ])
    connection.client = new CodexMcpPageClient(rpc, 'original')
    await expect(pages.callTool('original', params, undefined, server)).rejects.toThrow(
      'PLUGIN_THREAD_UNAVAILABLE'
    )
    await expect(
      pages.readResource('original', { server: 'demo', uri: 'ui://fixture' }, undefined, server)
    ).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
    expect(rpc.request).toHaveBeenCalledTimes(2)
  })

  it('keeps approval-required and unavailable tools out of the direct call path', async () => {
    const { pages, rpc, status, settings } = fixture()
    const [server] = await pages.listServers('original')
    const call = (tool: string): ReturnType<NativePluginPages['callTool']> =>
      pages.callTool('original', { server: 'demo', tool }, undefined, server)
    await expect(call('change')).rejects.toThrow('PLUGIN_TOOL_APPROVAL_REQUIRED')
    settings.mcp_servers.demo.tools.lookup.approval_mode = 'prompt'
    await expect(call('lookup')).rejects.toThrow('PLUGIN_TOOL_APPROVAL_REQUIRED')
    settings.enabled = false
    await expect(call('lookup')).rejects.toThrow('PLUGIN_TOOL_UNAVAILABLE')
    await expect(call('missing')).rejects.toThrow('PLUGIN_TOOL_UNAVAILABLE')
    status.runtimeStatus = 'authenticationRequired'
    await expect(call('lookup')).rejects.toThrow('PLUGIN_TOOL_UNAVAILABLE')
    expect(rpc.request).toHaveBeenCalledOnce()
  })

  it('respects local server write policy, explicit approval and disabled tool settings', () => {
    const { status } = fixture()
    status.pluginId = null
    const config = {
      mcp_servers: {
        demo: { default_tools_approval_mode: 'writes', disabled_tools: [] as string[] }
      }
    }
    expect(() => requirePageTool(config, status, 'lookup')).not.toThrow()
    expect(() => requirePageTool(config, status, 'change')).toThrow('PLUGIN_TOOL_APPROVAL_REQUIRED')
    config.mcp_servers.demo.default_tools_approval_mode = 'approve'
    expect(() => requirePageTool(config, status, 'change')).not.toThrow()
    config.mcp_servers.demo.disabled_tools.push('change')
    expect(() => requirePageTool(config, status, 'change')).toThrow('PLUGIN_TOOL_UNAVAILABLE')
  })

  it('selects the original successful MCP result in paged thread history without accepting a failed call', async () => {
    const { pages, listTurns } = fixture()
    const item = {
      type: 'mcpToolCall',
      id: 'call',
      status: 'completed',
      server: 'demo',
      mcpAppUi: { resourceUri: 'ui://demo', preferredModelDisplayMode: 'inline' },
      result: { content: [], _meta: { key: 'specific to this call' } },
      error: null
    }
    listTurns
      .mockResolvedValueOnce({ data: [{ items: [] }], nextCursor: 'older' })
      .mockResolvedValueOnce({ data: [{ items: [item] }], nextCursor: null })
      .mockResolvedValueOnce({
        data: [{ items: [{ ...item, status: 'failed' }] }],
        nextCursor: null
      })
    await expect(pages.readOrigin('original', 'call')).resolves.toEqual(item)
    expect(listTurns).toHaveBeenLastCalledWith(
      'original',
      expect.objectContaining({ cursor: 'older', itemsView: 'full' })
    )
    await expect(pages.readOrigin('original', 'call')).rejects.toThrow('PLUGIN_ORIGIN_UNAVAILABLE')
  })
})
