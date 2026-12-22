import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type {
  DeleteConversationInput,
  DeleteConversationResult,
  ConversationMutations,
  ForkConversationInput,
  MoveConversationsInput,
  MoveConversationsResult
} from '../../shared/conversationActions'
import type {
  LocalProjectSelection,
  ManagedWorktreeMetadata,
  ProjectState,
  ThreadProjectAssignment
} from '../../shared/projects/projectTypes'
import type { TaskService } from '../taskExecution/TaskService'
import type {
  IdleThread,
  SessionEnvironment,
  WorkbenchMutation
} from '../taskExecution/WorkbenchMutation'
import type { ProjectStore } from '../projects/ProjectStore'
import {
  belongsToLocalProject,
  localProjectSources,
  setLocalProjectSources,
  validateRegisteredSources
} from '../projects/projectSources'
import { removeSidebarThreads } from '../projects/sidebarItems'

type Options = {
  tasks: Pick<TaskService, 'withWorkbenchMutation'>
  store: Pick<ProjectStore, 'getState' | 'update' | 'requireSourcesEditable'>
  prepareWorktree?: (
    id: string,
    operationId: string,
    recovering: boolean
  ) => Promise<ManagedWorktreeMetadata>
  isRunning(id: string): boolean
  signal: AbortSignal
  changed(action: 'move' | 'fork' | 'delete', ids: string[], state?: ProjectState): Promise<void>
}

type Change = (before: ProjectState, next: ProjectState) => Promise<void>
type MovingThread = IdleThread & { target: SessionEnvironment }
type MoveDestination = { selection: LocalProjectSelection } & ReturnType<typeof localProjectSources>
type MoveTarget = MoveDestination & { folders: string[] }

export function approvedEnvironment(
  state: ProjectState,
  id: string,
  previousRequestId: string
): SessionEnvironment | undefined {
  const assignment = state.threadProjectAssignments[id]
  if (
    !assignment ||
    assignment.projectKind === 'remote' ||
    assignment.approvedForRequestId !== previousRequestId
  )
    return undefined
  const roots = state.threadWritableRoots[id]
  if (!assignment.cwd || !roots?.includes(assignment.cwd))
    throw new Error('项目范围已变化，请重新确认。')
  return { cwd: assignment.cwd, runtimeWorkspaceRoots: roots }
}

function checkIdle(options: Pick<Options, 'isRunning' | 'signal'>, ids: string[]): void {
  options.signal.throwIfAborted()
  if (ids.some((id) => options.isRunning(id))) throw new Error('会话仍在运行，请在完成后重试。')
}

/** One atomic project snapshot authorizes the next resume from a specific settled owner.
 * The native journal advances only on an explicit send, never on a sidebar action. */
async function checkEnvironmentChange(
  mutation: WorkbenchMutation,
  options: Pick<Options, 'isRunning' | 'signal'>,
  before: ProjectState,
  next: ProjectState
): Promise<void> {
  const ids = Object.keys(next.threadProjectAssignments).filter(
    (id) =>
      !isDeepStrictEqual(before.threadProjectAssignments[id], next.threadProjectAssignments[id]) ||
      !isDeepStrictEqual(before.threadWritableRoots[id], next.threadWritableRoots[id])
  )
  checkIdle(options, ids)
  const owners = await mutation.idle(ids)
  const roots = new Set<string>()
  for (const thread of owners) {
    const assignment = next.threadProjectAssignments[thread.id]
    const writable = next.threadWritableRoots[thread.id]
    if (
      assignment.projectKind === 'remote' ||
      !assignment.cwd ||
      !writable?.includes(assignment.cwd)
    )
      throw new Error('无法确认本地会话工作目录。')
    for (const path of writable) roots.add(path)
    const changed = !isDeepStrictEqual(thread.actual, {
      cwd: assignment.cwd,
      runtimeWorkspaceRoots: writable
    })
    if (changed) {
      assignment.approvedForRequestId = thread.requestId
      await mutation.retire(thread.id)
    } else delete assignment.approvedForRequestId
  }
  if (roots.size) await validateRegisteredSources([...roots])
  checkIdle(options, ids)
  mutation.requireCurrent()
}

export function withProjectEnvironmentChange<T>(
  options: Pick<Options, 'tasks' | 'isRunning' | 'signal'>,
  work: (check: Change) => Promise<T>
): Promise<T> {
  return options.tasks.withWorkbenchMutation((m) =>
    work((before, next) => checkEnvironmentChange(m, options, before, next))
  )
}

function moveDestination(
  state: ProjectState,
  projectId: string | null
): MoveDestination | undefined {
  if (projectId === null) return undefined
  const selection: LocalProjectSelection = Object.hasOwn(state.localProjects, projectId)
    ? { projectKind: 'local', projectId }
    : { projectKind: 'path', path: projectId }
  return { selection, ...localProjectSources(state, selection) }
}

function moveTarget(destination: MoveDestination, threads: MovingThread[]): MoveTarget {
  const { roots } = destination
  const required = new Set(threads.flatMap((thread) => thread.target.runtimeWorkspaceRoots))
  const folders = [...required].filter((path) => !roots.includes(path))
  return { ...destination, roots: [...roots, ...folders], folders }
}

function assignThreads(
  before: ProjectState,
  threads: MovingThread[],
  target: MoveTarget | undefined
): ProjectState {
  const next = target?.folders.length
    ? setLocalProjectSources(before, target.selection, target.roots, target.defaultCwd)
    : {
        ...before,
        threadProjectAssignments: { ...before.threadProjectAssignments },
        threadWritableRoots: { ...before.threadWritableRoots }
      }
  const projectless = new Set(before.projectlessThreadIds)
  next.projectlessHints = { ...before.projectlessHints }
  next.threadProjectlessOutputDirectories = { ...before.threadProjectlessOutputDirectories }
  next.threadWorkspaceRootHints = { ...before.threadWorkspaceRootHints }
  for (const { id, target: previous } of threads) {
    let assignment: ThreadProjectAssignment
    if (target) {
      const { selection, roots, defaultCwd } = target
      assignment = {
        projectKind: 'local',
        cwd: defaultCwd,
        ...(selection.projectKind === 'path'
          ? { projectId: selection.path, path: selection.path }
          : { projectId: selection.projectId })
      }
      projectless.delete(id)
      delete next.projectlessHints[id]
      delete next.threadProjectlessOutputDirectories[id]
      next.threadWorkspaceRootHints[id] = roots
      next.threadWritableRoots[id] = roots
    } else {
      assignment = {
        projectKind: 'projectless',
        cwd: previous.cwd,
        workspaceRoot: previous.cwd,
        outputDirectory: null
      }
      projectless.add(id)
      next.projectlessHints[id] = { workspaceRoot: previous.cwd, outputDirectory: null }
      next.threadProjectlessOutputDirectories[id] = null
      delete next.threadWorkspaceRootHints[id]
      next.threadWritableRoots[id] = [previous.cwd]
    }
    next.threadProjectAssignments[id] = assignment
  }
  next.projectlessThreadIds = [...projectless]
  return next
}

export class ConversationActions implements ConversationMutations {
  private readonly confirmations = new Map<string, { expires: number; value: unknown }>()
  constructor(private readonly options: Options) {}

  private ask(value: unknown): string {
    if (this.confirmations.size >= 64)
      this.confirmations.delete(this.confirmations.keys().next().value!)
    const token = randomUUID()
    this.confirmations.set(token, { expires: Date.now() + 5 * 60_000, value })
    return token
  }

  private accepts(token: string | undefined, value: unknown): boolean {
    if (!token) return false
    const previous = this.confirmations.get(token)
    this.confirmations.delete(token)
    return !!previous && previous.expires > Date.now() && isDeepStrictEqual(previous.value, value)
  }

  async move(input: MoveConversationsInput): Promise<MoveConversationsResult> {
    const { tasks, store } = this.options
    const result = await tasks.withWorkbenchMutation(async (m) => {
      const original = await store.getState()
      const destination = moveDestination(original, input.projectId)
      // Existing members share newly approved roots but keep their own working directories.
      const ids = [...new Set(input.threadIds)].filter((id) => {
        const assignment = original.threadProjectAssignments[id]
        if (
          assignment?.projectKind === 'remote' ||
          (assignment?.projectKind === 'local' && assignment.managedWorktree)
        )
          throw new Error('此会话的工作区暂不支持移动。')
        return destination
          ? !assignment || !belongsToLocalProject(assignment, destination.selection)
          : assignment?.projectKind !== 'projectless'
      })
      checkIdle(this.options, ids)
      if (!ids.length) return { status: 'moved' as const, threadIds: ids }
      const owned = await m.idle(ids)
      const threads = owned.map((owner) => ({
        ...owner,
        target: approvedEnvironment(original, owner.id, owner.requestId) ?? owner.actual
      }))
      const target = destination && moveTarget(destination, threads)
      const scope = { action: 'move', threads, target }
      if (target?.folders.length && !this.accepts(input.confirmation, scope)) {
        await validateRegisteredSources(target.roots)
        return {
          status: 'confirmation' as const,
          folders: target.folders,
          confirmation: this.ask(scope)
        }
      }
      if (target?.folders.length) {
        // Cold native reads for existing destination conversations can be slow.
        // Reserve them before entering the project write queue. Commit checks any new arrivals.
        const selection = target.selection
        const affected = Object.entries(original.threadProjectAssignments)
          .filter(([, assignment]) => belongsToLocalProject(assignment, selection))
          .map(([id]) => id)
        checkIdle(this.options, affected)
        await m.idle(affected)
      }
      const state = await store.update(async (before) => {
        if (
          !isDeepStrictEqual(destination, moveDestination(before, input.projectId)) ||
          ids.some(
            (id) =>
              !isDeepStrictEqual(
                original.threadProjectAssignments[id],
                before.threadProjectAssignments[id]
              ) ||
              !isDeepStrictEqual(original.threadWritableRoots[id], before.threadWritableRoots[id])
          )
        )
          throw new Error('项目或会话已更改，请重新选择。')
        if (target?.folders.length) store.requireSourcesEditable(target.selection)
        const next = assignThreads(before, threads, target)
        await checkEnvironmentChange(m, this.options, before, next)
        return next
      })
      return { status: 'moved' as const, threadIds: ids, state }
    })
    if (result.status === 'confirmation') return result
    if (result.state) await this.options.changed('move', result.threadIds, result.state)
    return { status: 'moved', threadIds: result.threadIds }
  }

  async fork({
    threadId: id,
    requestId,
    destination = 'local'
  }: ForkConversationInput): Promise<{ threadId: string }> {
    checkIdle(this.options, [id])
    const { tasks, store, prepareWorktree } = this.options
    const worktree = destination === 'worktree'
    const { threadId, state } = await tasks.withWorkbenchMutation(async (m) => {
      const [source] = await m.idle([id])
      const previous = await store.getState()
      const assignment = previous.threadProjectAssignments[id]
      if (
        assignment?.projectKind === 'remote' ||
        (worktree && (!prepareWorktree || assignment?.projectKind !== 'local'))
      )
        throw new Error('此工作区不支持所选的分叉方式。')
      const original = approvedEnvironment(previous, id, source.requestId) ?? source.actual
      await validateRegisteredSources(original.runtimeWorkspaceRoots)
      checkIdle(this.options, [id])
      let metadata: ManagedWorktreeMetadata | undefined
      let state: ProjectState | undefined
      const threadId = await m.fork(id, requestId, {
        worktree,
        prepare: async (operationId, recovering) => {
          if (!worktree) return original
          metadata = await prepareWorktree!(id, operationId, recovering)
          return { cwd: metadata.worktreePath, runtimeWorkspaceRoots: [metadata.worktreePath] }
        },
        publish: async (forkId, target) => {
          state = await store.update((before) => {
            m.requireCurrent()
            checkIdle(this.options, [id])
            if (
              !isDeepStrictEqual(before.threadProjectAssignments[id], assignment) ||
              !isDeepStrictEqual(before.threadWritableRoots[id], previous.threadWritableRoots[id])
            )
              throw new Error('分叉期间项目目录已变更，请刷新后重试。')
            if (before.threadProjectAssignments[forkId]) return before
            if (assignment) {
              const copy = { ...assignment }
              delete copy.approvedForRequestId
              if (metadata && copy.projectKind === 'local') {
                copy.cwd = metadata.worktreePath
                copy.managedWorktree = metadata
              }
              before.threadProjectAssignments[forkId] = copy
              if (copy.projectKind === 'projectless') {
                before.projectlessThreadIds.push(forkId)
                before.projectlessHints[forkId] = {
                  workspaceRoot: copy.workspaceRoot,
                  outputDirectory: copy.outputDirectory
                }
              }
            }
            before.threadWritableRoots[forkId] = target.runtimeWorkspaceRoots
            return before
          })
        }
      })
      return { threadId, state }
    })
    await this.options.changed('fork', [threadId], state)
    return { threadId }
  }

  async delete(input: DeleteConversationInput): Promise<DeleteConversationResult> {
    const targets = 'threadId' in input ? [input.threadId] : [...new Set(input.archivedThreadIds)]
    const scope = 'threadId' in input ? 'any' : 'archived'
    checkIdle(this.options, targets)
    const { tasks, store } = this.options
    const result = await tasks.withWorkbenchMutation(async (m) => {
      const plan = await m.deletionPlan(targets)
      const action = { action: 'delete', scope, plan }
      if (!this.accepts(input.confirmation, action))
        return {
          status: 'confirmation' as const,
          childThreadIds: plan.flatMap((row) => row.childThreadIds),
          confirmation: this.ask(action)
        }
      // Native deletion is per thread. Publish the committed prefix even if a later RPC fails.
      const ids: string[] = []
      let cleanupComplete = true
      let completed = 0
      for (const { id, childThreadIds } of plan) {
        try {
          checkIdle(this.options, [id, ...childThreadIds])
          const cleaned = await m.delete(id, scope)
          cleanupComplete &&= cleaned
          ids.push(id, ...childThreadIds)
          completed++
        } catch (error) {
          if (!completed) throw error
          console.warn('[conversation-actions] DELETE_BATCH_INTERRUPTED', {
            completed,
            total: plan.length
          })
          break
        }
      }
      const removed = new Set(ids)
      const state = await store
        .update((before) => {
          for (const threadId of ids) {
            delete before.threadProjectAssignments[threadId]
            delete before.threadWritableRoots[threadId]
            delete before.threadWorkspaceRootHints[threadId]
            delete before.threadProjectlessOutputDirectories[threadId]
            delete before.projectlessHints[threadId]
          }
          before.projectlessThreadIds = before.projectlessThreadIds.filter(
            (value) => !removed.has(value)
          )
          return removeSidebarThreads(before, ids)
        })
        .catch(() => undefined)
      return { status: 'deleted' as const, ids, state, cleanupComplete, completed }
    })
    if (result.status === 'confirmation') return result
    await this.options.changed('delete', result.ids, result.state)
    if (result.completed !== targets.length)
      throw new Error('已删除 ' + result.completed + ' 个聊天，其余聊天未确认删除，请刷新列表。')
    if (!result.cleanupComplete || !result.state)
      throw new Error('会话已永久删除，但本机记录清理未完成，请刷新列表。')
    return { status: 'deleted', threadIds: result.ids }
  }
}
