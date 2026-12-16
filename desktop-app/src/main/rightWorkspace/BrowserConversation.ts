import { BrowserOperationError, type BrowserPage } from '../../../vendors/browser-use'
import type { BrowserTarget } from '../../shared/browserWorkspaceApi'
import type { BrowserAction, BrowserTurn } from '../browserUse/browserTool'
import type { BrowserSessionClipboard } from '../browserUse/BrowserTabData'
import { BrowserTabControl } from './BrowserTabControl'
import { describeCapabilities, type BrowserFeaturePolicy } from '../browserUse/BrowserFeaturePolicy'
import type { HistoryRequest } from './BrowserActivity'
import type { BrowserRecord } from './BrowserWorkspaceService'

import type { BrowserSitePolicy } from '../browserUse/BrowserSitePolicy'

import type { BrowserSiteStatus } from '../browserUse/BrowserSiteStatus'

type Host = {
  siteStatus?: BrowserSiteStatus
  scope: 'child' | 'conversation'
  policy: BrowserSitePolicy
  activate(): void
  features?: BrowserFeaturePolicy
  canRequestHistory(): boolean
  history(query: HistoryRequest, signal: AbortSignal): Promise<string>
  transfer?(origin: string, kind: 'uploads' | 'downloads', signal: AbortSignal): Promise<boolean>
  allowed(origin: string): boolean
  request(origin: string, signal: AbortSignal, source?: BrowserRecord): Promise<boolean>
  records(refresh?: boolean): BrowserRecord[]
  open(url: string): BrowserRecord
  remove(tab: BrowserRecord): void
  publish(tab: BrowserRecord, event?: 'present' | 'retained' | 'conceal'): void
}

// Selection is local to a native turn. The workspace is the only owner of live tabs.
export class BrowserConversation implements BrowserTurn {
  readonly writes = new Set<string>()
  readonly clipboard: BrowserSessionClipboard = new Map()
  private selected?: BrowserRecord
  private busy = false
  private readonly denied = new Set<string>()
  private viewport?: Extract<BrowserAction, { action: 'viewport' }>
  private revealNext = false

  constructor(
    readonly stop: AbortController,
    private readonly host: Host,
    initial?: BrowserRecord,
    target?: BrowserTarget
  ) {
    if (initial) this.select(initial, target)
    this.stop.signal.addEventListener(
      'abort',
      () => {
        this.clipboard.clear()
        const interrupted = this.stop.signal.reason === 'interrupted'
        for (const tab of host.records()) {
          if (tab.control?.turn === this) tab.control.stop.abort()
          else if (!interrupted && tab.continuation && !tab.control) host.remove(tab)
        }
      },
      { once: true }
    )
  }

  get siteStatus(): BrowserSiteStatus | undefined {
    return this.host.siteStatus
  }

  get features(): BrowserFeaturePolicy | undefined {
    const features = this.host.features
    if (!features) return undefined
    return {
      enabled: (feature) =>
        this.host.policy.enabled(feature) &&
        features.enabled(feature) &&
        (feature !== 'cdp' ||
          !this.selected?.url.startsWith('http') ||
          this.host.policy.site(new URL(this.selected.url).origin).cdp),
      confirm: async (request, signal) => {
        const origin =
          request.action === 'pageAssets'
            ? (request.resourceOrigin ?? request.origin)
            : request.origin
        if (!this.host.policy.permits(origin)) return false
        await this.siteStatus?.assertTool(origin, signal)
        if (request.action === 'pageAssets' && !this.host.policy.site(origin).downloads)
          return false
        if (!(await features.confirm(request, signal))) return false
        await this.refreshPolicy(signal)
        return (
          !this.siteStatus?.isRestricted(origin) &&
          this.policy.permits(origin) &&
          (request.action !== 'pageAssets' ||
            (this.policy.site(origin).downloads && this.policy.site(request.origin).downloads))
        )
      }
    }
  }

  get policy(): BrowserSitePolicy {
    return this.host.policy
  }

  // The policy is a turn snapshot. Renew it after handing control to
  // the user, before resuming access or committing an approved action.
  async refreshPolicy(signal: AbortSignal): Promise<void> {
    if (!this.policy.read) return
    await this.policy.refresh(AbortSignal.any([signal, this.stop.signal]))
    this.host.activate()
  }

  allows(url: string): boolean {
    return (
      !this.stop.signal.aborted &&
      (url === 'about:blank' ||
        (!this.siteStatus?.isRestricted(url) &&
          this.policy.permits(url) &&
          this.host.allowed(new URL(url).origin)))
    )
  }

  async authorize(url: string, signal: AbortSignal, source?: BrowserRecord): Promise<void> {
    this.policy.assert(url)
    if (this.siteStatus?.isRestricted(url))
      throw new BrowserOperationError('site_status_blocked: restricted site.')
    const origin = new URL(url).origin
    const active = AbortSignal.any([this.stop.signal, signal])
    active.throwIfAborted()
    if (this.denied.has(origin) || !(await this.host.request(origin, active, source))) {
      this.denied.add(origin)
      throw new BrowserOperationError('navigation_denied: site access was not approved.')
    }
    active.throwIfAborted()
  }

  async approveTransfer(
    url: string,
    kind: 'uploads' | 'downloads',
    signal: AbortSignal
  ): Promise<void> {
    this.policy.assert(url)
    if (this.siteStatus?.isRestricted(url))
      throw new BrowserOperationError('site_status_blocked: restricted site.')
    const origin = new URL(url).origin
    const site = this.policy.site(origin)
    if (!site[kind]) throw new BrowserOperationError('permission_denied: ' + kind)
    if (site.saved[kind] === 'allow') return
    if (!(await this.host.transfer?.(origin, kind, signal)))
      throw new BrowserOperationError('permission_denied: ' + kind)
    signal.throwIfAborted()
    await this.refreshPolicy(signal)
    if (!this.allows(url) || !this.policy.site(origin)[kind])
      throw new BrowserOperationError('permission_denied: ' + kind)
  }

  private available(): BrowserRecord[] {
    return this.host
      .records(true)
      .filter(
        (tab) =>
          (!tab.control || tab.control.turn === this) &&
          (tab.url !== 'about:blank' || tab.background)
      )
  }

  private async applyPending(
    control: BrowserTabControl,
    signal: AbortSignal,
    callId: string
  ): Promise<void> {
    if (this.viewport) {
      const viewport = this.viewport
      this.viewport = undefined
      await control.execute(viewport, signal, callId)
    }
    if (this.revealNext) {
      this.revealNext = false
      await control.execute({ action: 'show' }, signal, callId)
    }
  }

  private preferredTab(tabs: BrowserRecord[]): BrowserRecord | undefined {
    const active =
      tabs.find((tab) => tab.view.detached?.focused) ??
      tabs.find((tab) => tab.visible && !tab.view.detached)
    if (active && !active.control) return active
    return tabs.find((tab) => tab === this.selected) ?? active ?? tabs[0]
  }

  private async describe(tab: BrowserRecord, signal: AbortSignal): Promise<object> {
    const { url, documentId } = tab
    const status = await this.siteStatus?.check(url, 'tool')
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
    if (
      status === 'restricted' ||
      url !== tab.url ||
      documentId !== tab.documentId ||
      this.siteStatus?.isRestricted(url) ||
      !this.policy.canDescribe(url)
    )
      return { tabId: tab.agentId }
    return {
      tabId: tab.agentId,
      title: tab.title,
      url,
      state: tab.state,
      selected: this.selected === tab,
      visible: tab.view.detached?.visible ?? tab.visible,
      canGoBack: tab.canGoBack,
      canGoForward: tab.canGoForward
    }
  }

  private acquire(tab: BrowserRecord, target?: BrowserTarget): BrowserTabControl {
    if (tab.control) {
      if (tab.control.turn !== this)
        throw new BrowserOperationError('browser_busy: 此页面正由另一轮使用。')
      return tab.control
    }
    const control = new BrowserTabControl(
      this,
      tab,
      target,
      () => {
        tab.view.detached?.show()
        // Handoff still needs the trusted panel's return control.
        if (!tab.view.detached || tab.control?.handoffId) this.host.publish(tab, 'present')
      },
      (status) => {
        if (tab.control !== control) return
        tab.control = undefined
        if (tab.state === 'destroyed') return
        if (tab.background || tab.continuation) {
          const interrupted = this.stop.signal.reason === 'interrupted'
          if (
            this.host.scope === 'child' ||
            (status === 'temporary' &&
              (!interrupted || (tab.background && !tab.documentId && !tab.visible)))
          ) {
            this.host.remove(tab)
            return
          }
          const retained = tab.background && !tab.visible
          tab.background = false
          tab.continuation = status !== 'deliverable'
          if (retained) this.host.publish(tab, 'retained')
        }
        this.host.publish(tab)
      }
    )
    tab.control = control
    return control
  }

  private select(tab: BrowserRecord, target?: BrowserTarget): BrowserTabControl {
    const control = this.acquire(tab, target)
    const old = this.selected
    this.selected = tab
    if (old && old !== tab && old.control?.turn === this) {
      old.control.operating = false
      old.control.releaseDiagnostics()
      this.host.publish(old)
    }
    control.operating = true
    this.host.publish(tab)
    return control
  }

  openPopup(url: string, source: BrowserTabControl): void {
    if (this.stop.signal.aborted || source !== this.selected?.control || !source.acceptsPopup)
      return
    if (!this.policy.permits(url)) return
    const tab = this.host.open(url)
    const popup = this.acquire(tab, source.restrictOrigin ? { background: true, url } : undefined)
    // A popup is discoverable without switching the user's panel or the agent's selected tab.
    this.host.publish(tab)
    void popup.start(this.stop.signal).catch(() => {
      if (tab.control === popup) this.host.remove(tab)
    })
  }

  async execute(
    op: BrowserAction,
    signal: AbortSignal,
    callId: string
  ): ReturnType<BrowserPage['execute']> {
    signal.throwIfAborted()
    this.stop.signal.throwIfAborted()
    if (
      this.host.scope === 'child' &&
      ['show', 'hide', 'handoff', 'retain', 'history'].includes(op.action)
    )
      throw new BrowserOperationError(
        'permission_denied: child tasks may only work in the background.'
      )
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    if (this.writes.has(callId)) throw new BrowserOperationError('duplicate_call: do not replay.')
    this.busy = true
    try {
      // Load only when the first native browser call arrives. Ordinary chat
      // and manual browsing do not require a policy transport.
      this.policy.checkEnabled()
      if (!this.policy.ready) await this.refreshPolicy(signal)
      signal.throwIfAborted()
      this.stop.signal.throwIfAborted()
      switch (op.action) {
        case 'capabilities':
          return describeCapabilities(
            this.features,
            this.policy.history && this.host.canRequestHistory(),
            this.host.scope
          )
        // IAB validates the current route and trimmed name, with no persisted rename.
        case 'nameSession':
          return 'accepted'
        case 'history':
          if (!this.policy.history) throw new BrowserOperationError('permission_denied: history')
          this.writes.add(callId)
          return await this.host.history(op, AbortSignal.any([signal, this.stop.signal]))
        case 'list': {
          const tabs = this.available()
          const active = this.preferredTab(tabs)
          return JSON.stringify({
            tabs: await Promise.all(
              tabs.map(async (tab) => ({
                ...(await this.describe(tab, signal)),
                active: tab === active
              }))
            )
          })
        }
        case 'selected': {
          const tab = this.preferredTab(this.available())
          return tab ? JSON.stringify(await this.describe(tab, signal)) : 'null'
        }
        case 'new': {
          this.writes.add(callId)
          if (op.url && this.siteStatus)
            await this.siteStatus.assertTool(op.url, AbortSignal.any([signal, this.stop.signal]))
          if (op.url && !this.allows(op.url)) await this.authorize(op.url, signal)
          signal.throwIfAborted()
          this.stop.signal.throwIfAborted()
          if (op.url && !this.allows(op.url)) throw new BrowserOperationError('navigation_denied')
          const tab = this.host.open(op.url ?? 'about:blank')
          const control = this.select(tab)
          await control.start(signal)
          await this.applyPending(control, signal, callId)
          return JSON.stringify(await this.describe(tab, signal))
        }
        case 'selectTab': {
          const tab = this.available().find((record) => record.agentId === op.tabId)
          if (!tab) throw new BrowserOperationError('tab_not_found: list this conversation again.')
          this.writes.add(callId)
          const control = this.select(tab)
          await this.applyPending(control, signal, callId)
          return JSON.stringify(await this.describe(tab, signal))
        }
      }
      const tab = this.selected
      if (!tab && (op.action === 'viewport' || op.action === 'show' || op.action === 'hide')) {
        this.writes.add(callId)
        if (op.action === 'viewport') this.viewport = op.method === 'set' ? op : undefined
        else this.revealNext = op.action === 'show'
        return 'setting for next selected tab'
      }
      if (!tab?.control || tab.control.turn !== this)
        throw new BrowserOperationError('tab_not_selected: use list and selectTab, or new.')
      if (op.action === 'hide') {
        this.writes.add(callId)
        if (tab.view.detached) {
          // BaseWindow.hide() on macOS does not always emit the hide event.
          tab.prompt?.settle(false)
          tab.view.detached.hide()
        } else if (tab.visible) this.host.publish(tab, 'conceal')
        return 'requested concealment of the selected tab'
      }
      if (op.action === 'close') {
        this.writes.add(callId)
        this.selected = undefined
        this.host.remove(tab)
        return 'closed: select another tab explicitly.'
      }
      return await tab.control.execute(
        op,
        AbortSignal.any([signal, this.stop.signal, tab.control.stop.signal]),
        callId
      )
    } finally {
      this.busy = false
    }
  }
}
