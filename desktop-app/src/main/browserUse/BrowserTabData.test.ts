import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { z } from 'zod'
import { BrowserTabData, browserTabDataAction } from './BrowserTabData'

describe('browserTabDataAction', () => {
  it('publishes strict native tool schemas for only clipboard and log operations', () => {
    const schema = z.toJSONSchema(browserTabDataAction, { target: 'draft-7' })
    expect(schema.anyOf).toHaveLength(4)
    for (const op of [
      { action: 'evaluate', expression: '1 + 1' },
      { action: 'clipboardRead', source: 'system' },
      { action: 'clipboardWrite' },
      { action: 'clipboardWrite', items: [] },
      { action: 'clipboardWrite', items: [{ entries: [] }] },
      { action: 'clipboardWrite', items: [{ entries: [{ mimeType: 'text/plain' }] }] },
      {
        action: 'clipboardWrite',
        items: [{ entries: [{ mimeType: 'text/plain', text: 'a', base64: 'YQ==' }] }]
      },
      { action: 'clipboardWrite', items: [{ entries: [{ mimeType: 'image/png', base64: '!!' }] }] },
      { action: 'logs', levels: [] },
      { action: 'logs', levels: ['invalid'] },
      { action: 'logs', limit: 0 },
      { action: 'logs', limit: 1.5 }
    ]) {
      expect(browserTabDataAction.safeParse(op).success, JSON.stringify(op)).toBe(false)
    }
  })

  it('bounds UTF-8 data across all clipboard items', () => {
    const text = '字'.repeat(11_000)
    const item = { entries: [{ mimeType: 'text/plain', text }] }
    expect(browserTabDataAction.safeParse({ action: 'clipboardWrite', text }).success).toBe(true)
    expect(
      browserTabDataAction.safeParse({ action: 'clipboardWrite', text: text + text }).success
    ).toBe(false)
    expect(
      browserTabDataAction.safeParse({ action: 'clipboardWrite', items: [item, item] }).success
    ).toBe(false)
  })
})

function createPage(url = 'https://example.test/page'): {
  contents: WebContents
  cdp: EventEmitter & { isAttached(): boolean; attach(): void }
  run: Mock<(script: string) => Promise<unknown>>
  emit(message: string, type?: string, options?: object): void
} {
  const events: { method: string; params: object }[] = []
  let attached = false
  const cdp = Object.assign(new EventEmitter(), {
    isAttached: () => attached,
    attach() {
      attached = true
    },
    detach() {
      attached = false
    },
    async sendCommand(method: string) {
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } }
      if (method !== 'Runtime.enable') throw new Error('Unexpected command')
      cdp.emit('message', {}, 'Runtime.executionContextCreated', {
        context: { id: 1, auxData: { frameId: 'main', isDefault: true } }
      })
      for (const { method, params } of events) cdp.emit('message', {}, method, params)
      return {}
    }
  })
  const next = Promise.withResolvers<string | null>()
  const contents = {
    debugger: cdp,
    isDestroyed: () => false,
    getURL: () => url,
    mainFrame: {
      executeJavaScript: vi.fn(async (script: string): Promise<unknown> => {
        if (script.includes('?.next(')) return next.promise
        if (script.includes('?.dispose()')) next.resolve(null)
        return true
      })
    }
  }
  return {
    contents: contents as unknown as WebContents,
    cdp,
    run: contents.mainFrame.executeJavaScript,
    emit(message: string, type = 'log', options: object = {}) {
      events.push({
        method: 'Runtime.consoleAPICalled',
        params: {
          timestamp: performance.timeOrigin + performance.now(),
          executionContextId: 1,
          type,
          args: [{ value: message }],
          ...options
        }
      })
    }
  }
}

describe('BrowserTabData', () => {
  const signal = new AbortController().signal

  it('shares rich items across approved same-origin tabs only for their turn', async () => {
    const clipboard = new Map()
    const a = new BrowserTabData(clipboard, () => true)
    const b = new BrowserTabData(clipboard, () => true)
    const outside = new BrowserTabData(clipboard, () => true)
    const other = new BrowserTabData(new Map(), () => true)
    const page = createPage()
    a.observe(page.contents)
    a.observe(page.contents)
    b.observe(createPage('https://example.test/second').contents)
    outside.observe(createPage('https://example.test:9000/').contents)
    other.observe(createPage().contents)
    const read = { action: 'clipboardRead' } as const
    expect(await a.execute({ action: 'clipboardWrite', text: '合成文本' }, signal)).not.toContain(
      '合成文本'
    )
    expect(await b.execute(read, signal)).toBe('合成文本')
    expect(await outside.execute(read, signal)).toBe('')
    expect(await other.execute(read, signal)).toBe('')
    const items = [
      { entries: [{ mimeType: 'text/html', text: '<b>hi</b>' }] },
      {
        entries: [{ mimeType: 'text/plain', base64: 'aGk=' }],
        presentationStyle: 'inline' as const
      }
    ]
    await a.execute(browserTabDataAction.parse({ action: 'clipboardWrite', items }), signal)
    expect(await b.execute(read, signal)).toBe('')
    expect(JSON.parse(await b.execute({ ...read, format: 'items' }, signal))).toEqual(items)
    expect(
      page.run.mock.calls.filter(([code]) => code.includes('function installPageClipboard'))
    ).toHaveLength(1)
    a.dispose()
    await expect(a.execute(read, signal)).rejects.toThrow('document_changed')
    b.dispose()
    other.dispose()
    outside.dispose()
  })

  it('rejects a write that lost permission during installation and removes the bridge', async () => {
    const pending = Promise.withResolvers<boolean>()
    const page = createPage()
    page.run.mockImplementationOnce(() => pending.promise)
    let allowed = true
    const clipboard = new Map()
    const data = new BrowserTabData(clipboard, () => allowed)
    data.observe(page.contents)
    const writing = data.execute({ action: 'clipboardWrite', text: 'stale' }, signal)
    allowed = false
    pending.resolve(true)
    await expect(writing).rejects.toThrow('permission_denied')
    expect(clipboard.size).toBe(0)
    expect(page.run).toHaveBeenCalledWith(expect.stringContaining('?.dispose()'))
    data.dispose()
  })

  it('disposes an in-flight installation and rejects late writes when the page changes', async () => {
    const pending = Promise.withResolvers<boolean>()
    const first = createPage()
    first.run.mockImplementationOnce(() => pending.promise)
    const data = new BrowserTabData(new Map(), () => true)
    data.observe(first.contents)
    const write = data.execute({ action: 'clipboardWrite', text: 'late' }, signal)
    data.observe(createPage().contents)
    pending.resolve(true)
    await expect(write).rejects.toThrow('document_changed')
    expect(await data.execute({ action: 'clipboardRead' }, signal)).toBe('')
    expect(first.run).toHaveBeenCalledWith(expect.stringContaining('?.dispose()'))
    data.dispose()
  })

  it('rejects a changed origin before contacting the document or debugger', async () => {
    const data = new BrowserTabData(new Map(), () => true)
    const page = createPage('https://example.test:8443/redirect')
    data.observe(page.contents, 'https://example.test/draft')
    await expect(data.execute({ action: 'clipboardRead' }, signal)).rejects.toThrow(
      'document_changed'
    )
    await expect(data.execute({ action: 'logs' }, signal)).rejects.toThrow('document_changed')
    expect(page.run).not.toHaveBeenCalled()
    expect(page.cdp.isAttached()).toBe(false)
  })

  it('does not touch the system clipboard if the page cannot be bound', async () => {
    const page = createPage()
    page.run.mockRejectedValueOnce(new Error('untrusted message'))
    const data = new BrowserTabData(new Map(), () => true)
    data.observe(page.contents)
    await expect(
      data.execute({ action: 'clipboardWrite', text: 'failed' }, signal)
    ).rejects.toThrow('clipboard_unavailable')
    expect(await data.execute({ action: 'clipboardRead' }, signal)).toBe('')
    data.dispose()
  })

  it('distinguishes log/info, canonicalizes warning and keeps one replay in order', async () => {
    const data = new BrowserTabData(new Map(), () => true)
    const page = createPage()
    data.observe(page.contents)
    page.emit('first warning', 'warning')
    page.emit('second warning', 'warning')
    page.emit('third warning', 'error')
    page.emit('hello')
    page.emit('hello', 'info')
    const result = await data.execute(
      { action: 'logs', levels: ['warning'], filter: 'warning', limit: 1 },
      signal
    )
    expect(JSON.parse(result)).toEqual([
      { level: 'warn', message: 'second warning', timestamp: expect.any(String) }
    ])
    expect(JSON.parse(await data.execute({ action: 'logs', levels: ['log'] }, signal))).toEqual([
      { level: 'log', message: 'hello', timestamp: expect.any(String) }
    ])
    expect(JSON.parse(await data.execute({ action: 'logs', levels: ['info'] }, signal))).toEqual([
      { level: 'info', message: 'hello', timestamp: expect.any(String) }
    ])
    expect(page.cdp.listenerCount('message')).toBe(0)
    expect(page.cdp.isAttached()).toBe(false)
  })

  it('omits prior controls, other frames, overlong and sensitive messages before filtering', async () => {
    const data = new BrowserTabData(new Map(), () => true)
    const page = createPage()
    data.observe(page.contents)
    page.emit('old')
    data.dispose()
    page.emit('while user controls page')
    data.observe(page.contents)
    page.emit('unrelated', 'log', { executionContextId: 9 })
    page.emit('Authorization: Bearer private')
    page.emit('{"password":"private"}')
    page.emit('Cookie: session=private')
    page.emit('x'.repeat(2049))
    page.emit('failed https://example.test/api?code=private#session', 'info', {
      stackTrace: {
        callFrames: [{ url: 'https://user:private@example.test/main.js?key=private#private' }]
      }
    })
    page.emit('rendered', 'log', { stackTrace: { callFrames: [{ url: 'file:///private/home' }] } })
    expect(await data.execute({ action: 'logs', filter: 'private' }, signal)).toBe('[]')
    expect(JSON.parse(await data.execute({ action: 'logs' }, signal))).toEqual([
      {
        level: 'info',
        message: 'failed https://example.test/api',
        url: 'https://example.test/main.js',
        timestamp: expect.any(String)
      },
      { level: 'log', message: 'rendered', timestamp: expect.any(String) }
    ])
  })

  it('applies the 500 entry buffer before filtering and defaults to 100 latest entries', async () => {
    const data = new BrowserTabData(new Map(), () => true)
    const page = createPage()
    data.observe(page.contents)
    for (let i = 0; i < 501; i++) page.emit(String(i))
    const logs = JSON.parse(await data.execute({ action: 'logs' }, signal))
    expect(logs).toHaveLength(100)
    expect(logs[0].message).toBe('401')
    const retained = JSON.parse(await data.execute({ action: 'logs', limit: 1000 }, signal))
    expect(retained).toHaveLength(500)
    expect(retained[0].message).toBe('1')
    page.cdp.attach()
    await expect(data.execute({ action: 'logs' }, signal)).rejects.toThrow('debugger in use')
    expect(page.cdp.isAttached()).toBe(true)
  })
})
