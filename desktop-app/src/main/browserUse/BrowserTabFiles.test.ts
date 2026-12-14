import { resolve } from 'node:path'
import type { WebContents } from 'electron'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { browserOperation } from '../../../vendors/browser-use'
import { BrowserTabFiles, browserFileAction } from './BrowserTabFiles'

function setup(): {
  files: BrowserTabFiles
  selected: string[]
  cdp: { sendCommand: Mock<(method: string, params: unknown) => Promise<unknown>> }
  set: Mock
  submit(chooserId: string): Promise<string>
  requestUserFiles: Mock<() => Promise<string[]>>
} {
  const files = new BrowserTabFiles()
  const set = vi.fn()
  const cdp = {
    isAttached: () => false,
    attach: vi.fn(),
    sendCommand: vi.fn(async (method: string, params: unknown) => {
      switch (method) {
        case 'Page.getFrameTree':
          return { frameTree: { frame: { id: 'top' } } }
        case 'Page.createIsolatedWorld':
          return { executionContextId: 5 }
        case 'DOM.resolveNode':
          return { object: { objectId: 'original-input' } }
        case 'Runtime.callFunctionOn':
          return { result: { value: true } }
        case 'DOM.setFileInputFiles':
          return set(params)
        default:
          throw new Error('unexpected')
      }
    })
  }
  const wc = { debugger: cdp, isDestroyed: () => false } as unknown as WebContents
  const selected = [resolve('a', 'sample.txt'), resolve('b', 'sample.txt')]
  const requestUserFiles = vi.fn(async () => selected)
  const controller = new AbortController()
  const submit = (chooserId: string): Promise<string> =>
    files.execute(
      { action: 'setFiles', chooserId },
      { requestUserFiles },
      () => wc,
      controller.signal
    )
  return { files, selected, cdp, set, submit, requestUserFiles }
}

describe('document-bound file choices', () => {
  it('allows neither tool-provided paths, coordinates nor arbitrary media sources', () => {
    const chooserId = new BrowserTabFiles().opened(1, false)
    expect(
      browserFileAction.safeParse({ action: 'setFiles', chooserId, files: ['/some/path'] }).success
    ).toBe(false)
    expect(
      browserFileAction.safeParse({
        action: 'downloadPath',
        downloadId: chooserId,
        path: 'external'
      }).success
    ).toBe(false)
    expect(browserOperation.safeParse({ action: 'downloadMedia', x: 1, y: 2 }).success).toBe(false)
    expect(
      browserOperation.safeParse({
        action: 'downloadMedia',
        locator: { css: 'a' },
        url: 'https://other.test'
      }).success
    ).toBe(false)
  })
  it('sends the user selection once to the actual chooser, allowing different paths with the same name', async () => {
    const { files, selected, cdp, set, submit, requestUserFiles } = setup()
    const id = files.opened(123, true)
    await expect(setup().submit(id)).rejects.toThrow('stale_chooser')
    expect(JSON.parse(await submit(id))).toEqual({ state: 'selected', count: 2 })
    expect(requestUserFiles).toHaveBeenCalledWith(true)
    expect(cdp.sendCommand).toHaveBeenCalledWith('DOM.resolveNode', {
      backendNodeId: 123,
      executionContextId: 5
    })
    expect(set).toHaveBeenCalledWith({ objectId: 'original-input', files: selected })
    await expect(submit(id)).rejects.toThrow('stale_chooser')
    expect(set).toHaveBeenCalledOnce()
  })
  it('never dispatches on cancellation, single-file mismatch, replacement or navigation', async () => {
    const { files, set, submit, requestUserFiles, cdp } = setup()
    await expect(submit(files.opened(123, false))).rejects.toThrow('invalid_selection')
    requestUserFiles.mockResolvedValueOnce([])
    await expect(submit(files.opened(123, true))).rejects.toThrow('upload_cancelled')
    cdp.sendCommand.mockRejectedValueOnce(new Error('local-path'))
    await expect(submit(files.opened(123, true))).rejects.toThrow('stale_chooser')
    const old = files.opened(1, true)
    const next = files.opened(2, true)
    await expect(submit(old)).rejects.toThrow('stale_chooser')
    const pending = submit(next)
    files.reset()
    await expect(pending).rejects.toThrow()
    expect(set).not.toHaveBeenCalled()
  })
  it('returns no path on a late approval or a stale or foreign handle', async () => {
    const files = new BrowserTabFiles()
    const signal = new AbortController().signal
    const current = (): WebContents => ({}) as WebContents
    const confirmDownloadPath = vi.fn(async () => true)
    const op = {
      action: 'downloadPath' as const,
      downloadId: files.saved(resolve('private', 'file.txt'))!
    }
    const foreign = new BrowserTabFiles()
    expect(await foreign.execute(op, { confirmDownloadPath }, current, signal)).toBe('null')
    expect(confirmDownloadPath).not.toHaveBeenCalled()
    const pending = files.execute(op, { confirmDownloadPath }, current, signal)
    files.reset()
    await expect(pending).rejects.toThrow()
  })
})
