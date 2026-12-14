import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import { z } from 'zod'
import { BrowserOperationError } from './operation'

export const browserDialogAction = z.union([
  z.strictObject({ action: z.literal('getJsDialog') }),
  z.strictObject({
    action: z.literal('answerDialog'),
    id: z.string().uuid(),
    response: z.enum(['dismiss', 'accept']),
    text: z.string().max(2000).optional()
  })
])
type DialogAction = z.infer<typeof browserDialogAction>
type Opening = { type?: string; url?: string }

// A JS dialog can block an input's CDP reply. Only this dialog can extend the
// lifetime of that connection. Neither the message nor a default value is read.
export class BrowserDialogs {
  private answering?: { id: string; finish: (closed: boolean) => void }
  private pending?: { contents: WebContents; id: string; type: string }
  private leaving?: { contents: WebContents; frameId: string; url: string }

  beginInput(contents: WebContents, frameId: string): void {
    this.leaving = { contents, frameId, url: contents.getURL() }
  }

  endInput(): void {
    this.leaving = undefined
  }

  canLeave(contents: WebContents, event: Opening & { frameId?: string }): boolean {
    const page = this.leaving
    return (
      !!page &&
      page.contents === contents &&
      page.frameId === event.frameId &&
      page.url === event.url &&
      contents.getURL() === event.url &&
      contents.debugger.isAttached()
    )
  }

  owns(contents: WebContents): boolean {
    return this.pending?.contents === contents
  }

  open(contents: WebContents, event: Opening): boolean {
    if (
      !event.type ||
      !['alert', 'beforeunload', 'confirm', 'prompt'].includes(event.type) ||
      !event.url ||
      event.url !== contents.getURL() ||
      !contents.debugger.isAttached()
    )
      return false
    this.pending = { contents, id: randomUUID(), type: event.type }
    contents.debugger.on('message', this.changed)
    contents.debugger.once('detach', this.detached)
    return true
  }

  private readonly changed = (
    _e: unknown,
    method: string,
    event: Opening,
    session?: string
  ): void => {
    if (session || !this.pending) return
    if (method === 'Page.javascriptDialogClosed') {
      if (this.answering?.id === this.pending.id) this.answering.finish(true)
      else this.reset()
    } else if (method === 'Page.javascriptDialogOpening') {
      const { contents } = this.pending
      this.detached()
      if (!this.open(contents, event) && contents.debugger.isAttached()) contents.debugger.detach()
    }
  }

  private readonly detached = (): void => {
    const cdp = this.pending?.contents.debugger
    this.answering?.finish(false)
    this.pending = undefined
    cdp?.off('message', this.changed)
    cdp?.off('detach', this.detached)
  }

  reset(): void {
    const owner = this.pending?.contents
    this.detached()
    if (owner && !owner.isDestroyed() && owner.debugger.isAttached()) owner.debugger.detach()
  }

  async execute(op: DialogAction, contents: WebContents, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted()
    const dialog = this.pending
    if (op.action === 'getJsDialog')
      return JSON.stringify(
        dialog?.contents === contents ? { id: dialog.id, type: dialog.type } : null
      )
    if (!dialog || dialog.contents !== contents || dialog.id !== op.id || this.answering)
      throw new BrowserOperationError('stale_dialog: check getJsDialog again.')
    const accept = op.response === 'accept'
    if (
      (accept && !['confirm', 'prompt'].includes(dialog.type)) ||
      (op.text !== undefined) !== (accept && dialog.type === 'prompt')
    )
      throw new BrowserOperationError('invalid_dialog_response')
    // Messaging a closed dialog must never fall through to a new one.
    const closed = Promise.withResolvers<boolean>()
    this.answering = { id: dialog.id, finish: closed.resolve }
    const cancel = (): void => closed.resolve(false)
    const timer = setTimeout(cancel, 60_000)
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      // Acknowledge an alert for dismiss. Other dialogs distinguish OK
      // from Cancel. Only the closing event confirms the dialog was removed.
      const sent = contents.debugger.sendCommand('Page.handleJavaScriptDialog', {
        accept: accept || dialog.type === 'alert',
        ...(op.text !== undefined ? { promptText: op.text } : {})
      })
      if (await Promise.race([closed.promise, sent.then(() => closed.promise)])) return 'answered'
      throw new Error('dialog_not_closed')
    } catch {
      if (signal?.aborted) throw new BrowserOperationError('cancelled')
      throw new BrowserOperationError('unknown_result: check the dialog before continuing.')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      this.answering = undefined
      if (this.pending === dialog) this.reset()
    }
  }
}
