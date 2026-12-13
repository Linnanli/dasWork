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
