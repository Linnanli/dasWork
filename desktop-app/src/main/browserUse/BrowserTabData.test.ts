import { EventEmitter } from 'node:events'
import type { WebContents, WebContentsConsoleMessageEventParams } from 'electron'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { BrowserTabData, browserTabDataAction } from './BrowserTabData'

function createPage(): {
  contents: WebContents
  emit(message: string, options?: Partial<WebContentsConsoleMessageEventParams>): void
} {
  const contents = Object.assign(new EventEmitter(), { mainFrame: {} }) as WebContents
  return {
    contents,
    emit(message: string, options: Partial<WebContentsConsoleMessageEventParams> = {}) {
      contents.emit('console-message', {
        frame: contents.mainFrame,
        message,
        level: 'info',
        lineNumber: 1,
        sourceId: 'https://example.test/app.js',
        ...options
      } satisfies WebContentsConsoleMessageEventParams)
    }
  }
}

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

describe('BrowserTabData', () => {
  it('isolates private text and rich items per tab and never converts markup to paste text', () => {
    const first = new BrowserTabData()
    const second = new BrowserTabData()
    expect(first.execute({ action: 'clipboardWrite', text: '一段文本' })).not.toContain('一段文本')
    expect(first.execute({ action: 'clipboardRead' })).toBe('一段文本')
    expect(JSON.parse(first.execute({ action: 'clipboardRead', format: 'items' }))).toEqual([
      { entries: [{ mimeType: 'text/plain', text: '一段文本' }], presentationStyle: 'unspecified' }
    ])
    const items = [
      { entries: [{ mimeType: 'text/html', text: '<b>hi</b>' }] },
      {
        entries: [{ mimeType: 'text/plain', base64: 'aGk=' }],
        presentationStyle: 'inline' as const
      }
    ]
    first.execute(browserTabDataAction.parse({ action: 'clipboardWrite', items }))
    expect(first.readText()).toBe('')
    expect(JSON.parse(first.execute({ action: 'clipboardRead', format: 'items' }))).toEqual(items)
    first.execute({
      action: 'clipboardWrite',
      items: [items[0], { entries: [{ mimeType: 'text/plain', text: 'hi' }] }]
    })
    expect(first.readText()).toBe('hi')
    expect(second.readText()).toBe('')
    expect(second.execute({ action: 'clipboardRead', format: 'items' })).toBe('[]')
  })

  it('deduplicates listeners, filters before taking the latest entries and normalizes levels', () => {
    const data = new BrowserTabData()
    const page = createPage()
    data.observe(page.contents)
    data.observe(page.contents)
    expect(page.contents.listenerCount('console-message')).toBe(1)
    page.emit('first warning', { level: 'warning' })
    page.emit('second warning', { level: 'warning' })
    page.emit('third warning', { level: 'error' })
    page.emit('hello')
    const result = data.execute({
      action: 'logs',
      levels: ['warning'],
      filter: 'warning',
      limit: 1
    })
    expect(JSON.parse(result)).toEqual([
      {
        level: 'warn',
        message: 'second warning',
        url: 'https://example.test/app.js',
        timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/u)
      }
    ])
    expect(data.execute({ action: 'logs', levels: ['log'] })).toContain('hello')
    expect(data.execute({ action: 'logs', levels: ['info'] })).toContain('hello')
    expect(data.execute({ action: 'logs', filter: 'app.js' })).toBe('[]')
  })

  it('omits other frames, oversized messages and sensitive text before filtering', () => {
    const data = new BrowserTabData()
    const page = createPage()
    data.observe(page.contents)
    page.emit('unrelated', { frame: createPage().contents.mainFrame })
    page.emit('Authorization: Bearer private')
    page.emit('{"password":"private"}')
    page.emit('Cookie: session=private')
    page.emit('x'.repeat(2049))
    page.emit('failed https://example.test/api?code=private#session', {
      sourceId: 'https://user:private@example.test/main.js?key=private#private'
    })
    page.emit('rendered', { sourceId: 'file:///private/home' })
    expect(data.execute({ action: 'logs', filter: 'private' })).toBe('[]')
    expect(JSON.parse(data.execute({ action: 'logs' }))).toEqual([
      {
        level: 'info',
        message: 'failed https://example.test/api',
        url: 'https://example.test/main.js',
        timestamp: expect.any(String)
      },
      { level: 'info', message: 'rendered', timestamp: expect.any(String) }
    ])
  })

  it('clears data on navigation, page replacement and handoff, then observes only on explicit return', () => {
    const data = new BrowserTabData()
    const first = createPage()
    const next = createPage()
    data.observe(first.contents)
    first.emit('old')
    data.execute({ action: 'clipboardWrite', text: 'old' })
    data.reset()
    expect(data.readText()).toBe('')
    expect(data.execute({ action: 'logs' })).toBe('[]')
    for (let i = 0; i < 501; i++) first.emit(String(i))
    const logs = JSON.parse(data.execute({ action: 'logs' }))
    expect(logs).toHaveLength(100)
    expect(logs[0].message).toBe('401')
    const retained = JSON.parse(data.execute({ action: 'logs', limit: 1000 }))
    expect(retained).toHaveLength(500)
    expect(retained[0].message).toBe('1')
    data.observe(next.contents)
    expect(first.contents.listenerCount('console-message')).toBe(0)
    expect(data.execute({ action: 'logs' })).toBe('[]')
    data.execute({ action: 'clipboardWrite', text: 'next' })
    next.emit('next')
    data.dispose()
    expect(next.contents.listenerCount('console-message')).toBe(0)
    next.emit('while user controls page')
    data.observe(next.contents)
    expect(data.execute({ action: 'logs' })).toBe('[]')
    expect(data.readText()).toBe('')
  })
})
