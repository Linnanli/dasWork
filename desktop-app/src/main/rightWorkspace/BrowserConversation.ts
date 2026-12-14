import { BrowserOperationError, type BrowserPage } from '../../../vendors/browser-use'
import type { BrowserTarget } from '../../shared/browserWorkspaceApi'
import type { BrowserAction, BrowserTurn } from '../browserUse/browserTool'
import { BrowserTabControl } from './BrowserTabControl'
import type { HistoryRequest } from './BrowserActivity'
import type { BrowserRecord } from './BrowserWorkspaceService'

type Host = {
  canRequestHistory(): boolean
  history(query: HistoryRequest, signal: AbortSignal): Promise<string>
  allowed(origin: string): boolean
  request(origin: string, signal: AbortSignal, source?: BrowserRecord): Promise<boolean>
  records(refresh?: boolean): BrowserRecord[]
  open(url: string): BrowserRecord
  remove(tab: BrowserRecord): void
  publish(tab: BrowserRecord, event?: 'present' | 'retained' | 'conceal'): void
}

// Selection is local to a native turn. The workspace is the only owner of live tabs.
export class BrowserConversation implements BrowserTurn {
  readonly stop = new AbortController()
  readonly writes = new Set<string>()
  private selected?: BrowserRecord
  private busy = false
  private readonly denied = new Set<string>()
  private viewport?: Extract<BrowserAction, { action: 'viewport' }>
  private revealNext = false

  constructor(
    private readonly host: Host,
    initial?: BrowserRecord,
    target?: BrowserTarget
  ) {
    if (initial) this.select(initial, target)
    this.stop.signal.addEventListener(
      'abort',
      () => {
        const interrupted = this.stop.signal.reason === 'interrupted'
        for (const tab of host.records()) {
          if (tab.control?.turn === this) tab.control.stop.abort()
          else if (!interrupted && tab.continuation && !tab.control) host.remove(tab)
        }
      },
      { once: true }
    )
  }

  allows(url: string): boolean {
    return url === 'about:blank' || this.host.allowed(new URL(url).origin)
  }

  async authorize(url: string, signal: AbortSignal, source?: BrowserRecord): Promise<void> {
    const origin = new URL(url).origin
    const active = AbortSignal.any([this.stop.signal, signal])
    active.throwIfAborted()
    if (this.denied.has(origin) || !(await this.host.request(origin, active, source))) {
      this.denied.add(origin)
      throw new BrowserOperationError('navigation_denied: site access was not approved.')
    }
    active.throwIfAborted()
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

  private describe(tab: BrowserRecord): object {
    return {
      tabId: tab.agentId,
      title: tab.title,
      url: tab.url,
      state: tab.state,
      selected: this.selected === tab,
      visible: tab.visible,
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
      () => this.host.publish(tab, 'present'),
      (status) => {
        if (tab.control !== control) return
        tab.control = undefined
        if (tab.state === 'destroyed') return
        if (tab.background || tab.continuation) {
          const interrupted = this.stop.signal.reason === 'interrupted'
          if (
            status === 'temporary' &&
            (!interrupted || (tab.background && !tab.documentId && !tab.visible))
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
      this.host.publish(old)
    }
    control.operating = true
    this.host.publish(tab)
    return control
  }

  openPopup(url: string, source: BrowserTabControl): void {
    if (this.stop.signal.aborted || source !== this.selected?.control || !source.acceptsPopup)
      return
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
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    if (this.writes.has(callId)) throw new BrowserOperationError('duplicate_call: do not replay.')
    this.busy = true
    try {
      switch (op.action) {
        case 'capabilities': {
          const browser = ['visibility', 'viewport']
          if (this.host.canRequestHistory()) browser.push('history')
          return JSON.stringify({ browser, tab: ['pageAssets'] })
        }
        case 'history':
          this.writes.add(callId)
          return await this.host.history(op, AbortSignal.any([signal, this.stop.signal]))
        case 'list':
          return JSON.stringify({ tabs: this.available().map((tab) => this.describe(tab)) })
        case 'selected': {
          const tabs = this.available()
          const tab =
            tabs.find((tab) => tab.visible && !tab.control) ??
            tabs.find((tab) => tab === this.selected) ??
            tabs.find((tab) => tab.visible) ??
            tabs[0]
          return tab ? JSON.stringify(this.describe(tab)) : 'null'
        }
        case 'new': {
          this.writes.add(callId)
          if (op.url && !this.allows(op.url)) await this.authorize(op.url, signal)
          const tab = this.host.open(op.url ?? 'about:blank')
          const control = this.select(tab)
          await control.start(signal)
          await this.applyPending(control, signal, callId)
          return JSON.stringify(this.describe(tab))
        }
        case 'selectTab': {
          const tab = this.available().find((record) => record.agentId === op.tabId)
          if (!tab) throw new BrowserOperationError('tab_not_found: list this conversation again.')
          this.writes.add(callId)
          const control = this.select(tab)
          await this.applyPending(control, signal, callId)
          return JSON.stringify(this.describe(tab))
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
        if (tab.visible) this.host.publish(tab, 'conceal')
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
