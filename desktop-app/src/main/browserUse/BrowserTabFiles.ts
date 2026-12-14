import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import type { WebContents } from 'electron'
import { z } from 'zod'
import { BrowserOperationError } from '../../../vendors/browser-use'

export const browserFileAction = z.union([
  z.strictObject({
    action: z.literal('setFiles'),
    chooserId: z.uuid().describe('Use once. Only the user can select files in the native picker.')
  }),
  z.strictObject({
    action: z.literal('downloadPath'),
    downloadId: z.uuid().describe('Ask the user to share a completed download path.')
  })
])

export type BrowserFilePrompts = {
  requestUserFiles?(multiple: boolean): Promise<string[]>
  confirmDownloadPath?(path: string, signal: AbortSignal): Promise<boolean>
}

type Chooser = { id: string; backendNodeId: number; multiple: boolean }
const stale = (): BrowserOperationError =>
  new BrowserOperationError('stale_chooser: inspect the original page again.')

// File paths come only from the owning native dialog. Use the backend node
// from the intercepted event, never query the page for a replacement input.
async function submitFiles(
  chooser: Chooser,
  files: string[],
  current: () => WebContents,
  signal: AbortSignal
): Promise<void> {
  const contents = current()
  const cdp = contents.debugger
  if (cdp.isAttached()) throw new BrowserOperationError('browser_unavailable: debugger in use.')
  let attached = false
  let submitted = false
  const check = (): void => {
    signal.throwIfAborted()
    if (current() !== contents) throw stale()
  }
  try {
    cdp.attach('1.3')
    attached = true
    const { frameTree } = await cdp.sendCommand('Page.getFrameTree')
    check()
    const { executionContextId } = await cdp.sendCommand('Page.createIsolatedWorld', {
      frameId: frameTree.frame.id,
      worldName: 'daswork-browser-use'
    })
    check()
    const { object } = await cdp.sendCommand('DOM.resolveNode', {
      backendNodeId: chooser.backendNodeId,
      executionContextId
    })
    if (!object?.objectId) throw stale()
    check()
    const { result } = await cdp.sendCommand('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: `function(multiple) {
        return this.ownerDocument === document && this.isConnected &&
          this.matches('input[type=file]:enabled:not([webkitdirectory])') && this.multiple === multiple
      }`,
      arguments: [{ value: chooser.multiple }],
      returnByValue: true
    })
    if (result?.value !== true) throw stale()
    check()
    submitted = true
    await cdp.sendCommand('DOM.setFileInputFiles', { objectId: object.objectId, files })
    check()
  } catch (error) {
    if (submitted)
      throw new BrowserOperationError('unknown_result: check the upload. Do not repeat it.')
    if (error instanceof BrowserOperationError) throw error
    signal.throwIfAborted()
    throw stale()
  } finally {
    if (attached && !contents.isDestroyed() && cdp.isAttached()) cdp.detach()
  }
}

// One instance per live tab control. No paths enter the Renderer or a saved
// browser record. Navigation, handoff and stop all invalidate pending replies.
export class BrowserTabFiles {
  private chooser?: Chooser
  private readonly downloads = new Map<string, string>()
  private document = new AbortController()

  reset(): void {
    this.document.abort()
    this.document = new AbortController()
    this.chooser = undefined
    this.downloads.clear()
  }

  opened(backendNodeId: number, multiple: boolean): string {
    const id = randomUUID()
    this.chooser = { id, backendNodeId, multiple }
    return id
  }

  saved(path: string): string | undefined {
    if (!path || !isAbsolute(path)) return
    const id = randomUUID()
    if (this.downloads.size >= 50) this.downloads.delete(this.downloads.keys().next().value!)
    this.downloads.set(id, path)
    return id
  }

  async execute(
    op: z.infer<typeof browserFileAction>,
    prompts: BrowserFilePrompts,
    current: () => WebContents,
    signal: AbortSignal
  ): Promise<string> {
    const active = AbortSignal.any([signal, this.document.signal])
    active.throwIfAborted()
    current()
    if (op.action === 'downloadPath') {
      const path = this.downloads.get(op.downloadId)
      if (!path) return 'null'
      if (!(await prompts.confirmDownloadPath?.(path, active)))
        throw new BrowserOperationError('download_denied: path sharing was not approved.')
      active.throwIfAborted()
      current()
      return path
    }
    const chooser = this.chooser
    if (!chooser || chooser.id !== op.chooserId) throw stale()
    this.chooser = undefined
    if (!prompts.requestUserFiles) throw new BrowserOperationError('picker_unavailable')
    const files = await prompts.requestUserFiles(chooser.multiple)
    active.throwIfAborted()
    if (!files.length) throw new BrowserOperationError('upload_cancelled: no file selected.')
    if ((!chooser.multiple && files.length > 1) || !files.every(isAbsolute))
      throw new BrowserOperationError('invalid_selection')
    await submitFiles(chooser, files, current, active)
    return JSON.stringify({ state: 'selected', count: files.length })
  }
}
