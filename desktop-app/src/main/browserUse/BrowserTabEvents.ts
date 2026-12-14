import type { DownloadItem, WebContents } from 'electron'
import { z } from 'zod'
import {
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
  stop: AbortController
  download?: (item: DownloadItem, save: () => boolean) => boolean
  fileChooser?: (isMultiple: boolean) => void
}

// The native tool serializes calls. Subscribe and click in the same operation so
// the caller never needs a second, concurrent browser tool call to trigger an event.
export class BrowserTabEvents {
  readonly dialogs = new BrowserDialogs()
  private pending?: Pending

  reset(): void {
    this.dialogs.reset()
    this.pending?.stop.abort(new BrowserOperationError('document_changed: event wait ended.'))
  }

  // The workspace identifies the visible source tab. Its existing download
  // handler owns the native save prompt and the lifetime of a user-approved file.
  download(item: DownloadItem, save: () => boolean): boolean {
    return this.pending?.download?.(item, save) ?? false
  }

  // Observe file choosers without intercepting them. A JS dialog on the
  // active document can be answered separately using its exact instance id.
  async click<T>(
    contents: WebContents,
    signal: AbortSignal,
    perform: (active: AbortSignal) => Promise<T>
  ): Promise<T> {
    signal.throwIfAborted()
    const stop = new AbortController()
    const active = AbortSignal.any([signal, stop.signal])
    const onMessage = (
      _event: unknown,
      method: string,
      params: { type?: string; url?: string; mode?: string; backendNodeId?: number },
      sessionId?: string
    ): void => {
      if (sessionId || active.aborted) return
      if (method === 'Page.javascriptDialogOpening') {
        if (this.dialogs.open(contents, params)) {
          stop.abort(
            new BrowserOperationError(
              'dialog_pending: inspect getJsDialog. Do not repeat the click.'
            )
          )
          return
        }
        const type = ['alert', 'beforeunload', 'confirm', 'prompt'].includes(params.type ?? '')
          ? params.type
          : 'dialog'
        stop.abort(
          new BrowserOperationError(
            'user_required: resolve the ' + type + ' in the tab. Do not repeat the click.'
          )
        )
      } else if (method === 'Page.fileChooserOpened') {
        if (!this.pending?.fileChooser) {
          stop.abort(
            new BrowserOperationError(
              'user_required: a file chooser opened. Do not repeat the click.'
            )
          )
        } else if (
          Number.isInteger(params.backendNodeId) &&
          (params.backendNodeId ?? 0) > 0 &&
          (params.mode === 'selectSingle' || params.mode === 'selectMultiple')
        ) {
          this.pending.fileChooser(params.mode === 'selectMultiple')
        }
      }
    }
    const cdp = contents.debugger
    cdp.on('message', onMessage)
    try {
      const result = await perform(active)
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
    op: BrowserTabEventAction,
    contents: WebContents,
    signal: AbortSignal,
    click: (active: AbortSignal) => Promise<unknown>
  ): Promise<string> {
    signal.throwIfAborted()
    if (this.pending) throw new BrowserOperationError('browser_busy: already waiting for an event.')
    const timeout = op.timeoutMs ?? (op.event === 'download' ? 120_000 : 3_000)
    const pending: Pending = { stop: new AbortController() }
    const active = AbortSignal.any([signal, pending.stop.signal, AbortSignal.timeout(timeout)])
    const result = Promise.withResolvers<string>()
    const interrupted = (): void => result.resolve('')
    const interrupt = (message: string): void =>
      pending.stop.abort(new BrowserOperationError(message))
    let detachItem: (() => void) | undefined
    if (op.event === 'download') {
      pending.download = (item, save) => {
        if (active.aborted) return false
        pending.download = undefined
        const done = (_event: unknown, state: 'completed' | 'cancelled' | 'interrupted'): void => {
          detachItem = undefined
          if (state === 'completed') result.resolve(JSON.stringify({ event: op.event, state }))
          else interrupt('download_' + state + ': check downloads before continuing.')
        }
        try {
          item.once('done', done)
          detachItem = () => item.off('done', done)
          if (save()) return true
          interrupt('download_unavailable: no free download slot.')
        } catch {
          interrupt('download_unavailable: could not request the native save dialog.')
        }
        return false
      }
    } else {
      pending.fileChooser = (isMultiple) => {
        result.resolve(
          JSON.stringify({ event: op.event, state: 'opened', isMultiple, userRequired: true })
        )
      }
    }

    this.pending = pending
    active.addEventListener('abort', interrupted, { once: true })
    try {
      await this.click(contents, active, click)
      const outcome = await result.promise
      active.throwIfAborted()
      return outcome
    } catch (error) {
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (pending.stop.signal.aborted) throw pending.stop.signal.reason
      if (active.aborted)
        throw new BrowserOperationError('event_timeout: check the tab before repeating the click.')
      throw error
    } finally {
      this.pending = undefined
      active.removeEventListener('abort', interrupted)
      detachItem?.()
    }
  }
}
