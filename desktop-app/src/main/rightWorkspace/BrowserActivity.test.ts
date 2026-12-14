import { EventEmitter } from 'node:events'
import type { BrowserSettings } from '../../shared/browserWorkspaceApi'
import type { DownloadItem } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { BrowserActivity } from './BrowserActivity'

describe('browser activity', () => {
  it('bounds recent visible visits, omits query and fragment, and forgets cleared history', () => {
    const activity = new BrowserActivity()
    const list = (): BrowserSettings['history'] =>
      activity.manage({ version: 1, command: { action: 'list' } }).history
    for (let i = 0; i < 110; i++) activity.visit('https://example.test/' + i + '?code=secret#token')
    expect(list()).toHaveLength(100)
    expect(list()[0].url).toBe('https://example.test/109')
    expect(JSON.stringify(list())).not.toContain('secret')
    activity.manage({ version: 1, command: { action: 'history', enabled: false } })
    activity.manage({ version: 1, command: { action: 'clearHistory' } })
    activity.visit('https://example.test/hidden')
    expect(list()).toEqual([])
  })
  it('requires separate opt-in and approval on each query, filtering latest unique visits by time and any search term', async () => {
    const activity = new BrowserActivity()
    const signal = new AbortController().signal
    const confirm = vi.fn(async () => true)
    const q = { action: 'history' as const }
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T01:00:00Z'))
      activity.visit('https://example.test/older', 'older')
      vi.setSystemTime(new Date('2026-01-02T02:00:00Z'))
      activity.visit('https://example.test/first?code=secret', 'title')
      activity.visit('https://example.test/last', 'draft')
      activity.visit('https://example.test/first#private', 'TITLE')
    } finally {
      vi.useRealTimers()
    }
    await expect(activity.queryHistory(q, signal, confirm)).rejects.toThrow('history_unavailable')
    expect(confirm).not.toHaveBeenCalled()
    activity.manage({ version: 1, command: { action: 'historyAccess', enabled: true } })
    confirm.mockResolvedValueOnce(false)
    await expect(activity.queryHistory(q, signal, confirm)).rejects.toThrow('history_denied')
    const results = JSON.parse(
      await activity.queryHistory(
        { ...q, queries: ['title', 'draft', 'older'], from: '2026-01-02T00:00:00Z' },
        signal,
        confirm
      )
    )
    expect(results).toEqual([
      {
        url: 'https://example.test/first',
        title: 'TITLE',
        dateVisited: '2026-01-02T02:00:00.000Z'
      },
      { url: 'https://example.test/last', title: 'draft', dateVisited: '2026-01-02T02:00:00.000Z' }
    ])
    expect(
      JSON.parse(await activity.queryHistory({ ...q, to: '2026-01-01T04:00:00Z' }, signal, confirm))
    ).toMatchObject([{ title: 'older' }])
    expect(
      JSON.parse(await activity.queryHistory({ ...q, limit: 1 }, signal, confirm))
    ).toHaveLength(1)
    expect(confirm).toHaveBeenCalledTimes(4)
    const reply = Promise.withResolvers<boolean>()
    const pending = activity.queryHistory(q, signal, () => reply.promise)
    activity.manage({ version: 1, command: { action: 'clearHistory' } })
    activity.visit('https://example.test/late')
    reply.resolve(true)
    await expect(pending).rejects.toThrow('history_denied')
    activity.manage({ version: 1, command: { action: 'history', enabled: false } })
    expect(activity.canRequestHistory).toBe(false)
  })

  it('keeps searches and pending approvals local to a live window and filters before deduplication', async () => {
    const windowA = new BrowserActivity()
    const windowB = new BrowserActivity()
    const enable = { version: 1, command: { action: 'historyAccess', enabled: true } } as const
    const signal = new AbortController().signal
    const confirm = vi.fn(async () => true)
    const q = { action: 'history' as const }
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-01-01T01:00:00Z'))
      windowA.visit('https://example.test/same#old', 'first visit')
      vi.setSystemTime(new Date('2026-01-02T01:00:00Z'))
      windowA.visit('https://example.test/same?code=private', 'second visit')
      windowA.visit('file:///private/path')
      windowB.visit('https://other.test/')
    } finally {
      vi.useRealTimers()
    }
    expect(windowA.manage(enable).history).toEqual([
      { title: 'second visit', url: 'https://example.test/same' }
    ])
    await expect(windowB.queryHistory(q, signal, confirm)).rejects.toThrow('history_unavailable')
    expect(windowB.manage(enable).history).toHaveLength(1)
    const earlier = await windowA.queryHistory(
      { ...q, to: '2026-01-01T01:00:00Z', queries: ['first', 'same'] },
      signal,
      confirm
    )
    expect(JSON.parse(earlier)).toEqual([
      {
        title: 'first visit',
        url: 'https://example.test/same',
        dateVisited: '2026-01-01T01:00:00.000Z'
      }
    ])
    expect(await windowA.queryHistory({ ...q, queries: ['other.test'] }, signal, confirm)).toBe(
      '[]'
    )
    const reply = Promise.withResolvers<boolean>()
    const pending = windowA.queryHistory(q, signal, () => reply.promise)
    windowA.dispose()
    reply.resolve(true)
    await expect(pending).rejects.toThrow('history_denied')
    expect(await windowB.queryHistory(q, signal, confirm)).toContain('other.test')
    const reopened = new BrowserActivity()
    expect(reopened.canRequestHistory).toBe(false)
    expect(reopened.manage(enable).history).toEqual([])
  })
  it('cancels only the requested download and reports interruption separately', () => {
    const activity = new BrowserActivity()
    const create = (): EventEmitter & { cancel: ReturnType<typeof vi.fn> } =>
      Object.assign(new EventEmitter(), {
        getFilename: () => 'sample.txt',
        setSaveDialogOptions: vi.fn(),
        getReceivedBytes: () => 4,
        getTotalBytes: () => 10,
        cancel: vi.fn()
      })
    const a = create(),
      b = create()
    for (const item of [a, b]) activity.download(item as unknown as DownloadItem)
    const list = (): BrowserSettings['downloads'] =>
      activity.manage({ version: 1, command: { action: 'list' } }).downloads
    activity.manage({ version: 1, command: { action: 'cancelDownload', id: list()[0].id } })
    expect(a.cancel).not.toHaveBeenCalled()
    expect(b.cancel).toHaveBeenCalledOnce()
    b.emit('done', {}, 'cancelled')
    a.emit('done', {}, 'interrupted')
    expect(list()).toMatchObject([
      { state: 'cancelled' },
      { state: 'interrupted', reason: expect.stringContaining('传输中断'), received: 4, total: 10 }
    ])
    activity.dispose()
    expect(list()).toEqual([])
  })
})
