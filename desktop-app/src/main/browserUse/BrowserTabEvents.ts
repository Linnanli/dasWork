import { isAbsolute } from 'node:path'
import type { DownloadItem, WebContents } from 'electron'
import { z } from 'zod'
import { BrowserTabFiles } from './BrowserTabFiles'
import {
  type BrowserPage,
  type MediaGrant,
  browserOperation,
  BrowserOperationError,
  BrowserDialogs
} from '../../../vendors/browser-use'

export const browserTabEventAction = z.strictObject({
  action: z.literal('waitForEvent'),
  event: z.enum(['download', 'filechooser']),
  ref: browserOperation.shape.ref
    .unwrap()
    .describe('Click this visible control once after subscribing.'),
  timeoutMs: z.number().int().positive().max(120_000).optional()
})
export type BrowserTabEventAction = z.infer<typeof browserTabEventAction>

type Pending = {
  media?: boolean
  stop: AbortController
  download?: (item: DownloadItem, save: () => boolean) => boolean
  fileChooser?: (backendNodeId: number, isMultiple: boolean) => void
}

function matchesGrant(item: DownloadItem, grant: MediaGrant): boolean {
  const chain = item.getURLChain()
  if ('blob' in grant) return chain.length === 1 && chain[0] === grant.blob
  if (
    !chain.length ||
    grant.chain.length !== chain.length ||
    chain.some((url, i) => url.split('#')[0] !== grant.chain[i])
  )
    return false
  const header = item.getContentDisposition()
  return header === grant.disposition || header.startsWith(grant.disposition + ';')
}

// The native tool serializes calls. Subscribe and click in the same operation so
// the caller never needs a second, concurrent browser tool call to trigger an event.
export class BrowserTabEvents {
  readonly dialogs = new BrowserDialogs()
  readonly files = new BrowserTabFiles()
  private pending?: Pending

  get mediaPending(): boolean {
    return !!this.pending?.media
  }

  reset(): void {
    this.dialogs.reset()
    this.files.reset()
    this.pending?.stop.abort(new BrowserOperationError('document_changed: event wait ended.'))
  }

  // The workspace identifies the visible source tab. Its existing download
  // handler owns the native save prompt and the lifetime of a user-approved file.
  download(item: DownloadItem, save: () => boolean): boolean {
    return this.pending?.download?.(item, save) ?? false
  }

  // Only an explicit filechooser wait enables interception on this attachment.
  async observe<T>(
    contents: WebContents,
    signal: AbortSignal,
    perform: (active: AbortSignal) => Promise<T>
  ): Promise<T> {
    signal.throwIfAborted()
    const stop = new AbortController()
    const active = AbortSignal.any([signal, stop.signal])
    let leaving: Promise<void> | undefined
    const onMessage = (
      _event: unknown,
      method: string,
      params: {
        type?: string
        url?: string
        frameId?: string
        mode?: string
        backendNodeId?: number
      },
      sessionId?: string
    ): void => {
      if (sessionId || active.aborted) return
      if (method === 'Page.javascriptDialogOpening') {
        // The IAB service lets a controlled action finish leaving the current
        // page. This does not grant a general ability to accept beforeunload
        // or to answer a dialog on a different frame or document.
        if (params.type === 'beforeunload' && this.dialogs.canLeave(contents, params)) {
          leaving = contents.debugger
            .sendCommand('Page.handleJavaScriptDialog', { accept: true })
            .catch(() =>
              stop.abort(
                new BrowserOperationError('unknown_result: check navigation. Do not retry.')
              )
            )
          return
        }
        if (this.dialogs.open(contents, params)) {
          stop.abort(
            new BrowserOperationError(
              'dialog_pending: inspect getJsDialog. Do not repeat the action.'
            )
          )
          return
        }
        const type = ['alert', 'beforeunload', 'confirm', 'prompt'].includes(params.type ?? '')
          ? params.type
          : 'dialog'
        stop.abort(
          new BrowserOperationError(
            'user_required: resolve the ' + type + ' in the tab. Do not repeat the action.'
          )
        )
      } else if (method === 'Page.fileChooserOpened') {
        if (!this.pending?.fileChooser) {
          stop.abort(
            new BrowserOperationError(
              'user_required: a file chooser opened. Do not repeat the action.'
            )
          )
        } else if (
          Number.isInteger(params.backendNodeId) &&
          (params.backendNodeId ?? 0) > 0 &&
          (params.mode === 'selectSingle' || params.mode === 'selectMultiple')
        ) {
          this.pending.fileChooser(params.backendNodeId!, params.mode === 'selectMultiple')
        }
      }
    }
    const cdp = contents.debugger
    cdp.on('message', onMessage)
    try {
      const result = await perform(active)
      if (leaving) await leaving
      active.throwIfAborted()
      return result
    } catch (error) {
      if (stop.signal.aborted) throw stop.signal.reason
      throw error
    } finally {
      cdp.off('message', onMessage)
    }
  }

  async execute(
    op: BrowserTabEventAction | { action: 'downloadMedia'; timeoutMs?: number },
    contents: WebContents,
    signal: AbortSignal,
    click: (
      active: AbortSignal,
      options: NonNullable<Parameters<BrowserPage['execute']>[3]>
    ) => Promise<unknown>
  ): Promise<string> {
    signal.throwIfAborted()
    if (this.pending) throw new BrowserOperationError('browser_busy: already waiting for an event.')
    const event = op.action === 'downloadMedia' ? 'download' : op.event
    const timeout = op.timeoutMs ?? (event === 'download' ? 120_000 : 3_000)
    const pending: Pending = { stop: new AbortController() }
    const active = AbortSignal.any([signal, pending.stop.signal, AbortSignal.timeout(timeout)])
    const result = Promise.withResolvers<string>()
    const interrupted = (): void => result.resolve('')
    const interrupt = (message: string): void =>
      pending.stop.abort(new BrowserOperationError(message))
    let detachItem: (() => void) | undefined
    const accepted = Promise.withResolvers<void>()
    pending.media = op.action === 'downloadMedia'
    let media: MediaGrant | undefined
    let expiry: ReturnType<typeof setTimeout> | undefined
    let chooser: { backendNodeId: number; isMultiple: boolean } | undefined
    if (event === 'download') {
      pending.download = (item, save) => {
        if (active.aborted) return false
        if (pending.media) {
          if (!media || !matchesGrant(item, media)) return false
          clearTimeout(expiry)
          media = undefined
        }
        pending.download = undefined
        const done = (_event: unknown, state: 'completed' | 'cancelled' | 'interrupted'): void => {
          detachItem = undefined
          if (active.aborted) return
          if (state !== 'completed') {
            interrupt('download_' + state + ': check downloads before continuing.')
            return
          }
          try {
            const path = item.getSavePath()
            if (!isAbsolute(path)) throw new Error('invalid_path')
            const receipt = pending.media ? { path } : { downloadId: this.files.saved(path) }
            result.resolve(
              JSON.stringify({ event, state, ...receipt, bytes: item.getReceivedBytes() })
            )
          } catch {
            interrupt('download_unavailable: no completion details. Inspect downloads.')
          }
        }
        try {
          item.once('done', done)
          let owned = false
          detachItem = () => {
            item.off('done', done)
            // Only this accepted tool request owns the native download. Completed
            // items have already cleared detachItem and manual saves never enter it.
            if (owned) {
              try {
                item.cancel()
              } catch {
                console.warn('download_unavailable: cancel')
              }
            }
          }
          owned = save()
          if (owned) {
            accepted.resolve()
            return true
          }
          interrupt('download_unavailable: no free download slot.')
        } catch {
          interrupt('download_unavailable: could not request the native save dialog.')
        }
        return false
      }
    } else {
      pending.fileChooser = (backendNodeId, isMultiple) => {
        chooser ??= { backendNodeId, isMultiple }
        result.resolve('')
      }
    }

    this.pending = pending
    active.addEventListener('abort', interrupted, { once: true })
    try {
      await this.observe(contents, active, (running) =>
        click(running, {
          chooserOpened: event === 'filechooser' ? result.promise : undefined,
          mediaAccepted: accepted.promise,
          onMedia: (grant) => {
            media = grant
            expiry = setTimeout(() => {
              media = undefined
              interrupt('download_denied: offer expired.')
            }, 10000)
          }
        })
      )
      const outcome = await result.promise
      active.throwIfAborted()
      if (chooser) {
        const chooserId = this.files.opened(chooser.backendNodeId, chooser.isMultiple)
        return JSON.stringify({
          event,
          state: 'opened',
          chooserId,
          isMultiple: chooser.isMultiple,
          userRequired: true
        })
      }
      return outcome
    } catch (error) {
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (pending.stop.signal.aborted) throw pending.stop.signal.reason
      if (active.aborted)
        throw new BrowserOperationError('event_timeout: check the tab before repeating the click.')
      throw error
    } finally {
      clearTimeout(expiry)
      this.pending = undefined
      active.removeEventListener('abort', interrupted)
      detachItem?.()
    }
  }
}
