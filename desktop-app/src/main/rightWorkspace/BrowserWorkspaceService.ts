import { randomUUID } from 'node:crypto'
import type { DownloadItem, WebContents } from 'electron'
import type { BrowserSiteStatus } from '../browserUse/BrowserSiteStatus'
import type { BrowserPermissionStore } from './BrowserPermissionStore'
import type { BrowserTabControl } from './BrowserTabControl'
import type { BrowserFilePrompts } from '../browserUse/BrowserTabFiles'
import { BrowserConversation } from './BrowserConversation'
import type { BrowserSiteRules } from '../../shared/browserWorkspaceApi'
import {
  BrowserSitePolicy,
  accessRuleChanged,
  type BrowserPolicyReader
} from '../browserUse/BrowserSitePolicy'
import type { BrowserFeaturePolicy } from '../browserUse/BrowserFeaturePolicy'
import { BrowserOperationError } from '../../../vendors/browser-use'
import { BrowserActivity, type ConfirmHistory } from './BrowserActivity'
import {
  cancelBrowserSelection,
  captureBrowserSelection,
  maxBrowserSelections,
  pickBrowserSelection,
  reopenBrowserSelection
} from './browserAnnotation'
import {
  browserAnnotations,
  type BrowserReference,
  type BrowserTarget,
  type BrowserControl,
  type BrowserPermission,
  type BrowserSelection,
  BROWSER_WORKSPACE_BLANK_URL,
  BROWSER_WORKSPACE_API_VERSION,
  browserWorkspaceCreateRequestSchema,
  browserWorkspaceListRequestSchema,
  browserWorkspaceListResultSchema,
  browserWorkspaceNavigateRequestSchema,
  browserWorkspaceSetBoundsRequestSchema,
  browserWorkspaceViewRequestSchema,
  browserWorkspaceViewSnapshotSchema,
  isBrowserWorkspaceUrl,
  type BrowserWorkspaceBounds,
  type BrowserWorkspaceCreateRequest,
  type BrowserWorkspaceEvent,
  type BrowserWorkspaceListRequest,
  type BrowserWorkspaceListResult,
  type BrowserWorkspaceNavigateRequest,
  type BrowserWorkspaceSetBoundsRequest,
  type BrowserWorkspaceViewRequest,
  type BrowserWorkspaceViewSnapshot
} from '../../shared/browserWorkspaceApi'

export type BrowserWorkspaceViewAdapter = BrowserFilePrompts & {
  loadURL(url: string): Promise<void> | void
  setBounds(bounds: BrowserWorkspaceBounds): void
  mountHiddenSurface?(): (() => void) | undefined
  detachToWindow?(changed: () => void): void
  readonly detached?: {
    readonly visible: boolean
    readonly focused: boolean
    show(): void
    hide(): void
    dock(): void
  }
  goBack?(): void
  goForward?(): void
  reload?(): void
  stop?(): void
  destroy(): void
  isDestroyed(): boolean
  canGoBack?(): boolean
  canGoForward?(): boolean
  readonly contents?: WebContents
  getTitle?(): string
  getURL?(): string
  onPageMetadataChanged?(listener: () => void): void
  onDidStartLoading?(listener: () => void): void
  onDidFinishLoad?(listener: () => void): void
  onDidFailLoad?(listener: (error?: string) => void): void
  onFaviconUpdated?(listener: (faviconUrls: string[]) => void): void
}

export type BrowserWorkspaceHostAdapter = {
  features?: BrowserFeaturePolicy
  confirmHistory?: ConfirmHistory
  confirmSite?(
    origin: string,
    signal: AbortSignal,
    turnOnly: boolean,
    transfer?: 'downloads' | 'uploads'
  ): Promise<boolean>
  createView(input: {
    viewId: string
    bounds: BrowserWorkspaceBounds
    canNavigate(url: string): boolean
    openPopup(url: string): void
  }): BrowserWorkspaceViewAdapter
  attachView(view: BrowserWorkspaceViewAdapter): void
  detachView(view: BrowserWorkspaceViewAdapter): void
  openExternal(url: string): Promise<void> | void
}

export type BrowserWorkspaceServiceDependencies = {
  permissions?: Pick<BrowserPermissionStore, 'canAsk'> &
    Partial<Pick<BrowserPermissionStore, 'current' | 'directory'>>
  defaultDownloads?: () => string
  siteStatus?: BrowserSiteStatus
  host: BrowserWorkspaceHostAdapter
  readBrowserPolicy?: BrowserPolicyReader
  now?: () => Date
  createId?: () => string
  allowedProtocols?: readonly string[]
}

export type BrowserRecord = {
  agentId: string
  stopLoading(): void
  continuation?: boolean
  lastUsed?: number
  protectedUntil?: number
  downloads?: number
  tabId?: string
  background: boolean
  navigation: number
  control?: BrowserTabControl
  annotationBlocked?: boolean
  picking?: boolean
  selections?: Map<string, BrowserSelection>
  prompt?: {
    id: string
    origin: string
    permission: BrowserPermission
    settle(allow: boolean): void
  }
  permissions: Set<BrowserPermission>
  documentId?: string
  viewId: string
  workspaceId: string
  url: string
  bounds: BrowserWorkspaceBounds
  state: 'loading' | 'ready' | 'failed' | 'destroyed'
  visible: boolean
  error?: string
  faviconUrl?: string
  title?: string
  canGoBack: boolean
  canGoForward: boolean
  createdAt: string
  updatedAt: string
  view: BrowserWorkspaceViewAdapter
}

export class BrowserWorkspaceService {
  private readonly views = new Map<string, BrowserRecord>()
  // A turn may be waiting for its first page or for site consent. It still
  // belongs to the window and must be cancelled when the route goes away.
  private readonly activeTurns = new Map<
    string,
    { id: string; stop: AbortController; sites: Set<string>; policy: BrowserSitePolicy }
  >()
  private disposed = false
  private currentWorkspace?: string
  private hidden = false
  // Web notification/location grants are document-scoped. AI site consent follows
  // a conversation across its turns and is never stored in the browser profile.
  private readonly allowedSites = new Map<string, Set<string>>()
  private readonly listeners = new Set<(event: BrowserWorkspaceEvent) => void>()
  private nextId = 1
  readonly activity = new BrowserActivity()

  constructor(private readonly dependencies: BrowserWorkspaceServiceDependencies) {}

  onEvent(listener: (event: BrowserWorkspaceEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  create(input: BrowserWorkspaceCreateRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceCreateRequestSchema.parse(input)
    // Restoring a workspace can remount the tab before the renderer has
    // rebound its runtime handle. Do not load its initial URL a second time.
    if (request.tabId) {
      for (const record of this.views.values()) {
        if (
          record.workspaceId === request.workspaceId &&
          record.tabId === request.tabId &&
          !record.background &&
          !this.reconcileNativeLifecycle(record)
        )
          return this.snapshot(record)
      }
    }
    return this.createRecord(request, 'user')
  }

  private createRecord(
    request: BrowserWorkspaceCreateRequest,
    kind: 'user' | 'background'
  ): BrowserWorkspaceViewSnapshot {
    const url = request.url ?? BROWSER_WORKSPACE_BLANK_URL
    this.assertAllowedAppUrl(url)

    if (
      kind === 'user' &&
      this.currentWorkspace &&
      (this.hidden || request.workspaceId !== this.currentWorkspace)
    )
      throw new BrowserOperationError('browser_unavailable: workspace hidden.')
    const viewId = this.dependencies.createId?.() ?? `browser-${this.nextId++}`
    const view = this.dependencies.host.createView({
      viewId,
      bounds: request.bounds,
      openPopup: (url) => {
        const control = this.views.get(viewId)?.control
        if (control && this.isAllowedAppUrl(url) && control.allowsNavigation(url))
          control.turn.openPopup(url, control)
      },
      canNavigate: (url) =>
        this.isAllowedAppUrl(url) &&
        (this.views.get(viewId)?.control?.allowsNavigation(url) ?? true)
    })
    const timestamp = this.nowIso()
    const record: BrowserRecord = {
      agentId: randomUUID(),
      stopLoading: () => this.stopLoading(record),
      viewId,
      workspaceId: request.workspaceId,
      url,
      bounds: request.bounds,
      state: 'loading',
      visible: kind === 'user',
      background: kind === 'background',
      navigation: 0,
      permissions: new Set(),
      tabId: request.tabId,
      canGoBack: false,
      canGoForward: false,
      lastUsed: Date.parse(timestamp),
      createdAt: timestamp,
      updatedAt: timestamp,
      view
    }

    view.onPageMetadataChanged?.(() => {
      if (record.state !== 'ready') return
      const url = record.url
      this.refreshLiveMetadata(record)
      if (url !== record.url) {
        if (record.picking && record.view.contents) cancelBrowserSelection(record.view.contents)
        if (this.dependencies.siteStatus) void this.checkAnnotation(record)
      }
      this.emit({
        version: BROWSER_WORKSPACE_API_VERSION,
        type: 'updated',
        view: this.snapshot(record)
      })
    })
    view.onDidStartLoading?.(() => this.updateState(viewId, 'loading'))
    view.onDidFinishLoad?.(() => this.updateState(viewId, 'ready'))
    view.onDidFailLoad?.((error) => this.updateState(viewId, 'failed', error))
    view.onFaviconUpdated?.((faviconUrls) => this.updateFavicon(viewId, faviconUrls))

    this.views.set(viewId, record)
    // Even a hidden child can take keyboard focus on navigation.
    // Keep a new background view detached until the workspace actually shows it.
    if (record.visible) {
      view.setBounds(record.bounds)
      this.dependencies.host.attachView(view)
      this.loadUrl(record, url)
    }

    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'created', view: snapshot })
    if (record.visible) this.trimBackgroundViews()
    return snapshot
  }

  navigate(input: BrowserWorkspaceNavigateRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceNavigateRequestSchema.parse(input)
    this.assertAllowedAppUrl(request.url)
    const record = this.getLiveView(request.viewId)
    record.url = request.url
    record.state = 'loading'
    record.documentId = undefined
    record.updatedAt = this.nowIso()
    record.error = undefined
    this.loadUrl(record, request.url)
    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'updated', view: snapshot })
    return snapshot
  }

  setBounds(input: BrowserWorkspaceSetBoundsRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceSetBoundsRequestSchema.parse(input)
    const record = this.getView(request.viewId)
    if (record.state === 'destroyed') return this.snapshot(record)
    record.bounds = request.bounds
    record.updatedAt = this.nowIso()
    record.view.setBounds(this.renderBounds(record))
    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'updated', view: snapshot })
    return snapshot
  }

  goBack(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getLiveView(request.viewId)
    record.view.goBack?.()
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    return this.snapshot(record)
  }

  goForward(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getLiveView(request.viewId)
    record.view.goForward?.()
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    return this.snapshot(record)
  }

  reload(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getLiveView(request.viewId)
    record.state = 'loading'
    record.documentId = undefined
    record.error = undefined
    record.view.reload?.()
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    return this.snapshot(record)
  }

  stop(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    return this.stopLoading(this.getLiveView(request.viewId))
  }

  private stopLoading(record: BrowserRecord): BrowserWorkspaceViewSnapshot {
    record.view.stop?.()
    // A cancelled provisional navigation leaves the previous document in
    // Chromium without a did-finish-load. Only a fresh observation may use it.
    if (record.state === 'loading' && record.view.getURL) record.documentId = randomUUID()
    record.state = 'ready'
    record.error = undefined
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'updated', view: snapshot })
    return snapshot
  }

  show(
    input: BrowserWorkspaceViewRequest,
    bounds?: BrowserWorkspaceBounds
  ): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getView(request.viewId)
    if (record.state === 'destroyed') return this.snapshot(record)
    if (this.currentWorkspace && (this.hidden || record.workspaceId !== this.currentWorkspace))
      return this.snapshot(record)
    record.lastUsed = Date.parse(this.nowIso())
    record.protectedUntil = undefined
    if (bounds) record.bounds = bounds
    record.view.setBounds(record.bounds)
    if (!record.visible) this.dependencies.host.attachView(record.view)
    record.visible = true
    record.updatedAt = this.nowIso()
    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'updated', view: snapshot })
    return snapshot
  }

  hide(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getView(request.viewId)
    if (record.state === 'destroyed') return this.snapshot(record)
    record.visible = false
    record.prompt?.settle(false)
    record.updatedAt = this.nowIso()
    record.view.setBounds(this.renderBounds(record))
    const snapshot = this.snapshot(record)
    this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'updated', view: snapshot })
    return snapshot
  }

  destroy(input: BrowserWorkspaceViewRequest): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    return this.release(this.getView(request.viewId), 'destroyed')
  }

  private release(
    record: BrowserRecord,
    type: 'destroyed' | 'suspended'
  ): BrowserWorkspaceViewSnapshot {
    if (record.state !== 'destroyed') {
      this.refreshLiveMetadata(record)
      record.prompt?.settle(false)
      record.state = 'destroyed'
      record.selections = undefined
      record.control?.stop.abort()
      this.dependencies.host.detachView(record.view)
      record.view.destroy()
      record.visible = false
      record.updatedAt = this.nowIso()
      const snapshot = this.snapshot(record)
      this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type, view: snapshot })
      return snapshot
    }
    return this.snapshot(record)
  }

  list(input: BrowserWorkspaceListRequest): BrowserWorkspaceListResult {
    const request = browserWorkspaceListRequestSchema.parse(input)
    const views = [...this.views.values()]
      .filter((view) => !request.workspaceId || view.workspaceId === request.workspaceId)
      .map((view) => {
        this.refreshLiveMetadata(view)
        return this.snapshot(view)
      })

    return browserWorkspaceListResultSchema.parse({
      version: BROWSER_WORKSPACE_API_VERSION,
      views
    })
  }

  bindConversation(draftId: string, threadId: string): void {
    if (draftId === threadId) return
    const draft = 'conversation:' + draftId
    const thread = 'conversation:' + threadId
    if (this.currentWorkspace === draft) this.currentWorkspace = thread
    const route = this.activeTurns.get(draft)
    if (this.activeTurns.has(thread)) {
      route?.stop.abort('interrupted')
      return
    }
    if (route) {
      this.activeTurns.delete(draft)
      route.id = thread
      this.activeTurns.set(thread, route)
    }
    const sites = this.allowedSites.get(draft)
    if (sites) {
      this.allowedSites.delete(draft)
      this.allowedSites.set(thread, sites)
    }
    for (const record of this.views.values()) {
      if (record.workspaceId === draft) record.workspaceId = thread
    }
  }

  private readonly childTurns = new WeakMap<AbortSignal, BrowserConversation>()

  // The broker supplies a unique lifetime per confirmed child turn. A random
  // workspace never resolves a restored conversation, even for an identical ID.
  childTurn(lifetime: AbortSignal, parent: AbortSignal): BrowserConversation {
    lifetime.throwIfAborted()
    parent.throwIfAborted()
    const active = this.childTurns.get(lifetime)
    if (active) return active
    const turn = this.createTurn(randomUUID(), 'child')
    this.childTurns.set(lifetime, turn)
    const stop = AbortSignal.any([lifetime, parent])
    stop.addEventListener('abort', () => turn.stop.abort(), { once: true })
    return turn
  }

  beginTurn(conversationId: string, target?: BrowserTarget): BrowserConversation {
    return this.createTurn(conversationId, 'conversation', target)
  }

  private createTurn(
    conversationId: string,
    scope: 'child' | 'conversation',
    target?: BrowserTarget
  ): BrowserConversation {
    if (this.disposed) throw new BrowserOperationError('browser_unavailable: window closed.')
    const store = this.dependencies.permissions
    const policy = new BrowserSitePolicy(
      this.dependencies.readBrowserPolicy,
      store && 'current' in store ? () => store.current : undefined
    )
    // A lifecycle event creates a route for ordinary chat too. Only an
    // explicit browser reference needs permission before the first tool call.
    if (target) policy.checkEnabled()
    const inactive =
      scope === 'conversation' &&
      this.currentWorkspace &&
      (this.hidden || this.currentWorkspace !== 'conversation:' + conversationId)
    if (target && inactive)
      throw new BrowserOperationError('browser_unavailable: workspace hidden.')
    const route = {
      policy,
      id: 'conversation:' + conversationId,
      stop: new AbortController(),
      sites: new Set<string>()
    }
    let initial: BrowserRecord | undefined
    const workspaceId = (): string => route.id
    const open = (url: string): BrowserRecord => {
      route.stop.signal.throwIfAborted()
      if (!this.isAllowedAppUrl(url))
        throw new BrowserOperationError('navigation_denied: invalid URL.')
      const view = this.createRecord(
        {
          version: 1,
          workspaceId: workspaceId(),
          url,
          bounds: { x: 0, y: 0, width: 1024, height: 720 }
        },
        'background'
      )
      return this.getLiveView(view.viewId)
    }
    if (target && 'viewId' in target) initial = this.resolveRecord(conversationId, target)
    if (this.activeTurns.has(route.id))
      throw new BrowserOperationError('browser_busy: 此对话正由另一轮使用。')
    if (target && 'background' in target) initial = open(target.url)
    const publishSites = (changed: Set<string>): void => {
      if (!changed.size) return
      for (const view of this.views.values()) {
        if (
          view.workspaceId === workspaceId() &&
          view.state === 'ready' &&
          changed.has(new URL(view.url).origin)
        )
          this.publish(view)
      }
    }
    const grant = (origin: string): void => {
      if (policy.site(origin).turnOnly) {
        route.sites.add(origin)
        return
      }
      const key = workspaceId()
      const sites = this.allowedSites.get(key) ?? new Set<string>()
      sites.add(origin)
      this.allowedSites.set(key, sites)
    }
    // The user's explicit reference authorizes this origin, never redirect targets.
    let pendingOrigin = target ? new URL(target.url).origin : undefined
    const activate = (): void => {
      const key = workspaceId()
      const changed = new Set<string>()
      const saved = this.allowedSites.get(key)
      if (saved)
        for (const origin of saved) {
          if (policy.site(origin).turnOnly || !policy.permits(origin)) {
            saved.delete(origin)
            changed.add(origin)
          }
        }
      for (const origin of route.sites)
        if (!policy.permits(origin)) {
          route.sites.delete(origin)
          changed.add(origin)
        }
      if (
        pendingOrigin &&
        pendingOrigin !== 'null' &&
        !this.dependencies.siteStatus?.isRestricted(pendingOrigin) &&
        policy.permits(pendingOrigin) &&
        policy.site(pendingOrigin).saved.access === 'ask'
      ) {
        grant(pendingOrigin)
        changed.add(pendingOrigin)
      }
      pendingOrigin = undefined
      if (policy.read) publishSites(changed)
    }
    if (!policy.read) activate()
    const turn = new BrowserConversation(
      route.stop,
      {
        scope,
        siteStatus: this.dependencies.siteStatus,
        policy,
        activate,
        features: this.dependencies.host.features,
        canRequestHistory: () =>
          this.activity.canRequestHistory && !!this.dependencies.host.confirmHistory,
        history: (query, signal) =>
          this.activity.queryHistory(
            query,
            signal,
            this.dependencies.host.confirmHistory,
            (url) => !this.dependencies.siteStatus?.isRestricted(url) && policy.canDescribe(url)
          ),
        transfer: this.dependencies.host.confirmSite
          ? (origin, kind, signal) =>
              this.dependencies.host.confirmSite!(origin, signal, true, kind)
          : undefined,
        allowed: (origin) =>
          policy.site(origin).saved.access === 'allow' ||
          route.sites.has(origin) ||
          this.allowedSites.get(workspaceId())?.has(origin) === true,
        request: async (origin, signal, source) => {
          const document = source?.documentId
          const revision = source?.navigation
          const turnOnly = scope === 'child' || policy.site(origin).turnOnly
          const approved = await this.dependencies.host.confirmSite?.(origin, signal, turnOnly)
          signal.throwIfAborted()
          if (!approved) return false
          if (policy.read) {
            await policy.refresh(signal)
            activate()
          }
          policy.assert(origin)
          signal.throwIfAborted()
          if (
            source &&
            (source.documentId !== document ||
              source.navigation !== revision ||
              source.state === 'destroyed' ||
              source.view.isDestroyed())
          )
            throw new BrowserOperationError('document_changed: request a fresh snapshot.')
          if (turnOnly) route.sites.add(origin)
          else grant(origin)
          publishSites(new Set([origin]))
          return true
        },
        records: (refresh) => {
          const records: BrowserRecord[] = []
          for (const tab of this.views.values()) {
            if (tab.workspaceId !== workspaceId() || this.reconcileNativeLifecycle(tab)) continue
            if (refresh) this.refreshLiveMetadata(tab)
            records.push(tab)
          }
          return records
        },
        open,
        remove: (tab) => {
          this.destroy({ version: 1, viewId: tab.viewId })
          if (tab.background || tab.continuation) this.views.delete(tab.viewId)
        },
        publish: (tab, type) => this.publish(tab, type)
      },
      initial,
      target
    )
    this.activeTurns.set(route.id, route)
    route.stop.signal.addEventListener(
      'abort',
      () => {
        if (this.activeTurns.get(route.id) !== route) return
        this.activeTurns.delete(route.id)
        publishSites(route.sites)
        route.sites.clear()
        if (scope === 'child') this.allowedSites.delete(route.id)
      },
      { once: true }
    )
    // A hidden conversation can keep streaming. Only the browser authority ends.
    if (inactive) route.stop.abort('interrupted')
    return turn
  }

  private publish(
    record: BrowserRecord,
    type: 'updated' | 'present' | 'retained' | 'conceal' = 'updated'
  ): void {
    if (type === 'present' || type === 'retained') record.tabId ??= 'browser:' + randomUUID()
    this.emit({ version: 1, type, view: this.snapshot(record) })
  }

  // The containing service belongs to the sending window. Only this closure may
  // reach the native document, even if focus or the draft's thread id changes.
  private resolveRecord(conversationId: string, reference: BrowserReference): BrowserRecord {
    const record = this.views.get(reference.viewId)
    if (record) this.refreshLiveMetadata(record)
    if (
      !record ||
      record.workspaceId !== `conversation:${conversationId}` ||
      record.url !== reference.url ||
      record.title !== reference.title ||
      record.documentId !== reference.documentId ||
      browserAnnotations(reference).some((note) => {
        const selection = record.selections?.get(note.id)
        return selection?.label !== note.label || (note.screenshot && !selection?.previewUrl)
      }) ||
      record.state !== 'ready'
    ) {
      throw new Error('浏览器标签页引用已失效，请在原对话重新引用页面。')
    }
    return record
  }

  setWorkspaceVisibility(workspaceId: string, visible: boolean): void {
    if (this.currentWorkspace && this.currentWorkspace !== workspaceId)
      this.leaveWorkspace(this.currentWorkspace)
    this.currentWorkspace = workspaceId
    this.hidden = !visible
    if (!visible) this.concealWorkspace(workspaceId)
    else this.trimBackgroundViews()
  }

  private concealWorkspace(workspaceId: string): void {
    this.activeTurns.get(workspaceId)?.stop.abort('interrupted')
    this.allowedSites.delete(workspaceId)
    for (const record of this.views.values()) {
      if (record.workspaceId !== workspaceId || record.state === 'destroyed') continue
      record.permissions.clear()
      record.prompt?.settle(false)
      if (record.visible) this.hide({ version: 1, viewId: record.viewId })
    }
  }

  // Leaving a conversation keeps its native documents. Archive and window
  // teardown still destroy them unconditionally.
  leaveWorkspace(workspaceId: string): void {
    this.concealWorkspace(workspaceId)
    if (this.currentWorkspace === workspaceId) this.currentWorkspace = undefined
    let selected: BrowserRecord | undefined
    for (const record of this.views.values()) {
      if (record.workspaceId !== workspaceId || record.state === 'destroyed' || !record.tabId)
        continue
      if (!selected || (record.lastUsed ?? 0) >= (selected.lastUsed ?? 0)) selected = record
    }
    if (selected) selected.protectedUntil = Date.parse(this.nowIso()) + 30 * 60_000
    this.trimBackgroundViews()
  }

  private trimBackgroundViews(): void {
    const hidden = [...this.views.values()].filter((r) => !r.visible && r.state !== 'destroyed')
    if (hidden.length <= 32) return
    const now = Date.parse(this.nowIso())
    const priority = (r: BrowserRecord): number =>
      r.workspaceId === this.currentWorkspace ? 2 : r.protectedUntil ? 1 : 0
    const eligible = hidden
      .filter((r) => {
        const contents = r.view.contents
        return (
          r.tabId &&
          !r.background &&
          !r.control &&
          !r.downloads &&
          !r.view.detached &&
          !(this.hidden && r.workspaceId === this.currentWorkspace) &&
          (r.protectedUntil ?? 0) <= now &&
          r.state !== 'loading' &&
          !r.view.isDestroyed() &&
          !contents?.isLoading?.() &&
          !contents?.isCurrentlyAudible?.() &&
          !contents?.isBeingCaptured?.()
        )
      })
      .sort((a, b) => priority(a) - priority(b) || (a.lastUsed ?? 0) - (b.lastUsed ?? 0))
    for (const record of eligible.slice(0, hidden.length - 32)) {
      this.release(record, 'suspended')
      this.views.delete(record.viewId)
    }
  }

  disposeWorkspace(workspaceId: string): void {
    this.activeTurns.get(workspaceId)?.stop.abort('interrupted')
    this.allowedSites.delete(workspaceId)
    for (const view of this.views.values()) {
      if (view.workspaceId === workspaceId && view.state !== 'destroyed') {
        this.destroy({ version: BROWSER_WORKSPACE_API_VERSION, viewId: view.viewId })
      }
    }
  }

  dispose(): void {
    this.disposed = true
    for (const route of this.activeTurns.values()) route.stop.abort('interrupted')
    for (const view of this.views.values()) {
      if (view.state !== 'destroyed') {
        this.destroy({ version: BROWSER_WORKSPACE_API_VERSION, viewId: view.viewId })
      }
    }
    this.allowedSites.clear()
    this.activity.dispose()
    this.listeners.clear()
  }

  handleWindowOpen(url: string): { action: 'allow' | 'deny' } {
    if (isExternalHttpsUrl(url)) void this.dependencies.host.openExternal(url)
    return { action: 'deny' }
  }

  private visibleDocument(contents: WebContents): BrowserRecord | undefined {
    for (const record of this.views.values()) {
      if (
        record.view.contents === contents &&
        record.visible &&
        (record.view.detached?.visible ?? true) &&
        record.state === 'ready' &&
        record.documentId &&
        !record.view.isDestroyed()
      )
        return record
    }
    return undefined
  }

  download(contents: WebContents, item: DownloadItem): boolean {
    const tab = this.visibleDocument(contents)
    if (!tab) return false
    const folder =
      this.dependencies.permissions?.directory ?? this.dependencies.defaultDownloads?.()
    const manual = this.dependencies.permissions?.current?.preferences.askLocation
      ? undefined
      : folder
    if (tab.control && !tab.control.handoffId) {
      const control = tab.control
      if (control.events.mediaPending) {
        if (!control.turn.allows(tab.url)) return false
        return control.events.download(item, () => this.trackDownload(tab, item, folder))
      }
      const origin = new URL(tab.url).origin
      const chain = item.getURLChain()
      if (
        !tab.control.turn.allows(tab.url) ||
        !chain.length ||
        chain.some((address) => {
          const url = URL.parse(address)
          return (
            !url ||
            !/^(https?|blob):$/.test(url.protocol) ||
            url.origin !== origin ||
            !!url.username ||
            !!url.password
          )
        })
      )
        return false
      return tab.control.events.download(item, () => this.trackDownload(tab, item, manual))
    }
    return this.trackDownload(tab, item, manual)
  }

  private trackDownload(tab: BrowserRecord, item: DownloadItem, folder?: string): boolean {
    if (!this.activity.download(item, folder)) return false
    tab.downloads = (tab.downloads ?? 0) + 1
    item.once('done', () => {
      tab.downloads = (tab.downloads ?? 1) - 1
    })
    return true
  }

  checkPermission(contents: WebContents, origin: string, permission: BrowserPermission): boolean {
    const tab = this.visibleDocument(contents)
    return (
      !!tab &&
      tab.permissions.has(permission) &&
      new URL(tab.url).origin === origin &&
      this.canAsk(origin, permission)
    )
  }

  private canAsk(origin: string, permission: BrowserPermission): boolean {
    return this.dependencies.permissions?.canAsk(origin, permission) ?? true
  }

  applyPermissionRules(previous?: BrowserSiteRules): void {
    const next = this.dependencies.permissions?.current
    if (previous && next) {
      const off = previous.preferences.enabled && !next.preferences.enabled
      const accessChanged = (origin: string): boolean =>
        off || accessRuleChanged(previous, next, origin)
      for (const sites of this.allowedSites.values())
        for (const origin of sites) if (accessChanged(origin)) sites.delete(origin)
      for (const route of this.activeTurns.values())
        if (off || route.policy.invalidatePermissions(previous, next))
          route.stop.abort('interrupted')
      for (const tab of this.views.values()) {
        if (tab.state !== 'ready' || tab.url === 'about:blank') continue
        const origin = new URL(tab.url).origin
        if (accessChanged(origin)) {
          this.publish(tab)
          void this.checkAnnotation(tab)
        }
      }
    }
    for (const tab of this.views.values()) {
      if (tab.state !== 'ready') continue
      const origin = new URL(tab.url).origin
      for (const p of tab.permissions)
        if (!this.canAsk(origin, p)) {
          tab.permissions.delete(p)
          this.publish(tab)
        }
      if (tab.prompt && !this.canAsk(origin, tab.prompt.permission)) tab.prompt.settle(false)
    }
  }

  dismissPrompts(): void {
    for (const tab of this.views.values()) tab.prompt?.settle(false)
  }

  requestPermission(
    contents: WebContents,
    origin: string,
    permission: BrowserPermission,
    callback: (allow: boolean) => void
  ): boolean {
    const tab = this.visibleDocument(contents)
    if (!tab || tab.prompt || origin.length > 2048 || new URL(tab.url).origin !== origin)
      return false
    if (!this.canAsk(origin, permission)) {
      callback(false)
      return true
    }
    if (tab.permissions.has(permission)) {
      callback(true)
      return true
    }
    const id = randomUUID()
    const timer = setTimeout(() => tab.prompt?.settle(false), 30_000)
    tab.prompt = {
      id,
      origin,
      permission,
      settle: (allow) => {
        if (tab.prompt?.id !== id) return
        clearTimeout(timer)
        tab.prompt = undefined
        const approved = allow && this.canAsk(origin, permission)
        if (approved) tab.permissions.add(permission)
        callback(approved)
        this.publish(tab)
      }
    }
    this.publish(tab)
    return true
  }

  private async checkAnnotation(tab: BrowserRecord): Promise<void> {
    const status = this.dependencies.siteStatus
    const { url, documentId } = tab
    if (!status || !documentId || url === 'about:blank') return
    const blocked = (await status.check(url, 'annotation')) === 'restricted'
    if (
      tab.state !== 'ready' ||
      tab.documentId !== documentId ||
      tab.url !== url ||
      tab.view.isDestroyed() ||
      (tab.view.getURL && tab.view.getURL() !== url)
    )
      return
    if (blocked) tab.selections?.clear()
    if (blocked && tab.picking && tab.view.contents) cancelBrowserSelection(tab.view.contents)
    if (!!tab.annotationBlocked === blocked) return
    tab.annotationBlocked = blocked
    this.publish(tab)
  }

  async control({
    viewId,
    documentId,
    command
  }: BrowserControl): Promise<BrowserSelection | undefined> {
    const tab = this.getLiveView(viewId)
    const check = (): void => {
      if (
        (!tab.visible && command.action !== 'reopen') ||
        tab.state !== 'ready' ||
        tab.documentId !== documentId ||
        tab.view.isDestroyed()
      )
        throw new Error('原页面或选区已失效，请重新选择。')
    }
    check()
    switch (command.action) {
      case 'detach': {
        if (!tab.view.detachToWindow || tab.view.detached) throw new Error('无法分离此标签页。')
        tab.prompt?.settle(false)
        tab.view.detachToWindow(() => {
          if (this.reconcileNativeLifecycle(tab)) return
          // A prompt cannot follow a move or a concealed window.
          tab.prompt?.settle(false)
          if (!tab.view.detached) {
            tab.view.setBounds(this.renderBounds(tab))
            if (tab.visible) this.dependencies.host.attachView(tab.view)
          }
          this.publish(tab)
        })
        return
      }
      case 'dock':
        tab.view.detached?.dock()
        return
      case 'resume':
        if (!tab.control) throw new Error('本轮操作已结束。')
        tab.control.resume(command.id)
        break
      case 'release':
        tab.control?.turn.stop.abort('interrupted')
        return
      case 'revokeSite': {
        const origin = new URL(tab.url).origin
        this.allowedSites.get(tab.workspaceId)?.delete(origin)
        const active = this.activeTurns.get(tab.workspaceId)
        active?.sites.delete(origin)
        // A pending decision or an embedded document can belong to another
        // top-level page. End that route before accepting any later reply.
        active?.stop.abort('interrupted')
        for (const peer of this.views.values()) {
          if (
            peer.workspaceId !== tab.workspaceId ||
            peer.state === 'destroyed' ||
            new URL(peer.url).origin !== origin
          )
            continue
          peer.control?.turn.stop.abort('interrupted')
          if (!this.reconcileNativeLifecycle(peer)) this.publish(peer)
        }
        return
      }
      case 'permission':
        if (
          tab.prompt?.id !== command.id ||
          tab.prompt.origin !== new URL(tab.url).origin ||
          tab.view.detached?.visible === false
        )
          throw new Error('站点权限请求已失效。')
        tab.prompt.settle(command.allow)
        return
      case 'revoke':
        tab.permissions.delete(command.permission)
        break
      case 'discardScreenshot': {
        const selection = tab.selections?.get(command.id)
        if (selection) delete selection.previewUrl
        return
      }
      case 'annotate':
      case 'reopen': {
        const owner = tab.workspaceId
        const url = tab.url
        const current = (): WebContents => {
          check()
          if (tab.annotationBlocked) throw new Error('site_status_blocked: 此站点不支持批注。')
          if (
            tab.url !== url ||
            (tab.view.getURL && tab.view.getURL() !== url) ||
            !tab.view.contents ||
            tab.control ||
            tab.workspaceId !== owner ||
            tab.url === 'about:blank' ||
            (command.action === 'annotate' && tab.view.detached?.visible === false)
          )
            throw new Error('页面正在使用或已切换，请稍后重试。')
          return tab.view.contents
        }
        if (this.dependencies.siteStatus) await this.checkAnnotation(tab)
        current()
        if (this.dependencies.readBrowserPolicy) {
          const policy = new BrowserSitePolicy(this.dependencies.readBrowserPolicy)
          await policy.refresh(AbortSignal.timeout(10000))
          policy.assert(url)
          current()
        }
        if (command.action === 'reopen') {
          const selection = tab.selections?.get(command.id)
          if (!selection) throw new Error('原选区已失效，请重新选择。')
          await reopenBrowserSelection(current(), selection.id)
          current()
          this.publish(tab, 'present')
          return { id: selection.id, label: selection.label }
        }
        if (tab.picking) throw new Error('请先结束当前批注。')
        tab.picking = true
        let result: Awaited<ReturnType<typeof pickBrowserSelection>>
        try {
          result = await pickBrowserSelection(current())
        } finally {
          tab.picking = false
        }
        if (
          result &&
          command.screenshot &&
          (this.dependencies.permissions?.current?.preferences.screenshots !== 'drag' ||
            result.dragged)
        )
          Object.assign(result, await captureBrowserSelection(current, result.id))
        current()
        if (result) {
          const selections = (tab.selections ??= new Map())
          if (selections.size >= maxBrowserSelections)
            selections.delete(selections.keys().next().value!)
          selections.set(result.id, result)
        }
        return result
      }
    }
    if (tab.state !== 'destroyed') this.publish(tab)
    return undefined
  }

  private getLiveView(viewId: string): BrowserRecord {
    const record = this.getView(viewId)
    if (record.state === 'destroyed') throw new Error('Browser view has been destroyed')
    return record
  }

  private getView(viewId: string): BrowserRecord {
    const record = this.views.get(viewId)
    if (!record) throw new Error(`Unknown browser view: ${viewId}`)
    this.reconcileNativeLifecycle(record)
    return record
  }

  private updateState(viewId: string, state: BrowserRecord['state'], error?: string): void {
    const record = this.views.get(viewId)
    if (!record || record.state === 'destroyed') return
    if (state === 'loading') {
      record.navigation++
      record.control?.onNavigation()
    }
    record.prompt?.settle(false)
    record.permissions.clear()
    record.selections = undefined
    record.state = state
    record.annotationBlocked = undefined
    record.documentId = state === 'ready' ? randomUUID() : undefined
    record.error = state === 'failed' ? (error ?? 'The page could not be loaded.') : undefined
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    if (record.documentId && !record.background && this.dependencies.siteStatus)
      void this.checkAnnotation(record)
    if (record.documentId && record.visible && !record.control?.handoffId)
      this.activity.visit(record.url, record.title)
    this.publish(record)
  }

  private updateFavicon(viewId: string, faviconUrls: string[]): void {
    const record = this.views.get(viewId)
    if (!record || record.state === 'destroyed') return
    record.faviconUrl = faviconUrls.find(isExternalHttpsUrl)
    record.updatedAt = this.nowIso()
    this.emit({
      version: BROWSER_WORKSPACE_API_VERSION,
      type: 'updated',
      view: this.snapshot(record)
    })
  }

  private loadUrl(record: BrowserRecord, url: string): void {
    const pending = record.view.loadURL(url)
    const navigation = record.navigation
    void Promise.resolve(pending).catch((cause: unknown) => {
      if (record.state !== 'loading' || record.navigation !== navigation) return
      this.updateState(
        record.viewId,
        'failed',
        cause instanceof Error ? cause.message : 'The page could not be loaded.'
      )
    })
  }

  private renderBounds(record: BrowserRecord): BrowserWorkspaceBounds {
    return record.visible ? record.bounds : { ...record.bounds, height: 0 }
  }

  private snapshot(record: BrowserRecord): BrowserWorkspaceViewSnapshot {
    return browserWorkspaceViewSnapshotSchema.parse({
      viewId: record.viewId,
      tabId: record.tabId,
      controlled: !!record.control,
      operating: record.control?.operating,
      siteAllowed:
        this.activeTurns.get(record.workspaceId)?.sites.has(new URL(record.url).origin) ||
        this.allowedSites.get(record.workspaceId)?.has(new URL(record.url).origin),
      handoffId: record.control?.handoffId,
      prompt: record.prompt
        ? {
            id: record.prompt.id,
            origin: record.prompt.origin,
            permission: record.prompt.permission
          }
        : undefined,
      annotationBlocked: record.annotationBlocked,
      permissions: [...record.permissions],
      documentId: record.state === 'ready' ? record.documentId : undefined,
      workspaceId: record.workspaceId,
      url: record.url,
      title: record.title,
      faviconUrl: record.faviconUrl,
      error: record.error,
      state: record.state,
      loading: record.state === 'loading',
      visible: record.visible,
      detached: !!record.view.detached,
      bounds: record.bounds,
      canGoBack: record.canGoBack,
      canGoForward: record.canGoForward,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    })
  }

  private refreshLiveMetadata(record: BrowserRecord): void {
    if (this.reconcileNativeLifecycle(record)) return
    if (record.state === 'ready' && record.view.getURL) {
      const url = record.view.getURL()
      if (url.length <= 32_768 && this.isAllowedAppUrl(url)) record.url = url
      else record.documentId = undefined
    }
    record.title = record.view.getTitle?.().slice(0, 4096) || undefined
    record.canGoBack = record.view.canGoBack?.() ?? false
    record.canGoForward = record.view.canGoForward?.() ?? false
  }

  private reconcileNativeLifecycle(record: BrowserRecord): boolean {
    if (record.state === 'destroyed') return true
    if (!record.view.isDestroyed()) return false
    record.state = 'destroyed'
    record.selections = undefined
    record.prompt?.settle(false)
    record.control?.stop.abort()
    record.visible = false
    record.updatedAt = this.nowIso()
    return true
  }

  private assertAllowedAppUrl(url: string): void {
    if (!this.isAllowedAppUrl(url)) throw new Error(`Blocked browser workspace URL: ${url}`)
  }

  private isAllowedAppUrl(url: string): boolean {
    if (!isBrowserWorkspaceUrl(url)) return false
    if (url === BROWSER_WORKSPACE_BLANK_URL) return true
    const allowed = this.dependencies.allowedProtocols ?? ['http:', 'https:']
    return allowed.includes(new URL(url).protocol)
  }

  private emit(event: BrowserWorkspaceEvent): void {
    for (const listener of this.listeners) listener(event)
  }

  private nowIso(): string {
    return (this.dependencies.now ?? (() => new Date()))().toISOString()
  }
}

function isExternalHttpsUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'https:'
  } catch {
    return false
  }
}
