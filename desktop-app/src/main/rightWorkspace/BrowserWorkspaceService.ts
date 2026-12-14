import { randomUUID } from 'node:crypto'
import type { DownloadItem, WebContents } from 'electron'
import type { BrowserTabControl } from './BrowserTabControl'
import { BrowserConversation } from './BrowserConversation'
import { BrowserOperationError } from '../../../vendors/browser-use'
import { BrowserActivity, type ConfirmHistory } from './BrowserActivity'
import {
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

export type BrowserWorkspaceViewAdapter = {
  loadURL(url: string): Promise<void> | void
  setBounds(bounds: BrowserWorkspaceBounds): void
  mountForCapture?(): (() => void) | undefined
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
  confirmHistory?: ConfirmHistory
  confirmSite?(origin: string, signal: AbortSignal): Promise<boolean>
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
  host: BrowserWorkspaceHostAdapter
  now?: () => Date
  createId?: () => string
  allowedProtocols?: readonly string[]
}

export type BrowserRecord = {
  agentId: string
  continuation?: boolean
  tabId?: string
  background: boolean
  navigation: number
  control?: BrowserTabControl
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
      createdAt: timestamp,
      updatedAt: timestamp,
      view
    }

    view.onPageMetadataChanged?.(() => {
      if (record.state !== 'ready') return
      this.refreshLiveMetadata(record)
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
    const record = this.getLiveView(request.viewId)
    record.view.stop?.()
    record.state = 'ready'
    record.error = undefined
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
    return this.snapshot(record)
  }

  show(
    input: BrowserWorkspaceViewRequest,
    bounds?: BrowserWorkspaceBounds
  ): BrowserWorkspaceViewSnapshot {
    const request = browserWorkspaceViewRequestSchema.parse(input)
    const record = this.getView(request.viewId)
    if (record.state === 'destroyed') return this.snapshot(record)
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
    const record = this.getView(request.viewId)
    if (record.state !== 'destroyed') {
      this.refreshLiveMetadata(record)
      record.prompt?.settle(false)
      record.state = 'destroyed'
      record.control?.stop.abort()
      this.dependencies.host.detachView(record.view)
      record.view.destroy()
      record.visible = false
      record.updatedAt = this.nowIso()
      const snapshot = this.snapshot(record)
      this.emit({ version: BROWSER_WORKSPACE_API_VERSION, type: 'destroyed', view: snapshot })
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
    const sites = this.allowedSites.get('conversation:' + draftId)
    if (sites && draftId !== threadId) {
      this.allowedSites.delete('conversation:' + draftId)
      this.allowedSites.set('conversation:' + threadId, sites)
    }
    for (const record of this.views.values()) {
      if (record.workspaceId === `conversation:${draftId}`) {
        record.workspaceId = `conversation:${threadId}`
      }
    }
  }

  beginTurn(conversationId: string, target?: BrowserTarget): BrowserConversation {
    // Draft binding changes the original record in place, including its workspace id.
    let initial: BrowserRecord | undefined
    const workspaceId = (): string => initial?.workspaceId ?? 'conversation:' + conversationId
    const open = (url: string): BrowserRecord => {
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
    if (target)
      initial =
        'background' in target ? open(target.url) : this.resolveRecord(conversationId, target)
    const grant = (origin: string): void => {
      const key = workspaceId()
      const sites = this.allowedSites.get(key) ?? new Set<string>()
      sites.add(origin)
      this.allowedSites.set(key, sites)
    }
    if (initial?.control) throw new Error('此页面正由另一轮使用。')
    // The user's explicit reference authorizes this origin, never redirect targets.
    if (target) grant(new URL(target.url).origin)
    return new BrowserConversation(
      {
        canRequestHistory: () =>
          this.activity.canRequestHistory && !!this.dependencies.host.confirmHistory,
        history: (query, signal) =>
          this.activity.queryHistory(query, signal, this.dependencies.host.confirmHistory),
        allowed: (origin) => this.allowedSites.get(workspaceId())?.has(origin) === true,
        request: async (origin, signal, source) => {
          const document = source?.documentId
          const revision = source?.navigation
          const approved = await this.dependencies.host.confirmSite?.(origin, signal)
          signal.throwIfAborted()
          if (!approved) return false
          if (
            source &&
            (source.documentId !== document ||
              source.navigation !== revision ||
              source.state === 'destroyed' ||
              source.view.isDestroyed())
          )
            throw new BrowserOperationError('document_changed: request a fresh snapshot.')
          grant(origin)
          for (const view of this.views.values()) {
            if (
              view.workspaceId === workspaceId() &&
              view.state === 'ready' &&
              new URL(view.url).origin === origin
            )
              this.publish(view)
          }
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
      browserAnnotations(reference).some(
        (note) => record.selections?.get(note.id)?.label !== note.label
      ) ||
      record.state !== 'ready'
    ) {
      throw new Error('浏览器标签页引用已失效，请在原对话重新引用页面。')
    }
    return record
  }

  disposeWorkspace(workspaceId: string): void {
    this.allowedSites.delete(workspaceId)
    for (const view of this.views.values()) {
      if (view.workspaceId === workspaceId && view.state !== 'destroyed') {
        view.control?.turn.stop.abort('interrupted')
        this.destroy({ version: BROWSER_WORKSPACE_API_VERSION, viewId: view.viewId })
      }
    }
  }

  dispose(): void {
    for (const view of this.views.values()) {
      if (view.state !== 'destroyed') {
        view.control?.turn.stop.abort('interrupted')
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
    if (tab.control && !tab.control.handoffId)
      return tab.control.events.download(item, () => this.activity.download(item))
    return this.activity.download(item)
  }

  checkPermission(contents: WebContents, origin: string, permission: BrowserPermission): boolean {
    const tab = this.visibleDocument(contents)
    return !!tab && tab.permissions.has(permission) && new URL(tab.url).origin === origin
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
        if (allow) tab.permissions.add(permission)
        callback(allow)
        this.publish(tab)
      }
    }
    this.publish(tab)
    return true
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
        if (tab.prompt?.id !== command.id || tab.prompt.origin !== new URL(tab.url).origin)
          throw new Error('站点权限请求已失效。')
        tab.prompt.settle(command.allow)
        return
      case 'revoke':
        tab.permissions.delete(command.permission)
        break
      case 'annotate':
      case 'reopen': {
        if (!tab.view.contents || tab.control) throw new Error('页面正在使用，请稍后重试。')
        if (command.action === 'reopen') {
          const selection = tab.selections?.get(command.id)
          if (!selection) throw new Error('原选区已失效，请重新选择。')
          await reopenBrowserSelection(tab.view.contents, selection.id)
          check()
          this.publish(tab, 'present')
          return selection
        }
        const result = await pickBrowserSelection(tab.view.contents)
        check()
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
    record.documentId = state === 'ready' ? randomUUID() : undefined
    record.error = state === 'failed' ? (error ?? 'The page could not be loaded.') : undefined
    record.updatedAt = this.nowIso()
    this.refreshLiveMetadata(record)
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
    void Promise.resolve(record.view.loadURL(url)).catch((cause: unknown) => {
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
      siteAllowed: this.allowedSites.get(record.workspaceId)?.has(new URL(record.url).origin),
      handoffId: record.control?.handoffId,
      prompt: record.prompt
        ? {
            id: record.prompt.id,
            origin: record.prompt.origin,
            permission: record.prompt.permission
          }
        : undefined,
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
