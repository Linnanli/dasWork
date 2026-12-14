import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import type { DownloadItem, WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { BrowserOperationError } from '../../../vendors/browser-use'
import { BrowserActivity } from '../rightWorkspace/BrowserActivity'
import { BrowserTabEvents, browserTabEventAction } from './BrowserTabEvents'

function page(): WebContents {
  return { debugger: new EventEmitter() } as WebContents
}

const download = { action: 'waitForEvent', event: 'download', ref: '@e1' } as const
const chooser = { ...download, event: 'filechooser' } as const

describe('BrowserTabEvents', () => {
  it('permits a checked control and refuses arbitrary paths, scripts and dialog answers', () => {
    expect(browserTabEventAction.parse(download)).toEqual(download)
    for (const op of [
      { ...download, path: '/some/path' },
      { ...chooser, files: ['/some/path'] },
      { ...chooser, ref: 'document.querySelector()' },
      { ...chooser, event: 'accept' },
      { ...download, timeoutMs: 0 },
      { ...download, timeoutMs: 120_001 }
    ]) {
      expect(browserTabEventAction.safeParse(op).success).toBe(false)
    }
  })

  it('subscribes before the click and waits for a single native save to complete in this tab', async () => {
    const contents = page()
    const events = new BrowserTabEvents()
    const other = new BrowserTabEvents()
    const item = Object.assign(new EventEmitter(), {
      getSavePath: () => resolve('private', 'sample.txt'),
      getReceivedBytes: () => 1024
    }) as unknown as DownloadItem
    const save = vi.fn(() => true)
    const click = vi.fn(async () => {
      expect(other.download(item, save)).toBe(false)
      expect(events.download(item, save)).toBe(true)
      expect(events.download(item, save)).toBe(false)
    })
    expect(events.download(item, save)).toBe(false)
    const result = events.execute(download, contents, new AbortController().signal, click)
    await Promise.resolve()
    expect(item.listenerCount('done')).toBe(1)
    item.emit('done', {}, 'completed')
    expect(JSON.parse(await result)).toEqual({
      event: 'download',
      state: 'completed',
      downloadId: expect.any(String),
      bytes: 1024
    })
    expect(click).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledOnce()
    expect(events.download(item, save)).toBe(false)
    expect(item.listenerCount('done')).toBe(0)
    expect(contents.debugger.listenerCount('message')).toBe(0)
  })

  it('leaves the native download location to the user, even for an explicit wait', async () => {
    const events = new BrowserTabEvents()
    const activity = new BrowserActivity()
    const item = Object.assign(new EventEmitter(), {
      getFilename: () => 'local-file.pdf',
      getReceivedBytes: () => 1200,
      getTotalBytes: () => 1200,
      setSaveDialogOptions: vi.fn(),
      setSavePath: vi.fn(),
      getSavePath: vi.fn(() => resolve('private', 'local-file.pdf'))
    })
    const nativeItem = item as unknown as DownloadItem
    const result = await events.execute(
      download,
      page(),
      new AbortController().signal,
      async () => {
        events.download(nativeItem, () => activity.download(nativeItem))
        item.emit('done', {}, 'completed')
      }
    )
    expect(item.setSaveDialogOptions).toHaveBeenCalledOnce()
    expect(item.setSavePath).not.toHaveBeenCalled()
    expect(item.getSavePath).toHaveBeenCalledOnce()
    expect(result).not.toContain('local-file')
    const op = { action: 'downloadPath' as const, downloadId: JSON.parse(result).downloadId }
    const confirmDownloadPath = vi.fn(async () => false)
    const signal = new AbortController().signal
    const file = (): Promise<string> =>
      events.files.execute(op, { confirmDownloadPath }, page, signal)
    await expect(file()).rejects.toThrow('download_denied')
    confirmDownloadPath.mockResolvedValueOnce(true)
    expect(await file()).toBe(resolve('private', 'local-file.pdf'))
    events.reset()
    expect(await file()).toBe('null')
    expect(confirmDownloadPath).toHaveBeenCalledTimes(2)
    expect(activity.manage({ version: 1, command: { action: 'list' } }).downloads).toMatchObject([
      { name: 'local-file.pdf', state: 'completed' }
    ])
  })

  it.each(['cancelled', 'interrupted'])(
    'distinguishes a %s download from a completed file',
    async (state) => {
      const events = new BrowserTabEvents()
      const item = new EventEmitter() as DownloadItem
      await expect(
        events.execute(download, page(), new AbortController().signal, async () => {
          events.download(item, () => true)
          item.emit('done', {}, state)
        })
      ).rejects.toThrow('download_' + state)
      expect(item.listenerCount('done')).toBe(0)
    }
  )

  it('detaches on a failed native prompt and never reflects local errors', async () => {
    const events = new BrowserTabEvents()
    const item = new EventEmitter() as DownloadItem
    await expect(
      events.execute(download, page(), new AbortController().signal, async () => {
        expect(events.download(item, () => false)).toBe(false)
      })
    ).rejects.toThrow('download_unavailable: no free download slot')
    await expect(
      events.execute(download, page(), new AbortController().signal, async () => {
        expect(
          events.download(item, () => {
            throw new Error('/private/path')
          })
        ).toBe(false)
      })
    ).rejects.toThrow(/^download_unavailable: could not request the native save dialog\.$/)
    expect(item.listenerCount('done')).toBe(0)
  })

  it.each(['selectSingle', 'selectMultiple'])(
    'reports only %s metadata, leaving the user to choose',
    async (mode) => {
      const events = new BrowserTabEvents()
      const contents = page()
      const result = await events.execute(
        chooser,
        contents,
        new AbortController().signal,
        async () => {
          expect(events.download(new EventEmitter() as DownloadItem, () => true)).toBe(false)
          contents.debugger.emit(
            'message',
            {},
            'Page.fileChooserOpened',
            { mode: 'selectSingle', backendNodeId: 123 },
            'other-target'
          )
          contents.debugger.emit('message', {}, 'Page.fileChooserOpened', { mode: 'selectSingle' })
          contents.debugger.emit('message', {}, 'Page.fileChooserOpened', {
            mode: 'selectSingle',
            backendNodeId: 0
          })
          contents.debugger.emit('message', {}, 'Page.fileChooserOpened', {
            mode,
            backendNodeId: 123
          })
        }
      )
      expect(JSON.parse(result)).toEqual({
        event: 'filechooser',
        state: 'opened',
        chooserId: expect.any(String),
        isMultiple: mode === 'selectMultiple',
        userRequired: true
      })
      expect(contents.debugger.listenerCount('message')).toBe(0)
    }
  )

  it('interrupts a blocked click for a native dialog without exposing its text or sending a response', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const result = events.execute(
      download,
      contents,
      new AbortController().signal,
      async (active) => {
        contents.debugger.emit('message', {}, 'Page.javascriptDialogOpening', {
          type: 'confirm',
          message: 'private'
        })
        active.throwIfAborted()
      }
    )
    await expect(result).rejects.toThrow(
      /^user_required: resolve the confirm in the tab\. Do not repeat the action\.$/
    )
    expect(contents.debugger.listenerCount('message')).toBe(0)
  })

  it('answers only the pending prompt and ignores stale dialog handles after closing or stopping', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const url = 'https://example.test/'
    const cdp = contents.debugger
    const sendCommand = vi.fn(async () => {
      cdp.emit('message', {}, 'Page.javascriptDialogClosed', {})
      expect(cdp.detach).not.toHaveBeenCalled()
    })
    Object.assign(cdp, { isAttached: () => true, detach: vi.fn(), sendCommand })
    Object.assign(contents, { getURL: () => url, isDestroyed: () => false })
    const open = async (): Promise<{ id: string; type: string }> => {
      await expect(
        events.observe(contents, new AbortController().signal, async () => {
          cdp.emit('message', {}, 'Page.javascriptDialogOpening', {
            url,
            type: 'prompt',
            defaultPrompt: 'private'
          })
        })
      ).rejects.toThrow('dialog_pending')
      const value = await events.dialogs.execute({ action: 'getJsDialog' }, contents)
      expect(value).not.toContain('private')
      return JSON.parse(value)
    }
    const prompt = await open()
    const answer = {
      action: 'answerDialog' as const,
      id: prompt.id,
      response: 'accept' as const,
      text: '输入'
    }
    await expect(events.dialogs.execute({ ...answer, text: undefined }, contents)).rejects.toThrow(
      'invalid_dialog_response'
    )
    await expect(events.dialogs.execute(answer, contents)).resolves.toBe('answered')
    expect(sendCommand).toHaveBeenCalledWith('Page.handleJavaScriptDialog', {
      accept: true,
      promptText: '输入'
    })
    const next = await open()
    await expect(events.dialogs.execute(answer, contents)).rejects.toThrow('stale_dialog')
    events.reset()
    await expect(events.dialogs.execute({ ...answer, id: next.id }, contents)).rejects.toThrow(
      'stale_dialog'
    )
    expect(sendCommand).toHaveBeenCalledOnce()
    expect(cdp.listenerCount('message')).toBe(0)
    expect(cdp.listenerCount('detach')).toBe(0)
  })
  it('allows beforeunload only on the current main document and its active input', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const url = 'https://example.test/'
    const cdp = contents.debugger
    const sendCommand = vi.fn(async () => undefined)
    Object.assign(cdp, { isAttached: () => true, detach: vi.fn(), sendCommand })
    Object.assign(contents, { getURL: () => url, isDestroyed: () => false })
    const event = { url, type: 'beforeunload', frameId: 'top' }
    expect(events.dialogs.canLeave(contents, event)).toBe(false)
    events.dialogs.beginInput(contents, 'top')
    expect(events.dialogs.canLeave(contents, { ...event, frameId: 'child' })).toBe(false)
    expect(events.dialogs.canLeave(contents, { ...event, url: url + 'other' })).toBe(false)
    await events.observe(contents, new AbortController().signal, async () => {
      cdp.emit('message', {}, 'Page.javascriptDialogOpening', event)
    })
    events.dialogs.endInput()
    expect(events.dialogs.canLeave(contents, event)).toBe(false)
    expect(sendCommand).toHaveBeenCalledExactlyOnceWith('Page.handleJavaScriptDialog', {
      accept: true
    })
    expect(cdp.listenerCount('message')).toBe(0)
  })

  it('requires the matching close event and never replays an answer after interruption', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const url = 'https://example.test/'
    const cdp = contents.debugger
    const sendCommand = vi.fn(async () => undefined)
    Object.assign(cdp, { isAttached: () => true, detach: vi.fn(), sendCommand })
    Object.assign(contents, { getURL: () => url, isDestroyed: () => false })
    expect(events.dialogs.open(contents, { url, type: 'alert' })).toBe(true)
    const { id } = JSON.parse(await events.dialogs.execute({ action: 'getJsDialog' }, contents))
    const op = { action: 'answerDialog', id, response: 'dismiss' } as const
    const stop = new AbortController()
    const pending = events.dialogs.execute(op, contents, stop.signal)
    cdp.emit('message', {}, 'Page.javascriptDialogClosed', {}, 'different-frame')
    await expect(events.dialogs.execute(op, contents)).rejects.toThrow('stale_dialog')
    stop.abort()
    await expect(pending).rejects.toThrow('cancelled')
    expect(sendCommand).toHaveBeenCalledExactlyOnceWith('Page.handleJavaScriptDialog', {
      accept: true
    })
    expect(cdp.listenerCount('message')).toBe(0)
    expect(cdp.listenerCount('detach')).toBe(0)
  })
  it('also observes ordinary clicks without taking over the debugger or native prompts', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const signal = new AbortController().signal
    await expect(events.observe(contents, signal, async () => 'clicked')).resolves.toBe('clicked')
    await expect(
      events.observe(contents, signal, async () => {
        contents.debugger.emit('message', {}, 'Page.fileChooserOpened', { mode: 'selectSingle' })
        return 'clicked'
      })
    ).rejects.toThrow('user_required: a file chooser opened')
    await expect(
      events.observe(contents, signal, async (active) => {
        contents.debugger.emit('message', {}, 'Page.javascriptDialogOpening', {
          type: 'prompt',
          defaultPrompt: 'private'
        })
        expect(active.aborted).toBe(true)
        throw new BrowserOperationError('unknown_result')
      })
    ).rejects.toThrow('user_required: resolve the prompt')
    expect(signal.aborted).toBe(false)
    expect(contents.debugger.listenerCount('message')).toBe(0)
  })

  it('releases subscriptions on navigation, cancellation, timeout and rejected clicks', async () => {
    const events = new BrowserTabEvents()
    const contents = page()
    const item = new EventEmitter() as DownloadItem
    const controller = new AbortController()
    const click = async (): Promise<void> => {
      expect(events.download(item, () => true)).toBe(true)
    }
    const replaced = events.execute(download, contents, controller.signal, click)
    events.reset()
    await expect(replaced).rejects.toThrow('document_changed')
    const failure = new BrowserOperationError('stale_ref')
    await expect(
      events.execute(download, contents, controller.signal, async () => {
        throw failure
      })
    ).rejects.toBe(failure)
    await expect(
      events.execute({ ...download, timeoutMs: 1 }, contents, controller.signal, click)
    ).rejects.toThrow('event_timeout')
    const cancelled = events.execute(download, contents, controller.signal, click)
    controller.abort()
    expect(events.download(item, () => true)).toBe(false)
    await expect(cancelled).rejects.toThrow('cancelled')
    expect(contents.debugger.listenerCount('message')).toBe(0)
    expect(item.listenerCount('done')).toBe(0)
  })
})
