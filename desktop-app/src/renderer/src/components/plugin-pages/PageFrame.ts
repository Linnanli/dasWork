import {
  pageRequest,
  workbenchPluginThread,
  type PageReference,
  type PluginDocument,
  type PluginPagesApi
} from '../../../../shared/pluginPages'
import {
  clearPluginContext,
  hasPluginComposer,
  pluginConversationRequest
} from '../../composer/pluginConversation'
import { openPluginReview } from '../../composer/pluginReview'
import { PageSubscriptions } from './PageSubscriptions'

export type Mode = 'inline' | 'fullscreen'
export type PageStatus =
  | 'loading'
  | 'ready'
  | 'expanded'
  | 'updated'
  | 'unavailable'
  | 'revoked'
  | 'reopen'
  | 'resume'
export type PageHeader = { title?: string; collapse?: () => void }
export type PageSlot = {
  mode: Mode
  title?: string
  header?: (header: PageHeader) => void
  node: HTMLDivElement
  status: (status: PageStatus) => void
  expand: () => void
  close?: () => void
  open?: (ref: PageReference, title: string) => void
}
type RequestId = string | number
type PendingRequest = { controller: AbortController; requestId?: number }

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

class PageError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message)
  }
}

function messageFor(error: unknown): string {
  if (error instanceof PageError) return error.message
  const reason = error instanceof Error ? error.message : ''
  if (reason.includes('PLUGIN_TOOL_APPROVAL_REQUIRED'))
    return '当前策略要求确认，请通过对话调用此工具。'
  if (reason.includes('PLUGIN_THREAD_UNAVAILABLE')) return '请先恢复此对话。'
  if (reason.includes('PLUGIN_ACCOUNT_UNRESOLVED')) return '无法核实目标账号。'
  if (reason.includes('PLUGIN_INVALID_ARGUMENTS')) return '工具参数无效。'
  if (reason.includes('PLUGIN_FILE_READ_ONLY')) return '此文件仅允许查看。'
  if (reason.includes('PLUGIN_FILE_CHANGED')) return '文件已变更，请重新读取后再保存。'
  if (reason.includes('PLUGIN_SOURCE_UNAVAILABLE')) return '插件来源已变更，请重新打开页面。'
  if (reason.includes('PLUGIN_TOOL_UNAVAILABLE')) return '当前页面无法使用此工具。'
  return '当前无法完成此操作，请先核对操作结果。'
}

// Chromium supports same-document state-preserving moves ahead of our lib.dom.
// Reparenting with appendChild would reload the one-use URL and lose the form.
function moveFrame(iframe: HTMLIFrameElement, node: HTMLDivElement): void {
  if (iframe.parentNode === node) return
  if (!iframe.isConnected) node.appendChild(iframe)
  else
    (node as HTMLDivElement & { moveBefore(child: Node, ref: null): void }).moveBefore(iframe, null)
}

function lastInline(slots: Set<PageSlot>): PageSlot | undefined {
  let last: PageSlot | undefined
  for (const slot of slots) {
    if (slot.mode !== 'inline') continue
    if (!last || last.node.compareDocumentPosition(slot.node) & Node.DOCUMENT_POSITION_FOLLOWING)
      last = slot
  }
  return last
}

function inlineHeightLimit(): number {
  // Leave room for the turn header, follow-up text and composer when a
  // conversation scrolls to the end of a completed result.
  return Math.max(240, Math.min(800, Math.floor(window.innerHeight * 0.65)))
}

function pageTitle(title: unknown): string | undefined {
  if (typeof title !== 'string' || title.length > 200 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title))
    return
  return title.trim() || undefined
}

export class PageFrame {
  private readonly slots = new Set<PageSlot>()
  private active?: PageSlot
  private iframe?: HTMLIFrameElement
  private document?: PluginDocument
  private status: PageStatus = 'loading'
  private phase: 'initial' | 'initializing' | 'ready' = 'initial'
  private height = 240
  private timer?: number
  private readonly pending = new Map<RequestId, PendingRequest>()
  private nextRequestId = 0
  private readonly subscriptions = new PageSubscriptions()
  private enabled = true
  private generation = 0
  private hostActivity?: { active: boolean; expanded: boolean; ready?: Promise<void> }
  private resizeObserver?: ResizeObserver
  private contextObserver?: MutationObserver
  private lastContext?: string
  private widgetState?: unknown
  private unsubscribe?: () => void

  constructor(
    private readonly api: PluginPagesApi,
    private readonly threadId: string,
    private ref: PageReference,
    private readonly reuse?: (candidate: PageFrame, doc: PluginDocument) => boolean
  ) {}

  get empty(): boolean {
    return !this.slots.size
  }
  get failed(): boolean {
    return this.status === 'unavailable' || this.status === 'revoked'
  }
  get sessionKey(): string | undefined {
    return this.document?.sessionKey
  }

  // A matching key is issued by Main only after verifying both calls' authority.
  // Keep the original page handle and form. Pagination can attach older results last.
  adopt(candidate: PageFrame, doc: PluginDocument): void {
    const previous = lastInline(this.slots)
    for (const slot of candidate.slots) this.slots.add(slot)
    candidate.slots.clear()
    const latest = lastInline(this.slots)
    const update = latest ? previous !== latest : true
    if (update && this.document) {
      this.ref = candidate.ref
      this.document = {
        ...this.document,
        input: doc.input,
        result: doc.result,
        title: pageTitle(doc.title)
      }
    }
    this.place()
    if (update && this.phase === 'ready') this.notifyResult()
  }

  setVisible(visible: boolean): void {
    this.enabled = visible
    this.updateActivity()
    if (visible) this.scheduleLoad()
  }
  waitForUser(): void {
    this.status = 'reopen'
  }
  confirmOpen(): void {
    if (this.status !== 'reopen') return
    this.status = 'loading'
    this.place()
    this.scheduleLoad()
  }
  attach(slot: PageSlot): void {
    this.slots.add(slot)
    this.place()
    this.scheduleLoad()
  }
  private scheduleLoad(): void {
    if (this.status !== 'loading' || this.generation || this.empty) return
    // React can mount and immediately unmount a surface in Strict Mode.
    queueMicrotask(() => {
      if (!this.generation && this.enabled && !this.empty) void this.load(++this.generation)
    })
  }
  detach(slot: PageSlot, parking?: HTMLDivElement): void {
    this.slots.delete(slot)
    if (!this.empty) this.place()
    else if (parking) {
      this.active = undefined
      if (this.iframe) moveFrame(this.iframe, parking)
      this.updateActivity()
      this.disconnectObservers()
    } else this.release()
  }
  revoke(ids: string[]): void {
    if (this.document && ids.includes(this.document.pageId)) this.fail('revoked')
  }
  retry(): void {
    if (!this.enabled || this.iframe || this.status === 'loading' || this.empty) return
    const resume = this.status === 'resume'
    this.status = 'loading'
    this.place()
    void this.load(++this.generation, resume)
  }
  private place(): void {
    const slot = [...this.slots].find((s) => s.mode === 'fullscreen') ?? lastInline(this.slots)
    if (!slot) {
      this.updateActivity()
      return
    }
    this.active = slot
    if (this.iframe && this.iframe.parentNode !== slot.node) {
      if (!this.iframe.isConnected)
        this.timer = window.setTimeout(() => this.fail('unavailable'), 15000)
      moveFrame(this.iframe, slot.node)
      this.observeContext(slot.node)
    }
    this.resize()
    this.updateActivity()
    for (const current of this.slots) {
      current.header?.({
        title: this.document?.title,
        collapse: slot.mode === 'fullscreen' ? slot.close : undefined
      })
      current.status(
        current === slot ? this.status : slot.mode === 'fullscreen' ? 'expanded' : 'updated'
      )
    }
  }
  private resize(): void {
    if (this.iframe)
      this.iframe.style.height =
        this.active?.mode === 'fullscreen'
          ? '100%'
          : Math.min(inlineHeightLimit(), this.height) + 'px'
  }
  private readonly viewportChanged = (): void => {
    this.resize()
    this.updateContext()
  }
  private isActive(): boolean {
    const node = this.active?.node
    return Boolean(this.enabled && node?.isConnected && !node.closest('[inert], [hidden]'))
  }
  private updateActivity(): void {
    if (!this.document) return
    const active = this.isActive()
    const expanded = active && this.active?.mode === 'fullscreen'
    const current = this.hostActivity
    if (!current || current.active !== active || current.expanded !== expanded) {
      const pageId = this.document.pageId
      const activity = {
        active,
        expanded,
        ready: this.api.setActive?.({ pageId, active, expanded })
      }
      this.hostActivity = activity
      if (active && current && !current.active) {
        activity.ready = Promise.resolve(activity.ready).then(() =>
          this.subscriptions.restore(
            this.api,
            pageId,
            () => this.hostActivity === activity && this.isActive(),
            (payload) => this.post(payload)
          )
        )
      }
      void activity.ready?.catch(() => {
        if (this.hostActivity === activity && active) this.fail('revoked')
      })
      if (!active) this.cancelPending()
    }
    if (active) this.updateContext()
  }
  private observeContext(node: HTMLDivElement): void {
    this.disconnectObservers()
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.updateContext())
      this.resizeObserver.observe(node)
    }
    const observer = new MutationObserver(() => this.updateActivity())
    this.contextObserver = observer
    for (let element: HTMLElement | null = node; element; element = element.parentElement) {
      observer.observe(element, {
        attributes: true,
        attributeFilter:
          element === document.documentElement
            ? ['class', 'lang', 'inert', 'hidden']
            : ['inert', 'hidden']
      })
    }
  }
  private disconnectObservers(): void {
    this.resizeObserver?.disconnect()
    this.contextObserver?.disconnect()
  }
  private async load(generation: number, resume = false): Promise<void> {
    try {
      const doc = await this.api.open({
        threadId: this.threadId,
        ref: this.ref,
        ...(resume ? { resume: true as const } : {})
      })
      if (
        generation !== this.generation ||
        (this.ref.kind === 'result' && doc.sessionKey && this.reuse?.(this, doc))
      ) {
        await this.api.close({ pageId: doc.pageId })
        return
      }
      this.document = { ...doc, title: pageTitle(doc.title) }
      const iframe = document.createElement('iframe')
      this.iframe = iframe
      iframe.setAttribute('sandbox', 'allow-scripts')
      iframe.referrerPolicy = 'no-referrer'
      iframe.title = '插件交互页面'
      iframe.className = 'block w-full border-0'
      this.unsubscribe = this.api.onNotification?.(({ pageId, method, params }) => {
        if (pageId !== doc.pageId || this.phase !== 'ready' || !this.isActive()) return
        if (method === 'notifications/events/terminated')
          this.subscriptions.terminated(
            fields(fields(params)._meta)['io.modelcontextprotocol/subscriptionId']
          )
        this.post({ method, params })
      })
      window.addEventListener('message', this.receive)
      window.addEventListener('resize', this.viewportChanged)
      iframe.src = doc.url
      this.place()
    } catch (error) {
      if (generation === this.generation)
        this.fail(
          this.threadId !== workbenchPluginThread &&
            error instanceof Error &&
            error.message.includes('PLUGIN_THREAD_UNAVAILABLE')
            ? 'resume'
            : 'unavailable'
        )
    }
  }

  private canMessage(): boolean {
    return this.threadId !== workbenchPluginThread && hasPluginComposer(this.threadId)
  }
  private capabilities(): Record<string, unknown> {
    const caps = this.document?.capabilities
    const messages = this.canMessage()
    return {
      serverTools: {},
      serverResources: caps?.resourceSubscribe ? { subscribe: true } : {},
      ...(this.api.request ? { openLinks: {}, downloadFile: {} } : {}),
      ...(messages
        ? {
            message: { text: {}, image: {}, resourceLink: {}, resource: {} },
            updateModelContext: { text: {}, structuredContent: {}, resourceLink: {}, resource: {} }
          }
        : {}),
      experimental: {
        ...(messages ? { 'openai/message': { draft: {} } } : {}),
        ...(this.ref.kind === 'file' ? { 'openai/resource': {} } : {}),
        ...(caps?.events ? { 'openai/events': {} } : {})
      }
    }
  }
  private context(): Record<string, unknown> {
    const slot = this.active
    const width = slot?.node.clientWidth
    const height = slot?.node.clientHeight
    const dimensions =
      slot?.mode === 'inline' ? { maxHeight: inlineHeightLimit() } : height ? { height } : {}
    return {
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      locale: document.documentElement.lang || navigator.language,
      platform: 'desktop',
      displayMode: slot?.mode,
      availableDisplayModes: lastInline(this.slots) ? ['inline', 'fullscreen'] : ['fullscreen'],
      containerDimensions: width ? { width, ...dimensions } : dimensions,
      ...(this.widgetState !== undefined ? { widgetState: this.widgetState } : {})
    }
  }
  private updateContext(): void {
    if (this.phase !== 'ready' || !this.isActive()) return
    const params = this.context()
    const signature = JSON.stringify(params)
    if (this.lastContext === signature) return
    this.lastContext = signature
    this.post({ method: 'ui/notifications/host-context-changed', params })
  }
  private post(payload: Record<string, unknown>): void {
    // The sandbox has an opaque origin. Only post to this document's WindowProxy.
    this.iframe?.contentWindow?.postMessage({ jsonrpc: '2.0', ...payload }, '*')
  }
  private notifyResult(): void {
    if (!this.document || (this.document.input === undefined && this.document.result === undefined))
      return
    this.post({
      method: 'ui/notifications/tool-input',
      params: { arguments: this.document.input ?? {} }
    })
    if (this.document.result !== undefined)
      this.post({ method: 'ui/notifications/tool-result', params: this.document.result })
  }
  private readonly receive = (event: MessageEvent): void => {
    if (event.origin !== 'null' || !event.source || event.source !== this.iframe?.contentWindow)
      return
    const { id, method, jsonrpc, params } = fields(event.data)
    if (jsonrpc !== '2.0' || typeof method !== 'string') return
    const data = fields(params)
    if (id === undefined) {
      if (method === 'ui/notifications/initialized' && this.phase === 'initializing') {
        this.phase = 'ready'
        this.status = 'ready'
        window.clearTimeout(this.timer)
        this.place()
        this.notifyResult()
      }
      if (this.phase !== 'ready') return
      if (method === 'notifications/cancelled') {
        const requestId = data.requestId
        if (typeof requestId === 'string' || typeof requestId === 'number') {
          const pending = this.pending.get(requestId)
          pending?.controller.abort()
          if (pending?.requestId && this.document)
            void this.api
              .cancel?.({ pageId: this.document.pageId, requestId: pending.requestId })
              .catch(() => undefined)
          this.pending.delete(requestId)
        }
      }
      if (!this.isActive()) return
      if (
        method === 'ui/notifications/size-changed' &&
        this.active?.mode === 'inline' &&
        typeof data.height === 'number' &&
        Number.isFinite(data.height)
      ) {
        this.height = Math.max(64, Math.ceil(data.height))
        this.resize()
      }
      if (method === 'ui/notifications/request-close') this.active?.close?.()
      return
    }
    if ((typeof id !== 'string' && typeof id !== 'number') || this.pending.has(id)) return
    if (method === 'ui/initialize' && this.phase === 'initial') {
      this.phase = 'initializing'
      const hostContext = this.context()
      this.lastContext = JSON.stringify(hostContext)
      this.post({
        id,
        result: {
          protocolVersion: '2026-01-26',
          hostInfo: { name: 'dasCowork', version: '1.0.0' },
          hostCapabilities: this.capabilities(),
          hostContext
        }
      })
      return
    }
    if (this.phase !== 'ready' || !this.isActive()) {
      this.post({ id, error: { code: -32000, message: '当前页面未激活。' } })
      return
    }
    if (method === 'ping') {
      this.post({ id, result: {} })
      return
    }
    if (method === 'ui/request-display-mode') {
      const current = this.active?.mode
      let mode = current
      if (data.mode === 'fullscreen' && current === 'inline') {
        this.active?.expand()
        mode = 'fullscreen'
      } else if (
        data.mode === 'inline' &&
        current === 'fullscreen' &&
        this.active?.close &&
        lastInline(this.slots)
      ) {
        this.active.close()
        mode = 'inline'
      }
      this.post({ id, result: { mode } })
      return
    }
    if ((method === 'requestClose' || method === 'ui/request-close') && this.active?.close) {
      this.post({ id, result: {} })
      this.active.close()
      return
    }
    void this.respond(id, method, data)
  }
  private async respond(
    id: RequestId,
    method: string,
    data: Record<string, unknown>
  ): Promise<void> {
    const controller = new AbortController()
    const pending: PendingRequest = { controller }
    this.pending.set(id, pending)
    try {
      await this.hostActivity?.ready
      if (controller.signal.aborted || !this.document) return
      if (!this.isActive()) throw new PageError(-32000, '当前页面未激活。')
      // Structured clone preserves undefined inside optional fields, unlike JSON-RPC.
      const params = JSON.parse(JSON.stringify(data))
      const result = await this.request(method, params, this.document.pageId, pending)
      if (!controller.signal.aborted) this.post({ id, result: result ?? {} })
    } catch (error) {
      if (!controller.signal.aborted)
        this.post({
          id,
          error: {
            code: error instanceof PageError ? error.code : -32000,
            message: messageFor(error)
          }
        })
    } finally {
      if (this.pending.get(id) === pending) this.pending.delete(id)
    }
  }
  private handle(pageId: string, pending: PendingRequest): { pageId: string; requestId?: number } {
    if (!this.api.cancel) return { pageId }
    // Guest IDs can be reused. Only the host owns the native cancellation ID.
    pending.requestId = ++this.nextRequestId
    return { pageId, requestId: pending.requestId }
  }
  private request(
    method: string,
    params: Record<string, unknown>,
    pageId: string,
    pending: PendingRequest
  ): unknown {
    const { signal } = pending.controller
    if (method === 'tools/call' && typeof params.name === 'string') {
      const args = params.arguments === undefined ? {} : params.arguments
      if (!args || typeof args !== 'object' || Array.isArray(args))
        throw new PageError(-32602, '工具参数无效。')
      return this.api.call({
        ...this.handle(pageId, pending),
        name: params.name,
        arguments: args as Parameters<PluginPagesApi['call']>[0]['arguments']
      })
    }
    if (method === 'resources/read' && typeof params.uri === 'string') {
      return this.api.read({
        ...this.handle(pageId, pending),
        uri: params.uri,
        ...(params._meta ? { _meta: fields(params._meta) } : {})
      })
    }
    if (method === 'updateWidgetState' || method === 'ui/update-widget-state') {
      const state =
        'widgetState' in params ? params.widgetState : 'state' in params ? params.state : params
      if (JSON.stringify(state).length > 256 * 1024) throw new PageError(-32602, '组件状态过大。')
      this.widgetState = state
      this.updateContext()
      return {}
    }
    if ((method === 'ui/message' || method === 'ui/update-model-context') && this.canMessage())
      return pluginConversationRequest({
        threadId: this.threadId,
        pageId,
        source: this.document?.title ?? this.active?.title?.slice(0, 200),
        method,
        params,
        signal
      })
    if (
      method === 'ui/open-link' &&
      typeof params.url === 'string' &&
      params.url.startsWith('codex://review?') &&
      this.threadId !== workbenchPluginThread
    ) {
      if (!navigator.userActivation?.isActive || !this.active?.open) return { isError: true }
      return openPluginReview(params.url, this.threadId, (ref, title) => {
        if (!signal.aborted && this.isActive()) this.active?.open?.(ref, title)
      }).then((opened) => ({ isError: !opened }))
    }
    const permitted = pageRequest.shape.method.safeParse(method)
    const caps = this.document?.capabilities
    if (
      !permitted.success ||
      !this.api.request ||
      (method.startsWith('openai/events/') && !caps?.events) ||
      (method === 'openai/resources/write' && !caps?.fileWrite) ||
      ((method === 'resources/subscribe' || method === 'resources/unsubscribe') &&
        !caps?.resourceSubscribe)
    )
      throw new PageError(-32601, '不支持此请求。')
    return this.api
      .request({ ...this.handle(pageId, pending), method: permitted.data, params })
      .then((result) => {
        if (!signal.aborted && !fields(result).isError)
          this.subscriptions.acknowledge(permitted.data, params)
        return result
      })
  }
  private cancelPending(): void {
    for (const [id, { controller }] of this.pending) {
      controller.abort()
      this.post({
        id,
        error: { code: -32000, message: '插件操作已中断，结果尚未确认，请勿重复提交。' }
      })
    }
    this.pending.clear()
  }
  private fail(status: PageStatus): void {
    this.release()
    this.status = status
    this.place()
  }
  release(): void {
    this.generation++
    window.clearTimeout(this.timer)
    window.removeEventListener('message', this.receive)
    window.removeEventListener('resize', this.viewportChanged)
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.disconnectObservers()
    this.cancelPending()
    this.subscriptions.clear()
    if (this.phase === 'ready')
      this.post({ id: 'teardown', method: 'ui/resource-teardown', params: {} })
    this.iframe?.remove()
    this.iframe = undefined
    if (this.document) {
      clearPluginContext(this.threadId, this.document.pageId)
      void this.api.close({ pageId: this.document.pageId }).catch(() => undefined)
    }
    this.phase = 'initial'
    this.hostActivity = undefined
    this.lastContext = undefined
    this.widgetState = undefined
    this.document = undefined
  }
}
