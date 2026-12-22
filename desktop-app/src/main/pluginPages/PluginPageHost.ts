import { createHash, randomUUID } from 'node:crypto'
import type { z } from 'zod'
import type {
  McpServerStatus,
  McpResourceReadResponse,
  McpServerToolCallResponse,
  NativePluginPages
} from '../codexRun/NativePluginPages'
import type { NativePluginConnection } from '../codexRun/NativePluginPolicy'
import type { PluginPageSources } from '../codexRun/PluginPageSources'
import {
  workbenchPluginThread as workbench,
  pluginDeclaredResource,
  validPluginUri,
  type PageReference,
  type PluginDocument,
  type PluginEntry,
  type pageTool,
  type PluginNotification,
  type PluginPageRequest,
  type PluginResultUi,
  type pageResultUi,
  type pageRecommendations,
  type pageSearch
} from '../../shared/pluginPages'
import type { PluginSettingsRequest, PluginSettingsForm } from '../../shared/pluginSettings'
import type {
  PluginMentionSource,
  PluginMentionResult,
  PluginRecommendation
} from '../../shared/pluginConversation'
import type { PluginFileRequest, PluginFileResource } from '../rightWorkspace/PluginFileResource'
import {
  discoverPages,
  fields,
  findTool,
  reviewArguments,
  availableToView,
  sourceMatches,
  presentEntry,
  resultTarget,
  toolForView,
  validateToolArguments,
  type PageEntry,
  type PageTool,
  type InstalledPlugin,
  type Resolution,
  type Target
} from './pageTargets'
import { documentResponse, pluginDocument } from './pluginDocument'
import { discoverSettings, pluginSettings } from './pluginSettings'
import { mentionSources, searchMentions, recommendations } from './pluginConversation'
import { PageSubscriptions } from './pageSubscriptions'
import { downloadItems, type PageActions } from './pageActions'
import type { AutomationRequest, PageAutomation } from './pluginAutomation'

type NativePages = Pick<
  NativePluginPages,
  'resume' | 'readResource' | 'callTool' | 'listServers' | 'readOrigin' | 'verifyOrigin'
> &
  Partial<Pick<NativePluginPages, 'readOrigins' | 'context' | 'subscribe' | 'reload'>>
type Kind = NonNullable<PluginEntry['kind']>
type Scope = { owner: number; threadId: string; stop: AbortController }
type WindowScopes = { workspace?: Scope; global?: Scope; discovery: AbortController }
type Page = Scope & {
  target: Target
  title: string
  url: string
  sourceKey?: string
  serverVersion?: string
  expanded: boolean
  automationId: string
  approvedTurn?: string
  document?: ReturnType<typeof pluginDocument>
  file?: PluginFileResource
  subscriptions: PageSubscriptions
  pending: Map<number, AbortController>
}
type ServiceScope = { server: string; pluginId?: string; stop: AbortController; formId?: string }
type Permission = { server: McpServerStatus; page: Page; signal: AbortSignal }
type Dependencies = {
  native: NativePages
  pageSources?: PluginPageSources
  installed(threadId: string, signal: AbortSignal, cwd?: string): Promise<InstalledPlugin[]>
  invalidated(owner: number, ids: string[]): void
  notify?(owner: number, event: PluginNotification): void
  verifiedReview?(id: string, version: string | null): Promise<boolean>
  resetWorkbench?(): void
  refreshWorkbench?(): Promise<void>
  openFile?(input: PluginFileRequest): Promise<PluginFileResource>
  actions?: PageActions
  automation?: PageAutomation
}

function visibleTools(
  server: McpServerStatus,
  target: Target,
  context?: NativePluginConnection
): PageTool[] {
  return Object.values(server.tools).flatMap((tool) => {
    if (!tool || !availableToView(server, target, tool)) return []
    try {
      context?.requireTool(server, tool.name)
    } catch {
      return []
    }
    return [tool]
  })
}

function hasEvents(target: Target): boolean {
  return (
    target.server === 'codex_apps' &&
    !!target.connectorId &&
    target.origin?.appContext?.connectorId === target.connectorId
  )
}

// Account-local authority. Background discovery can use the workbench MCP
// connection, while reads, writes and automation require a live visible page.
export class PluginPageHost {
  private readonly windows = new Map<number, WindowScopes>()
  private generation = new AbortController()
  private readonly serviceScopes = new Map<string, ServiceScope>()
  private readonly pageSignals = new WeakMap<McpServerStatus, AbortSignal>()
  private readonly pages = new Map<string, Page>()
  private readonly opening = new Set<string>()
  private readonly disabled = new Set<string>()
  private readonly salt = randomUUID()
  constructor(private readonly deps: Dependencies) {}

  private bind(owner: number): WindowScopes {
    let scopes = this.windows.get(owner)
    if (!scopes) {
      scopes = { discovery: new AbortController() }
      this.windows.set(owner, scopes)
    }
    return scopes
  }
  setWorkspace(owner: number, workspaceId: string, visible: boolean): void {
    const scopes = this.bind(owner)
    const threadId = workspaceId.startsWith('conversation:') ? workspaceId.slice(13) : ''
    if (visible && threadId && scopes.workspace?.threadId === threadId) return
    if (!visible && scopes.workspace && threadId !== scopes.workspace.threadId) return
    scopes.workspace?.stop.abort()
    scopes.workspace =
      visible && threadId ? { owner, threadId, stop: new AbortController() } : undefined
    for (const [id, page] of this.pages) {
      if (page.owner !== owner || page.threadId === workbench) continue
      if (page.threadId !== threadId) this.close(owner, id)
      else if (!visible) this.suspend(page)
    }
  }
  setWorkbenchActive(owner: number, active: boolean): void {
    const scopes = this.bind(owner)
    if (!!scopes.global === active) return
    scopes.global?.stop.abort()
    scopes.global = active ? { owner, threadId: workbench, stop: new AbortController() } : undefined
    if (!active)
      for (const page of this.pages.values()) {
        if (page.owner === owner && page.threadId === workbench) this.suspend(page)
      }
  }
  setActive(
    owner: number,
    { pageId, active, expanded }: { pageId: string; active: boolean; expanded: boolean }
  ): void {
    const page = this.pages.get(pageId)
    if (!page || page.owner !== owner) return
    if (!active) {
      this.suspend(page)
      return
    }
    if (page.stop.signal.aborted) page.stop = new AbortController()
    page.expanded = expanded
    if (!expanded) page.approvedTurn = undefined
  }
  private suspend(page: Page): void {
    page.stop.abort()
    page.subscriptions.clear()
    page.approvedTurn = undefined
    page.expanded = false
  }
  dropWindow(owner: number): void {
    const scopes = this.windows.get(owner)
    if (!scopes) return
    this.windows.delete(owner)
    scopes.workspace?.stop.abort()
    scopes.global?.stop.abort()
    scopes.discovery.abort()
    for (const [id, page] of this.pages) if (page.owner === owner) this.close(owner, id)
    if (this.windows.size) return
    this.generation.abort()
    this.generation = new AbortController()
    this.serviceScopes.clear()
    this.deps.resetWorkbench?.()
  }
  dispose(): void {
    for (const owner of this.windows.keys()) this.dropWindow(owner)
    this.generation.abort()
  }
  invalidate(
    pluginId: string,
    reason: 'disabled' | 'uninstalled' | 'updated' | 'enabled' | 'installed'
  ): void {
    this.deps.pageSources?.invalidatePlugin(pluginId)
    if (reason === 'disabled' || reason === 'uninstalled') this.disabled.add(pluginId)
    else this.disabled.delete(pluginId)
    this.revoke((source) => source.pluginId === pluginId)
  }
  invalidateServer(name?: string): void {
    if (name) this.deps.pageSources?.invalidateServer(name)
    this.revoke(name ? (source) => source.server === name : undefined)
  }
  private revoke(matches?: (source: Pick<Target, 'pluginId' | 'server'>) => boolean): void {
    const formIds: string[] = []
    if (!matches) {
      this.generation.abort()
      this.generation = new AbortController()
      this.deps.resetWorkbench?.()
    }
    for (const [key, scope] of this.serviceScopes) {
      if (matches && !matches(scope)) continue
      scope.stop.abort()
      if (scope.formId) formIds.push(scope.formId)
      this.serviceScopes.delete(key)
    }
    const ids = new Map(Array.from(this.windows.keys(), (owner) => [owner, [...formIds]]))
    for (const [id, page] of this.pages) {
      if (matches && !matches(page.target)) continue
      this.close(page.owner, id)
      ids.get(page.owner)?.push(id)
    }
    if (matches)
      void this.deps
        .refreshWorkbench?.()
        .catch(() => console.warn('[plugin-pages] WORKBENCH_REFRESH_FAILED'))
    const reloads = new Map<string, Promise<unknown>>()
    for (const [owner, pageIds] of ids) {
      this.deps.invalidated(owner, pageIds)
      const current = this.windows.get(owner)?.workspace
      if (!current || !this.deps.native.reload) continue
      const reload = reloads.get(current.threadId) ?? this.deps.native.reload(current.threadId)
      reloads.set(current.threadId, reload)
      void reload
        .then(() => {
          if (current === this.windows.get(owner)?.workspace) this.deps.invalidated(owner, [])
        })
        .catch(() => console.warn('[plugin-pages] PLUGIN_THREAD_RELOAD_UNAVAILABLE'))
    }
  }
  private active(owner: number, threadId: string, discovery = false): AbortSignal {
    if (threadId === workbench && discovery) {
      return AbortSignal.any([this.bind(owner).discovery.signal, this.generation.signal])
    }
    const scopes = this.windows.get(owner)
    const scope = threadId === workbench ? scopes?.global : scopes?.workspace
    if (!scope || scope.owner !== owner || scope.threadId !== threadId)
      throw Error('PLUGIN_INACTIVE')
    return AbortSignal.any([scope.stop.signal, this.generation.signal])
  }
  private async servers(threadId: string, signal: AbortSignal): Promise<McpServerStatus[]> {
    const sources = this.deps.pageSources?.capture()
    const servers = await this.deps.native.listServers(threadId, signal)
    signal.throwIfAborted()
    return servers.filter((server) => {
      if (
        (server.pluginId && this.disabled.has(server.pluginId)) ||
        (sources && !sources.current(server))
      )
        return false
      this.pageSignals.set(server, this.serviceScope(server).stop.signal)
      return true
    })
  }
  private serviceScope(status: McpServerStatus): ServiceScope {
    const key = JSON.stringify([status.pluginId, status.name])
    let scope = this.serviceScopes.get(key)
    if (!scope) {
      scope = {
        server: status.name,
        pluginId: status.pluginId ?? undefined,
        stop: new AbortController()
      }
      this.serviceScopes.set(key, scope)
    }
    return scope
  }
  private get tools(): Pick<NativePluginPages, 'listServers' | 'callTool'> {
    return {
      listServers: (threadId, signal) => this.servers(threadId, signal ?? this.generation.signal),
      callTool: (...args) => this.deps.native.callTool(...args)
    }
  }
  private async entries(
    threadId: string,
    signal: AbortSignal,
    kinds: Kind[]
  ): Promise<{ entries: ReturnType<typeof discoverPages>; servers: McpServerStatus[] }> {
    if (kinds.some((k) => (k === 'settings' || k === 'global') !== (threadId === workbench)))
      throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    const servers = await this.servers(threadId, signal)
    const cwd = servers.length ? this.deps.native.context?.(servers[0])?.cwd : undefined
    const plugins = await this.deps.installed(threadId, signal, cwd).catch(() => {
      if (!signal.aborted) console.warn('[plugin-pages] PLUGIN_DIRECTORY_UNAVAILABLE')
      return []
    })
    signal.throwIfAborted()
    const enabled = new Map(
      plugins
        .filter((p) => p.installed && p.enabled && p.availability !== 'DISABLED_BY_ADMIN')
        .map((p) => [p.id, p.localVersion] as const)
    )
    const disabled = new Set(plugins.flatMap((p) => (enabled.has(p.id) ? [] : [p.id])))
    const available = servers.filter((s) => !s.pluginId || !disabled.has(s.pluginId))
    const entries = discoverPages(available, plugins, kinds, (server) =>
      this.deps.native.context?.(server)?.sources?.extensions(server)
    )
    for (const entry of entries.values()) {
      const { target } = entry
      if (
        target.server === 'code-review' &&
        target.tool === 'pull_requests.open' &&
        target.pluginId &&
        enabled.has(target.pluginId) &&
        (await this.deps.verifiedReview?.(target.pluginId, enabled.get(target.pluginId) ?? null))
      ) {
        entry.codeReview = true
        entry.title = 'Code Review'
      }
    }
    signal.throwIfAborted()
    return { entries, servers: available }
  }
  async list(owner: number, threadId: string, kind?: Kind): Promise<PluginEntry[]> {
    const kinds: Kind[] = kind
      ? [kind]
      : threadId === workbench
        ? ['global', 'settings']
        : ['thread']
    const { entries, servers } = await this.entries(
      threadId,
      this.active(owner, threadId, true),
      kinds
    )
    const results = [...entries.values()].map(presentEntry)
    if (kinds.includes('settings')) {
      for (const server of servers) {
        if (this.pageSignals.get(server)?.aborted) continue
        const [entry] = discoverSettings([server])
        if (entry) {
          this.serviceScope(server).formId = entry.id
          results.push(entry)
        }
      }
    }
    return results
  }
  async settings(owner: number, request: PluginSettingsRequest): Promise<PluginSettingsForm> {
    const scope = Array.from(this.serviceScopes.values()).find(
      (value) => value.formId === request.id
    )
    if (!scope) throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    return pluginSettings(
      this.tools,
      request,
      AbortSignal.any([this.active(owner, workbench), scope.stop.signal])
    )
  }
  async mentionSources(owner: number, threadId: string): Promise<PluginMentionSource[]> {
    return mentionSources(await this.servers(threadId, this.active(owner, threadId, true)))
  }
  async searchMentions(
    owner: number,
    input: z.infer<typeof pageSearch>
  ): Promise<PluginMentionResult[]> {
    const signal = this.active(owner, input.threadId, true)
    const results = await searchMentions(this.tools, input, signal)
    signal.throwIfAborted()
    return results
  }
  async recommendations(
    owner: number,
    { threadId, callId }: z.infer<typeof pageRecommendations>
  ): Promise<PluginRecommendation[]> {
    if (threadId === workbench) return []
    const signal = this.active(owner, threadId)
    const origin = await this.deps.native.readOrigin(threadId, callId, signal)
    signal.throwIfAborted()
    return origin.id === callId ? recommendations(origin) : []
  }
  async resultUi(
    owner: number,
    { threadId, ids }: z.infer<typeof pageResultUi>
  ): Promise<PluginResultUi> {
    const signal = this.active(owner, threadId)
    const native = this.deps.native
    if (threadId === workbench || !ids.length || !native.readOrigins) return {}
    const [origins, servers] = await Promise.all([
      native.readOrigins(threadId, ids, signal),
      this.servers(threadId, signal)
    ])
    signal.throwIfAborted()
    const results: PluginResultUi = Object.create(null)
    for (const [id, origin] of origins) {
      try {
        const { target, status } = resultTarget(origin, id, servers)
        const mode =
          origin.mcpAppUi?.preferredModelDisplayMode ??
          fields(fields(findTool(status, target.tool)?._meta).ui).preferredModelDisplayMode
        results[id] = {
          resourceUri: target.uri,
          ...(mode === 'fullscreen' || mode === 'inline' ? { preferredModelDisplayMode: mode } : {})
        }
      } catch {
        continue
      } // A historical result without a current UI stays a normal tool result.
    }
    return results
  }

  async open(
    owner: number,
    threadId: string,
    ref: PageReference,
    resume = false
  ): Promise<PluginDocument> {
    const signal = this.active(owner, threadId)
    if (
      threadId === workbench &&
      (resume || ref.kind === 'result' || ref.kind === 'file' || ref.kind === 'review')
    )
      throw Error('PLUGIN_INACTIVE')
    const key = JSON.stringify([owner, threadId, ref])
    if (ref.kind !== 'result' && this.opening.has(key)) throw Error('PLUGIN_OPEN_PENDING')
    this.opening.add(key)
    try {
      if (resume) await this.deps.native.resume(threadId, signal)
      signal.throwIfAborted()
      if (ref.kind === 'result') {
        const [origin, servers] = await Promise.all([
          this.deps.native.readOrigin(threadId, ref.id, signal),
          this.servers(threadId, signal)
        ])
        return await this.load(owner, threadId, signal, ref, resultTarget(origin, ref.id, servers))
      }
      const kinds: Kind[] =
        threadId === workbench ? ['global', 'settings'] : [ref.kind === 'file' ? 'file' : 'thread']
      const entry = (await this.entries(threadId, signal, kinds)).entries.get(ref.id)
      if (
        !entry ||
        (ref.kind === 'quick' && !entry.quick) ||
        (ref.kind === 'review' && !entry.codeReview)
      )
        throw Error('PLUGIN_SOURCE_UNAVAILABLE')
      return await this.load(owner, threadId, signal, ref, entry, entry)
    } finally {
      this.opening.delete(key)
    }
  }
  private async load(
    owner: number,
    threadId: string,
    signal: AbortSignal,
    ref: PageReference,
    { target, status }: Resolution,
    entry?: PageEntry
  ): Promise<PluginDocument> {
    const serviceSignal = this.pageSignals.get(status)
    if (serviceSignal) signal = AbortSignal.any([signal, serviceSignal])
    signal.throwIfAborted()
    const native = this.deps.native
    const context = native.context?.(status)
    const sourceKey = context?.sourceKey(status)
    const quick = ref.kind === 'quick' ? entry?.quick : undefined
    const review = ref.kind === 'review' ? reviewArguments(ref.pullRequestUrl) : undefined
    const tool = entry ? toolForView(status, target, quick?.name ?? target.tool) : undefined
    if (tool) context?.requireTool(status, tool.name)
    if (target.origin) await native.verifyOrigin(threadId, target.origin, status)
    const quickUri = quick && pluginDeclaredResource(tool)
    if (validPluginUri(quickUri)) target = { ...target, tool: quick!.name, uri: quickUri }
    signal.throwIfAborted()
    const resource = await this.read(threadId, target, target.uri, signal, status)
    const document = pluginDocument(resource.contents, target.uri, {
      codeReview: entry?.codeReview
    })
    signal.throwIfAborted()
    let file: PluginFileResource | undefined
    try {
      if (ref.kind === 'file' && entry) {
        if (!this.deps.openFile) throw Error('PLUGIN_FILE_UNAVAILABLE')
        file = await this.deps.openFile({
          owner,
          threadId,
          signal,
          relativePath: ref.relativePath,
          allowWrite: context?.allowFileWrite,
          entry: { ...presentEntry(entry), server: target.server, httpOrigin: target.httpOrigin }
        })
      }
      let input: unknown = target.origin?.arguments
      let result: unknown = target.origin?.result
      if (tool) {
        const args = file?.input ?? quick?.args ?? review?.input ?? {}
        validateToolArguments(tool, args)
        signal.throwIfAborted()
        const response = await native.callTool(
          threadId,
          {
            server: status.name,
            tool: tool.name,
            arguments: args,
            ...(file ? { _meta: file.meta } : {})
          },
          signal,
          status
        )
        signal.throwIfAborted()
        input = args
        result = review
          ? { ...response, _meta: { ...fields(response._meta), _codexReviewTargetUrl: review.url } }
          : response
      }
      const pageId = randomUUID()
      const subscriptions = new PageSubscriptions((method, params) => {
        const page = this.pages.get(pageId)
        if (page && !page.stop.signal.aborted) this.deps.notify?.(owner, { pageId, method, params })
      })
      const widgetId = fields(fields(result)._meta)['openai/widgetSessionId']
      const sessionKey =
        typeof widgetId === 'string' && widgetId.trim() && widgetId.length <= 512 && target.origin
          ? createHash('sha256')
              .update(
                JSON.stringify([
                  this.salt,
                  owner,
                  threadId,
                  target.pluginId,
                  target.server,
                  target.httpOrigin,
                  sourceKey,
                  target.connectorId,
                  target.origin.appContext?.linkId,
                  target.uri,
                  visibleTools(status, target, context)
                    .map((t) => t.name)
                    .sort(),
                  widgetId
                ])
              )
              .digest('hex')
          : undefined
      const title = (entry?.title ?? findTool(status, target.tool)?.title)?.trim().slice(0, 180)
      this.pages.set(pageId, {
        pending: new Map(),
        target,
        owner,
        threadId,
        document,
        url: document.url,
        stop: new AbortController(),
        file,
        subscriptions,
        expanded: false,
        automationId: randomUUID(),
        sourceKey,
        serverVersion: status.serverInfo?.version,
        title: title || target.tool
      })
      return {
        pageId,
        title,
        url: document.url,
        input,
        result,
        sessionKey,
        capabilities: {
          fileWrite: file?.writable ?? false,
          resourceSubscribe: !!file,
          events: !!native.subscribe && hasEvents(target)
        }
      }
    } catch (error) {
      file?.close()
      throw error
    }
  }

  // Single-use document URLs are distinct from IPC handles and cannot be
  // replayed by untrusted frames.
  document(request: Request): Response {
    if (request.method === 'GET')
      for (const page of this.pages.values()) {
        const document = page.document
        if (document?.url === request.url) {
          page.document = undefined
          return documentResponse(document)
        }
      }
    return new Response(null, { status: 404 })
  }
  private async read(
    threadId: string,
    target: Target,
    uri: string,
    signal: AbortSignal,
    status: McpServerStatus
  ): Promise<McpResourceReadResponse> {
    const origin = target.origin
    const account = origin?.appContext
    const resource = await this.deps.native.readResource(
      threadId,
      {
        server: target.server,
        uri,
        ...(origin ? { originCallId: origin.id } : {}),
        ...(target.server === 'codex_apps' && target.connectorId
          ? {
              connectorId: target.connectorId,
              ...(account
                ? { target: { connectorId: target.connectorId, linkId: account.linkId } }
                : {})
            }
          : {})
      },
      signal,
      status
    )
    if (resource.originCallId != null && resource.originCallId !== origin?.id)
      throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    return resource
  }
  cancel(owner: number, { pageId, requestId }: { pageId: string; requestId: number }): void {
    const page = this.pages.get(pageId)
    if (page?.owner === owner) page.pending.get(requestId)?.abort()
  }
  private async run<T>(
    owner: number,
    { pageId, requestId }: { pageId: string; requestId?: number },
    perform: (access: Permission) => Promise<T>
  ): Promise<T> {
    const page = this.pages.get(pageId)
    if (!page || page.owner !== owner) throw Error('PLUGIN_INACTIVE')
    if (requestId === undefined) return perform(await this.authorize(owner, pageId))
    if (page.pending.has(requestId)) throw Error('PLUGIN_DUPLICATE_REQUEST')
    const cancellation = new AbortController()
    page.pending.set(requestId, cancellation)
    try {
      const access = await this.authorize(owner, pageId, cancellation.signal)
      access.signal.throwIfAborted()
      return await perform(access)
    } finally {
      page.pending.delete(requestId)
    }
  }
  private async authorize(
    owner: number,
    id: string,
    cancellation?: AbortSignal
  ): Promise<Permission> {
    const page = this.pages.get(id)
    if (!page || page.owner !== owner || page.stop.signal.aborted) throw Error('PLUGIN_INACTIVE')
    const { threadId, target } = page
    const signal = AbortSignal.any([
      this.active(owner, threadId),
      page.stop.signal,
      ...(cancellation ? [cancellation] : [])
    ])
    const server = (await this.servers(threadId, signal)).find((s) => s.name === target.server)
    if (
      !server ||
      !sourceMatches(server, target) ||
      page.serverVersion !== server.serverInfo?.version ||
      page.sourceKey !== this.deps.native.context?.(server)?.sourceKey(server)
    ) {
      this.close(owner, id)
      this.deps.invalidated(owner, [id])
      throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    }
    return { server, page, signal }
  }
  private async readScoped(
    { page, server, signal }: Permission,
    uri: string,
    meta?: unknown
  ): Promise<Pick<McpResourceReadResponse, 'contents'>> {
    if (page.file?.matches(uri)) return page.file.read(uri, meta, signal)
    const { target } = page
    if (uri !== target.uri && (target.connectorId || !server.resources.some((r) => r.uri === uri)))
      throw Error('PLUGIN_RESOURCE_UNAVAILABLE')
    const response = await this.read(page.threadId, target, uri, signal, server)
    signal.throwIfAborted()
    return { contents: response.contents.filter((c) => c.uri === uri) }
  }
  async resource(
    owner: number,
    id: string,
    uri: string,
    meta?: unknown,
    requestId?: number
  ): Promise<Pick<McpResourceReadResponse, 'contents'>> {
    return this.run(owner, { pageId: id, requestId }, (access) =>
      this.readScoped(access, uri, meta)
    )
  }
  async call(owner: number, input: z.infer<typeof pageTool>): Promise<McpServerToolCallResponse> {
    return this.run(owner, input, async ({ server, page, signal }) => {
      const tool = toolForView(server, page.target, input.name)
      validateToolArguments(tool, input.arguments)
      const result = await this.deps.native.callTool(
        page.threadId,
        { server: server.name, tool: tool.name, arguments: input.arguments },
        signal,
        server
      )
      signal.throwIfAborted()
      return result
    })
  }
  async request(owner: number, input: PluginPageRequest): Promise<unknown> {
    return this.run(owner, input, (access) => this.handleRequest(access, input))
  }
  private async handleRequest(
    permission: Permission,
    { method, params }: PluginPageRequest
  ): Promise<unknown> {
    const { page, server, signal } = permission
    const { target, file, subscriptions } = page
    const { native, actions } = this.deps
    switch (method) {
      case 'tools/list':
        return { tools: visibleTools(server, target, native.context?.(server)) }
      case 'resources/list':
        return { resources: target.connectorId ? [] : server.resources }
      case 'resources/templates/list':
        return { resourceTemplates: target.connectorId ? [] : server.resourceTemplates }
      case 'resources/subscribe':
      case 'resources/unsubscribe':
        subscriptions.file(file, params.uri, method === 'resources/subscribe')
        return {}
      case 'openai/events/subscribe':
        if (!native.subscribe || !hasEvents(target)) throw Error('PLUGIN_EVENTS_UNAVAILABLE')
        await subscriptions.event(
          native.subscribe.bind(native),
          page.threadId,
          server,
          target,
          params,
          signal
        )
        return {}
      case 'openai/events/unsubscribe':
        subscriptions.unsubscribe(params.subscriptionId)
        return {}
      case 'openai/resources/write':
        if (!file?.writable || !native.context?.(server)?.allowFileWrite)
          throw Error('PLUGIN_FILE_READ_ONLY')
        return file.write(params, signal)
      case 'ui/open-link': {
        const url =
          typeof params.url === 'string' && params.url.length <= 4096 ? URL.parse(params.url) : null
        if (
          !url ||
          !['https:', 'http:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          !actions
        )
          throw Error('PLUGIN_INVALID_LINK')
        return { isError: !(await actions.open(page.owner, url.href, signal)) }
      }
      case 'ui/download-file': {
        if (!actions) throw Error('PLUGIN_INVALID_DOWNLOAD')
        const downloads = await downloadItems(params, (uri) => this.readScoped(permission, uri))
        for (const item of downloads) {
          signal.throwIfAborted()
          if (!(await actions.save(page.owner, item, signal))) return { isError: true }
        }
        return {}
      }
    }
  }

  async automate(
    threadId: string,
    turnId: string,
    input: AutomationRequest,
    signal: AbortSignal
  ): Promise<unknown> {
    const automation = this.deps.automation
    if (!automation || threadId === workbench) throw Error('PLUGIN_INACTIVE')
    const candidates = [...this.pages].filter(
      ([, p]) =>
        p.threadId === threadId &&
        this.windows.get(p.owner)?.workspace?.threadId === threadId &&
        p.expanded &&
        !p.document &&
        !p.stop.signal.aborted
    )
    if (input.action === 'list')
      return candidates.map(([, p]) => ({ id: p.automationId, title: p.title }))
    const item = candidates.find(([, p]) => p.automationId === input.id)
    if (!item) throw Error('PLUGIN_INACTIVE')
    const { page, signal: active } = await this.authorize(item[1].owner, item[0])
    const current = AbortSignal.any([active, signal])
    current.throwIfAborted()
    if (page.approvedTurn !== turnId) {
      if (!(await automation.approve(page.owner, page.title, current)))
        throw Error('PLUGIN_AUTOMATION_DENIED')
      current.throwIfAborted()
      if (!page.expanded) throw Error('PLUGIN_INACTIVE')
      page.approvedTurn = turnId
    }
    if (!page.expanded) throw Error('PLUGIN_INACTIVE')
    const result = await automation.perform(page.owner, page.url, input)
    current.throwIfAborted()
    if (!page.expanded) throw Error('PLUGIN_INACTIVE')
    return result
  }
  close(owner: number, id: string): void {
    const page = this.pages.get(id)
    if (!page || page.owner !== owner) return
    this.pages.delete(id)
    this.suspend(page)
    page.file?.close()
  }
}
