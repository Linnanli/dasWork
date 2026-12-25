// @vitest-environment node
import { describe, it, expect, vi, type Mock } from 'vitest'
import type { McpServerStatus, NativePluginOrigin } from '../codexRun/NativePluginPages'
import { PluginPageHost } from './PluginPageHost'
import { PluginCenterService, type PluginCenterProvider } from '../pluginCenter/PluginCenterService'
import type { EnterpriseMarket } from '../pluginCenter/enterprise/EnterpriseMarket'
import { pluginDocument } from './pluginDocument'
import { pluginAutomationTool } from './pluginAutomation'
import { pageTool, pluginResourceUri } from '../../shared/pluginPages'
import { discoverPages, resultTarget, toolForView } from './pageTargets'

const uri = 'ui://test/editor.html'
const id = 'editor@local'
const reference = { kind: 'result', id: 'call-1' } as const
function setup(overrides: Partial<ConstructorParameters<typeof PluginPageHost>[0]> = {}): {
  host: PluginPageHost
  native: {
    readResource: Mock
    readOrigin: Mock
    verifyOrigin: Mock
    resume: Mock
    callTool: Mock
    listServers: Mock
  }
  invalidated: Mock
  status: McpServerStatus
  origin: NativePluginOrigin
} {
  const entries = [
    { type: 'global', title: 'Not available' },
    { type: 'thread', title: 'Editor', resourceUri: uri }
  ]
  const status: McpServerStatus = {
    name: 'demo',
    pluginId: id,
    runtimeStatus: 'connected',
    authStatus: 'unsupported',
    httpOrigin: null,
    serverCapabilities: null,
    serverInfo: null,
    toolsError: null,
    resourceTemplates: [],
    resources: [],
    tools: {
      show: {
        name: 'show',
        inputSchema: { type: 'object' },
        _meta: { ui: { resourceUri: uri }, 'openai/ui': { entrypoints: entries } }
      },
      save: {
        name: 'save',
        inputSchema: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text']
        },
        _meta: { ui: { visibility: ['app'] } }
      },
      other: { name: 'other', inputSchema: {}, _meta: { ui: { visibility: ['model'] } } },
      link: {
        name: 'link',
        inputSchema: {},
        _meta: { ui: { resourceUri: 'https://example.com' }, 'openai/ui': { entrypoints: entries } }
      }
    }
  }
  const origin: NativePluginOrigin = {
    type: 'mcpToolCall',
    status: 'completed',
    id: reference.id,
    server: status.name,
    tool: 'show',
    arguments: { filter: 'test' },
    appContext: null,
    mcpAppUi: { resourceUri: uri, preferredModelDisplayMode: 'inline' },
    mcpAppResourceUri: 'ui://obsolete',
    error: null,
    result: { content: [{ type: 'text', text: 'ok' }], structuredContent: null, _meta: null },
    pluginId: id,
    readOnlyHint: true,
    durationMs: 1
  }
  const contents = [
    {
      uri,
      text: '<input>',
      mimeType: 'text/html;profile=mcp-app',
      _meta: {
        ui: {
          csp: { connectDomains: ['https://ok.test', '*', 'file://bad', 'https://bad.test/**'] }
        }
      }
    }
  ]
  const native = {
    readOrigin: vi.fn(async () => origin),
    verifyOrigin: vi.fn(async () => {}),
    listServers: vi.fn(async () => [status]),
    resume: vi.fn(async () => {}),
    readResource: vi.fn(async () => ({ contents, originCallId: null as string | null })),
    callTool: vi.fn(async () => ({ content: ['saved'] }))
  }
  const invalidated = vi.fn()
  const host = new PluginPageHost({ native, installed: async () => [], invalidated, ...overrides })
  host.setWorkspace(1, 'conversation:a', true)
  return { host, native, status, origin, invalidated }
}
describe('plugin page authority', () => {
  it('keeps separate pages for the same thread and closes only the departing window', async () => {
    const resetWorkbench = vi.fn()
    const { host } = setup({ resetWorkbench })
    host.setWorkspace(2, 'conversation:a', true)
    const [entry] = await host.list(1, 'a')
    const ref = { kind: 'entry', id: entry.id } as const
    const [first, second] = await Promise.all([host.open(1, 'a', ref), host.open(2, 'a', ref)])
    expect(first.pageId).not.toBe(second.pageId)
    const request = { pageId: second.pageId, name: 'save', arguments: { text: 'draft' } }
    await expect(host.call(1, request)).rejects.toThrow('PLUGIN_INACTIVE')
    host.setWorkspace(1, 'conversation:b', true)
    host.dropWindow(1)
    expect(resetWorkbench).not.toHaveBeenCalled()
    expect(host.document(new Request(first.url)).status).toBe(404)
    expect(host.document(new Request(second.url)).status).toBe(200)
    await host.call(2, request)
    host.dropWindow(2)
    expect(resetWorkbench).toHaveBeenCalledOnce()
  })

  it('invalidates only the page handles issued to each window', async () => {
    const { host, invalidated } = setup()
    host.setWorkspace(2, 'conversation:a', true)
    const first = await host.open(1, 'a', reference)
    const second = await host.open(2, 'a', reference)
    host.invalidate(id, 'disabled')
    expect(invalidated).toHaveBeenCalledWith(1, [first.pageId])
    expect(invalidated).toHaveBeenCalledWith(2, [second.pageId])
  })
  it('does not give a replacement plugin or an unverified server the previous call', async () => {
    const { host, origin, native } = setup()
    origin.pluginId = null
    await expect(host.open(1, 'a', reference)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    expect(native.verifyOrigin).not.toHaveBeenCalled()
    origin.pluginId = id
    native.verifyOrigin.mockRejectedValueOnce(Error('PLUGIN_SOURCE_UNAVAILABLE'))
    await expect(host.open(1, 'a', reference)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    expect(native.readResource).not.toHaveBeenCalled()
    expect(native.callTool).not.toHaveBeenCalled()
  })

  it('uses a declared thread entry without a result, rejects arbitrary URLs and issues exactly one opaque document', async () => {
    const { host, native } = setup()
    const entries = await host.list(1, 'a')
    expect(entries).toEqual([{ title: 'Editor', id: expect.any(String) }])
    await expect(host.open(1, 'a', { kind: 'entry', id: uri })).rejects.toThrow(
      'PLUGIN_SOURCE_UNAVAILABLE'
    )
    const doc = await host.open(1, 'a', { kind: 'entry', id: entries[0].id })
    expect(native.readOrigin).not.toHaveBeenCalled()
    expect(native.resume).not.toHaveBeenCalled()
    expect(doc.url).not.toContain(doc.pageId)
    const response = host.document(new Request(doc.url))
    expect(await response.text()).toBe('<input>')
    const csp = response.headers.get('Content-Security-Policy')
    expect(csp).toContain('sandbox allow-scripts')
    expect(csp).toContain('connect-src https://ok.test;')
    expect(csp).not.toMatch(/allow-same-origin|bad|\*/)
    expect(host.document(new Request(doc.url)).status).toBe(404)
  })
  it('requires matching resource, tool and account for each declared thread entry', () => {
    const { status } = setup()
    const entry = { type: 'thread', title: 'Editor', resourceUri: uri }
    const show = status.tools.show!
    show._meta = {
      ui: { resourceUri: uri },
      'openai/ui': {
        entrypoints: [
          { ...entry, resourceUri: 'ui://test/unrelated.html' },
          { ...entry, toolName: 'other' },
          { ...entry, appId: 'another' }
        ]
      }
    }
    expect(discoverPages([status], []).size).toBe(0)
    show._meta = { 'openai/ui': { entrypoints: [entry, entry] } }
    expect(discoverPages([status], []).size).toBe(1)
  })
  it('binds the original call, validates live catalog identity, tool visibility and schema', async () => {
    const { host, native, status, origin } = setup()
    const { pageId, input, result } = await host.open(1, 'a', reference)
    expect([input, result]).toEqual([origin.arguments, origin.result])
    expect(native.readResource).toHaveBeenCalledWith(
      'a',
      { uri, server: 'demo', originCallId: origin.id },
      expect.any(AbortSignal),
      status
    )
    const request = { pageId, name: 'save', arguments: { text: 'draft' } }
    expect(pageTool.safeParse({ ...request, server: 'other' }).success).toBe(false)
    await expect(host.call(2, request)).rejects.toThrow('PLUGIN_INACTIVE')
    await expect(host.call(1, { ...request, name: 'other' })).rejects.toThrow(
      'PLUGIN_TOOL_UNAVAILABLE'
    )
    await expect(host.call(1, { ...request, arguments: { text: 1 } })).rejects.toThrow(
      'PLUGIN_INVALID_ARGUMENTS'
    )
    await expect(host.resource(1, pageId, 'file:///other')).rejects.toThrow(
      'PLUGIN_RESOURCE_UNAVAILABLE'
    )
    expect(native.callTool).not.toHaveBeenCalled()
    await host.call(1, request)
    expect(native.callTool).toHaveBeenCalledTimes(1)
    status.pluginId = 'editor@different'
    await expect(host.call(1, request)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    expect(native.callTool).toHaveBeenCalledTimes(1)
  })
  it('keeps a hidden page inert, cancels pending work, revokes old handles after switching, closing or disabling', async () => {
    const { host, native, invalidated } = setup()
    const { pageId } = await host.open(1, 'a', reference)
    const request = { pageId, name: 'save', arguments: { text: 'draft' } }
    const pending = host.call(1, request)
    host.setWorkspace(1, 'conversation:a', false)
    await expect(pending).rejects.toThrow()
    await expect(host.call(1, request)).rejects.toThrow('PLUGIN_INACTIVE')
    host.setWorkspace(1, 'conversation:a', true)
    const beforeDisable = host.call(1, request)
    host.invalidate(id, 'disabled')
    await expect(beforeDisable).rejects.toThrow()
    expect(invalidated).toHaveBeenCalledWith(1, [pageId])
    expect(await host.list(1, 'a')).toEqual([])
    host.invalidate(id, 'enabled')
    await expect(host.call(1, request)).rejects.toThrow('PLUGIN_INACTIVE')
    const next = await host.open(1, 'a', reference)
    host.setWorkspace(1, 'conversation:b', true)
    host.setWorkspace(1, 'conversation:a', true)
    await expect(host.call(1, { ...request, pageId: next.pageId })).rejects.toThrow(
      'PLUGIN_INACTIVE'
    )
    const last = await host.open(1, 'a', reference)
    host.close(1, last.pageId)
    expect(host.document(new Request(last.url)).status).toBe(404)
    expect(native.callTool).not.toHaveBeenCalled()
  })
  it('does not accept another call, unauthenticated tools or a different account as a fallback', async () => {
    const { host, native, status, origin } = setup()
    await expect(host.open(1, 'a', { kind: 'result', id: 'foreign' })).rejects.toThrow(
      'PLUGIN_SOURCE_UNAVAILABLE'
    )
    native.readResource.mockResolvedValueOnce({ contents: [], originCallId: 'foreign' })
    await expect(host.open(1, 'a', reference)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    status.name = origin.server = 'codex_apps'
    origin.appContext = {
      connectorId: 'app',
      linkId: 'link',
      resourceUri: uri,
      appName: null,
      actionName: null
    }
    status.tools.save!._meta = { connector_id: 'app' }
    expect(() =>
      toolForView(status, resultTarget(origin, origin.id, [status]).target, 'save')
    ).toThrow('PLUGIN_ACCOUNT_UNRESOLVED')
    status.authStatus = 'notLoggedIn'
    expect(discoverPages([status], []).size).toBe(0)
  })
})

describe('plugin entry lifecycle', () => {
  it('removes revoked global and settings pages even when rediscovery still returns the old server', async () => {
    const { host, native, status } = setup()
    const plugin = 'editor@daswork-hub'
    status.pluginId = plugin
    status.tools.show!._meta = {
      'openai/outputTemplate': uri,
      'openai/ui': {
        entrypoints: [
          { type: 'global', title: 'Global' },
          { type: 'settings', title: 'Settings' }
        ]
      }
    }
    const allowsPlugin = vi.fn().mockReturnValue(false)
    const center = new PluginCenterService({
      provider: {} as PluginCenterProvider,
      defaultCwd: () => undefined,
      enterprise: {
        policy: { references: () => ({ allowsPlugin }) }
      } as unknown as EnterpriseMarket,
      onPluginInvalidated: (id, reason) => host.invalidate(id, reason)
    })
    host.setWorkbenchActive(1, true)
    const entries = await host.list(1, '@workbench')
    expect(entries.map((entry) => entry.kind)).toEqual(['global', 'settings'])
    const page = await host.open(1, '@workbench', { kind: 'entry', id: entries[0].id })
    native.callTool.mockClear()
    center.enterpriseChanged(plugin)
    await expect(
      host.call(1, { pageId: page.pageId, name: 'show', arguments: {} })
    ).rejects.toThrow()
    expect(await host.list(1, '@workbench')).toEqual([])
    expect(native.callTool).not.toHaveBeenCalled()
    allowsPlugin.mockReturnValue(true)
    center.enterpriseChanged(plugin)
    expect(await host.list(1, '@workbench')).toHaveLength(2)
    center.dispose()
    host.dispose()
  })

  it('initializes only explicit launches, including quick actions, and keeps background discovery passive', async () => {
    const { host, native, status } = setup()
    status.tools.show!._meta = {
      'openai/outputTemplate': uri,
      'openai/ui': {
        entrypoints: [
          {
            type: 'global',
            title: 'Global',
            quickAction: {
              title: 'Add note',
              target: { type: 'tool', name: 'save', arguments: { text: 'note' } }
            }
          },
          { type: 'settings', title: 'Settings' },
          {
            type: 'file',
            title: 'Editor',
            extensions: ['.TEST', 'md.test', 'test', '../untrusted']
          }
        ]
      }
    }
    const [global, settings] = await host.list(1, '@workbench')
    const [file] = await host.list(1, 'a', 'file')
    expect(file.extensions).toEqual(['test', 'md.test'])
    expect(settings.kind).toBe('settings')
    expect(global.quickAction).toEqual({ title: 'Add note' })
    expect(native.callTool).not.toHaveBeenCalled()
    const quick = { kind: 'quick', id: global.id } as const
    await expect(host.open(1, '@workbench', quick)).rejects.toThrow('PLUGIN_INACTIVE')
    host.setWorkbenchActive(1, true)
    await expect(host.open(1, 'a', quick)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    await expect(host.open(1, '@workbench', { kind: 'entry', id: file.id })).rejects.toThrow()
    const doc = await host.open(1, '@workbench', quick)
    expect(doc.input).toEqual({ text: 'note' })
    expect(native.callTool).toHaveBeenCalledWith(
      '@workbench',
      { server: 'demo', tool: 'save', arguments: { text: 'note' } },
      expect.any(AbortSignal),
      status
    )
    host.invalidate('unrelated@local', 'disabled')
    host.invalidateServer('another-service')
    await expect(
      host.call(1, { pageId: doc.pageId, name: 'show', arguments: {} })
    ).resolves.toBeDefined()
    expect(native.callTool).toHaveBeenCalledTimes(2)
    host.setWorkbenchActive(1, false)
    await expect(host.call(1, { pageId: doc.pageId, name: 'show', arguments: {} })).rejects.toThrow(
      'PLUGIN_INACTIVE'
    )
    await host.open(1, 'a', reference)
    expect(native.callTool).toHaveBeenCalledTimes(2)
  })

  it('does not reissue an initialization when the page is hidden or when another launch is pending', async () => {
    const { host, native } = setup()
    const [entry] = await host.list(1, 'a')
    const reference = { kind: 'entry', id: entry.id } as const
    let finish!: () => void
    native.callTool.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const pending = host.open(1, 'a', reference)
    await vi.waitFor(() => expect(native.callTool).toHaveBeenCalledTimes(1))
    await expect(host.open(1, 'a', reference)).rejects.toThrow('PLUGIN_OPEN_PENDING')
    host.setWorkspace(1, 'conversation:a', false)
    finish()
    await expect(pending).rejects.toThrow()
    expect(native.callTool).toHaveBeenCalledTimes(1)
  })

  it('keeps storage and blob workers scoped to verified review documents', () => {
    const text = '<!doctype html><head></head><body></body>'
    const contents = [
      {
        uri,
        text,
        mimeType: 'text/html',
        _meta: { ui: { csp: { resourceDomains: ['blob:'], connectDomains: ['blob:'] } } }
      }
    ]
    const normal = pluginDocument(contents, uri)
    expect(normal.html).toBe(text)
    expect(normal.policy).toContain("worker-src 'none'")
    const app = pluginDocument(contents, uri, { codeReview: true })
    expect(app.policy).toContain('worker-src blob:')
    expect(app.html).toContain('localStorage')
    for (const value of [normal, app]) {
      expect(value.policy).not.toContain('allow-same-origin')
      expect(value.policy).toContain("connect-src 'none'")
    }
  })
  it('routes only the verified review tool with a canonical GitHub pull request', async () => {
    const pluginId = 'code-review@daswork-local'
    const verifiedReview = vi.fn().mockResolvedValue(true)
    const { host, native, status } = setup({
      verifiedReview,
      installed: async () =>
        [{ id: pluginId, installed: true, enabled: true }] as Awaited<
          ReturnType<ConstructorParameters<typeof PluginPageHost>[0]['installed']>
        >
    })
    status.pluginId = pluginId
    status.name = 'code-review'
    status.tools = { 'pull_requests.open': { ...status.tools.show!, name: 'pull_requests.open' } }
    const [entry] = await host.list(1, 'a')
    expect(entry.codeReview).toBe(true)
    const ref = {
      kind: 'review',
      id: entry.id,
      pullRequestUrl: 'https://github.com/team/repo/pull/41?check=1'
    } as const
    await expect(
      host.open(1, 'a', { ...ref, pullRequestUrl: 'https://other.test/team/repo/pull/41' })
    ).rejects.toThrow()
    const doc = await host.open(1, 'a', ref)
    expect(doc.input).toEqual({
      initialView: 'pull_request',
      pullRequest: { hostname: 'github.com', owner: 'team', repository: 'repo', number: 41 }
    })
    expect(doc.result).toMatchObject({
      _meta: { _codexReviewTargetUrl: 'https://github.com/team/repo/pull/41' }
    })
    expect(native.callTool).toHaveBeenCalledTimes(1)
    verifiedReview.mockResolvedValue(false)
    await expect(host.open(1, 'a', ref)).rejects.toThrow('PLUGIN_SOURCE_UNAVAILABLE')
    expect((await host.list(1, 'a'))[0].codeReview).toBeUndefined()
    expect(native.callTool).toHaveBeenCalledTimes(1)
  })

  it('filters the catalog, validates scoped resources, and requires confirmation for links and downloads', async () => {
    const actions = { save: vi.fn(async () => true), open: vi.fn(async () => false) }
    const { host, status } = setup({ actions })
    status.resources = [{ name: 'editor', uri }]
    status.resourceTemplates = [{ name: 'template', uriTemplate: 'demo://test/{id}' }]
    const { pageId } = await host.open(1, 'a', reference)
    const list = await host.request(1, { pageId, method: 'tools/list', params: {} })
    expect(list).toMatchObject({ tools: [{ name: 'show' }, { name: 'save' }, { name: 'link' }] })
    expect(await host.request(1, { pageId, method: 'resources/list', params: {} })).toEqual({
      resources: status.resources
    })
    expect(
      await host.request(1, { pageId, method: 'resources/templates/list', params: {} })
    ).toEqual({ resourceTemplates: status.resourceTemplates })
    for (const url of ['file:///private', 'data:text/html,data', 'https://someone@site.invalid/'])
      await expect(
        host.request(1, { pageId, method: 'ui/open-link', params: { url } })
      ).rejects.toThrow('PLUGIN_INVALID_LINK')
    expect(actions.open).not.toHaveBeenCalled()
    expect(
      await host.request(1, {
        pageId,
        method: 'ui/open-link',
        params: { url: 'https://example.org' }
      })
    ).toEqual({ isError: true })
    const method = 'ui/download-file'
    await expect(
      host.request(1, {
        pageId,
        method,
        params: { contents: [{ type: 'resource_link', uri: 'file:///secret' }] }
      })
    ).rejects.toThrow()
    expect(actions.save).not.toHaveBeenCalled()
    await host.request(1, {
      pageId,
      method,
      params: {
        contents: [
          { type: 'resource', resource: { uri: 'demo://reports/output.txt', text: 'report' } }
        ]
      }
    })
    expect(actions.save).toHaveBeenCalledWith(
      1,
      { name: 'output.txt', data: Buffer.from('report') },
      expect.any(AbortSignal)
    )
    status.httpOrigin = 'https://new.test'
    await expect(host.request(1, { pageId, method: 'tools/list', params: {} })).rejects.toThrow(
      'PLUGIN_SOURCE_UNAVAILABLE'
    )
    status.httpOrigin = null
    await expect(host.request(1, { pageId, method: 'tools/list', params: {} })).rejects.toThrow(
      'PLUGIN_INACTIVE'
    )
  })

  it('binds widget sessions to the thread, URI, account and app tool scope and recognizes legacy results', async () => {
    const { host, origin, status } = setup()
    expect(
      pluginResourceUri(
        { appContext: { resourceUri: 'app://group' } },
        { _meta: { 'ui/resourceUri': uri } }
      )
    ).toBe(uri)
    expect(pluginResourceUri({ result: { _meta: { 'openai/outputTemplate': uri } } })).toBe(uri)
    origin.result!._meta = { 'openai/widgetSessionId': 'editor-1' }
    const first = await host.open(1, 'a', reference)
    expect(first.sessionKey).toBeTruthy()
    origin.id = 'call-2'
    const ref = { kind: 'result', id: origin.id } as const
    expect((await host.open(1, 'a', ref)).sessionKey).toBe(first.sessionKey)
    host.setWorkspace(1, 'conversation:b', true)
    const second = await host.open(1, 'b', ref)
    expect(second.sessionKey).not.toBe(first.sessionKey)
    status.tools.save!._meta = { ui: { visibility: ['model'] } }
    expect((await host.open(1, 'b', ref)).sessionKey).not.toBe(second.sessionKey)
    host.invalidateServer('demo')
    await expect(host.resource(1, second.pageId, uri)).rejects.toThrow('PLUGIN_INACTIVE')
  })

  it('maps trusted event subscriptions, filters unrelated messages, stops on page suspension', async () => {
    const { native, origin, status } = setup()
    const notify = vi.fn()
    const stop = vi.fn()
    const subscribe = vi.fn(async () => stop)
    const host = new PluginPageHost({
      native: { ...native, subscribe },
      notify,
      invalidated: vi.fn(),
      installed: async () => []
    })
    host.setWorkspace(1, 'conversation:a', true)
    const first = await host.open(1, 'a', reference)
    const method = 'openai/events/subscribe'
    const params = { name: 'watch', subscriptionId: 'client-1', arguments: {} }
    await expect(host.request(1, { pageId: first.pageId, method, params })).rejects.toThrow(
      'PLUGIN_EVENTS_UNAVAILABLE'
    )
    origin.appContext = {
      connectorId: 'connector',
      linkId: 'link',
      appName: null,
      actionName: null,
      resourceUri: uri
    }
    status.name = origin.server = 'codex_apps'
    const { pageId } = await host.open(1, 'a', reference)
    await host.request(1, { pageId, method, params })
    const [, , request, receive] = subscribe.mock.calls[0] as unknown as [
      string,
      unknown,
      Record<string, unknown>,
      (event: unknown) => void
    ]
    expect(request.subscriptionId).not.toEqual(params.subscriptionId)
    expect(request._meta).toEqual({
      'x-codex-turn-metadata': {
        mcp_request_meta: { selected_connector_ids: ['connector'], link_id: 'link' }
      }
    })
    receive({ method: 'ui/message', params: {} })
    expect(notify).not.toHaveBeenCalled()
    receive({ method: 'notifications/events/updated', params: {} })
    expect(notify).toHaveBeenCalledWith(1, {
      pageId,
      method: 'notifications/events/updated',
      params: { _meta: { 'io.modelcontextprotocol/subscriptionId': 'client-1' } }
    })
    host.setActive(1, { pageId, active: false, expanded: false })
    receive({ method: 'notifications/events/updated', params: {} })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('exposes only expanded, current, explicitly approved frames to the native assistant', async () => {
    const automation = {
      approve: vi.fn(async () => true),
      perform: vi.fn(async () => ({ text: 'preview' }))
    }
    const { host } = setup({ automation })
    const doc = await host.open(1, 'a', reference)
    host.document(new Request(doc.url))
    const tool = pluginAutomationTool(() => host)
    expect(tool.exposure).toEqual({ native: true, pipe: false })
    const ctx = {
      threadId: 'a',
      turnId: 'turn',
      hostId: 'local' as const,
      signal: new AbortController().signal
    }
    const list = async (): Promise<{ id: string }[]> =>
      (await host.automate('a', 'turn', { action: 'list' }, ctx.signal)) as { id: string }[]
    expect(await list()).toEqual([])
    host.setActive(1, { pageId: doc.pageId, active: true, expanded: true })
    const [page] = await list()
    expect(page.id).not.toBe(doc.pageId)
    const command = { action: 'snapshot', id: page.id }
    expect((await tool.execute({ ...ctx, threadId: 'another' }, command)).success).toBe(false)
    expect((await tool.execute(ctx, { ...command, code: '1+1' })).success).toBe(false)
    expect((await tool.execute(ctx, command)).success).toBe(true)
    expect((await tool.execute(ctx, { ...command, action: 'click', ref: 1 })).success).toBe(true)
    expect(automation.approve).toHaveBeenCalledTimes(1)
    automation.approve.mockResolvedValueOnce(false)
    expect((await tool.execute({ ...ctx, turnId: 'two' }, command)).success).toBe(false)
    expect(automation.perform).toHaveBeenCalledTimes(2)
    host.setActive(1, { pageId: doc.pageId, active: true, expanded: false })
    expect(await list()).toEqual([])
    expect((await tool.execute(ctx, command)).success).toBe(false)
  })
})

it('cancels only the requested operation on the owning window and never resends it', async () => {
  const { native, host } = setup()
  const { pageId } = await host.open(1, 'a', reference)
  const call = { pageId, name: 'save', arguments: { text: 'once' }, requestId: 1 }
  let finish!: () => void
  native.callTool.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      })
  )
  const pending = host.call(1, call)
  await vi.waitFor(() => expect(native.callTool).toHaveBeenCalledOnce())
  const signal = native.callTool.mock.calls[0][2]
  host.cancel(2, call)
  host.cancel(1, { pageId, requestId: 2 })
  expect(signal.aborted).toBe(false)
  await expect(host.call(1, call)).rejects.toThrow('PLUGIN_DUPLICATE_REQUEST')
  host.cancel(1, call)
  expect(signal.aborted).toBe(true)
  finish()
  await expect(pending).rejects.toThrow()
  expect(native.callTool).toHaveBeenCalledOnce()
  await host.request(1, { pageId, requestId: 2, method: 'tools/list', params: {} })
})
