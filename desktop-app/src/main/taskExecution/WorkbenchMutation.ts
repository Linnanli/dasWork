import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { CodexHistoryClient } from '@daswork/codex-app-server-client'
import type { PrivateSession } from '../auth/SessionStore'
import type { NativeThreadHost } from './NativeThreadHost'
import type { ThreadOwnerStore } from './ThreadOwnerStore'
import {
  localSessionThreadOwnerSchema,
  sessionNativePosition,
  type LocalSessionThreadOwner
} from './NativeSessionWorkflow'

export type SessionEnvironment = NonNullable<LocalSessionThreadOwner['environment']>

type DeletionTarget = { id: string; requestId: string; childThreadIds: string[] }

type MutationScope = {
  store: ThreadOwnerStore
  native: NativeThreadHost
  session: PrivateSession
  current(): void
  reserve(ids: string[]): Promise<LocalSessionThreadOwner[]>
  verify(owner: LocalSessionThreadOwner): Promise<void>
}

export type IdleThread = {
  id: string
  requestId: string
  actual: SessionEnvironment
}

/** Scoped to one Main action. Reservations exclude new sends until its final project commit. */
export class WorkbenchMutation {
  private readonly owners = new Map<string, LocalSessionThreadOwner>()
  constructor(private readonly scope: MutationScope) {}

  requireCurrent(): void {
    this.scope.current()
  }

  async idle(ids: string[]): Promise<IdleThread[]> {
    const missing = [...new Set(ids)].filter((id) => !this.owners.has(id))
    if (missing.length) {
      const owners = await this.scope.reserve(missing)
      for (const owner of owners) {
        await this.scope.verify(owner)
        this.owners.set(owner.nativeThreadId!, owner)
      }
    }
    this.requireCurrent()
    return ids.map((id) => {
      const owner = this.owners.get(id)!
      return { id, requestId: owner.workflow.intent.requestId, actual: owner.environment! }
    })
  }

  private history<T>(
    owner: LocalSessionThreadOwner,
    work: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    this.requireCurrent()
    return this.scope.native.withHistory(
      owner.nativeThreadId!,
      owner.layout,
      (client) => {
        this.requireCurrent()
        return work(client)
      },
      owner.fork?.threadId
    )
  }

  async retire(id: string): Promise<void> {
    const owner = this.owners.get(id)
    if (!owner) throw new Error('会话状态尚未确认。')
    await this.scope.native.closeWorkbenchThread(id, owner.layout!, owner.fork?.threadId)
  }

  async fork(
    id: string,
    requestId: string,
    options: {
      worktree: boolean
      prepare(operationId: string, recovering: boolean): Promise<SessionEnvironment>
      publish(threadId: string, target: SessionEnvironment): Promise<void>
    }
  ): Promise<string> {
    const [source] = await this.idle([id])
    const owner = this.owners.get(id)!
    const { store, session } = this.scope
    const sessions = await store.readSessions()
    this.requireCurrent()
    // The renderer loses its request id on reload. An unresolved operation for this
    // source and destination must be reconciled before a new fork can be issued.
    const existing =
      sessions.find((item) => item.operationId === requestId) ??
      sessions.find(
        (item) =>
          !item.nativeThreadId &&
          item.fork?.threadId === id &&
          !!item.fork.worktree === options.worktree
      )
    if (existing) {
      if (
        existing.deletedAt ||
        existing.fork?.threadId !== id ||
        !!existing.fork.worktree !== options.worktree ||
        existing.enterpriseId !== owner.enterpriseId ||
        existing.subjectId !== owner.subjectId
      )
        throw new Error('该分叉请求与已登记的操作不一致。')
      if (existing.nativeThreadId) return existing.nativeThreadId
      if (!existing.pendingForkThreadId) throw new Error('未能确认原生分叉结果，已阻止重复创建。')
      const target = await options.prepare(existing.operationId, true)
      if (!isDeepStrictEqual(existing.environment, target))
        throw new Error('分叉目录已变更，请先恢复原目录。')
      return this.publishFork(owner, existing, options.publish)
    }
    const position = sessionNativePosition(owner)!
    if (position.nativeResult !== 'COMPLETED') throw new Error('请在最近一轮完成后再分叉。')
    const target = await options.prepare(requestId, false)
    const reservation = localSessionThreadOwnerSchema.parse({
      schemaVersion: 3,
      source: 'MAIN_NATIVE_SESSION_THREAD_V2',
      enterpriseId: owner.enterpriseId,
      subjectId: owner.subjectId,
      operationId: requestId,
      clientTaskId: randomUUID(),
      nativeThreadId: null,
      environment: target,
      fork: {
        ...(options.worktree && { worktree: true }),
        threadId: id,
        turnId: position.nativeTurnId,
        requestId: source.requestId,
        layoutId: owner.layout!.intent.creationOperationId,
        layoutTaskId: owner.layout!.intent.clientTaskId
      },
      workflow: {
        schemaVersion: 3,
        profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V2',
        intent: {
          requestId,
          sessionRef: session.sessionRef,
          sessionExpiresAt: session.expiresAt,
          textHash: owner.workflow.intent.textHash,
          selection: owner.workflow.intent.selection,
          executionMode: 'TURN',
          predecessor: null
        }
      }
    })
    this.requireCurrent()
    await store.addSession(reservation)
    const fork = await this.history(owner, (client) =>
      client.forkThread(id, {
        lastTurnId: position.nativeTurnId,
        ...target,
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: 'read-only',
        excludeTurns: true,
        deferGoalContinuation: true,
        ephemeral: false
      })
    ).catch(() => {
      throw new Error('未能确认原生分叉结果，请刷新列表，暂勿重复创建。')
    })
    if (
      fork.id === id ||
      !fork.id ||
      fork.forkedFromId !== id ||
      fork.parentThreadId !== null ||
      fork.ephemeral ||
      fork.historyMode !== 'paginated' ||
      fork.status.type !== 'idle'
    )
      throw new Error('分叉结果与原会话不一致，未接入会话列表。')
    const receipt = localSessionThreadOwnerSchema.parse({
      ...reservation,
      pendingForkThreadId: fork.id
    })
    // Save the receipt before closing the live subscription. Only this id can be
    // promoted, even when the subsequent cold read or project write fails.
    try {
      await store.updateSession(receipt)
    } catch (error) {
      // A storage failure can happen before or after publication. Reconcile
      // the exact reservation once, without repeating the native request.
      const saved = await store.readSessionOriginal(requestId)
      if (isDeepStrictEqual(saved, reservation)) await store.updateSession(receipt)
      else if (!isDeepStrictEqual(saved, receipt)) throw error
    }
    return this.publishFork(owner, receipt, options.publish)
  }

  private async publishFork(
    owner: LocalSessionThreadOwner,
    receipt: LocalSessionThreadOwner,
    publish: (threadId: string, target: SessionEnvironment) => Promise<void>
  ): Promise<string> {
    const threadId = receipt.pendingForkThreadId!
    await this.retire(owner.nativeThreadId!)
    const created = localSessionThreadOwnerSchema.parse({
      ...receipt,
      pendingForkThreadId: undefined,
      layout: owner.layout,
      nativeThreadId: threadId
    })
    await this.scope.verify(created)
    this.requireCurrent()
    await publish(threadId, receipt.environment!)
    this.requireCurrent()
    await this.scope.store.updateSession(created)
    return threadId
  }

  async deletionPlan(ids: string[]): Promise<DeletionTarget[]> {
    const threads = await this.idle(ids)
    const owners = await this.scope.store.readSessions()
    const selected = new Map(threads.map((thread) => [thread.id, { ...thread, remainingForks: 0 }]))
    for (const { fork, nativeThreadId, deletedAt } of owners) {
      const parent = fork && selected.get(fork.threadId)
      if (!parent || deletedAt) continue
      if (!nativeThreadId || !selected.has(nativeThreadId))
        throw new Error('其他分叉仍在引用该会话，无法永久删除。')
      parent.remainingForks++
    }
    // A failed delete stops the batch, so all selected forks must precede their parent.
    const ordered = [...selected.values()].filter((thread) => !thread.remainingForks)
    for (const { id } of ordered) {
      const fork = this.owners.get(id)?.fork
      const parent = fork && selected.get(fork.threadId)
      if (parent && --parent.remainingForks === 0) ordered.push(parent)
    }
    if (ordered.length !== selected.size) throw new Error('无法确认分叉关系，请刷新后重试。')
    const registered = new Set(owners.map((entry) => entry.nativeThreadId))
    const plan: DeletionTarget[] = []
    for (const { id, requestId } of ordered) {
      const childThreadIds = await this.deletionChildren(id, registered)
      plan.push({ id, requestId, childThreadIds })
    }
    return plan
  }

  private async deletionChildren(
    id: string,
    registered: ReadonlySet<string | null>
  ): Promise<string[]> {
    const owner = this.owners.get(id)!
    return this.history(owner, async (client) => {
      const ids = new Set<string>()
      for (const archived of [false, true]) {
        const rows = await client.listAllThreads({
          archived,
          modelProviders: [],
          ancestorThreadId: id,
          sourceKinds: [
            'subAgent',
            'subAgentReview',
            'subAgentCompact',
            'subAgentThreadSpawn',
            'subAgentOther'
          ]
        })
        for (const row of rows) {
          if (
            row.id === id ||
            !row.parentThreadId ||
            row.status.type === 'active' ||
            registered.has(row.id)
          )
            throw new Error('关联会话仍在运行或归属未确认。')
          ids.add(row.id)
        }
        this.requireCurrent()
      }
      return [...ids].sort()
    })
  }

  async delete(id: string, scope: 'archived' | 'any'): Promise<boolean> {
    const owner = this.owners.get(id)
    if (!owner) throw new Error('会话状态尚未确认。')
    await this.history(owner, async (client) => {
      if (scope === 'archived') {
        const archived = await client.listAllThreads({ archived: true, modelProviders: [] })
        if (!archived.some((thread) => thread.id === id))
          throw new Error('该聊天已不在归档中，请刷新列表。')
      }
      this.requireCurrent()
      try {
        await client.deleteThread(id)
      } catch (error) {
        if (error instanceof Error && error.message.includes('forked history still references'))
          throw new Error('其他分叉仍在引用该会话，无法永久删除。')
        throw new Error('未能确认原生会话已删除，请刷新列表后重试。')
      }
    })
    // The RPC has committed. A journal or connection error must not suppress the
    // deletion event or leave the other windows displaying obsolete history.
    const cleanup = await Promise.allSettled([
      this.scope.store.markSessionDeleted(id, owner.workflow.intent.requestId),
      this.retire(id)
    ])
    return cleanup.every((item) => item.status === 'fulfilled')
  }
}
