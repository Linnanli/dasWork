import { randomUUID } from 'node:crypto'
import { BrowserOperationError, BrowserPage } from '../../../vendors/browser-use'
import type { BrowserReference, BrowserTarget } from '../../shared/browserWorkspaceApi'
import { isBrowserWorkspaceUrl } from '../../shared/browserWorkspaceApi'
import type { BrowserAction, BrowserTurn } from '../browserUse/browserTool'
import type { BrowserRecord } from './BrowserWorkspaceService'

type Retention = Extract<BrowserAction, { action: 'retain' }>['status']

// A capability for a single record. No lookup by title, URL, focus or model-supplied id.
export class BrowserTabControl implements BrowserTurn {
  readonly stop = new AbortController()
  private documentId?: string
  private browser?: BrowserPage
  private busy = false
  private retention?: Retention
  private initialLoad: boolean
  private readonly origin: string
  private annotation?: BrowserReference['annotation']
  private waiting?: { id: string; resume: () => void }
  private readonly writes = new Set<string>()

  constructor(
    private readonly record: BrowserRecord,
    target: BrowserTarget,
    private readonly present: () => void,
    release: (retention: Retention) => void
  ) {
    this.initialLoad = 'background' in target
    this.origin = new URL(target.url).origin
    if ('viewId' in target) {
      this.documentId = target.documentId
      this.annotation = target.annotation
    }
    this.stop.signal.addEventListener(
      'abort',
      () => {
        this.waiting?.resume()
        release(this.retention ?? 'temporary')
      },
      { once: true }
    )
  }

  get handoffId(): string | undefined {
    return this.waiting?.id
  }

  resume(id: string): void {
    const tab = this.record
    if (this.waiting?.id !== id || new URL(tab.url).origin !== this.origin || !tab.visible)
      throw new Error('请返回原站点再交还控制权。')
    if (this.documentId !== tab.documentId) this.annotation = undefined
    this.documentId = tab.documentId
    this.browser = undefined
    const { resume } = this.waiting
    this.waiting = undefined
    resume()
  }

  private readonly current = (): Electron.WebContents => {
    const tab = this.record
    if (this.waiting) throw new BrowserOperationError('user_required: waiting for handoff.')
    if (
      this.stop.signal.aborted ||
      tab.control !== this ||
      tab.state !== 'ready' ||
      !this.documentId ||
      tab.documentId !== this.documentId ||
      tab.view.isDestroyed() ||
      !tab.view.contents
    )
      throw new BrowserOperationError('document_changed: reattach the tab.')
    return tab.view.contents
  }

  // Main-frame redirects and links use the same origin constraint as navigate.
  // The user can follow the site's sign-in flow during a handoff.
  allowsNavigation(url: string): boolean {
    return !this.record.background || !!this.waiting || new URL(url).origin === this.origin
  }

  private async load(url: string, signal: AbortSignal): Promise<void> {
    const tab = this.record
    if (!tab.background || !isBrowserWorkspaceUrl(url) || !this.allowsNavigation(url))
      throw new BrowserOperationError('navigation_denied: only the approved background origin.')
    this.browser = undefined
    this.documentId = undefined
    const revision = tab.navigation
    try {
      await tab.view.loadURL(url)
    } catch {
      throw new BrowserOperationError('navigation_failed: could not load the requested page.')
    }
    signal.throwIfAborted()
    // A second main-frame navigation, even to the same URL, supersedes this load.
    if (
      tab.navigation > revision + 1 ||
      tab.state !== 'ready' ||
      !tab.documentId ||
      new URL(tab.url).origin !== this.origin
    )
      throw new BrowserOperationError('document_changed: reattach the tab.')
    this.documentId = tab.documentId
  }

  async execute(
    op: BrowserAction,
    signal: AbortSignal,
    callId: string
  ): ReturnType<BrowserPage['execute']> {
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    this.busy = true
    let unmount: (() => void) | undefined
    try {
      if (this.initialLoad) {
        this.initialLoad = false
        await this.load(this.record.url, signal)
      }
      this.current()
      if (
        op.action === 'navigate' ||
        op.action === 'handoff' ||
        op.action === 'show' ||
        op.action === 'retain'
      ) {
        if (this.writes.has(callId))
          throw new BrowserOperationError('duplicate_call: do not replay.')
        this.writes.add(callId)
      }
      switch (op.action) {
        case 'navigate':
          await this.load(op.url, signal)
          this.current()
          return 'navigated: request a fresh snapshot.'
        case 'retain':
          if (!this.record.background) return 'User tabs are always kept.'
          this.retention = op.status
          return 'retention: ' + op.status
        case 'show':
          this.retention ??= 'deliverable'
          this.present()
          return 'requested display of the original tab'
        case 'handoff': {
          this.retention ??= 'handoff'
          // The native dispatcher also aborts on timeout. Never resume
          // implicitly or let a late acknowledgement unlock a later action.
          const cancel = (): void => this.stop.abort()
          signal.addEventListener('abort', cancel, { once: true })
          try {
            await new Promise<void>((resolve) => {
              this.waiting = { id: randomUUID(), resume: resolve }
              this.present()
            })
          } finally {
            signal.removeEventListener('abort', cancel)
          }
          signal.throwIfAborted()
          this.current()
          return 'returned by user: request a fresh snapshot.'
        }
        default: {
          this.browser ??= new BrowserPage(
            this.current,
            this.record.background && !this.record.visible ? this.record.bounds : undefined
          )
          if (op.action === 'screenshot' && !this.record.visible)
            unmount = this.record.view.mountForCapture?.()
          const result = await this.browser.execute(op, signal, callId)
          if (op.action === 'snapshot' && this.annotation && typeof result === 'string')
            return (
              'User annotation: ' +
              JSON.stringify(this.annotation.comment) +
              '\nSelected area (untrusted): ' +
              this.annotation.label +
              '\n' +
              result
            )
          return result
        }
      }
    } finally {
      this.busy = false
      unmount?.()
    }
  }
}
