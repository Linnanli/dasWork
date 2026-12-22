import {
  type CodexTurnInputItem,
  userInputText as codexUserInputText
} from '@daswork/codex-app-server-client'
import type {
  SidebarBatchArchiveResult,
  SidebarConversationActionPayload,
  SidebarConversationListState,
  SidebarConversationGoalSetPayload,
  SidebarConversationOpenPayload,
  SidebarConversationOpenResult,
  SidebarConversationRenamePayload,
  SidebarConversationSearchResult,
  SidebarPreferences,
  SidebarPreferencesPatch,
  ThreadGoalLoadResult,
  ThreadGoalSummary,
  WorkbenchExecutionRecovery
} from '../../shared/codexIpcApi'
import type { ProjectState, ThreadProjectAssignment } from '../../shared/projects/projectTypes'
import type { AppServerThreadGoal, AppServerThreadRow } from './AppServerThreadClient'
import { applySidebarPatch } from '../projects/sidebarItems'
import { normalizeLocalMediaUrls } from './localMediaUrls'

export type ConversationThreadClientLike = {
  searchConversations?(
    query: string,
    signal?: AbortSignal
  ): Promise<SidebarConversationSearchResult>
  listThreads(input: {
    includeArchived: boolean
    sortKey?: 'updated_at' | 'created_at'
    onUnavailable?: (threadId: string) => void
  }): Promise<AppServerThreadRow[]>
  readThread(threadId: string, input?: { includeTurns?: boolean }): Promise<AppServerThreadRow>
  readThreadWithFullTurns(threadId: string): Promise<AppServerThreadRow>
  archiveThread(threadId: string): Promise<void>
  unarchiveThread(threadId: string): Promise<void>
  renameThread(threadId: string, name: string): Promise<void>
  getThreadGoal?(threadId: string): Promise<AppServerThreadGoal | null>
  setThreadGoal?(threadId: string, objective: string): Promise<AppServerThreadGoal>
  clearThreadGoal?(threadId: string): Promise<boolean>
}

export type ConversationProjectStoreLike = {
  update?: import('../projects/ProjectStore').ProjectStore['update']
  getState(): Promise<ProjectState>
}

export type ConversationApiServiceOptions = {
  threadClient: ConversationThreadClientLike
  projectStore: ConversationProjectStoreLike
  waitForConversationSettlement?: (conversationId: string) => Promise<void>
  isConversationRunning?: (conversationId: string) => boolean
  onConversationArchived?: (conversationId: string) => Promise<void> | void
  readExecutionRecovery?: (
    conversationId: string
  ) => Promise<WorkbenchExecutionRecovery | undefined>
}

export type ObservedStartedThread = {
  threadId: string
  originConversationId?: string
  title?: string | null
  cwd?: string | null
  createdAt?: string
  updatedAt?: string
  projectAssignment?: ThreadProjectAssignment
}

const defaultPreferences: SidebarPreferences = {
  organizeMode: 'project',
  sortKey: 'updated_at',
  collapsedSectionIds: [],
  collapsedGroupIds: []
}
function savedPreferences(state: ProjectState): SidebarPreferences {
  return (
    state.sidebarPreferences ?? {
      ...defaultPreferences,
      ...(state.pinnedProjectIds.length
        ? { pinned: state.pinnedProjectIds.map((id) => 'local:' + id) }
        : {})
    }
  )
}
const placeholderThreadTitles = new Set(['New Chat'])

const emptyProjectState: ProjectState = {
  workspaceRootOptions: [],
  localProjects: {},
  remoteProjects: [],
  projectOrder: [],
  pinnedProjectIds: [],
  projectWritableRoots: {},
  threadProjectAssignments: {},
  threadWritableRoots: {},
  threadWorkspaceRootHints: {},
  threadProjectlessOutputDirectories: {},
  projectlessThreadIds: [],
  projectlessHints: {}
}

export class ConversationApiService {
  private readonly searches = new Map<number, AbortController>()
  private refreshVersion = 0
  private committedRefresh = 0
  private revision = 0
  private preferences: SidebarPreferences = defaultPreferences
  private authoritativeThreadRows: AppServerThreadRow[] = []
  // Successful mutations in this account only. Record them before awaiting
  // cleanup, so a later restore can supersede part of an unfinished batch.
  private readonly archivedIds = new Set<string>()
  /**
   * Threads confirmed by `thread/read` while `thread/list` is still catching
   * up. These are never optimistic rows: each later refresh reads them again
   * before projecting them into the sidebar.
   */
  private readConfirmedThreadRows = new Map<string, AppServerThreadRow>()
  private readonly observedStartedThreads = new Map<string, AppServerThreadRow>()
  /**
   * App-server can expose an immediately interrupted thread with the generic
   * "New Chat" label before its first user item has reached history. Preserve
   * the bound request title until app-server supplies a real presentation.
   */
  private readonly startedThreadTitleFallbacks = new Map<string, string>()
  private readonly observedStartedThreadAssignments = new Map<string, ThreadProjectAssignment>()
  private readonly observedStartedThreadOrigins = new Map<string, string>()
  private lastProjectState: ProjectState = emptyProjectState
  private lastState: SidebarConversationListState = {
    conversations: [],
    archivedConversationIds: [],
    loaded: false
  }
  private initialLoadPromise: Promise<SidebarConversationListState> | undefined

  constructor(private readonly options: ConversationApiServiceOptions) {}

  observeStartedThreadSnapshot(input: ObservedStartedThread): SidebarConversationListState {
    this.storeObservedStartedThread(input)
    return this.updateLastState({
      projectState: this.lastProjectState,
      threads: this.mergeObservedStartedThreads(this.authoritativeThreadRows)
    })
  }

  async observeStartedThread(input: ObservedStartedThread): Promise<SidebarConversationListState> {
    this.storeObservedStartedThread(input)
    const projectState = await this.options.projectStore.getState()
    this.lastProjectState = projectState
    return this.updateLastState({
      projectState,
      threads: this.mergeObservedStartedThreads(this.authoritativeThreadRows)
    })
  }

  async getConversationList(): Promise<SidebarConversationListState> {
    if (!this.lastState.loaded) return this.ensureConversationListLoaded()
    return this.refreshConversationList()
  }

  async getArchivedConversations(): Promise<SidebarConversationListState> {
    const unavailable = new Set<string>()
    const [projectState, threads] = await Promise.all([
      this.options.projectStore.getState(),
      this.options.threadClient.listThreads({
        includeArchived: true,
        sortKey: 'updated_at',
        onUnavailable: (id) => unavailable.add(id)
      })
    ])
    return {
      ...this.createListState({ projectState, threads: threads.filter((row) => row.archived) }),
      error: listFailureMessage(unavailable.size)
    }
  }

  async readLinkTarget(id: string): Promise<{ id: string }> {
    const thread = await this.options.threadClient.readThread(id)
    if (thread.id !== id || thread.archived || this.archivedIds.has(id))
      throw new Error('会话已归档或不可用')
    return { id }
  }

  async searchConversations(
    windowId: number,
    query: string,
    accountSignal?: AbortSignal
  ): Promise<SidebarConversationSearchResult> {
    this.searches.get(windowId)?.abort()
    this.searches.delete(windowId)
    const empty = { matches: [], failedCount: 0 }
    // A cleared search also stops dispatching new work for the previous term.
    if (!query) return empty
    const client = this.options.threadClient
    if (!client.searchConversations) throw new Error('当前服务不支持正文搜索')
    const controller = new AbortController()
    const signal = accountSignal
      ? AbortSignal.any([controller.signal, accountSignal])
      : controller.signal
    this.searches.set(windowId, controller)
    try {
      const results = await client.searchConversations(query, signal)
      return signal.aborted ? empty : results
    } finally {
      if (this.searches.get(windowId) === controller) this.searches.delete(windowId)
    }
  }

  getConversationSnapshot(): SidebarConversationListState {
    return this.lastState
  }

  ensureConversationListLoaded(): Promise<SidebarConversationListState> {
    if (this.lastState.loaded) return Promise.resolve(this.lastState)
    if (this.initialLoadPromise) return this.initialLoadPromise

    const loading = this.refreshConversationList().finally(() => {
      if (this.initialLoadPromise === loading) this.initialLoadPromise = undefined
    })
    this.initialLoadPromise = loading
    return loading
  }

  applyProjectState(projectState: ProjectState): SidebarConversationListState {
    this.lastProjectState = projectState
    if (!this.lastState.loaded) return this.lastState
    return this.updateLastState({
      projectState,
      threads: this.mergeObservedStartedThreads(this.authoritativeThreadRows)
    })
  }

  /**
   * Checks whether a thread appears in the raw `thread/list` result without
   * updating `lastState`. Used by the convergence loop to detect when
   * `thread/list` has caught up to a newly created thread.
   */
  async hasThreadInList(threadId: string): Promise<boolean> {
    const threads = await this.options.threadClient.listThreads({
      includeArchived: false,
      sortKey: this.preferences.sortKey === 'created_at' ? 'created_at' : 'updated_at',
      // A busy source counts as not yet visible for this convergence pass.
      onUnavailable: () => undefined
    })
    return threads.some((thread) => thread.id === threadId)
  }

  async discardStartedThreadObservation(threadId: string): Promise<SidebarConversationListState> {
    if (!this.observedStartedThreads.delete(threadId)) {
      return this.lastState
    }
    this.observedStartedThreadAssignments.delete(threadId)
    this.observedStartedThreadOrigins.delete(threadId)

    const projectState = await this.options.projectStore.getState()
    this.lastProjectState = projectState
    return this.updateLastState({
      projectState,
      threads: this.mergeObservedStartedThreads(this.authoritativeThreadRows)
    })
  }

  async refreshConversationList(
    input: { ensureThreadIds?: string[] } = {}
  ): Promise<SidebarConversationListState> {
    const version = ++this.refreshVersion
    try {
      const unavailable = new Set<string>()
      const [projectState, threads] = await Promise.all([
        this.options.projectStore.getState(),
        this.options.threadClient.listThreads({
          includeArchived: false,
          sortKey: this.preferences.sortKey === 'created_at' ? 'created_at' : 'updated_at',
          onUnavailable: (id) => unavailable.add(id)
        })
      ])
      if (version < this.committedRefresh) return this.lastState
      // Preserve only rows whose individual source could not be read. A
      // successful empty result still removes an obsolete row.
      const active = threads.filter(
        (thread) => !thread.archived && !this.archivedIds.has(thread.id)
      )
      for (const row of this.authoritativeThreadRows) {
        if (unavailable.has(row.id) && !this.archivedIds.has(row.id)) active.push(row)
      }
      const confirmed = new Map(this.readConfirmedThreadRows)
      const rows = await this.includeRequiredThreads({
        threads: await this.reconcileReadConfirmedThreads(active, confirmed),
        confirmed,
        requiredThreadIds: input.ensureThreadIds?.filter((id) => !this.archivedIds.has(id)),
        unavailable
      })
      // Stage read-confirmed rows locally so an older promise cannot reinsert
      // a row after it has been archived, deleted or refreshed elsewhere.
      if (version < this.committedRefresh) return this.lastState
      this.committedRefresh = version
      this.readConfirmedThreadRows = confirmed
      this.lastProjectState = projectState
      this.authoritativeThreadRows = rows
      return this.updateLastState({
        projectState,
        threads: this.mergeObservedStartedThreads(this.authoritativeThreadRows),
        error: listFailureMessage(unavailable.size)
      })
    } catch (error) {
      if (version < this.committedRefresh) return this.lastState
      this.committedRefresh = version
      this.lastState = {
        ...this.lastState,
        revision: ++this.revision,
        error: errorMessage(error)
      }
      return this.lastState
    }
  }

  async openConversation(
    input: SidebarConversationOpenPayload
  ): Promise<SidebarConversationOpenResult> {
    // This is intentionally a point-in-time read. The renderer immediately
    // attaches to any active main-process run and replays the missing events.
    // Waiting here would turn a refresh into a silent full-turn delay.
    const [projectState, thread, threadGoalResult, executionRecovery] = await Promise.all([
      this.options.projectStore.getState(),
      this.options.threadClient.readThreadWithFullTurns(input.conversationId),
      input.readOnly ? undefined : this.loadConversationGoal(input.conversationId),
      input.readOnly ? undefined : this.options.readExecutionRecovery?.(input.conversationId)
    ])
    const archived = thread.archived || this.archivedIds.has(thread.id)
    if (archived && !input.readOnly) throw new Error('会话已归档，恢复后可继续对话')
    const messages = normalizeLocalMediaUrls(thread.messages ?? [])

    return {
      conversationId: thread.id,
      threadId: thread.id,
      archived,
      title: thread.title,
      messages,
      historyRevision: thread.updatedAt ?? null,
      projectAssignment: resolveAssignment(projectState, thread),
      cwd: projectState.threadProjectAssignments[thread.id]?.cwd ?? thread.cwd,
      threadGoalResult,
      ...(executionRecovery ? { executionRecovery } : {})
    }
  }

  async getConversationGoal(conversationId: string): Promise<ThreadGoalLoadResult> {
    return this.loadConversationGoal(conversationId)
  }

  async setConversationGoal(input: SidebarConversationGoalSetPayload): Promise<ThreadGoalSummary> {
    if (!this.options.threadClient.setThreadGoal) {
      throw new Error('Thread goals are not supported by this app-server')
    }
    return toThreadGoalSummary(
      await this.options.threadClient.setThreadGoal(input.conversationId, input.objective)
    )
  }

  async clearConversationGoal(conversationId: string): Promise<boolean> {
    if (!this.options.threadClient.clearThreadGoal) {
      throw new Error('Thread goals are not supported by this app-server')
    }
    return this.options.threadClient.clearThreadGoal(conversationId)
  }

  async archiveConversation(
    input: SidebarConversationActionPayload
  ): Promise<SidebarConversationListState> {
    const { state, results } = await this.archiveConversations([input.conversationId])
    if (!results[0].success) throw new Error(results[0].error)
    return state
  }

  async archiveConversations(
    conversationIds: string[],
    signal?: AbortSignal
  ): Promise<SidebarBatchArchiveResult> {
    const results: SidebarBatchArchiveResult['results'] = []
    const archived = new Set<string>()
    for (const conversationId of new Set(conversationIds)) {
      signal?.throwIfAborted()
      if (this.options.isConversationRunning?.(conversationId)) {
        results.push({ conversationId, success: false, error: '会话仍在运行，请先停止后归档' })
        continue
      }
      try {
        await this.options.threadClient.archiveThread(conversationId)
      } catch {
        results.push({ conversationId, success: false, error: '无法归档会话，请稍后重试' })
        continue
      }
      this.archivedIds.add(conversationId)
      archived.add(conversationId)
      try {
        await this.options.onConversationArchived?.(conversationId)
        results.push({ conversationId, success: true })
      } catch {
        results.push({
          conversationId,
          success: true,
          error: '已归档，但关联工作区或追问队列未能完全清理'
        })
      }
    }
    for (const id of archived) {
      if (!this.archivedIds.has(id)) archived.delete(id)
    }
    if (archived.size) this.discardConversations(archived)
    return { state: await this.refreshConversationList(), results }
  }

  discardDeletedConversations(conversationIds: readonly string[]): void {
    for (const id of conversationIds) this.archivedIds.delete(id)
    this.discardConversations(new Set(conversationIds))
  }

  private discardConversations(ids: Set<string>): void {
    this.committedRefresh = ++this.refreshVersion
    for (const id of ids) {
      this.observedStartedThreads.delete(id)
      this.startedThreadTitleFallbacks.delete(id)
      this.observedStartedThreadAssignments.delete(id)
      this.observedStartedThreadOrigins.delete(id)
      this.readConfirmedThreadRows.delete(id)
    }
    this.authoritativeThreadRows = this.authoritativeThreadRows.filter(({ id }) => !ids.has(id))
    this.lastState = {
      ...this.lastState,
      revision: ++this.revision,
      archiveReloadRevision: this.revision,
      archivedConversationIds: [...this.archivedIds],
      conversations: this.lastState.conversations.filter(({ id }) => !ids.has(id))
    }
  }

  async unarchiveConversation(
    input: SidebarConversationActionPayload
  ): Promise<SidebarConversationListState> {
    await this.options.threadClient.unarchiveThread(input.conversationId)
    this.archivedIds.delete(input.conversationId)
    this.committedRefresh = ++this.refreshVersion
    this.lastState = {
      ...this.lastState,
      revision: ++this.revision,
      archivedConversationIds: [...this.archivedIds]
    }
    return this.refreshConversationList({ ensureThreadIds: [input.conversationId] })
  }

  async renameConversation(
    input: SidebarConversationRenamePayload
  ): Promise<SidebarConversationListState> {
    await this.options.threadClient.renameThread(input.conversationId, input.title.trim())
    this.startedThreadTitleFallbacks.set(input.conversationId, input.title.trim())
    return this.refreshConversationList()
  }

  async getPreferences(): Promise<SidebarPreferences> {
    const state = await this.options.projectStore.getState()
    return (this.preferences = savedPreferences(state))
  }

  async setPreferences(input: SidebarPreferencesPatch): Promise<SidebarPreferences> {
    const store = this.options.projectStore
    if (!store.update) throw new Error('Sidebar preferences cannot be saved to a read-only store')
    const state = await store.update((current) => ({
      ...current,
      sidebarPreferences: applySidebarPatch(savedPreferences(current), input),
      pinnedProjectIds: []
    }))
    return (this.preferences = savedPreferences(state))
  }

  private async loadConversationGoal(conversationId: string): Promise<ThreadGoalLoadResult> {
    if (!this.options.threadClient.getThreadGoal) {
      return { status: 'unsupported', message: '当前 Codex 服务不支持任务目标' }
    }
    try {
      const goal = await this.options.threadClient.getThreadGoal(conversationId)
      return { status: 'loaded', goal: goal ? toThreadGoalSummary(goal) : null }
    } catch (error) {
      const unsupportedMessage = unsupportedGoalMessage(error)
      if (unsupportedMessage) {
        return { status: 'unsupported', message: unsupportedMessage }
      }
      return { status: 'error', message: '无法读取已保存的任务目标' }
    }
  }

  private storeObservedStartedThread(input: ObservedStartedThread): void {
    const now = new Date().toISOString()
    const existing = this.observedStartedThreads.get(input.threadId)
    if (input.projectAssignment) {
      this.observedStartedThreadAssignments.set(input.threadId, input.projectAssignment)
    }
    if (input.originConversationId) {
      this.observedStartedThreadOrigins.set(input.threadId, input.originConversationId)
    }
    const title = cleanTitle(input.title)
    if (title) this.startedThreadTitleFallbacks.set(input.threadId, title)
    this.observedStartedThreads.set(input.threadId, {
      id: input.threadId,
      title: input.title ?? existing?.title ?? null,
      preview: input.title ?? existing?.preview ?? '',
      createdAt: input.createdAt ?? existing?.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      archived: false,
      running: true,
      cwd: input.cwd ?? existing?.cwd ?? null
    })
  }

  private async includeRequiredThreads({
    threads,
    confirmed,
    unavailable,
    requiredThreadIds = []
  }: {
    threads: AppServerThreadRow[]
    confirmed: Map<string, AppServerThreadRow>
    unavailable: Set<string>
    requiredThreadIds?: string[]
  }): Promise<AppServerThreadRow[]> {
    const rows = [...threads]
    const rowsById = new Map(threads.map((thread) => [thread.id, thread]))
    const requiredMissingThreadIds = uniqueThreadIds(requiredThreadIds).filter(
      (threadId) => !rowsById.has(threadId)
    )

    for (const threadId of requiredMissingThreadIds) {
      let thread: AppServerThreadRow
      try {
        thread = await this.options.threadClient.readThreadWithFullTurns(threadId)
      } catch (error) {
        if (this.observedStartedThreads.has(threadId) || unavailable.has(threadId)) continue
        throw error
      }
      if (rowsById.has(thread.id)) continue
      if (thread.archived) continue
      confirmed.set(thread.id, thread)
      rowsById.set(thread.id, thread)
      rows.unshift(thread)
    }

    return rows
  }

  private async reconcileReadConfirmedThreads(
    threads: AppServerThreadRow[],
    confirmed: Map<string, AppServerThreadRow>
  ): Promise<AppServerThreadRow[]> {
    const rows = [...threads]
    const rowsById = new Map(rows.map((thread) => [thread.id, thread]))

    for (const threadId of confirmed.keys()) {
      if (rowsById.has(threadId)) {
        confirmed.delete(threadId)
        continue
      }

      try {
        const thread = await this.options.threadClient.readThreadWithFullTurns(threadId)
        if (thread.archived) {
          confirmed.delete(threadId)
          continue
        }
        confirmed.set(thread.id, thread)
        rowsById.set(thread.id, thread)
        rows.unshift(thread)
      } catch {
        // A read-confirmed row is only retained while app-server can still
        // read it. This prevents a stale local sidebar fallback.
        confirmed.delete(threadId)
      }
    }

    return rows
  }

  private mergeObservedStartedThreads(threads: AppServerThreadRow[]): AppServerThreadRow[] {
    const rowsById = new Map(threads.map((thread) => [thread.id, thread]))
    for (const thread of threads) {
      if (this.observedStartedThreads.has(thread.id)) {
        this.observedStartedThreads.delete(thread.id)
      }
    }

    const observedRows = [...this.observedStartedThreads.values()]
      .filter((thread) => !rowsById.has(thread.id) && !thread.archived)
      .sort((left, right) => compareIsoDescending(left.updatedAt, right.updatedAt))

    return [...observedRows, ...threads]
  }

  private updateLastState(input: {
    projectState: ProjectState
    threads: AppServerThreadRow[]
    error?: string
  }): SidebarConversationListState {
    const threads = input.threads.filter((thread) => !this.archivedIds.has(thread.id))
    this.lastState = {
      ...this.createListState({ projectState: input.projectState, threads }),
      archivedConversationIds: [...this.archivedIds],
      error: 'error' in input ? input.error : this.lastState.error,
      archiveReloadRevision: this.lastState.archiveReloadRevision,
      revision: ++this.revision
    }
    this.clearReconciledStartedThreadMetadata(threads)
    return this.lastState
  }

  private clearReconciledStartedThreadMetadata(threads: readonly AppServerThreadRow[]): void {
    for (const thread of threads) {
      if (this.observedStartedThreads.has(thread.id)) continue
      this.observedStartedThreadAssignments.delete(thread.id)
      this.observedStartedThreadOrigins.delete(thread.id)
      if (hasAuthoritativeThreadPresentation(thread)) {
        this.startedThreadTitleFallbacks.delete(thread.id)
      }
    }
  }

  private createListState({
    projectState,
    threads
  }: {
    projectState: ProjectState
    threads: AppServerThreadRow[]
  }): SidebarConversationListState {
    return {
      conversations: threads.map((thread) => ({
        ...conversationListRowTitle(thread, this.startedThreadTitleFallbacks.get(thread.id)),
        ...(thread.branch ? { branch: thread.branch } : {}),
        ...(thread.source ? { source: thread.source } : {}),
        ...(thread.recencyAt ? { recencyAt: thread.recencyAt } : {}),
        ...(thread.schedule ? { schedule: thread.schedule } : {}),
        ...(thread.schedule?.kind === 'run' && thread.schedule.unread ? { unread: true } : {}),
        id: thread.id,
        threadId: thread.id,
        ...(this.observedStartedThreadOrigins.has(thread.id)
          ? { originConversationId: this.observedStartedThreadOrigins.get(thread.id) }
          : {}),
        projectAssignment:
          projectState.threadProjectAssignments[thread.id] ??
          this.observedStartedThreadAssignments.get(thread.id) ??
          resolveAssignment(projectState, thread),
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        archived: thread.archived,
        running: thread.running,
        cwd: projectState.threadProjectAssignments[thread.id]?.cwd ?? thread.cwd
      })),
      archivedConversationIds: threads
        .filter((thread) => thread.archived)
        .map((thread) => thread.id),
      loaded: true,
      error: undefined
    }
  }
}

function listFailureMessage(count: number): string | undefined {
  return count ? `有 ${count} 个会话暂时无法加载，请重试` : undefined
}

function compareIsoDescending(left: string | undefined, right: string | undefined): number {
  const leftTime = Date.parse(left ?? '')
  const rightTime = Date.parse(right ?? '')
  return (Number.isNaN(rightTime) ? 0 : rightTime) - (Number.isNaN(leftTime) ? 0 : leftTime)
}

function uniqueThreadIds(threadIds: (string | undefined)[]): string[] {
  return [...new Set(threadIds.filter((threadId): threadId is string => Boolean(threadId)))]
}

function conversationTitle(thread: AppServerThreadRow): string | null {
  const title = cleanTitle(thread.title)
  const firstUserText = cleanTitle(firstTurnText(thread))
  if (isPlaceholderThreadTitle(title)) return firstUserText ?? title
  return title ?? firstUserText ?? null
}

function conversationListRowTitle(
  thread: AppServerThreadRow,
  startedThreadTitleFallback: string | undefined
): { title: string | null } {
  const title = conversationTitle(thread)
  return {
    title:
      (isPlaceholderThreadTitle(title) ? startedThreadTitleFallback : title) ??
      startedThreadTitleFallback ??
      null
  }
}

function hasAuthoritativeThreadPresentation(thread: AppServerThreadRow): boolean {
  return [thread.title, thread.preview, firstTurnText(thread)].some((value) => {
    const title = cleanTitle(value)
    return title !== null && !isPlaceholderThreadTitle(title)
  })
}

function isPlaceholderThreadTitle(title: string | null): boolean {
  return title !== null && placeholderThreadTitles.has(title)
}

function firstTurnText(thread: AppServerThreadRow): string | null {
  for (const turn of thread.turns ?? []) {
    const items = isRecord(turn) && Array.isArray(turn.items) ? turn.items : []
    for (const item of items) {
      if (!isRecord(item)) continue
      if (item.type === 'userMessage') return cleanTitle(userInputText(item.content))
      if (item.type === 'agentMessage' && typeof item.text === 'string') {
        return cleanTitle(item.text)
      }
    }
  }
  return null
}

function cleanTitle(value: string | null | undefined): string | null {
  const title = value?.trim()
  return title ? title : null
}

function resolveAssignment(
  projectState: ProjectState,
  thread: AppServerThreadRow
): ThreadProjectAssignment | undefined {
  const explicit = projectState.threadProjectAssignments[thread.id]
  if (explicit) return explicit

  if (projectState.projectlessThreadIds.includes(thread.id)) {
    const hints = projectState.projectlessHints[thread.id]
    return {
      projectKind: 'projectless',
      cwd: thread.cwd,
      workspaceRoot: hints?.workspaceRoot ?? thread.cwd,
      outputDirectory:
        hints?.outputDirectory ?? projectState.threadProjectlessOutputDirectories[thread.id] ?? null
    }
  }

  const workspaceRootHint = projectState.threadWorkspaceRootHints[thread.id]?.[0]
  if (workspaceRootHint) {
    return {
      projectKind: 'local',
      projectId: `path:${workspaceRootHint}`,
      path: workspaceRootHint,
      cwd: thread.cwd ?? workspaceRootHint
    }
  }

  const localProject = Object.values(projectState.localProjects).find((project) =>
    project.writableRoots.some((root) => root === thread.cwd)
  )
  if (localProject) {
    return {
      projectKind: 'local',
      projectId: localProject.id,
      cwd: thread.cwd ?? localProject.defaultCwd ?? null
    }
  }

  return undefined
}

function userInputText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  const inputs = value
    .map(toCodexTurnInputItem)
    .filter((entry): entry is CodexTurnInputItem => Boolean(entry))
  return humanizeComposerContextDirectives(codexUserInputText(inputs))
}

function humanizeComposerContextDirectives(value: string): string {
  return value.replace(
    /:([\w-]{1,64})\[([^\]\n]{1,1024})\]\{name=([^}\n]{1,4096})\}/gu,
    (_directive, type: string, encodedLabel: string, encodedPath: string) => {
      const label = decodeDirectiveField(encodedLabel)
      const path = decodeDirectiveField(encodedPath)
      if (type === 'skill' || type === 'app') return `$${label}`
      if (type === 'plugin' || type === 'chat' || type === 'agent' || type === 'agentRole') {
        return `@${label}`
      }
      if (type === 'file' || type === 'folder') return label
      return path.length > 0 ? label : _directive
    }
  )
}

function decodeDirectiveField(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function toCodexTurnInputItem(entry: unknown): CodexTurnInputItem | null {
  if (!isRecord(entry)) return null

  switch (entry.type) {
    case 'text':
      return typeof entry.text === 'string'
        ? {
            type: 'text',
            text: entry.text,
            text_elements: Array.isArray(entry.text_elements) ? entry.text_elements : []
          }
        : null
    case 'skill':
    case 'mention':
      return typeof entry.name === 'string'
        ? {
            type: entry.type,
            name: entry.name,
            path: typeof entry.path === 'string' ? entry.path : ''
          }
        : null
    default:
      return null
  }
}

function toThreadGoalSummary(goal: AppServerThreadGoal): ThreadGoalSummary {
  return {
    threadId: goal.threadId,
    objective: goal.objective,
    status: goal.status,
    tokenBudget: goal.tokenBudget,
    tokensUsed: goal.tokensUsed,
    timeUsedSeconds: goal.timeUsedSeconds,
    createdAt: goal.createdAt,
    updatedAt: goal.updatedAt
  }
}

function unsupportedGoalMessage(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message.toLowerCase() : ''
  if (message === 'goals feature is disabled') return '当前 Codex 服务未启用任务目标'
  if (message.includes('not supported') || message.includes('method not found')) {
    return '当前 Codex 服务不支持任务目标'
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
