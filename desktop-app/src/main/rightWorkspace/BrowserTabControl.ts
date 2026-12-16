import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { BrowserOperationError, BrowserPage, isBrowserInput } from '../../../vendors/browser-use'
import type { BrowserAnnotation, BrowserTarget } from '../../shared/browserWorkspaceApi'
import { isBrowserWorkspaceUrl, browserAnnotations } from '../../shared/browserWorkspaceApi'
import { BrowserTabEvents } from '../browserUse/BrowserTabEvents'
import { BrowserTabData } from '../browserUse/BrowserTabData'
import { BrowserPageFeatures } from '../browserUse/BrowserPageFeatures'
import type { BrowserPageAction } from '../browserUse/browserTool'
import type { BrowserConversation } from './BrowserConversation'
import type { BrowserRecord } from './BrowserWorkspaceService'

type Retention = Extract<BrowserPageAction, { action: 'retain' }>['status']

// A control binds one native record. A page object and its element refs bind one document.
export class BrowserTabControl {
  readonly stop = new AbortController()
  readonly events = new BrowserTabEvents()
  readonly restrictOrigin?: string
  operating = false
  acceptsPopup = false
  private documentId?: string
  private browser?: BrowserPage
  private cancelNavigation?: () => void
  private retention?: Retention
  private initialLoad: boolean
  private annotations: BrowserAnnotation[] = []
  private waiting?: { id: string; origin: string; resume: () => void }
  private readonly data: BrowserTabData
  private readonly features: BrowserPageFeatures

  constructor(
    readonly turn: BrowserConversation,
    private readonly record: BrowserRecord,
    target: BrowserTarget | undefined,
    private readonly present: () => void,
    release: (retention: Retention) => void
  ) {
    this.data = new BrowserTabData(
      turn.clipboard,
      (url) => !turn.stop.signal.aborted && turn.allows(url)
    )
    this.initialLoad = record.background
    this.features = new BrowserPageFeatures(turn.features, (url) => turn.allows(url))
    this.documentId = record.documentId
    if (target && 'background' in target) this.restrictOrigin = new URL(target.url).origin
    if (target && 'viewId' in target) this.annotations = browserAnnotations(target)
    if (record.view.contents && turn.allows(record.url))
      this.data.observe(record.view.contents, record.url)
    this.stop.signal.addEventListener(
      'abort',
      () => {
        // AbortSignal.any dispatches after this listener. Stop the pending
        // navigation while this control still owns the page.
        this.cancelNavigation?.()
        this.waiting?.resume()
        this.events.reset()
        this.data.dispose()
        this.features.dispose()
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
    if (this.waiting?.id !== id || new URL(tab.url).origin !== this.waiting.origin || !tab.visible)
      throw new Error('请返回原站点再交还控制权。')
    this.acceptDocument()
    const { resume } = this.waiting
    this.waiting = undefined
    resume()
  }

  onNavigation(): void {
    this.features.resetDocument()
    this.events.reset()
    this.data.dispose()
    this.browser = undefined
    this.annotations = []
  }

  releaseDiagnostics(): void {
    this.features.releaseDiagnostics()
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
      throw new BrowserOperationError('document_changed: request a fresh snapshot.')
    return tab.view.contents
  }

  allowsNavigation(url: string): boolean {
    return (
      !!this.waiting ||
      (!this.turn.siteStatus?.isRestricted(url) &&
        this.turn.policy.permits(url) &&
        (!this.restrictOrigin || this.turn.allows(url)))
    )
  }

  private acceptDocument(): void {
    const tab = this.record
    if (tab.state !== 'ready' || !tab.documentId || !this.allowsNavigation(tab.url))
      throw new BrowserOperationError('document_changed: check the tab with list.')
    if (this.documentId !== tab.documentId) this.annotations = []
    this.documentId = tab.documentId
    this.browser = undefined
  }

  async start(signal: AbortSignal): Promise<void> {
    if (!this.initialLoad) return
    this.turn.policy.assert(this.record.url)
    if (this.turn.siteStatus) await this.turn.siteStatus.assertTool(this.record.url, signal)
    this.initialLoad = false
    await this.navigate('navigate', signal, this.record.url)
  }

  private async navigate(
    action: 'back' | 'forward' | 'reload' | 'navigate',
    signal: AbortSignal,
    url?: string
  ): Promise<void> {
    const tab = this.record
    const view = tab.view
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
    if (url && (!isBrowserWorkspaceUrl(url) || !this.allowsNavigation(url)))
      throw new BrowserOperationError('navigation_denied: outside the approved origin.')
    if (
      (action === 'back' && !view.canGoBack?.()) ||
      (action === 'forward' && !view.canGoForward?.())
    )
      throw new BrowserOperationError('navigation_unavailable: no history entry.')
    const revision = tab.navigation
    const document = tab.documentId
    const from = tab.url
    const active = AbortSignal.any([signal, this.stop.signal, AbortSignal.timeout(30000)])
    const cancel = (): void => {
      if (
        tab.control === this &&
        tab.navigation <= revision + 1 &&
        tab.state === 'loading' &&
        !view.isDestroyed()
      )
        tab.stopLoading()
    }
    this.cancelNavigation = cancel
    active.addEventListener('abort', cancel, { once: true })
    try {
      if (url) await view.loadURL(url)
      else {
        if (action === 'back') view.goBack?.()
        else if (action === 'forward') view.goForward?.()
        else view.reload?.()
        // History traversal may commit in-place, without a new document.
        while (tab.state === 'loading' || (tab.documentId === document && tab.url === from))
          await delay(25, undefined, { signal: active })
      }
      active.throwIfAborted()
    } catch {
      signal.throwIfAborted()
      throw new BrowserOperationError(
        active.aborted
          ? 'navigation_timeout: inspect list before continuing.'
          : 'navigation_failed: inspect list before continuing.'
      )
    } finally {
      if (this.cancelNavigation === cancel) this.cancelNavigation = undefined
      active.removeEventListener('abort', cancel)
    }
    if (tab.navigation > revision + 1)
      throw new BrowserOperationError('document_changed: request a fresh snapshot.')
    this.acceptDocument()
    this.current()
  }

  async execute(
    op: BrowserPageAction,
    signal: AbortSignal,
    callId: string
  ): ReturnType<BrowserPage['execute']> {
    const tab = this.record
    if (op.action !== 'cdp') this.releaseDiagnostics()
    if (
      (op.action === 'cdp' || op.action === 'webmcp') &&
      !this.turn.features?.enabled(op.action)
    ) {
      this.releaseDiagnostics()
      throw new BrowserOperationError('capability_unavailable: ' + op.action)
    }
    if (this.initialLoad) await this.start(signal)
    // A fresh observation may adopt a newly committed document. A queued write never can.
    if (
      op.action === 'snapshot' ||
      op.action === 'info' ||
      (op.action === 'wait' && (op.url || op.loadState))
    ) {
      const active = AbortSignal.any([signal, AbortSignal.timeout(30000)])
      while (tab.state === 'loading') await delay(25, undefined, { signal: active })
      if (!this.documentId || tab.documentId !== this.documentId) this.acceptDocument()
    }
    signal.throwIfAborted()
    // A destination is checked below by the navigation policy. Bind the current
    // page decision to the actual document, including same-document URL changes.
    const status = tab.state === 'ready' ? this.turn.siteStatus : undefined
    const url = tab.url
    const document = tab.documentId
    const revision = tab.navigation
    const requireSamePage = (): void => {
      signal.throwIfAborted()
      if (
        tab.control !== this ||
        tab.documentId !== document ||
        tab.navigation !== revision ||
        tab.view.isDestroyed() ||
        tab.state !== 'ready' ||
        (tab.view.getURL && tab.view.getURL() !== url) ||
        tab.url !== url
      )
        throw new BrowserOperationError('document_changed: request a fresh snapshot.')
    }
    if (status) {
      requireSamePage()
      await status.assertTool(url, signal)
      requireSamePage()
    }
    if (op.action === 'info') this.turn.policy.assert(url)
    else if (op.action !== 'retain' && op.action !== 'show') {
      const site = op.action === 'navigate' ? op.url : tab.url
      this.turn.policy.assert(site, op)
      if (op.action === 'navigate' && site !== url && this.turn.siteStatus) {
        await this.turn.siteStatus.assertTool(site, signal)
        if (status) requireSamePage()
      }
      if (!this.turn.allows(site)) {
        await this.turn.authorize(site, signal, tab)
        if (status) requireSamePage()
        this.turn.policy.assert(site, op)
      }
    }
    if (op.action === 'setFiles' || (op.action === 'waitForEvent' && op.event === 'download')) {
      await this.turn.approveTransfer(
        url,
        op.action === 'setFiles' ? 'uploads' : 'downloads',
        signal
      )
      requireSamePage()
    }
    if (
      op.action === 'navigate' &&
      (tab.state === 'failed' || (tab.state === 'ready' && tab.documentId === this.documentId))
    ) {
      this.turn.writes.add(callId)
      await this.navigate('navigate', signal, op.url)
      return 'navigated: request a fresh snapshot.'
    }
    const contents = this.current()
    if (op.action === 'screenshot' && 'annotationId' in op) {
      const note = this.annotations.find((item) => item.id === op.annotationId && item.screenshot)
      const imageUrl = note && tab.selections?.get(note.id)?.previewUrl
      if (!imageUrl)
        throw new BrowserOperationError('stale_annotation: no shared crop for this document.')
      return { imageUrl }
    }
    if (this.turn.allows(tab.url)) this.data.observe(contents, tab.url)
    switch (op.action) {
      case 'navigate':
        throw new BrowserOperationError('document_changed: request a fresh snapshot.')
      case 'info':
        return JSON.stringify({
          tabId: tab.agentId,
          title: tab.title,
          url: tab.url,
          visible: tab.view.detached?.visible ?? tab.visible,
          canGoBack: tab.canGoBack,
          canGoForward: tab.canGoForward
        })
      case 'back':
      case 'forward':
      case 'reload':
        this.turn.writes.add(callId)
        await this.navigate(op.action, signal)
        return 'navigated: request a fresh snapshot.'
      case 'setFiles':
      case 'downloadPath':
        this.turn.writes.add(callId)
        return this.events.files.execute(
          op,
          tab.view,
          () => {
            if (!tab.visible || tab.view.detached?.visible === false || !this.turn.allows(tab.url))
              throw new BrowserOperationError(
                'user_required: show the authorized tab for confirmation.'
              )
            return this.current()
          },
          signal
        )
      case 'getJsDialog':
      case 'answerDialog':
        if (op.action === 'answerDialog') this.turn.writes.add(callId)
        return this.events.dialogs.execute(op, contents, signal)
      case 'clipboardWrite':
      case 'clipboardRead':
      case 'logs':
        if (op.action === 'clipboardWrite') this.turn.writes.add(callId)
        return this.data.execute(op, signal)
      case 'webmcp':
      case 'cdp':
      case 'viewport':
      case 'exportGsuite':
      case 'exportYouTubeTranscript':
      case 'pageAssets': {
        if (op.action !== 'pageAssets' || op.method === 'bundle') this.turn.writes.add(callId)
        const result = await this.features.execute(op, this.current, signal)
        if (op.action === 'viewport') this.browser = undefined
        return result
      }
      case 'retain':
        this.turn.writes.add(callId)
        if (!tab.background && !tab.continuation) return 'User tabs are always kept.'
        this.retention = op.status
        return 'retention: ' + op.status
      case 'show':
        this.turn.writes.add(callId)
        this.retention ??= 'deliverable'
        this.present()
        return 'requested display of the original tab'
      case 'handoff': {
        this.features.resetDocument()
        this.turn.writes.add(callId)
        this.retention ??= 'handoff'
        this.events.reset()
        this.data.dispose()
        this.browser = undefined
        const cancel = (): void => this.turn.stop.abort('interrupted')
        signal.addEventListener('abort', cancel, { once: true })
        try {
          await new Promise<void>((resolve) => {
            this.waiting = { id: randomUUID(), origin: new URL(tab.url).origin, resume: resolve }
            this.present()
          })
        } finally {
          signal.removeEventListener('abort', cancel)
        }
        signal.throwIfAborted()
        await this.turn.refreshPolicy(signal)
        const returned = this.current()
        if (!this.turn.allows(tab.url))
          throw new BrowserOperationError('navigation_denied: handoff authorization expired.')
        this.data.observe(returned, tab.url)
        return 'returned by user: request a fresh snapshot.'
      }
      default: {
        this.browser ??= new BrowserPage(
          this.current,
          !this.features.hasViewport && tab.background && !tab.visible ? tab.bounds : undefined,
          this.turn.writes,
          this.events.dialogs,
          {
            check: (url, signal) => this.turn.siteStatus?.assertTool(url, signal),
            allowed: (url) => this.turn.allows(url),
            request: (url, signal) => this.turn.authorize(url, signal, tab)
          }
        )
        if (op.action === 'waitForEvent' || op.action === 'downloadMedia') {
          if (!tab.visible || tab.view.detached?.visible === false)
            throw new BrowserOperationError('user_required: show the tab for confirmation.')
          const page = this.browser
          const event =
            op.action === 'waitForEvent'
              ? op
              : { action: 'downloadMedia' as const, timeoutMs: op.timeoutMs }
          return this.events.execute(event, this.current(), signal, (active, options) =>
            page.execute(
              op.action === 'waitForEvent' ? { action: 'click', ref: op.ref } : op,
              active,
              callId,
              {
                ...options,
                approveMedia: async (origin, active) => {
                  if (this.turn.siteStatus && origin !== new URL(url).origin)
                    await this.turn.siteStatus.assertTool(origin, active)
                  if (!this.turn.allows(origin)) await this.turn.authorize(origin, active, tab)
                  await this.turn.approveTransfer(origin, 'downloads', active)
                  requireSamePage()
                }
              }
            )
          )
        }
        const request =
          op.action === 'paste'
            ? {
                action: 'append' as const,
                ref: op.ref,
                text: await this.data.execute({ action: 'clipboardRead' }, signal)
              }
            : op
        if (op.action === 'paste' && (!request.text || request.text.length > 10000))
          throw new BrowserOperationError(
            'clipboard_unavailable: expected 1 to 10000 plain text characters.'
          )
        const input = isBrowserInput(request.action)
        // DOM edits and scrollIntoView work in the detached view. Attaching
        // it can disturb the foreground tab's focus on Linux.
        const dispatchesNativeInput =
          input &&
          !['append', 'fill', 'check', 'uncheck', 'select'].includes(request.action) &&
          (request.action !== 'scroll' ||
            request.deltaX !== undefined ||
            request.deltaY !== undefined)
        const unmount =
          !tab.visible && (dispatchesNativeInput || request.action === 'screenshot')
            ? tab.view.mountHiddenSurface?.()
            : undefined
        this.acceptsPopup = ['click', 'double_click', 'keypress'].includes(op.action)
        try {
          const page = this.browser
          const result = input
            ? await this.events.observe(contents, signal, (active) =>
                page.execute(request, active, callId)
              )
            : await page.execute(request, signal, callId)
          if (op.action === 'snapshot' && this.annotations.length && typeof result === 'string') {
            const notes = this.annotations.map(
              (note) =>
                'User annotation: ' +
                JSON.stringify(note.comment) +
                '\nSelected area (untrusted): ' +
                note.label +
                (note.screenshot ? '\nShared screenshot annotationId: ' + note.id : '')
            )
            return [...notes, result].join('\n')
          }
          return result
        } finally {
          this.acceptsPopup = false
          unmount?.()
        }
      }
    }
  }
}
