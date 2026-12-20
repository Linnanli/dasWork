// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { PageFrame, type PageSlot } from './PageFrame'
import {
  workbenchPluginThread,
  type PageReference,
  type PluginNotification,
  type PluginPagesApi
} from '../../../../shared/pluginPages'
import { registerPluginComposer, pluginContextForThread } from '../../composer/pluginConversation'

function createTestFrame(
  ref: PageReference = { kind: 'result', id: 'call' },
  threadId = 'thread'
): { frame: PageFrame; api: PluginPagesApi; slot: PageSlot } {
  const api: PluginPagesApi = {
    open: vi.fn(async () => ({ pageId: 'token', url: 'about:blank', result: { content: [] } })),
    list: vi.fn(),
    read: vi.fn(),
    call: vi.fn(),
    close: vi.fn(async () => undefined),
    onInvalidate: vi.fn()
  }
  const frame = new PageFrame(api, threadId, ref)
  const slot: PageSlot = {
    mode: 'inline',
    node: document.createElement('div'),
    status: vi.fn(),
    expand: vi.fn()
  }
  document.body.appendChild(slot.node)
  return { frame, api, slot }
}

it('accepts only its initialized opaque frame and ignores duplicate, hidden, late and revoked requests', async () => {
  const { api, frame, slot } = createTestFrame()
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).not.toBeNull())
    const iframe = slot.node.querySelector('iframe')!
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    const source = iframe.contentWindow!
    const post = vi.spyOn(source, 'postMessage').mockImplementation(() => undefined)
    const send = (method: string, id?: number, origin = 'null', sender = source): void => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: sender,
          data: {
            jsonrpc: '2.0',
            method,
            id,
            params: {
              name: 'save',
              arguments: { empty: undefined, nested: { skip: undefined, keep: false } }
            }
          }
        })
      )
    }
    send('ui/initialize', 0, 'https://other.test')
    send('ui/initialize', 0, 'null', window)
    expect(post).not.toHaveBeenCalled()
    send('ui/initialize', 1)
    send('tools/call', 2)
    send('ui/notifications/initialized')
    send('ui/notifications/initialized')
    expect(
      post.mock.calls.filter(([data]) => data.method === 'ui/notifications/tool-result')
    ).toHaveLength(1)
    let resolve!: (result: unknown) => void
    vi.mocked(api.call).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        })
    )
    send('tools/call', 3)
    send('tools/call', 3)
    await Promise.resolve()
    expect(api.call).toHaveBeenCalledTimes(1)
    expect(api.call).toHaveBeenCalledWith({
      pageId: 'token',
      name: 'save',
      arguments: { nested: { keep: false } }
    })
    frame.setVisible(false)
    send('tools/call', 4)
    frame.setVisible(true)
    resolve({ content: [] })
    await new Promise((done) => setTimeout(done, 0))
    expect(post.mock.calls.filter(([data]) => data.id === 3)).toMatchObject([
      [{ id: 3, error: { code: -32000 } }, '*']
    ])
    frame.revoke(['token'])
    send('tools/call', 5)
    await Promise.resolve()
    expect(api.call).toHaveBeenCalledTimes(1)
    expect(api.close).toHaveBeenCalledTimes(1)
    expect(iframe.isConnected).toBe(false)
  } finally {
    frame.detach(slot)
    slot.node.remove()
  }
})

it('waits for an explicit retry before resuming a historical result', async () => {
  const { api, frame, slot } = createTestFrame()
  vi.mocked(api.open).mockRejectedValueOnce(new Error('PLUGIN_THREAD_UNAVAILABLE'))
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.status).toHaveBeenLastCalledWith('resume'))
    expect(api.open).toHaveBeenCalledTimes(1)
    frame.retry()
    expect(api.open).toHaveBeenLastCalledWith({
      threadId: 'thread',
      ref: { kind: 'result', id: 'call' },
      resume: true
    })
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).not.toBeNull())
  } finally {
    frame.detach(slot)
    slot.node.remove()
  }
})

type RpcReply = {
  id?: number | string
  method?: string
  result?: unknown
  params?: unknown
  error?: unknown
}
function connect(slot: PageSlot): {
  replies: RpcReply[]
  send: (method: string, id?: number, params?: unknown) => void
} {
  const source = slot.node.querySelector('iframe')!.contentWindow!
  const replies: RpcReply[] = []
  vi.spyOn(source, 'postMessage').mockImplementation((message) => {
    replies.push(message)
  })
  const send = (method: string, id?: number, params: unknown = {}): void => {
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin: 'null',
        data: { jsonrpc: '2.0', method, id, params }
      })
    )
  }
  send('ui/initialize', 0)
  send('ui/notifications/initialized')
  return { replies, send }
}

it('negotiates display mode, tracks host context and sends a scoped teardown', async () => {
  const { api, frame, slot } = createTestFrame()
  api.setActive = vi.fn(async () => undefined)
  frame.attach(slot)
  const root = document.documentElement
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    expect(replies[0]).toMatchObject({
      id: 0,
      result: {
        protocolVersion: '2026-01-26',
        hostContext: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] }
      }
    })
    expect(api.setActive).toHaveBeenCalledWith({ pageId: 'token', active: true, expanded: false })
    send('ui/notifications/size-changed', undefined, { height: 20000 })
    expect(slot.node.querySelector('iframe')?.style.height).toBe(
      Math.floor(window.innerHeight * 0.65) + 'px'
    )
    send('ui/request-display-mode', 1, { mode: 'fullscreen' })
    expect(slot.expand).toHaveBeenCalledOnce()
    expect(replies.at(-1)).toMatchObject({ id: 1, result: { mode: 'fullscreen' } })
    root.classList.add('dark')
    root.lang = 'zh-CN'
    send('ui/update-widget-state', 2, { widgetState: { text: 'draft' } })
    await vi.waitFor(() =>
      expect(replies).toContainEqual(
        expect.objectContaining({
          method: 'ui/notifications/host-context-changed',
          params: expect.objectContaining({
            theme: 'dark',
            locale: 'zh-CN',
            widgetState: { text: 'draft' }
          })
        })
      )
    )
    slot.node.hidden = true
    await vi.waitFor(() =>
      expect(api.setActive).toHaveBeenLastCalledWith({
        pageId: 'token',
        active: false,
        expanded: false
      })
    )
    slot.node.hidden = false
    await vi.waitFor(() =>
      expect(api.setActive).toHaveBeenLastCalledWith({
        pageId: 'token',
        active: true,
        expanded: false
      })
    )
    frame.revoke(['token'])
    expect(replies.at(-1)).toMatchObject({ method: 'ui/resource-teardown' })
  } finally {
    frame.detach(slot)
    slot.node.remove()
    root.classList.remove('dark')
    root.removeAttribute('lang')
  }
})

it('passes file options, conflict responses and scoped notifications, resuming subscriptions only', async () => {
  const ref = { kind: 'file', id: 'csv', relativePath: 'foo/data.csv' } as const
  const { api, frame, slot } = createTestFrame(ref)
  const uri = 'codex-resource://demo'
  const _meta = { 'openai/resource': { representation: 'text' } }
  const conflict = { outcome: 'conflict', etag: 'new' }
  const unsubscribe = vi.fn()
  let notify!: (event: PluginNotification) => void
  api.onNotification = (callback) => {
    notify = callback
    return unsubscribe
  }
  api.setActive = vi.fn(async () => undefined)
  api.request = vi.fn(async ({ method }) => (method === 'openai/resources/write' ? conflict : {}))
  vi.mocked(api.open).mockResolvedValue({
    pageId: 'token',
    url: 'about:blank',
    input: { file: { resourceUri: uri } },
    capabilities: { events: false, resourceSubscribe: true, fileWrite: true }
  })
  slot.mode = 'fullscreen'
  slot.close = vi.fn()
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    expect(api.open).toHaveBeenCalledWith({ threadId: 'thread', ref })
    expect(api.setActive).toHaveBeenCalledWith({ pageId: 'token', active: true, expanded: true })
    expect(replies[0]).toMatchObject({
      result: {
        hostCapabilities: {
          experimental: { 'openai/resource': {} },
          serverResources: { subscribe: true }
        }
      }
    })
    expect(replies[1]).toMatchObject({
      method: 'ui/notifications/tool-input',
      params: { arguments: { file: { resourceUri: uri } } }
    })
    send('resources/read', 1, { uri, _meta })
    send('resources/subscribe', 2, { uri })
    send('openai/resources/write', 3, { uri, text: 'Draft', ifMatch: 'old' })
    send('openai/events/subscribe', 4, { subscriptionId: 'forbidden' })
    await vi.waitFor(() =>
      expect(replies.find((r) => r.id === 3)).toMatchObject({ result: conflict })
    )
    expect(replies.find((r) => r.id === 4)).toMatchObject({ error: { code: -32601 } })
    expect(api.read).toHaveBeenCalledWith({ pageId: 'token', uri, _meta })
    expect(api.request).toHaveBeenCalledTimes(2)
    const update = { method: 'notifications/resources/updated' as const, params: { uri } }
    const count = replies.length
    notify({ ...update, pageId: 'other' })
    expect(replies).toHaveLength(count)
    notify({ ...update, pageId: 'token' })
    expect(replies.at(-1)).toMatchObject(update)
    frame.setVisible(false)
    notify({ ...update, pageId: 'token' })
    expect(replies).toHaveLength(count + 1)
    frame.setVisible(true)
    await vi.waitFor(() => expect(api.request).toHaveBeenCalledTimes(3))
    expect(api.request).toHaveBeenLastCalledWith({
      pageId: 'token',
      method: 'resources/subscribe',
      params: { uri }
    })
    send('resources/unsubscribe', 5, { uri })
    await vi.waitFor(() => expect(replies.find((r) => r.id === 5)).toMatchObject({ result: {} }))
    frame.setVisible(false)
    frame.setVisible(true)
    send('ui/request-close', 6)
    expect(slot.close).toHaveBeenCalledOnce()
    await Promise.resolve()
    expect(api.request).toHaveBeenCalledTimes(4)
    expect(api.call).not.toHaveBeenCalled()
  } finally {
    frame.detach(slot)
    expect(unsubscribe).toHaveBeenCalledOnce()
    slot.node.remove()
  }
})

it('forwards only whitelisted protocol requests and stops cancelled replies and terminated events', async () => {
  const { api, frame, slot } = createTestFrame()
  const request = vi.fn<NonNullable<PluginPagesApi['request']>>().mockResolvedValue({})
  api.request = request
  let notify!: (event: PluginNotification) => void
  api.onNotification = (cb) => {
    notify = cb
    return vi.fn()
  }
  vi.mocked(api.open).mockResolvedValue({
    pageId: 'token',
    url: 'about:blank',
    capabilities: { events: true, resourceSubscribe: false, fileWrite: false }
  })
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    send('tools/list', 1)
    send('resources/list', 2)
    send('resources/templates/list', 3)
    send('ui/open-link', 4, { url: 'https://example.org/' })
    send('ui/download-file', 5, { contents: [] })
    send('openai/events/subscribe', 6, { name: 'files', subscriptionId: 'stream' })
    send('openai/resources/write', 7, {})
    send('other-method', 8)
    send('tools/call', 9, { name: 'save' })
    send('notifications/cancelled', undefined, { requestId: 9 })
    await vi.waitFor(() => expect(replies.find((r) => r.id === 6)).toMatchObject({ result: {} }))
    expect(request.mock.calls.map(([input]) => input.method)).toEqual([
      'tools/list',
      'resources/list',
      'resources/templates/list',
      'ui/open-link',
      'ui/download-file',
      'openai/events/subscribe'
    ])
    expect(replies.find((r) => r.id === 7)).toMatchObject({ error: { code: -32601 } })
    expect(replies.find((r) => r.id === 8)).toMatchObject({ error: { code: -32601 } })
    expect(api.call).not.toHaveBeenCalled()
    expect(replies.find((r) => r.id === 9)).toBeUndefined()
    notify({
      pageId: 'token',
      method: 'notifications/events/terminated',
      params: { _meta: { 'io.modelcontextprotocol/subscriptionId': 'stream' } }
    })
    frame.setVisible(false)
    frame.setVisible(true)
    await new Promise((done) => setTimeout(done, 0))
    expect(request).toHaveBeenCalledTimes(6)
  } finally {
    frame.detach(slot)
    slot.node.remove()
  }
})

it('delivers messages and model context only to the active conversation, clearing them when revoked', async () => {
  const { api, frame, slot } = createTestFrame()
  slot.title = '看板'
  const message = vi.fn(async () => undefined)
  const unregister = registerPluginComposer('thread', { message, update: vi.fn() })
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    expect(replies[0]).toMatchObject({
      result: { hostCapabilities: { message: { text: {} }, updateModelContext: { text: {} } } }
    })
    const content = [{ type: 'text', text: 'design' }]
    send('ui/message', 1, { content, _meta: { 'openai/message': { send: false } } })
    send('ui/update-model-context', 2, { content })
    await vi.waitFor(() =>
      expect(message).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'design', source: '看板', images: [], pageId: 'token' }),
        false,
        expect.any(AbortSignal)
      )
    )
    expect(pluginContextForThread('thread')).toEqual([{ source: '看板', value: 'design' }])
    frame.setVisible(false)
    send('ui/message', 3, { content })
    frame.revoke(['token'])
    expect(pluginContextForThread('thread')).toBeUndefined()
    expect(message).toHaveBeenCalledOnce()
    expect(api.call).not.toHaveBeenCalled()
  } finally {
    unregister()
    frame.detach(slot)
    slot.node.remove()
  }
})

it('never exposes a composer to workbench pages', async () => {
  const { frame, slot } = createTestFrame({ kind: 'quick', id: 'create' }, workbenchPluginThread)
  const message = vi.fn(async () => undefined)
  const unregister = registerPluginComposer(workbenchPluginThread, { message, update: vi.fn() })
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    expect(replies[0].result).not.toHaveProperty('hostCapabilities.message')
    send('ui/message', 1, { content: [{ type: 'text', text: 'unexpected' }] })
    await vi.waitFor(() =>
      expect(replies.find((r) => r.id === 1)).toMatchObject({ error: { code: -32601 } })
    )
    expect(message).not.toHaveBeenCalled()
  } finally {
    unregister()
    frame.detach(slot)
    slot.node.remove()
  }
})

it('maps guest cancellations to the matching native request without reusing guest IDs', async () => {
  const { api, frame, slot } = createTestFrame()
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  api.cancel = vi.fn(async () => undefined)
  api.request = vi.fn(async () => pending)
  vi.mocked(api.call).mockReturnValue(pending)
  vi.mocked(api.read).mockReturnValue(pending)
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    send('tools/call', 10, { name: 'edit' })
    send('resources/read', 20, { uri: 'ui://demo/view' })
    send('resources/list', 30)
    await Promise.resolve()
    expect(api.call).toHaveBeenCalledWith({
      pageId: 'token',
      requestId: 1,
      name: 'edit',
      arguments: {}
    })
    expect(api.read).toHaveBeenCalledWith({ pageId: 'token', requestId: 2, uri: 'ui://demo/view' })
    expect(api.request).toHaveBeenCalledWith({
      pageId: 'token',
      requestId: 3,
      method: 'resources/list',
      params: {}
    })
    for (const requestId of [30, 20, 10, 10, 123])
      send('notifications/cancelled', undefined, { requestId })
    expect(vi.mocked(api.cancel).mock.calls.map(([request]) => request)).toEqual([
      { pageId: 'token', requestId: 3 },
      { pageId: 'token', requestId: 2 },
      { pageId: 'token', requestId: 1 }
    ])
    send('resources/list', 10)
    finish()
    await vi.waitFor(() => expect(replies.find((r) => r.id === 10)).toMatchObject({ result: {} }))
    expect(api.request).toHaveBeenLastCalledWith({
      pageId: 'token',
      requestId: 4,
      method: 'resources/list',
      params: {}
    })
    expect(replies.filter((r) => r.id === 10)).toHaveLength(1)
    expect(replies.some((r) => r.id === 20 || r.id === 30)).toBe(false)
  } finally {
    frame.detach(slot)
    slot.node.remove()
  }
})

it('requires a user gesture for review links and passes ordinary GitHub URLs to the host', async () => {
  const { api, frame, slot } = createTestFrame()
  slot.open = vi.fn()
  api.request = vi.fn(async () => ({}))
  vi.mocked(api.list).mockResolvedValue([{ id: 'review', title: 'Code Review', codeReview: true }])
  const activation = { isActive: false }
  vi.stubGlobal('desktopApp', { pluginPages: api })
  vi.stubGlobal('navigator', { userActivation: activation, language: 'zh-CN' })
  frame.attach(slot)
  try {
    await vi.waitFor(() => expect(slot.node.querySelector('iframe')).toBeTruthy())
    const { send, replies } = connect(slot)
    const pr = 'https://github.com/test/example/pull/17'
    const link = { url: 'codex://review?pr=' + encodeURIComponent(pr) }
    send('ui/open-link', 1, link)
    await vi.waitFor(() =>
      expect(replies.find((r) => r.id === 1)).toMatchObject({ result: { isError: true } })
    )
    expect(api.list).not.toHaveBeenCalled()
    activation.isActive = true
    send('ui/open-link', 2, link)
    await vi.waitFor(() =>
      expect(slot.open).toHaveBeenCalledWith(
        { kind: 'review', id: 'review', pullRequestUrl: pr },
        'PR #17'
      )
    )
    send('ui/open-link', 3, { url: pr })
    await vi.waitFor(() =>
      expect(api.request).toHaveBeenCalledWith({
        pageId: 'token',
        method: 'ui/open-link',
        params: { url: pr }
      })
    )
    expect(api.request).toHaveBeenCalledOnce()
    expect(slot.open).toHaveBeenCalledOnce()
  } finally {
    frame.detach(slot)
    slot.node.remove()
    vi.unstubAllGlobals()
  }
})
