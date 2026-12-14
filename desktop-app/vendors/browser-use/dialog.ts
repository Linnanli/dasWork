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

// A JS dialog blocks the click's CDP reply. Only this dialog can extend the
// lifetime of that connection. Neither the message nor a default value is read.
export class BrowserDialogs {
  private answering?: string
  private pending?: { contents: WebContents; id: string; type: string }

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
      // CDP emits this event before acknowledging handleJavaScriptDialog.
      // Detaching in that interval would lose the command result.
      if (this.answering !== this.pending.id) this.reset()
    } else if (method === 'Page.javascriptDialogOpening') {
      const { contents } = this.pending
      this.detached()
      if (!this.open(contents, event) && contents.debugger.isAttached()) contents.debugger.detach()
    }
  }

  private readonly detached = (): void => {
    const cdp = this.pending?.contents.debugger
    this.pending = undefined
    cdp?.off('message', this.changed)
    cdp?.off('detach', this.detached)
  }

  reset(): void {
    const owner = this.pending?.contents
    this.detached()
    if (owner && !owner.isDestroyed() && owner.debugger.isAttached()) owner.debugger.detach()
  }

  async execute(op: DialogAction, contents: WebContents): Promise<string> {
    const dialog = this.pending
    if (op.action === 'getJsDialog')
      return JSON.stringify(
        dialog?.contents === contents ? { id: dialog.id, type: dialog.type } : null
      )
    if (!dialog || dialog.contents !== contents || dialog.id !== op.id)
      throw new BrowserOperationError('stale_dialog: check getJsDialog again.')
    const accept = op.response === 'accept'
    if (
      (accept && !['confirm', 'prompt'].includes(dialog.type)) ||
      (op.text !== undefined && (!accept || dialog.type !== 'prompt'))
    )
      throw new BrowserOperationError('invalid_dialog_response')
    // Messaging a closed dialog must never fall through to a new one.
    this.answering = dialog.id
    try {
      await contents.debugger.sendCommand('Page.handleJavaScriptDialog', {
        accept,
        ...(op.text !== undefined ? { promptText: op.text } : {})
      })
      return 'answered'
    } catch {
      throw new BrowserOperationError('unknown_result: check the dialog before continuing.')
    } finally {
      this.answering = undefined
      if (this.pending === dialog) this.reset()
    }
  }
}
