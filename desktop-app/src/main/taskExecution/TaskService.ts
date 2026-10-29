import { nativeChatContinuationSource } from './NativeChatContinuation'
import { generationClosureIntentSchema } from './GenerationClosure'
import { generationLifecycleIntentSchema } from './GenerationLifecycle'
import { NativeChatJournal } from './NativeChatJournal'
import {
  enterpriseChatAttachSchema,
  type EnterpriseChatRejection,
  type EnterpriseChatRecoveryResult,
  type EnterpriseChatSubscriber
} from './NativeChatContracts'
import {
  nativeChatWorkflows,
  nativeChatBootstrapForPreparation,
  type NativeChatWorkflow,
  nativeChatStartSchema,
  nativeChatStopRequestSchema,
  nativeChatStopIntentSchema,
  nativeChatStopIds,
  nativeChatWorkflowSchema,
  nativeChatStepIds,
  nativeChatTextHash,
  gitCommitMessageBindingSchema,
  type GitCommitMessageBinding,
  type NativeChatPhase,
  type NativeChatSnapshot
} from './NativeChatWorkflow'
import type { UIMessageChunk } from 'ai'
import type { CodexHistoryClient } from '@daswork/codex-app-server-client'
import { NativeMessageStream } from './NativeMessageStream'
import { NativeExecution } from './NativeExecution'
import { CredentialRotationRunner } from './CredentialRotationRunner'
import { nativeTurnIntentSchema, type LocalNativeTurn } from './NativeTurn'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  workbenchExecutionRecoverySchema,
  type WorkbenchExecutionRecovery
} from '../../shared/codexIpcApi'
import {
  enterpriseTaskViewSchema,
  enterpriseTaskPrepareSchema,
  enterpriseTaskCleanupSchema,
  type EnterpriseTaskResult,
  type EnterpriseTaskView
} from './TaskControlContracts'
import type { PrivateSession } from '../auth/SessionStore'
import { ExecutionIdentity } from './ExecutionIdentity'
import {
  ThreadOwnerStore,
  type LocalThreadOwner,
  type LocalCredentialOperation,
  type LocalCredentialCleanup
} from './ThreadOwnerStore'
import { NativeThreadHost } from './NativeThreadHost'
import type { ModelCatalogService } from '../models/ModelCatalogService'
import type { NativeCreationStart, NativeWorkbenchSteer } from './NativeCreation'
import { CodexSteerError } from '../codexRun/CodexSteerError'
import {
  localNativeThreadBootstrapSchema,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import type { DesktopGenerationReceipt } from './DesktopGenerationProof'
import type { DesktopCredentialReceipt } from './DesktopCredentialProof'
import type { DesktopCredentialCleanupReceipt } from './DesktopCredentialCleanupProof'
import type { CredentialReplacementDelivery } from './CredentialReplacementDelivery'
import {
  enterpriseCredentialDeliveryMetadataSchema,
  type CredentialDeliveryMetadata
} from './CredentialDelivery'

export type CredentialClaimScope = Readonly<{
  operationId: string
  enterpriseId: string
  subjectId: string
  sessionRef: string
  executionInstanceId: string
  taskId: string
  nativeThreadId: string
  generation: string
  bindingId: string
  credentialId: string
  deliveryId: string
  leaseId: string
  expiresAt: string
}>
/** Main execution owner only. Implementations must authenticate the native channel before any claim. */
export type CredentialRecipient = {
  assertReady(scope: CredentialClaimScope, signal: AbortSignal): Promise<void>
  consume(
    scope: CredentialClaimScope,
    metadata: Readonly<CredentialDeliveryMetadata>,
    material: Uint8Array,
    signal: AbortSignal
  ): Promise<void>
  replace?(
    original: CredentialClaimScope,
    evidence: CredentialReplacementDelivery,
    material: Uint8Array,
    signal: AbortSignal
  ): Promise<CredentialClaimScope>
  invalidate(scope: CredentialClaimScope): Promise<void>
}
type ActiveCredentialRecipient = {
  scope: CredentialClaimScope
  expiresAt: number
  recipient: CredentialRecipient
  controller: AbortController
  timer: ReturnType<typeof setTimeout>
  rearm(scope: CredentialClaimScope, expiresAt: number): void
}

class TaskError extends Error {
  constructor(readonly code: Extract<EnterpriseTaskResult, { ok: false }>['code']) {
    super(code)
  }
}
type TaskAction =
  | 'create'
  | 'list'
  | 'read'
  | 'prepare'
  | 'issueCredential'
  | 'credentialStatus'
  | 'cleanupCredential'
  | 'credentialCleanupStatus'
type OwnerContext = {
  enterpriseId: string
  subjectId: string
  epoch: number
  expiresAt: number
  sessionRef: string
  signal: AbortSignal
}
export type WorkbenchChatOptions = {
  context: NonNullable<NativeCreationStart['workbench']>
  requireModelCurrent(): Promise<void>
  onThreadStarted(thread: { threadId: string }): Promise<void>
}
export class TaskService {
  private context?: OwnerContext
  private epoch = 0
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  private controller?: AbortController
  private readonly turns = new Set<Promise<unknown>>()
  private readonly chatWorkflows = new Map<
    string,
    {
      context: OwnerContext
      phase: NativeChatPhase
      controller: AbortController
      done: Promise<NativeChatSnapshot>
    }
  >()
  private readonly chatJournals = new Map<
    string,
    {
      context: OwnerContext
      journal: NativeChatJournal
      operation: Promise<NativeChatSnapshot>
    }
  >()
  private recipients = new Map<string, ActiveCredentialRecipient>()
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly native: NativeThreadHost,
    private readonly identity: ExecutionIdentity,
    private readonly verifySession: () => Promise<boolean>,
    private readonly catalog?: Pick<ModelCatalogService, 'currentGenerationSelection'>
  ) {}

  updateSession(session: PrivateSession | null): void {
    if (
      !this.closed &&
      session?.purpose === 'NORMAL' &&
      session.user.state === 'ACTIVE' &&
      this.context?.sessionRef === session.sessionRef &&
      this.context.enterpriseId === session.enterpriseId &&
      this.context.subjectId === session.user.id &&
      this.context.expiresAt === Date.parse(session.expiresAt)
    )
      return
    for (const entry of this.chatJournals.values()) entry.journal.invalidate()
    this.chatJournals.clear()
    this.epoch++
    this.controller?.abort()
    this.controller = new AbortController()
    for (const entry of this.recipients.values()) {
      clearTimeout(entry.timer)
      entry.controller.abort()
      const invalidation = Promise.resolve()
        .then(() => entry.recipient.invalidate(entry.scope))
        .catch(() => undefined)
      this.queue = this.queue.then(async () => {
        await invalidation
        await this.markClaimCleanup(entry.scope).catch(() => undefined)
      })
    }
    this.recipients.clear()
    this.context =
      !this.closed &&
      session?.purpose === 'NORMAL' &&
      Date.parse(session.expiresAt) > Date.now() &&
      session.user.state === 'ACTIVE'
        ? {
            enterpriseId: session.enterpriseId,
            subjectId: session.user.id,
            epoch: this.epoch,
            expiresAt: Date.parse(session.expiresAt),
            sessionRef: session.sessionRef,
            signal: this.controller.signal
          }
        : undefined
  }
  /** Main workbench history and continuation lookup always start from the durable account owner. */
  async listWorkbenchThreads(): Promise<Array<{ threadId: string; workflowRequestId?: string }>> {
    const context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owners = await this.load()
    this.requireCurrent(context)
    return owners
      .filter(
        (owner) =>
          this.belongs(context, owner) &&
          !owner.chatWorkflow?.gitCommitMessage &&
          owner.nativeThreadId &&
          owner.bootstrap?.receipt
      )
      .map((owner) => ({
        threadId: owner.nativeThreadId!,
        workflowRequestId: this.currentChatWorkflow(owner)?.requestId
      }))
  }
  async withWorkbenchHistory<T>(
    threadId: string,
    operation: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    const context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find(
      (entry) => this.belongs(context, entry) && entry.nativeThreadId === threadId
    )
    this.requireCurrent(context)
    if (!owner?.bootstrap?.receipt || owner.chatWorkflow?.gitCommitMessage)
      throw new TaskError('NOT_FOUND')
    const result = await this.native.withHistory(threadId, owner.bootstrap, operation)
    this.requireCurrent(context)
    return result
  }
  /** Cold Main reads the original business journal and GET receipts; it cannot resurrect a turn. */
  async readWorkbenchExecution(threadId: string): Promise<WorkbenchExecutionRecovery | undefined> {
    const { context, owner } = await this.workbenchExecutionOwner(threadId)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const workflow = this.currentChatWorkflow(owner)!
    if (this.chatWorkflows.get(workflow.requestId)?.context === context) return undefined
    let observation: WorkbenchExecutionRecovery['observation'] = 'CURRENT'
    try {
      const turn = owner.nativeTurns?.find(
        (entry) => entry.intent.operationId === workflow.turnOperationId
      )
      if (
        turn &&
        !owner.generationClosures?.some(
          (entry) =>
            entry.intent.preparationOperationId === workflow.preparationOperationId &&
            entry.receipt?.state === 'ACCEPTED'
        )
      ) {
        await new NativeExecution(this.store, this.native, this.identity).recover(
          owner.operationId,
          turn.intent.operationId
        )
        this.requireCurrent(context)
      }
      const cleanup = owner.credentialCleanups?.find(
        (entry) => entry.intent.operationId === owner.chatStop?.cleanupOperationId
      )
      if (cleanup && cleanup.observedCleanupState !== 'CONFIRMED')
        await this.recoverCleanup(context, owner, cleanup)
    } catch {
      this.requireCurrent(context)
      observation = 'UNAVAILABLE'
      console.warn('[workbench-task] ORIGINAL_EXECUTION_STATUS_UNAVAILABLE')
    }
    const snapshot = await this.readNativeChatOwner(context, owner, workflow.requestId)
    this.requireCurrent(context)
    if (snapshot.closure?.state === 'CLOSED' || snapshot.phase === 'REJECTED') return undefined
    return workbenchExecutionRecoverySchema.parse({
      phase: snapshot.phase,
      observation,
      closure: snapshot.closure?.state ?? null,
      credentialCleanup: snapshot.stop?.credentialCleanupState ?? null,
      upstreamStopState: 'UNKNOWN',
      costSettlementState: 'UNKNOWN'
    })
  }
  /** Existing conversation Stop also works when the RAM run was lost with Main. */
  async stopWorkbenchThread(threadId: string): Promise<void> {
    const { context, owner } = await this.workbenchExecutionOwner(threadId)
    const workflow = this.currentChatWorkflow(owner)!
    this.requireCurrent(context)
    await this.stopNativeChat({
      requestId:
        owner.chatStop?.requestId ?? this.chatControlOperationId(workflow.requestId, 'stop'),
      workflowRequestId: workflow.requestId
    })
  }
  private async workbenchExecutionOwner(
    threadId: string
  ): Promise<{ context: OwnerContext; owner: LocalThreadOwner }> {
    z.string().min(1).max(128).parse(threadId)
    const context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find(
      (entry) => this.belongs(context, entry) && entry.nativeThreadId === threadId
    )
    this.requireCurrent(context)
    if (!owner?.chatWorkflow || owner.chatWorkflow.gitCommitMessage)
      throw new TaskError('NOT_FOUND')
    return { context, owner }
  }
  /** Main-only steering keeps the current account, workflow, generation and actual turn. */
  async steerWorkbench(
    threadId: string,
    input: NativeWorkbenchSteer
  ): ReturnType<NativeThreadHost['steer']> {
    const context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find(
      (entry) => this.belongs(context, entry) && entry.nativeThreadId === threadId
    )
    this.requireCurrent(context)
    if (!owner || owner.chatWorkflow?.gitCommitMessage) throw new TaskError('NOT_FOUND')
    this.requireWorkflowCurrent(context, owner)
    const workflow = this.currentChatWorkflow(owner)
    const turn = owner.nativeTurns?.find(
      (entry) => entry.intent.operationId === workflow?.turnOperationId
    )
    if (!turn || turn.state !== 'ACTIVE' || turn.nativeTurnId !== input.expectedTurnId)
      throw new TaskError('NATIVE_UNAVAILABLE')
    const bootstrap = nativeChatBootstrapForPreparation(owner, turn.intent.preparationOperationId)
    if (!bootstrap?.receipt) throw new TaskError('NATIVE_UNAVAILABLE')
    const result = await this.native.steer(threadId, bootstrap, input)
    try {
      this.requireCurrent(context)
    } catch {
      throw new CodexSteerError('steer_result_unknown', '追加输入的原结果尚未确认。')
    }
    return result
  }
  private async workbenchGoalOwner(
    threadId: string
  ): Promise<{ bootstrap: NonNullable<LocalThreadOwner['bootstrap']>; current(): void }> {
    const context = this.context
    if (!context || !(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find(
      (entry) => this.belongs(context, entry) && entry.nativeThreadId === threadId
    )
    if (!owner || this.currentChatWorkflow(owner)?.executionMode !== 'GOAL')
      throw new TaskError('NATIVE_UNAVAILABLE')
    const current = (): void => this.requireWorkflowCurrent(context, owner)
    current()
    const bootstrap = this.currentChatBootstrap(owner)
    if (!bootstrap?.receipt) throw new TaskError('NATIVE_UNAVAILABLE')
    return { bootstrap, current }
  }
  async setWorkbenchGoal(
    threadId: string,
    params: Parameters<NativeThreadHost['setGoal']>[2]
  ): ReturnType<NativeThreadHost['setGoal']> {
    const { bootstrap, current } = await this.workbenchGoalOwner(threadId)
    const result = await this.native.setGoal(threadId, bootstrap, params)
    current()
    return result
  }
  async clearWorkbenchGoal(threadId: string): Promise<boolean> {
    const { bootstrap, current } = await this.workbenchGoalOwner(threadId)
    const result = await this.native.clearGoal(threadId, bootstrap)
    current()
    return result
  }
  execute(
    action: TaskAction,
    input: {
      requestId?: string
      clientTaskId?: string
      credentialRequestId?: string
    }
  ): Promise<EnterpriseTaskResult> {
    return this.executeControl(action, input)
  }
  private executeControl(
    action: TaskAction,
    input: {
      requestId?: string
      clientTaskId?: string
      credentialRequestId?: string
    },
    workflowRequestId?: string
  ): Promise<EnterpriseTaskResult> {
    const context = this.context
    const result = this.queue.then(async (): Promise<EnterpriseTaskResult> => {
      try {
        if (!context) throw new TaskError('AUTH_UNAVAILABLE')
        this.requireCurrent(context)
        if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
        this.requireCurrent(context)
        const owners = await this.load(input.requestId)
        this.requireCurrent(context)
        if (action === 'create') {
          const requestId = z.string().uuid().parse(input.requestId)
          const original = owners.find((owner) => owner.operationId === requestId)
          if (original) {
            this.requireOwner(context, original)
            return {
              ok: true,
              tasks: [await this.reconcile(context, original)]
            }
          }
          if (owners.some((entry) => this.controlOperationIds(entry).includes(requestId)))
            throw new TaskError('INVALID_REQUEST')
          if (owners.length >= 2048) throw new TaskError('OWNER_UNAVAILABLE')
          const owner: LocalThreadOwner = {
            schemaVersion: 1,
            source: 'MAIN_NATIVE_THREAD_START_V1',
            enterpriseId: context.enterpriseId,
            subjectId: context.subjectId,
            operationId: requestId,
            clientTaskId: randomUUID(),
            nativeThreadId: null,
            receipt: null
          }
          await this.save(() => this.store.add(owner))
          this.requireCurrent(context)
          return {
            ok: true,
            tasks: [await this.createNativeOwner(context, owner)]
          }
        }
        const owned = owners.filter((owner) => this.belongs(context, owner))
        if (action === 'list') return { ok: true, tasks: owned.map((owner) => this.view(owner)) }
        const owner = owned.find((owner) => owner.clientTaskId === input.clientTaskId)
        if (!owner) throw new TaskError('NOT_FOUND')
        if (
          owner.chatWorkflow &&
          (action === 'prepare' || action === 'issueCredential') &&
          (workflowRequestId !== this.currentChatWorkflow(owner)!.requestId ||
            this.currentChatWorkflow(owner)!.sessionRef !== context.sessionRef)
        )
          throw new TaskError('INVALID_REQUEST')
        if (action === 'prepare') return await this.prepare(context, owner, owners, input)
        if (action === 'issueCredential')
          return await this.issueCredential(context, owner, owners, input)
        if (action === 'credentialStatus') {
          const request = enterpriseTaskPrepareSchema.parse(input)
          const original = owner.credentialOperations?.find(
            (entry) => entry.intent.operationId === request.requestId
          )
          if (!original) throw new TaskError('NOT_FOUND')
          return await this.recoverCredential(context, owner, original, true)
        }
        if (action === 'cleanupCredential')
          return await this.cleanupCredential(context, owner, owners, input)
        if (action === 'credentialCleanupStatus') {
          const request = enterpriseTaskPrepareSchema.parse(input)
          const original = owner.credentialCleanups?.find(
            (entry) => entry.intent.operationId === request.requestId
          )
          if (!original) throw new TaskError('NOT_FOUND')
          return await this.recoverCleanup(context, owner, original)
        }
        let nativeHistory: EnterpriseTaskView['nativeHistory'] = 'UNCHECKED'
        if (owner.nativeThreadId) {
          this.requireCurrent(context)
          try {
            await this.native.read(owner.nativeThreadId, owner.bootstrap)
            nativeHistory = 'AVAILABLE'
          } catch {
            nativeHistory = 'UNAVAILABLE'
          }
          this.requireCurrent(context)
        }
        return {
          ok: true,
          tasks: [await this.reconcile(context, owner, nativeHistory)]
        }
      } catch (error) {
        return {
          ok: false,
          code: error instanceof TaskError ? error.code : 'INVALID_REQUEST'
        }
      }
    })
    this.queue = result.catch(() => undefined)
    return result
  }
  /** Main-only one-shot business workflow. Repeating an original request observes metadata; it never advances it. */
  startNativeChat(
    raw: { requestId: string; text: string },
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot) => void,
    workbench?: WorkbenchChatOptions
  ): Promise<NativeChatSnapshot> {
    return this.runNativeChat(raw, undefined, onChunk, onReserved, workbench)
  }
  /** Text-only generation uses the same workflow, isolated native workspace and no native environment/tools. */
  startGitCommitMessage(
    raw: { requestId: string; text: string },
    binding: GitCommitMessageBinding,
    onChunk: (chunk: UIMessageChunk) => void,
    onReserved: (snapshot: NativeChatSnapshot, fresh: boolean) => void
  ): Promise<NativeChatSnapshot> {
    return this.runNativeChat(
      raw,
      undefined,
      onChunk,
      onReserved,
      undefined,
      gitCommitMessageBindingSchema.parse(binding)
    )
  }
  private async gitCommitMessageOwner(
    requestId: string,
    repositoryHash: string
  ): Promise<LocalThreadOwner> {
    z.string().uuid().parse(requestId)
    const context = this.context
    if (!context || !(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) => entry.operationId === requestId)
    this.requireCurrent(context)
    if (
      !owner?.chatWorkflow?.gitCommitMessage ||
      owner.chatWorkflow.gitCommitMessage.repositoryHash !== repositoryHash
    )
      throw new TaskError('NOT_FOUND')
    this.requireOwner(context, owner)
    return owner
  }
  async listGitCommitMessages(repositoryHash: string): Promise<NativeChatSnapshot[]> {
    const context = this.context
    if (!context || !(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owners = await this.load()
    this.requireCurrent(context)
    return owners
      .filter(
        (owner) =>
          this.belongs(context, owner) &&
          owner.chatWorkflow?.gitCommitMessage?.repositoryHash === repositoryHash
      )
      .slice(-5)
      .reverse()
      .map((owner) => this.nativeChatSnapshot(owner))
  }
  /** Original native history only, including after restart. Never starts/resumes a turn or commits Git. */
  async readGitCommitMessage(
    requestId: string,
    repositoryHash: string
  ): Promise<{
    snapshot: NativeChatSnapshot
    text?: string
    archived: boolean | null
    credentialCleanupState: 'UNCONFIRMED' | 'PENDING' | 'CONFIRMED'
  }> {
    let owner = await this.gitCommitMessageOwner(requestId, repositoryHash)
    const context = this.context!
    const snapshot = await this.readNativeChat({ requestId })
    let cleanup = owner.credentialCleanups?.find(
      (entry) => entry.intent.credentialOperationId === owner.chatWorkflow!.issueOperationId
    )
    if (cleanup && cleanup.observedCleanupState !== 'CONFIRMED') {
      await this.executeControl('credentialCleanupStatus', {
        requestId: cleanup.intent.operationId,
        clientTaskId: owner.clientTaskId
      })
      owner = await this.gitCommitMessageOwner(requestId, repositoryHash)
      cleanup = owner.credentialCleanups?.find(
        (entry) => entry.intent.credentialOperationId === owner.chatWorkflow!.issueOperationId
      )
    }
    const result = {
      snapshot,
      archived: false,
      credentialCleanupState: cleanup?.observedCleanupState ?? 'UNCONFIRMED'
    } as {
      snapshot: NativeChatSnapshot
      text?: string
      archived: boolean | null
      credentialCleanupState: 'UNCONFIRMED' | 'PENDING' | 'CONFIRMED'
    }
    if (!owner.nativeThreadId || !owner.bootstrap?.receipt) return result
    await this.native.withHistory(owner.nativeThreadId, owner.bootstrap, async (client) => {
      const archived = await client.listThreads({ archived: true, limit: 100 })
      result.archived = archived.data.some((entry) => entry.id === owner.nativeThreadId)
        ? true
        : archived.nextCursor
          ? null
          : false
      const history = await client.listTurns(owner.nativeThreadId!, { limit: 2, itemsView: 'full' })
      this.requireCurrent(context)
      // A Git generation owns exactly one immutable input and one turn; never infer a replacement.
      if (history.nextCursor || history.data.length !== 1) return
      const turn = history.data[0]
      const original = owner.nativeTurns?.find(
        (entry) => entry.intent.operationId === owner.chatWorkflow!.turnOperationId
      )
      if (original?.nativeTurnId && turn.id !== original.nativeTurnId) return
      const users = turn.items.filter((item) => item.type === 'userMessage')
      const input = users
        .flatMap((item) =>
          item.type === 'userMessage'
            ? item.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
            : []
        )
        .join('\n')
      if (users.length !== 1 || nativeChatTextHash(input) !== owner.chatWorkflow!.textHash) return
      if (turn.status === 'completed' && turn.itemsView === 'full') {
        const messages = turn.items.filter((item) => item.type === 'agentMessage')
        const final = messages.filter(
          (item) => item.type === 'agentMessage' && item.phase === 'final_answer'
        )
        result.text = (final.length ? final : messages)
          .map((item) => (item.type === 'agentMessage' ? item.text : ''))
          .join('\n')
      }
    })
    this.requireCurrent(context)
    return result
  }
  async stopGitCommitMessage(
    requestId: string,
    repositoryHash: string
  ): Promise<NativeChatSnapshot> {
    const owner = await this.gitCommitMessageOwner(requestId, repositoryHash)
    return this.stopNativeChat({
      requestId: owner.chatStop?.requestId ?? this.chatControlOperationId(requestId, 'stop'),
      workflowRequestId: requestId
    })
  }
  /** Stable UUIDv5 identities make concurrent Stop and original finalization share one cleanup. */
  private chatControlOperationId(requestId: string, action: 'stop' | 'cleanup'): string {
    const bytes = createHash('sha1')
      .update(Buffer.from('45eb8ebaa5f54f28b7876e31b03f69f4', 'hex'))
      .update(`${requestId}:${action}`)
      .digest()
      .subarray(0, 16)
    bytes[6] = (bytes[6] & 0x0f) | 0x50
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  /** Runs only as part of the original generation, never from a status/read request. */
  async finishGitCommitMessage(requestId: string, repositoryHash: string): Promise<void> {
    let owner = await this.gitCommitMessageOwner(requestId, repositoryHash)
    const active = this.chatWorkflows.get(requestId)
    if (active) await active.done
    owner = await this.gitCommitMessageOwner(requestId, repositoryHash)
    const workflow = owner.chatWorkflow!
    try {
      await this.withdrawTurnClaim(workflow.claimOperationId)
      if (
        owner.credentialOperations?.some(
          (entry) => entry.intent.operationId === workflow.issueOperationId
        )
      ) {
        const cleanupId =
          owner.chatStop?.cleanupOperationId ??
          owner.credentialCleanups?.find(
            (entry) => entry.intent.credentialOperationId === workflow.issueOperationId
          )?.intent.operationId ??
          this.chatControlOperationId(requestId, 'cleanup')
        const cleanup = await this.executeControl('cleanupCredential', {
          requestId: cleanupId,
          clientTaskId: owner.clientTaskId,
          credentialRequestId: workflow.issueOperationId
        })
        if (!cleanup.ok) throw new TaskError('NATIVE_UNAVAILABLE')
      }
    } finally {
      if (owner.bootstrap) await this.native.abortCreation(owner.bootstrap)
    }
    const phase = this.nativeChatSnapshot(owner).phase
    if (
      !['COMPLETED', 'FAILED', 'INTERRUPTED', 'REJECTED'].includes(phase) ||
      !owner.nativeThreadId ||
      !owner.bootstrap?.receipt
    )
      return
    const context = this.context!
    await this.native.withHistory(owner.nativeThreadId, owner.bootstrap, async (client) => {
      this.requireCurrent(context)
      await client.archiveThread(owner.nativeThreadId!)
      this.requireCurrent(context)
    })
  }
  /** Explicit subsequent input only. Replays never resume effects after an unknown result. */
  continueNativeChat(
    raw: { requestId: string; workflowRequestId: string; text: string },
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot) => void,
    workbench?: WorkbenchChatOptions
  ): Promise<NativeChatSnapshot> {
    const input = z
      .object({
        requestId: z.string().uuid(),
        workflowRequestId: z.string().uuid(),
        text: z.string().min(1).max(256_000)
      })
      .strict()
      .parse(raw)
    if (input.requestId === input.workflowRequestId) throw new TaskError('INVALID_REQUEST')
    return this.runNativeChat(
      { requestId: input.requestId, text: input.text },
      input.workflowRequestId,
      onChunk,
      onReserved,
      workbench
    )
  }
  private runNativeChat(
    raw: { requestId: string; text: string },
    predecessorRequestId: string | undefined,
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot, fresh: boolean) => void,
    workbench?: WorkbenchChatOptions,
    gitCommitMessage?: GitCommitMessageBinding
  ): Promise<NativeChatSnapshot> {
    const input = nativeChatStartSchema.parse(raw),
      context = this.context
    const reserved = this.queue.then(async () => {
      if (!context) throw new TaskError('AUTH_UNAVAILABLE')
      this.requireCurrent(context)
      if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
      this.requireCurrent(context)
      const owners = await this.load(input.requestId)
      this.requireCurrent(context)
      const original = owners.find((entry) =>
        nativeChatWorkflows(entry).some((workflow) => workflow.requestId === input.requestId)
      )
      if (original) {
        this.requireOwner(context, original)
        const workflow = nativeChatWorkflows(original).find(
          (entry) => entry.requestId === input.requestId
        )!
        const continuation = original.chatContinuations?.find(
          (entry) => entry.workflow.requestId === input.requestId
        )
        if (
          workflow.textHash !== nativeChatTextHash(input.text) ||
          workflow.executionMode !== (workbench?.context.goalContinuous ? 'GOAL' : undefined) ||
          JSON.stringify(workflow.gitCommitMessage) !== JSON.stringify(gitCommitMessage) ||
          continuation?.predecessor.workflowRequestId !== predecessorRequestId
        )
          throw new TaskError('INVALID_REQUEST')
        onReserved?.(this.nativeChatSnapshot(original, workflow), false)
        return { fresh: false as const, owner: original, context, workflow }
      }
      if (owners.some((entry) => this.controlOperationIds(entry).includes(input.requestId)))
        throw new TaskError('INVALID_REQUEST')
      if (this.chatWorkflows.size >= 16 || (!predecessorRequestId && owners.length >= 2048))
        throw new TaskError('OWNER_UNAVAILABLE')
      if (this.chatJournals.size >= 16) {
        const retained = [...this.chatJournals.entries()].find(([, entry]) => entry.journal.settled)
        if (!retained) throw new TaskError('OWNER_UNAVAILABLE')
        retained[1].journal.invalidate('STREAM_UNAVAILABLE')
        this.chatJournals.delete(retained[0])
      }
      const workflow = nativeChatWorkflowSchema.parse({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_CHAT_WORKFLOW_V1',
        requestId: input.requestId,
        sessionRef: context.sessionRef,
        textHash: nativeChatTextHash(input.text),
        ...(workbench?.context.goalContinuous ? { executionMode: 'GOAL' } : {}),
        ...(gitCommitMessage ? { gitCommitMessage } : {}),
        preparationOperationId: randomUUID(),
        issueOperationId: randomUUID(),
        claimOperationId: randomUUID(),
        turnOperationId: randomUUID()
      })
      let owner: LocalThreadOwner
      if (predecessorRequestId) {
        const permanent = owners.find((entry) =>
          nativeChatWorkflows(entry).some((value) => value.requestId === predecessorRequestId)
        )
        if (!permanent?.chatWorkflow || permanent.chatWorkflow.gitCommitMessage)
          throw new TaskError('NOT_FOUND')
        this.requireOwner(context, permanent)
        if (
          this.currentChatWorkflow(permanent)!.requestId !== predecessorRequestId ||
          nativeChatWorkflows(permanent).some((entry) => this.chatWorkflows.has(entry.requestId))
        )
          throw new TaskError('NATIVE_UNAVAILABLE')
        const source = nativeChatContinuationSource(permanent)
        const result = await this.store.reserveNativeChatContinuation(permanent.operationId, {
          workflow,
          predecessor: source.predecessor
        })
        if (!result.fresh) throw new TaskError('NATIVE_UNAVAILABLE')
        owner = {
          ...permanent,
          chatContinuations: [...(permanent.chatContinuations ?? []), result.entry]
        }
      } else {
        owner = {
          schemaVersion: 1,
          source: 'MAIN_NATIVE_THREAD_START_V1',
          enterpriseId: context.enterpriseId,
          subjectId: context.subjectId,
          operationId: input.requestId,
          clientTaskId: randomUUID(),
          nativeThreadId: null,
          receipt: null,
          chatWorkflow: workflow
        }
        await this.save(() => this.store.add(owner))
      }
      this.requireCurrent(context)
      const journal = new NativeChatJournal(
        input.requestId,
        (bytes) =>
          [...this.chatJournals.values()].reduce((total, entry) => total + entry.journal.bytes, 0) +
            bytes <=
          64 * 1024 * 1024,
        input.text
      )
      this.chatWorkflows.set(input.requestId, {
        context,
        phase: 'CREATING',
        controller: new AbortController(),
        done: operation
      })
      this.chatJournals.set(input.requestId, { context, journal, operation })
      onReserved?.(this.nativeChatSnapshot(owner, workflow), true)
      return { fresh: true as const, owner, context, workflow }
    })
    this.queue = reserved.catch(() => undefined)
    const operation: Promise<NativeChatSnapshot> = reserved.then(
      async ({ fresh, owner, context, workflow }) => {
        this.requireCurrent(context)
        if (!fresh) return this.nativeChatSnapshot(owner, workflow)
        const phase = (value: NativeChatPhase): void => {
          this.requireCurrent(context)
          const active = this.chatWorkflows.get(input.requestId)
          if (!active || active.context !== context || active.controller.signal.aborted)
            throw new TaskError('NATIVE_UNAVAILABLE')
          active.phase = value
        }
        try {
          const requireBusinessModel = async (): Promise<void> => {
            if (
              gitCommitMessage &&
              JSON.stringify(await this.catalog?.currentGenerationSelection()) !==
                JSON.stringify(gitCommitMessage.selection)
            )
              throw new TaskError('NATIVE_UNAVAILABLE')
          }
          await requireBusinessModel()
          const creation = this.queue.then(async () => {
            const nativeContext = workbench && {
              ...workbench.context,
              onReady: () => workbench.onThreadStarted({ threadId: owner.nativeThreadId! })
            }
            if (predecessorRequestId)
              await this.createNativeContinuation(context, owner, workflow, nativeContext)
            else await this.createNativeOwner(context, owner, nativeContext)
          })
          this.queue = creation.catch(() => undefined)
          await creation
          if (workbench) {
            this.requireCurrent(context)
            if (!workbench.context.goalContinuous)
              await workbench.onThreadStarted({ threadId: owner.nativeThreadId! })
            await workbench.requireModelCurrent()
            this.requireCurrent(context)
          }
          phase('PREPARING')
          await requireBusinessModel()
          const prepared = await this.executeControl(
            'prepare',
            {
              requestId: workflow.preparationOperationId,
              clientTaskId: owner.clientTaskId
            },
            input.requestId
          )
          if (!prepared.ok || prepared.generationControl?.state !== 'PREPARED')
            throw new Error('Original preparation unavailable')
          phase('ISSUING')
          const issued = await this.executeControl(
            'issueCredential',
            {
              requestId: workflow.issueOperationId,
              clientTaskId: owner.clientTaskId
            },
            input.requestId
          )
          if (!issued.ok || issued.credentialControl?.state !== 'ACCEPTED')
            throw new Error('Original issue unavailable')
          phase('CLAIMING')
          const claimed = await this.claimCredential({
            requestId: workflow.claimOperationId,
            clientTaskId: owner.clientTaskId
          })
          if (!claimed.ok || claimed.credentialControl?.materialState !== 'CONSUMED')
            throw new Error('Original claim unavailable')
          phase('STARTING')
          await requireBusinessModel()
          await workbench?.requireModelCurrent()
          await this.startNativeTurn(
            {
              requestId: workflow.turnOperationId,
              clientTaskId: owner.clientTaskId,
              text: input.text
            },
            (chunk) => {
              this.requireCurrent(context)
              const entry = this.chatJournals.get(input.requestId)
              if (!entry || entry.context !== context)
                throw new Error('Original replay owner unavailable')
              entry.journal.append({ type: 'chunk', chunk })
              onChunk?.(chunk)
            }
          )
          this.requireCurrent(context)
        } catch {
          // An uncertain workflow is never resumed. Close only its original live resources.
          console.warn(
            `[workbench-task] ${this.chatWorkflows.get(input.requestId)?.phase ?? 'UNKNOWN'}_FAILED`
          )
          await this.withdrawTurnClaim(workflow.claimOperationId)
          const latest = (await this.load()).find(
            (entry) => entry.operationId === owner.operationId
          )
          const bootstrap =
            latest && nativeChatBootstrapForPreparation(latest, workflow.preparationOperationId)
          if (bootstrap) await this.native.abortCreation(bootstrap).catch(() => undefined)
        } finally {
          this.chatWorkflows.delete(input.requestId)
        }
        this.requireCurrent(context)
        const latest = (await this.load()).find((entry) => entry.operationId === owner.operationId)
        this.requireCurrent(context)
        if (!latest) throw new TaskError('OWNER_UNAVAILABLE')
        return this.nativeChatSnapshot(latest, workflow)
      }
    )
    const finishJournal = (phase: NativeChatSnapshot['phase']): void => {
      const entry = this.chatJournals.get(input.requestId)
      if (entry?.operation === operation) entry.journal.complete(phase)
    }
    void operation.then(
      (snapshot) => finishJournal(snapshot.phase),
      () => finishJournal('UNKNOWN')
    )
    this.turns.add(operation)
    void operation.finally(() => this.turns.delete(operation)).catch(() => undefined)
    return operation
  }
  /** Owner-filtered original metadata for reconciling a lost admission reply or window reload. */
  async listNativeChats(): Promise<NativeChatSnapshot[]> {
    const context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owners = await this.load()
    this.requireCurrent(context)
    return owners
      .filter(
        (owner) =>
          owner.chatWorkflow && !owner.chatWorkflow.gitCommitMessage && this.belongs(context, owner)
      )
      .map((owner) => this.nativeChatSnapshot(owner))
  }
  /** Renderer business admission acknowledges only the durable original reservation, never a successful inference. */
  launchNativeChat(raw: { requestId: string; text: string }): Promise<NativeChatSnapshot> {
    return new Promise((resolve, reject) => {
      try {
        void this.startNativeChat(raw, undefined, resolve).catch(reject)
      } catch (error) {
        reject(error)
      }
    })
  }
  /** Return the durable successor reservation without waiting for inference to finish. */
  launchNativeChatContinuation(raw: {
    requestId: string
    workflowRequestId: string
    text: string
  }): Promise<NativeChatSnapshot> {
    return new Promise((resolve, reject) => {
      try {
        void this.continueNativeChat(raw, undefined, resolve).catch(reject)
      } catch (error) {
        reject(error)
      }
    })
  }
  /** Owner-checked ordered metadata only. Reconcile original receipts with GET; never resume execution. */
  async readNativeChatHistory(raw: {
    requestId: string
    beforeGeneration?: string
    limit?: number
  }): Promise<{
    clientTaskId: string
    snapshots: NativeChatSnapshot[]
    nextBeforeGeneration: string | null
  }> {
    const context = this.context
    const selected = await this.readNativeChat({ requestId: raw.requestId })
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) => entry.clientTaskId === selected.clientTaskId)
    this.requireCurrent(context)
    if (!owner?.chatWorkflow) throw new TaskError('OWNER_UNAVAILABLE')
    this.requireOwner(context, owner)
    const page = await this.store.readHistoryPage(
      owner.operationId,
      raw.beforeGeneration,
      raw.limit
    )
    this.requireCurrent(context)
    return {
      clientTaskId: owner.clientTaskId,
      snapshots: page.entries
        .map((entry) => {
          this.requireOwner(context, entry.owner)
          const workflow = nativeChatWorkflows(entry.owner).find(
            (value) => value.requestId === entry.workflowRequestId
          )!
          return this.nativeChatSnapshot(entry.owner, workflow)
        })
        .reverse(),
      nextBeforeGeneration: page.nextBeforeGeneration
    }
  }
  /** Read-only UI baseline. No native history, credential recovery or workflow advancement. */
  async recoverNativeChat(raw: {
    requestId: string
  }): Promise<Extract<EnterpriseChatRecoveryResult, { ok: true }>> {
    const context = this.context
    const snapshot = await this.readNativeChat(raw)
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const entry = this.chatJournals.get(snapshot.requestId)
    const originalText = entry?.context === context ? entry.journal.readOriginalText() : null
    return {
      ok: true,
      snapshot,
      replay:
        originalText === null ? { state: 'UNAVAILABLE' } : { state: 'AVAILABLE', originalText }
    }
  }
  /** Fresh owner validation followed by original RAM replay only. No native RPC or workflow advancement. */
  async attachNativeChat(
    raw: { requestId: string; streamId: string; afterSequence: number },
    subscriber: EnterpriseChatSubscriber
  ): Promise<() => void> {
    const input = enterpriseChatAttachSchema.parse(raw),
      context = this.context
    await this.readNativeChat({ requestId: input.requestId })
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const entry = this.chatJournals.get(input.requestId)
    if (!entry || entry.context !== context) throw new Error('STREAM_UNAVAILABLE')
    return entry.journal.attach(input.afterSequence, {
      send: (message) => {
        this.requireCurrent(context)
        subscriber.send(message)
      },
      close: () => subscriber.close()
    })
  }
  /** Main-only stop intent. Its acknowledgment certifies no upstream stop or final fee. */
  async stopNativeChat(raw: {
    requestId: string
    workflowRequestId: string
  }): Promise<NativeChatSnapshot> {
    const input = nativeChatStopRequestSchema.parse(raw),
      context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) =>
      nativeChatWorkflows(entry).some((workflow) => workflow.requestId === input.workflowRequestId)
    )
    this.requireCurrent(context)
    if (!owner?.chatWorkflow) throw new TaskError('NOT_FOUND')
    this.requireOwner(context, owner)
    if (owner.chatStop) {
      if (owner.chatStop.requestId !== input.requestId) throw new TaskError('INVALID_REQUEST')
      return this.nativeChatSnapshot(owner)
    }
    if (this.currentChatWorkflow(owner)!.requestId !== input.workflowRequestId)
      throw new TaskError('INVALID_REQUEST')
    const intent = nativeChatStopIntentSchema.parse({
      ...input,
      schemaVersion: 1,
      profile: 'MAIN_NATIVE_CHAT_STOP_V1',
      sessionRef: context.sessionRef,
      requestedAt: new Date().toISOString(),
      cleanupOperationId: owner.chatWorkflow.gitCommitMessage
        ? this.chatControlOperationId(owner.chatWorkflow.requestId, 'cleanup')
        : randomUUID()
    })
    let stored: ReturnType<typeof nativeChatStopIntentSchema.parse>, fresh: boolean
    try {
      const result = await this.store.requestNativeChatStop(owner.operationId, intent)
      stored = result.intent
      fresh = result.fresh
    } catch {
      // A storage failure cannot leave the authorized original execution able to confirm more sends.
      // No durable stop acknowledgment is returned, and no remote cleanup is signed from an unsaved intent.
      this.trackBackground(this.withdrawNativeChatLocally(owner).local)
      throw new TaskError('OWNER_UNAVAILABLE')
    }
    // A later session change cannot restore original authority or suppress local withdrawal.
    const withdrawn = this.withdrawNativeChatLocally(owner)
    if (fresh) {
      // Fence known preparation immediately; remote reporting cannot delay local withdrawal.
      this.trackBackground(this.reportGenerationLifecycle(context, owner.operationId, 'STOP'))
      // Wait outside the control queue for original receipts/terminal writes; never race a stale cleanup snapshot.
      const cleanup = Promise.allSettled([
        withdrawn.local,
        ...(withdrawn.done ? [withdrawn.done] : [])
      ]).then(async () => {
        this.requireCurrent(context)
        // An in-flight original preparation may have become known only after the first fence attempt.
        // Atomic reservation prevents a second signature, and reporting failure cannot suppress cleanup.
        return Promise.allSettled([
          this.reportGenerationLifecycle(context, owner.operationId, 'STOP'),
          this.executeControl('cleanupCredential', {
            requestId: stored.cleanupOperationId,
            clientTaskId: owner.clientTaskId,
            credentialRequestId: this.currentChatWorkflow(owner)!.issueOperationId
          })
        ])
      })
      this.trackBackground(cleanup)
    } else this.trackBackground(withdrawn.local)
    this.requireCurrent(context)
    const latest = (await this.load()).find((entry) => entry.operationId === owner.operationId)
    this.requireCurrent(context)
    if (!latest) throw new TaskError('OWNER_UNAVAILABLE')
    return this.nativeChatSnapshot(latest)
  }
  /** Original metadata only. Missing lifecycle acknowledgments are recovered by GET; no step, signature or turn is repeated. */
  async readNativeChat(raw: { requestId: string }): Promise<NativeChatSnapshot> {
    const input = z.object({ requestId: z.string().uuid() }).strict().parse(raw),
      context = this.context
    if (!context) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load(input.requestId)).find((entry) =>
      nativeChatWorkflows(entry).some((workflow) => workflow.requestId === input.requestId)
    )
    this.requireCurrent(context)
    if (!owner?.chatWorkflow) throw new TaskError('NOT_FOUND')
    this.requireOwner(context, owner)
    return this.readNativeChatOwner(context, owner, input.requestId)
  }
  private async readNativeChatOwner(
    context: OwnerContext,
    owner: LocalThreadOwner,
    requestId: string
  ): Promise<NativeChatSnapshot> {
    await Promise.allSettled([
      ...(owner.generationLifecycles ?? [])
        .filter((entry) => !entry.receipt)
        .map(async (entry) => {
          const receipt = await this.identity.readGenerationLifecycle(
            entry.intent,
            entry.sessionRef
          )
          this.requireCurrent(context)
          await this.store.recordGenerationLifecycleReceipt(owner.operationId, receipt)
        }),
      ...(owner.generationClosures ?? [])
        .filter((entry) => !entry.receipt)
        .map(async (entry) => {
          const receipt = await this.identity.readGenerationClosure(entry.intent, entry.sessionRef)
          this.requireCurrent(context)
          await this.store.recordGenerationClosureReceipt(owner.operationId, receipt)
        })
    ])
    this.requireCurrent(context)
    const latest = (await this.load(requestId)).find(
      (entry) => entry.operationId === owner.operationId
    )
    this.requireCurrent(context)
    if (!latest) throw new TaskError('OWNER_UNAVAILABLE')
    return this.nativeChatSnapshot(
      latest,
      nativeChatWorkflows(latest).find((entry) => entry.requestId === requestId)!
    )
  }
  private async reportGenerationLifecycle(
    context: OwnerContext,
    ownerOperationId: string,
    action: 'STOP' | 'NATIVE_TERMINAL',
    turnOperationId?: string
  ): Promise<void> {
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) => entry.operationId === ownerOperationId)
    this.requireCurrent(context)
    if (!owner?.receipt || !owner.nativeThreadId) return
    this.requireOwner(context, owner)
    const turn = owner.nativeTurns?.find(
      (entry) =>
        entry.intent.operationId ===
        (turnOperationId ?? this.currentChatWorkflow(owner)?.turnOperationId)
    )
    if (
      action === 'STOP'
        ? !owner.chatStop || owner.chatStop.sessionRef !== context.sessionRef
        : !turn?.nativeTurnId ||
          !['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state) ||
          turn.intent.sessionRef !== context.sessionRef
    )
      return
    const preparationId =
      action === 'STOP'
        ? this.currentChatWorkflow(owner)?.preparationOperationId
        : turn?.intent.preparationOperationId
    const prepared = owner.generationOperations?.find(
      (entry) => entry.intent.operationId === preparationId
    )?.receipt
    if (
      !prepared ||
      prepared.state !== 'PREPARED' ||
      owner.generationLifecycles?.some(
        (entry) =>
          entry.intent.generation === prepared.preparation.generation &&
          entry.intent.action === action
      )
    )
      return
    const proof = this.identity.currentProof
    if (
      !proof ||
      proof.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== context.enterpriseId ||
      (action === 'NATIVE_TERMINAL' &&
        proof.executionInstanceId !== turn!.intent.executionInstanceId)
    )
      return
    const intent = generationLifecycleIntentSchema.parse({
      schemaVersion: 1,
      operationId: randomUUID(),
      taskId: owner.receipt.taskId,
      generation: prepared.preparation.generation,
      preparationOperationId: prepared.operationId,
      executionInstanceId: proof.executionInstanceId,
      nativeThreadId: owner.nativeThreadId,
      nativeTurnId: turn?.nativeTurnId ?? null,
      action,
      nativeResult: action === 'STOP' ? null : turn!.state
    })
    const receipt = await this.identity.recordGenerationLifecycle(
      intent,
      context.sessionRef,
      async (fixed) => {
        this.requireCurrent(context)
        const reserved = await this.store.reserveGenerationLifecycle(owner.operationId, {
          intent: fixed,
          sessionRef: context.sessionRef,
          receipt: null
        })
        if (!reserved.fresh)
          throw new Error('Original lifecycle already reserved; only its GET is permitted')
        this.requireCurrent(context)
      }
    )
    this.requireCurrent(context)
    await this.store.recordGenerationLifecycleReceipt(owner.operationId, receipt)
    if (action === 'NATIVE_TERMINAL' && receipt.state === 'ACCEPTED')
      await this.reportGenerationClosure(context, owner.operationId, intent.operationId)
  }
  /** Only the original live terminal path may reserve and sign a closure. Reloads only GET its receipt. */
  private async reportGenerationClosure(
    context: OwnerContext,
    ownerOperationId: string,
    lifecycleOperationId: string
  ): Promise<void> {
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) => entry.operationId === ownerOperationId)
    this.requireCurrent(context)
    if (!owner?.receipt || !owner.nativeThreadId || owner.chatStop) return
    this.requireOwner(context, owner)
    const lifecycle = owner.generationLifecycles?.find(
      (entry) => entry.intent.operationId === lifecycleOperationId
    )
    if (
      lifecycle?.receipt?.state !== 'ACCEPTED' ||
      lifecycle.intent.action !== 'NATIVE_TERMINAL' ||
      lifecycle.sessionRef !== context.sessionRef ||
      owner.generationClosures?.some(
        (entry) => entry.intent.generation === lifecycle.intent.generation
      )
    )
      return
    const turn = owner.nativeTurns?.find(
      (entry) =>
        entry.intent.preparationOperationId === lifecycle.intent.preparationOperationId &&
        entry.nativeTurnId === lifecycle.intent.nativeTurnId
    )
    const prepared = owner.generationOperations?.find(
      (entry) => entry.intent.operationId === lifecycle.intent.preparationOperationId
    )?.receipt
    const proof = this.identity.currentProof
    if (
      !turn?.activityEvidence ||
      !turn.nativeTurnId ||
      turn.state !== lifecycle.intent.nativeResult ||
      turn.intent.sessionRef !== context.sessionRef ||
      !prepared ||
      prepared.state !== 'PREPARED' ||
      !proof ||
      proof.enterpriseId !== context.enterpriseId ||
      proof.sessionRef !== context.sessionRef ||
      proof.executionInstanceId !== turn.intent.executionInstanceId
    )
      return
    const task = await this.identity.readCurrentTask(owner.receipt)
    this.requireCurrent(context)
    if (
      !(
        (task.state === 'READY' && task.version === prepared.version) ||
        (task.state === 'RUNNING' && task.version === (BigInt(prepared.version) + 1n).toString())
      )
    )
      return
    const intent = generationClosureIntentSchema.parse({
      schemaVersion: 1,
      operationId: randomUUID(),
      taskId: owner.receipt.taskId,
      generation: prepared.preparation.generation,
      expectedVersion: task.version,
      preparationOperationId: prepared.operationId,
      lifecycleOperationId,
      executionInstanceId: proof.executionInstanceId,
      nativeThreadId: owner.nativeThreadId,
      nativeTurnId: turn.nativeTurnId,
      nativeResult: turn.state,
      activityEvidence: turn.activityEvidence
    })
    const receipt = await this.identity.recordGenerationClosure(
      intent,
      context.sessionRef,
      async (fixed) => {
        this.requireCurrent(context)
        const latest = (await this.load()).find((entry) => entry.operationId === owner.operationId)
        this.requireCurrent(context)
        if (latest?.chatStop)
          throw new Error('Original chat was stopped before closure reservation')
        const reserved = await this.store.reserveGenerationClosure(owner.operationId, {
          intent: fixed,
          sessionRef: context.sessionRef,
          receipt: null
        })
        if (!reserved.fresh)
          throw new Error('Original closure already reserved; only its GET is permitted')
        this.requireCurrent(context)
      }
    )
    this.requireCurrent(context)
    await this.store.recordGenerationClosureReceipt(owner.operationId, receipt)
  }
  private trackBackground(operation: Promise<unknown>): void {
    this.turns.add(operation)
    void operation.finally(() => this.turns.delete(operation)).catch(() => undefined)
  }
  private withdrawNativeChatLocally(owner: LocalThreadOwner): {
    local: Promise<unknown>
    done?: Promise<NativeChatSnapshot>
  } {
    const workflows = nativeChatWorkflows(owner)
    const active = workflows
      .map((entry) => this.chatWorkflows.get(entry.requestId))
      .filter((entry) => !!entry)
    for (const entry of active) entry.controller.abort()
    const local = Promise.allSettled(
      workflows.flatMap((entry) => {
        const bootstrap = nativeChatBootstrapForPreparation(owner, entry.preparationOperationId)
        return [
          this.withdrawTurnClaim(entry.claimOperationId),
          ...(bootstrap ? [this.native.abortCreation(bootstrap)] : [])
        ]
      })
    )
    return { local, done: active.at(-1)?.done }
  }
  private nativeChatSnapshot(
    owner: LocalThreadOwner,
    workflow: NativeChatWorkflow = this.currentChatWorkflow(owner)!
  ): NativeChatSnapshot {
    const turn = owner.nativeTurns?.find(
      (entry) => entry.intent.operationId === workflow.turnOperationId
    )
    // Only receipts for this immutable workflow and no turn can establish a pre-inference refusal.
    // A missing/accepted receipt, a different operation or any actual turn remains a separate outcome.
    let rejection: EnterpriseChatRejection | null = null
    if (!turn) {
      const preparation = owner.generationOperations?.find(
        (entry) => entry.intent.operationId === workflow.preparationOperationId
      )?.receipt
      const issue = owner.credentialOperations?.find(
        (entry) =>
          entry.intent.operationId === workflow.issueOperationId && entry.intent.action === 'ISSUE'
      )?.receipt
      const claim = owner.credentialOperations?.find(
        (entry) =>
          entry.intent.operationId === workflow.claimOperationId && entry.intent.action === 'CLAIM'
      )?.receipt
      if (preparation?.state === 'REJECTED')
        rejection = { stage: 'PREPARATION', reasonCode: preparation.errorCode }
      else if (issue?.state === 'REJECTED')
        rejection = { stage: 'ISSUE', reasonCode: issue.errorCode }
      else if (claim?.state === 'REJECTED')
        rejection = { stage: 'CLAIM', reasonCode: claim.errorCode }
    }
    const active = this.chatWorkflows.get(workflow.requestId)
    let phase: NativeChatSnapshot['phase'] = 'UNKNOWN'
    if (turn?.state === 'COMPLETED' || turn?.state === 'FAILED' || turn?.state === 'INTERRUPTED')
      phase = turn.state
    else if (owner.chatStop) phase = 'STOP_REQUESTED'
    else if (rejection) phase = 'REJECTED'
    else if (turn?.state !== 'UNKNOWN' && active && active.context === this.context)
      phase = turn?.state === 'ACTIVE' ? 'ACTIVE' : active.phase
    const closure = owner.generationClosures?.find(
      (entry) =>
        entry.intent.preparationOperationId === workflow.preparationOperationId &&
        entry.intent.nativeTurnId === turn?.nativeTurnId
    )
    return {
      requestId: workflow.requestId,
      clientTaskId: owner.clientTaskId,
      phase,
      rejection: phase === 'REJECTED' ? rejection : null,
      nativeTurnId: turn?.nativeTurnId ?? null,
      runtimeQualified: false,
      closure: closure
        ? {
            state:
              closure.receipt?.state === 'ACCEPTED'
                ? 'CLOSED'
                : closure.receipt?.state === 'REJECTED'
                  ? 'REJECTED'
                  : 'UNCONFIRMED',
            closedAt: closure.receipt?.closedAt ?? null,
            upstreamStopState: 'UNKNOWN',
            costSettlementState: 'UNKNOWN'
          }
        : null,
      stop: owner.chatStop
        ? {
            requestId: owner.chatStop.requestId,
            credentialCleanupState:
              owner.credentialCleanups?.find(
                (entry) => entry.intent.operationId === owner.chatStop!.cleanupOperationId
              )?.observedCleanupState ?? 'UNCONFIRMED',
            upstreamStopState: 'UNKNOWN'
          }
        : null
    }
  }
  private async createNativeOwner(
    context: OwnerContext,
    owner: LocalThreadOwner,
    workbench?: NativeCreationStart['workbench']
  ): Promise<EnterpriseTaskView> {
    this.requireWorkflowCurrent(context, owner)
    let config: Readonly<NativeThreadBootstrapConfig>
    try {
      config = await this.identity.prepareNativeThreadBootstrap(
        {
          creationOperationId: owner.operationId,
          clientTaskId: owner.clientTaskId
        },
        async (intent) => {
          this.requireWorkflowCurrent(context, owner)
          owner.bootstrap = { intent, receipt: null }
          await this.save(() => this.store.update(owner))
          this.requireWorkflowCurrent(context, owner)
        }
      )
    } catch (error) {
      this.requireWorkflowCurrent(context, owner)
      if (error instanceof TaskError) throw error
      throw new TaskError('NATIVE_UNAVAILABLE')
    }
    const proof = this.requireWorkflowBootstrap(context, owner, config)
    if (!owner.bootstrap) throw new TaskError('NATIVE_UNAVAILABLE')
    owner.bootstrap = localNativeThreadBootstrapSchema.parse({
      intent: owner.bootstrap.intent,
      receipt: config
    })
    await this.save(() => this.store.update(owner))
    this.requireWorkflowBootstrap(context, owner, config)
    try {
      owner.nativeThreadId = z
        .string()
        .regex(/^[A-Za-z0-9._:-]{1,128}$/)
        .parse(
          await this.native.start({
            ...(workbench ? { workbench } : {}),
            bootstrap: owner.bootstrap,
            authorityExpiresAt: new Date(
              Math.min(context.expiresAt, Date.parse(proof.expiresAt))
            ).toISOString(),
            signal: this.workflowSignal(context, owner),
            requireCurrent: () => {
              this.requireWorkflowBootstrap(context, owner, config)
            }
          })
        )
    } catch (error) {
      this.requireWorkflowCurrent(context, owner)
      if (error instanceof TaskError) throw error
      throw new TaskError('NATIVE_UNAVAILABLE')
    }
    // Preserve the original owner even if logout happened during native thread/start.
    try {
      await this.save(() => this.store.update(owner))
    } catch (error) {
      await this.native.abortCreation(owner.bootstrap).catch(() => undefined)
      throw error
    }
    this.requireWorkflowCurrent(context, owner)
    try {
      owner.receipt = await this.identity.createTask({
        operationId: owner.operationId,
        clientTaskId: owner.clientTaskId,
        nativeThreadId: owner.nativeThreadId
      })
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('REGISTRATION_UNCONFIRMED')
    }
    this.requireWorkflowCurrent(context, owner)
    await this.save(() => this.store.update(owner))
    this.requireWorkflowCurrent(context, owner)
    return this.view(owner)
  }
  /** Private Main orchestration. Production defaults only to the original live native recipient; no Renderer CLAIM route. */
  claimCredential(
    input: { requestId: string; clientTaskId: string },
    recipient?: CredentialRecipient
  ): Promise<EnterpriseTaskResult> {
    const context = this.context
    const result = this.queue.then(async (): Promise<EnterpriseTaskResult> => {
      try {
        if (!context) throw new TaskError('AUTH_UNAVAILABLE')
        this.requireCurrent(context)
        if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
        this.requireCurrent(context)
        const owners = await this.load()
        const parsed = enterpriseTaskPrepareSchema.parse(input)
        this.requireCurrent(context)
        const owner = owners.find(
          (entry) => this.belongs(context, entry) && entry.clientTaskId === parsed.clientTaskId
        )
        if (!owner) throw new TaskError('NOT_FOUND')
        if (!recipient && (!owner.nativeThreadId || !this.currentChatBootstrap(owner)?.receipt))
          throw new TaskError('CREDENTIAL_UNCONFIRMED')
        const target =
          recipient ??
          (await this.native.recipient(owner.nativeThreadId!, this.currentChatBootstrap(owner)!))
        this.requireCurrent(context)
        return await this.receiveCredential(context, owner, owners, parsed, target)
      } catch (error) {
        return {
          ok: false,
          code: error instanceof TaskError ? error.code : 'CREDENTIAL_UNCONFIRMED'
        }
      }
    })
    this.queue = result.catch(() => undefined)
    return result
  }
  /** Private Main execution entry. No Renderer raw RPC, model route or independent provenance is accepted. */
  startNativeTurn(
    raw: { requestId: string; clientTaskId: string; text: string },
    onChunk?: (chunk: UIMessageChunk) => void
  ): Promise<LocalNativeTurn> {
    const context = this.context
    const input = z
      .object({
        requestId: z.string().uuid(),
        clientTaskId: z.string().uuid(),
        text: z.string().min(1).max(256_000)
      })
      .strict()
      .parse(raw)
    const execution = new NativeExecution(this.store, this.native, this.identity)
    const reserved = this.queue.then(async () => {
      if (!context) throw new Error('Original session unavailable')
      this.requireCurrent(context)
      if (!(await this.verifySession())) throw new Error('Current business session unavailable')
      this.requireCurrent(context)
      const owners = await this.load()
      const owner = owners.find(
        (entry) => this.belongs(context, entry) && entry.clientTaskId === input.clientTaskId
      )
      if (owner) this.requireWorkflowCurrent(context, owner)
      const bootstrap = owner && this.currentChatBootstrap(owner)
      if (
        owner?.chatWorkflow &&
        this.currentChatWorkflow(owner)!.turnOperationId !== input.requestId
      )
        throw new Error('Original workflow turn differs')
      if (!owner?.receipt || !owner.nativeThreadId || !bootstrap?.receipt || !this.catalog)
        throw new Error('Original prepared native owner unavailable')
      if (
        owners.some(
          (entry) =>
            this.controlOperationIds(entry).includes(input.requestId) &&
            !(
              entry === owner &&
              this.currentChatWorkflow(owner)?.turnOperationId === input.requestId
            )
        )
      )
        throw new Error('Original operation already exists; inspect its metadata')
      // V1 preparation has one real turn. An unknown attempt cannot be replaced with another turn.
      if (
        owner.nativeTurns?.some(
          (entry) =>
            entry.intent.preparationOperationId ===
            this.currentChatWorkflow(owner)?.preparationOperationId
        ) ||
        (!owner.chatWorkflow && owner.nativeTurns?.length)
      )
        throw new Error('Original prepared turn already attempted')
      const preparations = this.currentPreparations(owner) ?? []
      const preparation = preparations.length === 1 ? preparations[0] : undefined
      const prepared = preparation?.receipt
      const claims =
        owner.credentialOperations?.filter(
          (entry) =>
            entry.intent.action === 'CLAIM' &&
            entry.intent.preparationOperationId === prepared?.operationId &&
            entry.materialState === 'CONSUMED' &&
            entry.delivery &&
            entry.receipt?.state === 'ACCEPTED'
        ) ?? []
      if (
        !prepared ||
        prepared.state !== 'PREPARED' ||
        claims.length !== 1 ||
        owner.generationOperations?.some((entry) => !entry.receipt)
      )
        throw new Error('Original preparation or consumed claim unavailable')
      const claim = claims[0],
        active = this.recipients.get(claim.intent.operationId)
      const proof = this.requireWorkflowBootstrap(context, owner, bootstrap.receipt)
      if (
        !active ||
        active.controller.signal.aborted ||
        prepared.sessionRef !== context.sessionRef ||
        prepared.executionInstanceId !== proof.executionInstanceId ||
        active.scope.taskId !== owner.receipt.taskId ||
        active.scope.nativeThreadId !== owner.nativeThreadId ||
        active.scope.credentialId !== prepared.preparation.credentialId ||
        active.scope.bindingId !== prepared.preparation.bindingId ||
        active.scope.leaseId !== prepared.preparation.lease.id
      )
        throw new Error('Original live credential owner unavailable')
      const signal = AbortSignal.any([
        this.workflowSignal(context, owner),
        active.controller.signal
      ])
      let expiresAt = new Date(
        Math.min(
          context.expiresAt,
          Date.parse(proof.expiresAt),
          Date.parse(active.scope.expiresAt),
          Date.parse(claim.delivery!.expiresAt)
        )
      ).toISOString()
      let authorityExpiresAt = Math.min(context.expiresAt, Date.parse(proof.expiresAt))
      const current = (): void => {
        this.requireWorkflowBootstrap(context, owner, bootstrap.receipt!)
        if (
          signal.aborted ||
          this.recipients.get(claim.intent.operationId) !== active ||
          Math.min(authorityExpiresAt, active.expiresAt) <= Date.now()
        )
          throw new Error('Original turn authority changed')
      }
      current()
      const recipient = await this.native.recipient(owner.nativeThreadId, bootstrap)
      current()
      if (recipient !== active.recipient) throw new Error('Original native recipient differs')
      await recipient.assertReady(active.scope, signal)
      current()
      const selection = await this.catalog.currentGenerationSelection()
      current()
      if (!selection || JSON.stringify(selection) !== JSON.stringify(preparation!.intent.selection))
        throw new Error('Current model selection changed')
      const task = await this.identity.readCurrentTask(owner.receipt)
      current()
      const freshClaim = await this.identity.readCredentialOperation(claim.intent)
      current()
      if (
        task.state !== 'READY' ||
        task.version !== prepared.version ||
        freshClaim.state !== 'ACCEPTED' ||
        freshClaim.credential.state !== 'ACTIVE' ||
        freshClaim.credential.cleanupState !== 'NOT_REQUESTED' ||
        freshClaim.credential.id !== prepared.preparation.credentialId ||
        freshClaim.credential.deliveryId !== prepared.preparation.credentialDeliveryId ||
        freshClaim.sessionRef !== context.sessionRef
      )
        throw new Error('Current business task or credential changed')
      const deadline = await this.identity.readTaskExecutionDeadline(owner.receipt, prepared)
      current()
      expiresAt = new Date(
        Math.min(Date.parse(expiresAt), Date.parse(deadline.localExpiresAt))
      ).toISOString()
      authorityExpiresAt = Math.min(authorityExpiresAt, Date.parse(deadline.localExpiresAt))
      current()
      const atomicAdmission =
        bootstrap.receipt.schemaVersion === 2 &&
        bootstrap.receipt.requestAdmissionProfile === 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2'
      const intent = nativeTurnIntentSchema.parse({
        schemaVersion: atomicAdmission ? 2 : 1,
        profile: atomicAdmission ? 'MAIN_NATIVE_TURN_V2' : 'MAIN_NATIVE_TURN_V1',
        operationId: input.requestId,
        preparationOperationId: prepared.operationId,
        claimOperationId: claim.intent.operationId,
        taskId: task.taskId,
        nativeThreadId: owner.nativeThreadId,
        sessionRef: context.sessionRef,
        executionInstanceId: proof.executionInstanceId,
        authVersion: bootstrap.receipt.authVersion,
        selection,
        serverDeadline: deadline.original,
        authorityExpiresAt: new Date(authorityExpiresAt).toISOString(),
        ...(this.currentChatWorkflow(owner)?.executionMode
          ? { executionMode: this.currentChatWorkflow(owner)!.executionMode }
          : {}),
        expiresAt
      })
      await this.store.updateNativeTurn(owner.operationId, input.requestId, (previous) => {
        if (previous) throw new Error('Original turn already attempted')
        return {
          intent,
          nativeTurnId: null,
          state: 'STARTING',
          confirmations: [],
          ...(atomicAdmission ? { registrations: [] } : {})
        }
      })
      return { owner, intent, signal, current, active }
    })
    this.queue = reserved.catch(() => undefined)
    // Never hold the control queue for the duration of inference; logout and cleanup must withdraw rights immediately.
    const operation = reserved.then(async ({ owner, intent, signal, current, active }) => {
      const rotationStop = new AbortController()
      const rotation = new CredentialRotationRunner(this.store, this.identity).follow(
        owner.operationId,
        intent,
        {
          get scope() {
            return active.scope
          },
          recipient: active.recipient,
          current,
          install: (scope, expiresAt) => {
            current()
            active.rearm(scope, expiresAt)
          },
          withdraw: () => this.withdrawTurnClaim(intent.claimOperationId)
        },
        AbortSignal.any([signal, rotationStop.signal])
      )
      try {
        const stream = onChunk ? new NativeMessageStream(onChunk) : undefined
        const result = await execution.run(
          owner,
          intent,
          input.text,
          signal,
          current,
          stream ? (event) => stream.write(event) : undefined,
          () => active.expiresAt
        )
        if (result.state !== 'COMPLETED') await this.withdrawTurnClaim(intent.claimOperationId)
        return result
      } catch (error) {
        await this.withdrawTurnClaim(intent.claimOperationId)
        throw error
      } finally {
        rotationStop.abort()
        await rotation
        if (active.scope.operationId !== intent.claimOperationId)
          await this.withdrawTurnClaim(intent.claimOperationId)
        if (context)
          this.cleanupReplacementCredentials(
            context,
            owner.operationId,
            intent.preparationOperationId
          )
        // Only an actual persisted native terminal is reportable. Local abort/process loss remains UNKNOWN.
        if (context) {
          const reporting = this.reportGenerationLifecycle(
            context,
            owner.operationId,
            'NATIVE_TERMINAL',
            intent.operationId
          )
          this.trackBackground(reporting)
          // A queued successor needs the original closure before the UI becomes ready.
          // This waits outside the control queue; stop/logout can still withdraw authority.
          if (owner.chatWorkflow)
            await reporting.catch(() => {
              console.warn('[workbench-task] NATIVE_TERMINAL_REPORT_FAILED')
            })
        }
      }
    })
    this.turns.add(operation)
    void operation.finally(() => this.turns.delete(operation)).catch(() => undefined)
    return operation
  }
  /** Private Main status entry; a new legal owner login may inspect original metadata but cannot resurrect its authority. */
  readNativeTurn(raw: { requestId: string; clientTaskId: string }): Promise<LocalNativeTurn> {
    const input = z
      .object({ requestId: z.string().uuid(), clientTaskId: z.string().uuid() })
      .strict()
      .parse(raw)
    const context = this.context
    const operation = this.queue.then(async () => {
      if (!context) throw new Error('Current owner unavailable')
      this.requireCurrent(context)
      if (!(await this.verifySession())) throw new Error('Current owner unavailable')
      this.requireCurrent(context)
      const owner = (await this.load()).find(
        (entry) => this.belongs(context, entry) && entry.clientTaskId === input.clientTaskId
      )
      if (!owner?.nativeTurns?.some((turn) => turn.intent.operationId === input.requestId))
        throw new Error('Original turn unavailable')
      const result = await new NativeExecution(this.store, this.native, this.identity).recover(
        owner.operationId,
        input.requestId
      )
      this.requireCurrent(context)
      return result
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }
  private async withdrawTurnClaim(operationId: string): Promise<void> {
    const active = this.recipients.get(operationId)
    if (!active) return
    this.recipients.delete(operationId)
    clearTimeout(active.timer)
    active.controller.abort()
    await active.recipient.invalidate(active.scope).catch(() => undefined)
    await this.markClaimCleanup(active.scope).catch(() => undefined)
  }
  private cleanupReplacementCredentials(
    context: OwnerContext,
    ownerOperationId: string,
    preparationOperationId: string
  ): void {
    const cleanup = this.queue.then(async () => {
      this.requireCurrent(context)
      let owners = await this.load()
      let owner = owners.find((entry) => entry.operationId === ownerOperationId)
      const sources =
        owner?.replacementKeyOperations?.filter(
          (entry) =>
            entry.intent.action === 'ISSUE' &&
            owner?.credentialReplacements?.some(
              (renewal) =>
                renewal.intent.operationId === entry.intent.replacementOperationId &&
                renewal.intent.preparationOperationId === preparationOperationId
            )
        ) ?? []
      for (const source of sources) {
        if (!owner) return
        if (source.receipt?.state === 'REJECTED') continue
        const existing = owner.credentialCleanups?.find(
          (entry) => entry.intent.credentialOperationId === source.intent.operationId
        )
        await this.cleanupCredential(context, owner, owners, {
          requestId: existing?.intent.operationId ?? randomUUID(),
          clientTaskId: owner.clientTaskId,
          credentialRequestId: source.intent.operationId
        })
        owners = await this.load()
        owner = owners.find((entry) => entry.operationId === ownerOperationId)
      }
    })
    this.queue = cleanup.catch(() => undefined)
    this.trackBackground(cleanup)
  }
  async shutdown(): Promise<void> {
    this.closed = true
    this.updateSession(null)
    await this.queue
    await Promise.allSettled([...this.turns])
    await this.native.shutdown()
  }
  private currentChatWorkflow(owner: LocalThreadOwner): NativeChatWorkflow | undefined {
    return nativeChatWorkflows(owner).at(-1)
  }
  private currentChatBootstrap(owner: LocalThreadOwner): LocalThreadOwner['bootstrap'] {
    const workflow = this.currentChatWorkflow(owner)
    return workflow
      ? nativeChatBootstrapForPreparation(owner, workflow.preparationOperationId)
      : owner.bootstrap
  }
  private currentPreparations(
    owner: LocalThreadOwner
  ): NonNullable<LocalThreadOwner['generationOperations']> {
    const workflow = this.currentChatWorkflow(owner)
    return (
      owner.generationOperations?.filter(
        (entry) =>
          entry.receipt?.state === 'PREPARED' &&
          (!workflow || entry.intent.operationId === workflow.preparationOperationId)
      ) ?? []
    )
  }
  private async createNativeContinuation(
    context: OwnerContext,
    owner: LocalThreadOwner,
    workflow: NativeChatWorkflow,
    workbench?: NativeCreationStart['workbench']
  ): Promise<void> {
    this.requireWorkflowCurrent(context, owner)
    const selected = nativeChatContinuationSource(owner, workflow.requestId)
    const continuation = owner.chatContinuations!.at(-1)!
    if (JSON.stringify(selected.predecessor) !== JSON.stringify(continuation.predecessor))
      throw new TaskError('NATIVE_UNAVAILABLE')
    const config = await this.identity.prepareNativeThreadBootstrap(
      {
        creationOperationId: workflow.requestId,
        clientTaskId: owner.clientTaskId
      },
      async (intent) => {
        this.requireWorkflowCurrent(context, owner)
        const result = await this.store.reserveNativeChatContinuationBootstrap(
          owner.operationId,
          workflow.requestId,
          { intent, receipt: null }
        )
        if (!result.fresh)
          throw new Error('Original bootstrap already attempted; metadata recovery only')
        continuation.bootstrap = result.source
      }
    )
    const proof = this.requireWorkflowBootstrap(context, owner, config)
    await this.store.recordNativeChatContinuationBootstrap(
      owner.operationId,
      workflow.requestId,
      config
    )
    continuation.bootstrap = localNativeThreadBootstrapSchema.parse({
      intent: continuation.bootstrap!.intent,
      receipt: config
    })
    this.requireWorkflowBootstrap(context, owner, config)
    const actual = await this.native.resume({
      ...(workbench ? { workbench } : {}),
      bootstrap: continuation.bootstrap,
      layout: owner.bootstrap!,
      nativeThreadId: owner.nativeThreadId!,
      closedPosition: selected.position,
      authorityExpiresAt: new Date(
        Math.min(context.expiresAt, Date.parse(proof.expiresAt))
      ).toISOString(),
      signal: this.workflowSignal(context, owner),
      requireCurrent: () => {
        this.requireWorkflowBootstrap(context, owner, config)
      }
    })
    if (actual !== owner.nativeThreadId) throw new TaskError('NATIVE_UNAVAILABLE')
    this.requireWorkflowBootstrap(context, owner, config)
  }
  private requireCurrent(context: OwnerContext): void {
    if (
      this.closed ||
      this.context !== context ||
      context.signal.aborted ||
      context.expiresAt <= Date.now()
    )
      throw new TaskError('AUTH_CHANGED')
  }
  private requireWorkflowCurrent(context: OwnerContext, owner: LocalThreadOwner): void {
    this.requireCurrent(context)
    if (!owner.chatWorkflow) return
    const active = this.chatWorkflows.get(this.currentChatWorkflow(owner)!.requestId)
    if (owner.chatStop || !active || active.context !== context || active.controller.signal.aborted)
      throw new TaskError('NATIVE_UNAVAILABLE')
  }
  private workflowSignal(context: OwnerContext, owner: LocalThreadOwner): AbortSignal {
    this.requireWorkflowCurrent(context, owner)
    const workflow = this.currentChatWorkflow(owner)
    const active = workflow ? this.chatWorkflows.get(workflow.requestId) : undefined
    return active ? AbortSignal.any([context.signal, active.controller.signal]) : context.signal
  }
  private requireWorkflowBootstrap(
    context: OwnerContext,
    owner: LocalThreadOwner,
    config: Readonly<NativeThreadBootstrapConfig>
  ): NonNullable<ExecutionIdentity['currentProof']> {
    this.requireWorkflowCurrent(context, owner)
    return this.requireBootstrapCurrent(context, config)
  }
  private requireBootstrapCurrent(
    context: OwnerContext,
    config: Readonly<NativeThreadBootstrapConfig>
  ): NonNullable<ExecutionIdentity['currentProof']> {
    this.requireCurrent(context)
    const proof = this.identity.currentProof
    if (
      !proof ||
      config.enterpriseId !== context.enterpriseId ||
      config.subjectId !== context.subjectId ||
      config.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== config.enterpriseId ||
      proof.sessionRef !== config.sessionRef ||
      proof.executionInstanceId !== config.executionInstanceId ||
      proof.keyFingerprint !== config.proofKeyFingerprint ||
      Date.parse(proof.expiresAt) <= Date.now()
    )
      throw new TaskError('NATIVE_UNAVAILABLE')
    return proof
  }
  private belongs(context: OwnerContext, owner: LocalThreadOwner): boolean {
    return context.enterpriseId === owner.enterpriseId && context.subjectId === owner.subjectId
  }
  private requireOwner(context: OwnerContext, owner: LocalThreadOwner): void {
    this.requireCurrent(context)
    if (!this.belongs(context, owner)) throw new TaskError('NOT_FOUND')
  }
  private async load(originalId?: string): Promise<LocalThreadOwner[]> {
    try {
      return await this.store.read(originalId)
    } catch {
      throw new TaskError('OWNER_UNAVAILABLE')
    }
  }
  private async save(write: () => Promise<void>): Promise<void> {
    try {
      await write()
    } catch {
      throw new TaskError('OWNER_UNAVAILABLE')
    }
  }
  private view(
    owner: LocalThreadOwner,
    nativeHistory: EnterpriseTaskView['nativeHistory'] = 'UNCHECKED'
  ): EnterpriseTaskView {
    return enterpriseTaskViewSchema.parse({
      clientTaskId: owner.clientTaskId,
      taskId: owner.receipt?.taskId ?? null,
      nativeThreadId: owner.nativeThreadId,
      registration: owner.receipt ? 'REGISTERED' : 'UNCONFIRMED',
      nativeHistory,
      runtimeQualified: false
    })
  }
  private async reconcile(
    context: OwnerContext,
    owner: LocalThreadOwner,
    nativeHistory: EnterpriseTaskView['nativeHistory'] = 'UNCHECKED'
  ): Promise<EnterpriseTaskView> {
    this.requireOwner(context, owner)
    if (!owner.receipt && owner.nativeThreadId) {
      try {
        const receipt = await this.identity.readTaskOperation({
          operationId: owner.operationId,
          clientTaskId: owner.clientTaskId,
          nativeThreadId: owner.nativeThreadId
        })
        this.requireCurrent(context)
        owner.receipt = receipt
        await this.save(() => this.store.update(owner))
      } catch (error) {
        this.requireCurrent(context)
        if (error instanceof TaskError) throw error
        // Unknown registration never triggers thread/start or a new signed create.
      }
    }
    this.requireCurrent(context)
    return this.view(owner, nativeHistory)
  }
  private async prepare(
    context: OwnerContext,
    owner: LocalThreadOwner,
    owners: LocalThreadOwner[],
    raw: { requestId?: string; clientTaskId?: string }
  ): Promise<EnterpriseTaskResult> {
    const input = enterpriseTaskPrepareSchema.parse(raw)
    this.requireOwner(context, owner)
    this.requireWorkflowCurrent(context, owner)
    if (
      owner.chatWorkflow &&
      this.currentChatWorkflow(owner)!.preparationOperationId !== input.requestId
    )
      throw new TaskError('INVALID_REQUEST')
    if (
      owners.some(
        (entry) => entry !== owner && this.controlOperationIds(entry).includes(input.requestId)
      )
    )
      throw new TaskError('INVALID_REQUEST')
    if (
      owners.some((entry) =>
        entry.credentialOperations?.some(
          (operation) => operation.intent.operationId === input.requestId
        )
      )
    )
      throw new TaskError('INVALID_REQUEST')
    const originalOwner = owners.find((entry) =>
      (entry.generationOperations ?? []).some(
        (operation) => operation.intent.operationId === input.requestId
      )
    )
    if (originalOwner && originalOwner.clientTaskId !== owner.clientTaskId)
      throw new TaskError('NOT_FOUND')
    if (owners.some((entry) => entry.operationId === input.requestId))
      throw new TaskError('INVALID_REQUEST')
    const original = owner.generationOperations?.find(
      (operation) => operation.intent.operationId === input.requestId
    )
    if (original) {
      if (!original.receipt) {
        try {
          const receipt = await this.identity.readGenerationOperation(original.intent)
          this.requireWorkflowCurrent(context, owner)
          if (receipt.sessionRef !== original.sessionRef) throw new Error('Original source differs')
          original.receipt = receipt
          await this.save(() => this.store.update(owner))
          this.requireWorkflowCurrent(context, owner)
        } catch {
          this.requireWorkflowCurrent(context, owner)
          throw new TaskError('PREPARATION_UNCONFIRMED')
        }
      }
      return this.generationResult(owner, original.receipt)
    }
    if (!owner.receipt || !owner.nativeThreadId) throw new TaskError('REGISTRATION_UNCONFIRMED')
    if (owner.generationOperations?.some((operation) => !operation.receipt))
      throw new TaskError('PREPARATION_UNCONFIRMED')
    if ((owner.generationOperations?.length ?? 0) >= 128) throw new TaskError('OWNER_UNAVAILABLE')
    try {
      await this.native.read(owner.nativeThreadId, owner.bootstrap)
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('NATIVE_UNAVAILABLE')
    }
    this.requireWorkflowCurrent(context, owner)
    let selection
    try {
      if (!this.catalog) throw new Error('Catalog owner unavailable')
      selection = await this.catalog.currentGenerationSelection()
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('CATALOG_UNAVAILABLE')
    }
    this.requireWorkflowCurrent(context, owner)
    const gitSelection = owner.chatWorkflow?.gitCommitMessage?.selection
    if (gitSelection && JSON.stringify(selection) !== JSON.stringify(gitSelection))
      throw new TaskError('CATALOG_UNAVAILABLE')
    try {
      const task = await this.identity.readCurrentTask(owner.receipt)
      this.requireWorkflowCurrent(context, owner)
      const predecessor = owner.chatContinuations?.at(-1)?.predecessor
      if (predecessor && (task.state !== 'CLOSED' || task.version !== predecessor.taskVersion))
        throw new TaskError('PREPARATION_UNCONFIRMED')
      const receipt = await this.identity.prepareGeneration(
        {
          operationId: input.requestId,
          taskId: task.taskId,
          expectedVersion: task.version,
          nativeThreadId: owner.nativeThreadId,
          contextMode: 'REUSE',
          resumeFromGeneration: owner.chatContinuations?.at(-1)?.predecessor.generation ?? null,
          selection,
          ...(this.currentChatWorkflow(owner)?.executionMode
            ? { executionMode: this.currentChatWorkflow(owner)!.executionMode }
            : {})
        },
        async (intent) => {
          this.requireWorkflowCurrent(context, owner)
          owner.generationOperations ??= []
          owner.generationOperations.push({
            intent,
            sessionRef: context.sessionRef,
            receipt: null
          })
          await this.save(() => this.store.update(owner))
          this.requireWorkflowCurrent(context, owner)
        }
      )
      // Retain the original known preparation even after a local stop, so it can be fenced.
      // The check after persistence still forbids any later ISSUE/CLAIM/turn step.
      this.requireCurrent(context)
      const operation = owner.generationOperations?.find(
        (entry) => entry.intent.operationId === input.requestId
      )
      if (!operation || receipt.sessionRef !== operation.sessionRef)
        throw new Error('Original intent unavailable')
      operation.receipt = receipt
      await this.save(() => this.store.update(owner))
      this.requireWorkflowCurrent(context, owner)
      return this.generationResult(owner, receipt)
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('PREPARATION_UNCONFIRMED')
    }
  }
  private controlOperationIds(owner: LocalThreadOwner): string[] {
    return [
      owner.operationId,
      ...nativeChatWorkflows(owner).flatMap((entry) => [
        entry.requestId,
        ...nativeChatStepIds(entry)
      ]),
      ...(owner.chatStop ? nativeChatStopIds(owner.chatStop) : []),
      ...(owner.generationOperations ?? []).map((entry) => entry.intent.operationId),
      ...(owner.credentialOperations ?? []).map((entry) => entry.intent.operationId),
      ...(owner.credentialCleanups ?? []).map((entry) => entry.intent.operationId),
      ...(owner.credentialReplacements ?? []).map((entry) => entry.intent.operationId),
      ...(owner.replacementKeyOperations ?? []).map((entry) => entry.intent.operationId),
      ...(owner.nativeTurns ?? []).map((entry) => entry.intent.operationId),
      ...(owner.generationLifecycles ?? []).map((entry) => entry.intent.operationId),
      ...(owner.generationClosures ?? []).map((entry) => entry.intent.operationId)
    ]
  }
  private async cleanupCredential(
    context: OwnerContext,
    owner: LocalThreadOwner,
    owners: LocalThreadOwner[],
    raw: {
      requestId?: string
      clientTaskId?: string
      credentialRequestId?: string
    }
  ): Promise<EnterpriseTaskResult> {
    const input = enterpriseTaskCleanupSchema.parse(raw)
    this.requireOwner(context, owner)
    const original = owner.credentialCleanups?.find(
      (entry) => entry.intent.operationId === input.requestId
    )
    if (original) {
      if (original.intent.credentialOperationId !== input.credentialRequestId)
        throw new TaskError('INVALID_REQUEST')
      return await this.recoverCleanup(context, owner, original)
    }
    if (
      owners.some(
        (entry) =>
          this.controlOperationIds(entry).includes(input.requestId) &&
          !(entry === owner && owner.chatStop?.cleanupOperationId === input.requestId)
      )
    )
      throw new TaskError('INVALID_REQUEST')
    if (
      owner.chatStop?.cleanupOperationId === input.requestId &&
      input.credentialRequestId !== this.currentChatWorkflow(owner)?.issueOperationId
    )
      throw new TaskError('INVALID_REQUEST')
    if ((owner.credentialCleanups?.length ?? 0) >= 128) throw new TaskError('OWNER_UNAVAILABLE')
    const originalSource = owner.credentialOperations?.find(
      (entry) => entry.intent.operationId === input.credentialRequestId
    )
    const replacementSource = owner.replacementKeyOperations?.find(
      (entry) => entry.intent.operationId === input.credentialRequestId
    )
    const source = originalSource ?? replacementSource
    if (!source || !owner.receipt) throw new TaskError('NOT_FOUND')
    await this.recoverReplacementCleanupSource(context, owner, input.credentialRequestId)
    if (replacementSource?.receipt?.state === 'REJECTED') throw new TaskError('NOT_FOUND')
    const preparationOperationId =
      originalSource?.intent.preparationOperationId ??
      owner.credentialReplacements?.find(
        (entry) => entry.intent.operationId === replacementSource?.intent.replacementOperationId
      )?.intent.preparationOperationId
    if (!preparationOperationId) throw new TaskError('NOT_FOUND')
    if (!source.receipt && originalSource)
      await this.recoverCredential(context, owner, originalSource, true)
    this.requireCurrent(context)
    const proof = this.identity.currentProof
    if (
      !proof ||
      proof.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== context.enterpriseId
    )
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    // Destroy local adoption rights before requesting remote cleanup. Neither result confirms native material destruction.
    const invalidations: Promise<unknown>[] = []
    for (const claim of owner.credentialOperations ?? []) {
      if (
        claim.intent.action !== 'CLAIM' ||
        claim.intent.preparationOperationId !== preparationOperationId ||
        claim.materialState === 'NOT_RECEIVED'
      )
        continue
      const active = this.recipients.get(claim.intent.operationId)
      if (active) {
        this.recipients.delete(claim.intent.operationId)
        clearTimeout(active.timer)
        active.controller.abort()
        await this.markClaimCleanup(active.scope)
        invalidations.push(
          Promise.resolve()
            .then(() => active.recipient.invalidate(active.scope))
            .catch(() => undefined)
        )
      }
      claim.materialState = 'CLEANUP_REQUIRED'
    }
    for (const claim of owner.replacementKeyOperations ?? []) {
      if (
        claim.intent.action !== 'CLAIM' ||
        ['NOT_RECEIVED', 'CLEANUP_REQUIRED'].includes(claim.materialState ?? '') ||
        !owner.credentialReplacements?.some(
          (entry) =>
            entry.intent.operationId === claim.intent.replacementOperationId &&
            entry.intent.preparationOperationId === preparationOperationId
        )
      )
        continue
      await this.store.updateReplacementKeyOperation(
        owner.operationId,
        claim.intent.operationId,
        (entry) =>
          entry.materialState === 'NOT_RECEIVED'
            ? entry
            : { ...entry, materialState: 'CLEANUP_REQUIRED' }
      )
    }
    await this.save(() => this.store.update(owner))
    this.requireCurrent(context)
    try {
      const receipt = await this.identity.cleanupCredential(
        {
          operationId: input.requestId,
          taskId: owner.receipt.taskId,
          credentialOperationId: source.intent.operationId
        },
        async (intent) => {
          this.requireCurrent(context)
          if (intent.executionInstanceId !== proof.executionInstanceId)
            throw new Error('Cleanup instance changed')
          owner.credentialCleanups ??= []
          owner.credentialCleanups.push({
            intent,
            sessionRef: context.sessionRef,
            receipt: null
          })
          await this.save(() => this.store.update(owner))
          this.requireCurrent(context)
        }
      )
      this.requireCurrent(context)
      const operation = owner.credentialCleanups?.find(
        (entry) => entry.intent.operationId === input.requestId
      )
      if (!operation) throw new TaskError('CREDENTIAL_UNCONFIRMED')
      return await this.saveCleanup(context, owner, operation, receipt)
    } catch (error) {
      this.requireCurrent(context)
      if (error instanceof TaskError) throw error
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    } finally {
      // Remote revocation may complete even when native invalidation fails. Keep the local cleanup requirement durable.
      const settled = Promise.allSettled(invalidations)
      this.queue = this.queue.then(() => settled)
    }
  }
  /** Recover original metadata only. A lost CLAIM response never restores one-use material rights. */
  private async recoverReplacementCleanupSource(
    context: OwnerContext,
    owner: LocalThreadOwner,
    operationId: string
  ): Promise<void> {
    const source = owner.replacementKeyOperations?.find(
      (entry) => entry.intent.operationId === operationId
    )
    if (!source || source.receipt) return
    try {
      const receipt = await this.identity.readReplacementKeyOperation(source.intent, context.signal)
      this.requireCurrent(context)
      const updated = await this.store.updateReplacementKeyOperation(
        owner.operationId,
        operationId,
        (previous) =>
          previous.receipt
            ? previous
            : {
                ...previous,
                receipt,
                ...(previous.intent.action === 'CLAIM'
                  ? {
                      materialState:
                        receipt.state === 'REJECTED' ? 'NOT_RECEIVED' : 'CLEANUP_REQUIRED'
                    }
                  : {})
              }
      )
      Object.assign(source, updated)
      this.requireCurrent(context)
    } catch (error) {
      this.requireCurrent(context)
      if (error instanceof TaskError) throw error
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
  }
  private async recoverCleanup(
    context: OwnerContext,
    owner: LocalThreadOwner,
    operation: LocalCredentialCleanup
  ): Promise<EnterpriseTaskResult> {
    this.requireOwner(context, owner)
    try {
      await this.recoverReplacementCleanupSource(
        context,
        owner,
        operation.intent.credentialOperationId
      )
      const receipt = await this.identity.readCredentialCleanup(operation.intent)
      this.requireCurrent(context)
      return await this.saveCleanup(context, owner, operation, receipt)
    } catch (error) {
      this.requireCurrent(context)
      if (error instanceof TaskError) throw error
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
  }
  private async saveCleanup(
    context: OwnerContext,
    owner: LocalThreadOwner,
    operation: LocalCredentialCleanup,
    receipt: DesktopCredentialCleanupReceipt
  ): Promise<EnterpriseTaskResult> {
    if (receipt.sessionRef !== operation.sessionRef) throw new TaskError('CREDENTIAL_UNCONFIRMED')
    if (operation.receipt) {
      const { receipt: previous } = operation
      if (
        previous.state !== receipt.state ||
        previous.createdAt !== receipt.createdAt ||
        (previous.state === 'ACCEPTED' &&
          receipt.state === 'ACCEPTED' &&
          (previous.credential.id !== receipt.credential.id ||
            previous.credential.deliveryId !== receipt.credential.deliveryId)) ||
        (operation.observedCleanupState === 'CONFIRMED' &&
          receipt.state === 'ACCEPTED' &&
          receipt.credential.cleanupState !== 'CONFIRMED')
      )
        throw new TaskError('CREDENTIAL_UNCONFIRMED')
    } else operation.receipt = receipt
    if (receipt.state === 'ACCEPTED')
      operation.observedCleanupState = receipt.credential.cleanupState
    await this.save(() => this.store.update(owner))
    this.requireCurrent(context)
    return {
      ok: true,
      tasks: [this.view(owner)],
      credentialCleanupControl:
        receipt.state === 'REJECTED'
          ? {
              operationId: receipt.operationId,
              state: receipt.state,
              reasonCode: receipt.errorCode,
              executionAuthorized: false
            }
          : {
              operationId: receipt.operationId,
              state: receipt.state,
              gatewayCleanupState: receipt.credential.cleanupState,
              executionAuthorized: false
            }
    }
  }
  private async issueCredential(
    context: OwnerContext,
    owner: LocalThreadOwner,
    owners: LocalThreadOwner[],
    raw: { requestId?: string; clientTaskId?: string }
  ): Promise<EnterpriseTaskResult> {
    const input = enterpriseTaskPrepareSchema.parse(raw)
    this.requireOwner(context, owner)
    this.requireWorkflowCurrent(context, owner)
    if (owner.chatWorkflow && this.currentChatWorkflow(owner)!.issueOperationId !== input.requestId)
      throw new TaskError('INVALID_REQUEST')
    const original = owner.credentialOperations?.find(
      (entry) => entry.intent.operationId === input.requestId
    )
    if (original) {
      if (original.intent.action !== 'ISSUE') throw new TaskError('INVALID_REQUEST')
      return await this.recoverCredential(context, owner, original)
    }
    if (
      owners.some(
        (entry) =>
          this.controlOperationIds(entry).includes(input.requestId) &&
          !(
            entry === owner && this.currentChatWorkflow(owner)?.issueOperationId === input.requestId
          )
      )
    )
      throw new TaskError('INVALID_REQUEST')
    if (
      owner.credentialOperations?.some(
        (entry) =>
          !entry.receipt ||
          (entry.receipt.state === 'ACCEPTED' &&
            (!owner.chatWorkflow ||
              entry.intent.preparationOperationId ===
                this.currentChatWorkflow(owner)!.preparationOperationId))
      )
    )
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    if ((owner.credentialOperations?.length ?? 0) >= 128) throw new TaskError('OWNER_UNAVAILABLE')
    const preparations = this.currentPreparations(owner) ?? []
    const prepared = preparations.length === 1 ? preparations[0].receipt : undefined
    if (
      !owner.receipt ||
      !owner.nativeThreadId ||
      !prepared ||
      prepared.state !== 'PREPARED' ||
      owner.generationOperations?.some((entry) => !entry.receipt)
    )
      throw new TaskError('PREPARATION_UNCONFIRMED')
    const proof = this.identity.currentProof
    if (
      !proof ||
      prepared.sessionRef !== context.sessionRef ||
      prepared.executionInstanceId !== proof.executionInstanceId ||
      proof.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== context.enterpriseId
    )
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    try {
      await this.native.read(owner.nativeThreadId, owner.bootstrap)
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('NATIVE_UNAVAILABLE')
    }
    this.requireWorkflowCurrent(context, owner)
    try {
      const task = await this.identity.readCurrentTask(owner.receipt)
      this.requireWorkflowCurrent(context, owner)
      if (task.version !== prepared.version || task.state !== 'READY')
        throw new TaskError('CREDENTIAL_UNCONFIRMED')
      const receipt = await this.identity.issueCredential(
        {
          operationId: input.requestId,
          taskId: task.taskId,
          expectedVersion: task.version,
          preparationOperationId: prepared.operationId,
          action: 'ISSUE'
        },
        async (intent) => {
          this.requireWorkflowCurrent(context, owner)
          if (intent.executionInstanceId !== prepared.executionInstanceId)
            throw new Error('Original instance changed')
          owner.credentialOperations ??= []
          owner.credentialOperations.push({
            intent,
            sessionRef: context.sessionRef,
            receipt: null
          })
          await this.save(() => this.store.update(owner))
          this.requireWorkflowCurrent(context, owner)
        }
      )
      this.requireWorkflowCurrent(context, owner)
      const operation = owner.credentialOperations?.find(
        (entry) => entry.intent.operationId === input.requestId
      )
      if (!operation || receipt.sessionRef !== operation.sessionRef)
        throw new Error('Original credential intent unavailable')
      operation.receipt = receipt
      await this.save(() => this.store.update(owner))
      this.requireWorkflowCurrent(context, owner)
      return this.credentialResult(owner, receipt)
    } catch {
      this.requireWorkflowCurrent(context, owner)
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
  }
  private async markClaimCleanup(scope: CredentialClaimScope): Promise<void> {
    const owners = await this.load()
    const owner = owners.find(
      (entry) =>
        entry.enterpriseId === scope.enterpriseId &&
        entry.subjectId === scope.subjectId &&
        entry.nativeThreadId === scope.nativeThreadId &&
        entry.receipt?.taskId === scope.taskId
    )
    const operation = owner?.credentialOperations?.find(
      (entry) => entry.intent.operationId === scope.operationId
    )
    const replacement = owner?.replacementKeyOperations?.find(
      (entry) => entry.intent.operationId === scope.operationId
    )
    if (
      owner &&
      replacement?.intent.action === 'CLAIM' &&
      replacement.sessionRef === scope.sessionRef &&
      replacement.intent.executionInstanceId === scope.executionInstanceId &&
      !['NOT_RECEIVED', 'CLEANUP_REQUIRED'].includes(replacement.materialState ?? '')
    ) {
      await this.store.updateReplacementKeyOperation(
        owner.operationId,
        scope.operationId,
        (entry) => ({ ...entry, materialState: 'CLEANUP_REQUIRED' })
      )
      return
    }
    if (
      !owner ||
      !operation ||
      operation.intent.action !== 'CLAIM' ||
      operation.sessionRef !== scope.sessionRef ||
      operation.intent.executionInstanceId !== scope.executionInstanceId ||
      operation.materialState === 'NOT_RECEIVED' ||
      operation.materialState === 'CLEANUP_REQUIRED'
    )
      return
    operation.materialState = 'CLEANUP_REQUIRED'
    await this.save(() => this.store.update(owner))
  }
  private async recoverCredential(
    context: OwnerContext,
    owner: LocalThreadOwner,
    operation: LocalCredentialOperation,
    refresh = false
  ): Promise<EnterpriseTaskResult> {
    this.requireOwner(context, owner)
    if (
      operation.intent.action === 'CLAIM' &&
      operation.materialState !== 'NOT_RECEIVED' &&
      operation.materialState !== 'CLEANUP_REQUIRED'
    ) {
      const active = this.recipients.get(operation.intent.operationId)
      if (
        operation.materialState !== 'CONSUMED' ||
        !operation.delivery ||
        Date.parse(operation.delivery.expiresAt) <= Date.now() ||
        !active ||
        active.scope.sessionRef !== context.sessionRef ||
        Date.parse(active.scope.expiresAt) <= Date.now() ||
        active.scope.executionInstanceId !== this.identity.currentProof?.executionInstanceId
      ) {
        operation.materialState = 'CLEANUP_REQUIRED'
        if (active && !this.hasLiveReplacement(context, owner, operation)) {
          this.recipients.delete(operation.intent.operationId)
          clearTimeout(active.timer)
          active.controller.abort()
          await active.recipient.invalidate(active.scope).catch(() => undefined)
        }
        await this.save(() => this.store.update(owner))
        this.requireCurrent(context)
      }
    }
    try {
      const receipt =
        (!refresh && operation.intent.action === 'ISSUE' && operation.receipt) ||
        (await this.identity.readCredentialOperation(operation.intent))
      this.requireCurrent(context)
      if (receipt.sessionRef !== operation.sessionRef)
        throw new Error('Original credential session changed')
      if (
        operation.intent.action === 'CLAIM' &&
        operation.materialState === 'CONSUMED' &&
        (receipt.state !== 'ACCEPTED' ||
          receipt.credential.state !== 'ACTIVE' ||
          receipt.credential.cleanupState !== 'NOT_REQUESTED')
      ) {
        const active = this.recipients.get(operation.intent.operationId)
        if (active && !this.hasLiveReplacement(context, owner, operation)) {
          this.recipients.delete(operation.intent.operationId)
          clearTimeout(active.timer)
          active.controller.abort()
          await active.recipient.invalidate(active.scope).catch(() => undefined)
        }
        operation.materialState = 'CLEANUP_REQUIRED'
        await this.save(() => this.store.update(owner))
        this.requireCurrent(context)
      }
      if (!operation.receipt) {
        operation.receipt = receipt
        if (operation.intent.action === 'CLAIM' && receipt.state === 'REJECTED')
          operation.materialState = 'NOT_RECEIVED'
        await this.save(() => this.store.update(owner))
        this.requireCurrent(context)
      }
      return this.credentialResult(owner, receipt, operation)
    } catch (error) {
      this.requireCurrent(context)
      if (error instanceof TaskError) throw error
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
  }
  /** The private live scope advances only after durable candidate consumption; old-key status is historical. */
  private hasLiveReplacement(
    context: OwnerContext,
    owner: LocalThreadOwner,
    original: LocalCredentialOperation
  ): boolean {
    const active = this.recipients.get(original.intent.operationId)
    const prepared = owner.generationOperations?.find(
      (entry) => entry.intent.operationId === original.intent.preparationOperationId
    )?.receipt
    if (!active || prepared?.state !== 'PREPARED') return false
    const scope = active.scope,
      p = prepared.preparation
    return (
      original.intent.action === 'CLAIM' &&
      !active.controller.signal.aborted &&
      active.expiresAt > Date.now() &&
      scope.operationId !== original.intent.operationId &&
      scope.credentialId !== p.credentialId &&
      scope.deliveryId !== p.credentialDeliveryId &&
      scope.enterpriseId === context.enterpriseId &&
      scope.subjectId === context.subjectId &&
      scope.sessionRef === context.sessionRef &&
      scope.executionInstanceId === this.identity.currentProof?.executionInstanceId &&
      scope.taskId === original.intent.taskId &&
      scope.nativeThreadId === owner.nativeThreadId &&
      scope.generation === p.generation &&
      scope.bindingId === p.bindingId &&
      scope.leaseId === p.lease.id
    )
  }
  private async receiveCredential(
    context: OwnerContext,
    owner: LocalThreadOwner,
    owners: LocalThreadOwner[],
    input: { requestId: string; clientTaskId: string },
    recipient: CredentialRecipient
  ): Promise<EnterpriseTaskResult> {
    this.requireOwner(context, owner)
    this.requireWorkflowCurrent(context, owner)
    if (owner.chatWorkflow && this.currentChatWorkflow(owner)!.claimOperationId !== input.requestId)
      throw new TaskError('INVALID_REQUEST')
    const original = owner.credentialOperations?.find(
      (entry) => entry.intent.operationId === input.requestId
    )
    if (original) {
      if (original.intent.action !== 'CLAIM') throw new TaskError('INVALID_REQUEST')
      return await this.recoverCredential(context, owner, original)
    }
    if (
      owners.some(
        (entry) =>
          this.controlOperationIds(entry).includes(input.requestId) &&
          !(
            entry === owner && this.currentChatWorkflow(owner)?.claimOperationId === input.requestId
          )
      )
    )
      throw new TaskError('INVALID_REQUEST')
    if ((owner.credentialOperations?.length ?? 0) >= 128) throw new TaskError('OWNER_UNAVAILABLE')
    const preparedOperations = this.currentPreparations(owner) ?? []
    const prepared = preparedOperations.length === 1 ? preparedOperations[0].receipt : undefined
    if (
      !owner.receipt ||
      !owner.nativeThreadId ||
      !prepared ||
      prepared.state !== 'PREPARED' ||
      owner.generationOperations?.some((entry) => !entry.receipt)
    )
      throw new TaskError('PREPARATION_UNCONFIRMED')
    const issues =
      owner.credentialOperations?.filter(
        (entry) =>
          entry.intent.action === 'ISSUE' &&
          entry.intent.preparationOperationId === prepared.operationId &&
          entry.receipt?.state === 'ACCEPTED'
      ) ?? []
    if (
      issues.length !== 1 ||
      owner.credentialOperations?.some(
        (entry) =>
          !entry.receipt ||
          (entry.intent.action === 'CLAIM' &&
            entry.intent.preparationOperationId === prepared.operationId &&
            entry.receipt.state === 'ACCEPTED')
      )
    )
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    const issue = issues[0],
      proof = this.identity.currentProof
    if (
      !proof ||
      proof.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== context.enterpriseId ||
      prepared.sessionRef !== context.sessionRef ||
      prepared.executionInstanceId !== proof.executionInstanceId ||
      issue.sessionRef !== context.sessionRef
    )
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    let scope: CredentialClaimScope = Object.freeze({
      operationId: input.requestId,
      enterpriseId: context.enterpriseId,
      subjectId: context.subjectId,
      sessionRef: context.sessionRef,
      executionInstanceId: proof.executionInstanceId,
      taskId: owner.receipt.taskId,
      nativeThreadId: owner.nativeThreadId,
      generation: prepared.preparation.generation,
      bindingId: prepared.preparation.bindingId,
      credentialId: prepared.preparation.credentialId,
      deliveryId: prepared.preparation.credentialDeliveryId,
      leaseId: prepared.preparation.lease.id,
      expiresAt: new Date(
        Math.min(
          Date.parse(prepared.preparation.lease.expiresAt),
          Date.parse(proof.expiresAt),
          context.expiresAt
        )
      ).toISOString()
    })
    const authority = new AbortController()
    const rootOperationId = input.requestId
    let live: ActiveCredentialRecipient | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let deliveryExpiresAt = Number.POSITIVE_INFINITY
    const current = (signal?: AbortSignal): void => {
      this.requireWorkflowCurrent(context, owner)
      if (
        signal?.aborted ||
        authority.signal.aborted ||
        Math.min(Date.parse(scope.expiresAt), deliveryExpiresAt) <= Date.now() ||
        this.identity.currentProof?.executionInstanceId !== scope.executionInstanceId
      )
        throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
    const expire = (): void => {
      authority.abort()
      this.recipients.delete(rootOperationId)
      const invalidation = Promise.resolve()
        .then(() => recipient.invalidate(scope))
        .catch(() => undefined)
      this.queue = this.queue.then(async () => {
        await invalidation
        await this.markClaimCleanup(scope).catch(() => undefined)
      })
    }
    let operation: LocalCredentialOperation | undefined
    try {
      current()
      try {
        await this.native.read(owner.nativeThreadId, owner.bootstrap)
      } catch {
        throw new TaskError('NATIVE_UNAVAILABLE')
      }
      current()
      const task = await this.identity.readCurrentTask(owner.receipt)
      current()
      const freshIssue = await this.identity.readCredentialOperation(issue.intent)
      current()
      if (
        task.state !== 'READY' ||
        task.version !== prepared.version ||
        freshIssue.state !== 'ACCEPTED' ||
        freshIssue.sessionRef !== scope.sessionRef ||
        freshIssue.credential.state !== 'ACTIVE' ||
        freshIssue.credential.cleanupState !== 'NOT_REQUESTED' ||
        freshIssue.credential.id !== scope.credentialId ||
        freshIssue.credential.deliveryId !== scope.deliveryId
      )
        throw new TaskError('CREDENTIAL_UNCONFIRMED')
      await recipient.assertReady(scope, this.workflowSignal(context, owner))
      current()
      timer = setTimeout(expire, Date.parse(scope.expiresAt) - Date.now())
      timer.unref()
      live = {
        scope,
        expiresAt: Date.parse(scope.expiresAt),
        recipient,
        controller: authority,
        timer,
        rearm: (next, expiresAt) => {
          current()
          scope = next
          deliveryExpiresAt = Math.min(expiresAt, Date.parse(next.expiresAt))
          clearTimeout(timer)
          timer = setTimeout(expire, Math.max(0, deliveryExpiresAt - Date.now()))
          timer.unref()
          live!.scope = scope
          live!.expiresAt = deliveryExpiresAt
          live!.timer = timer
        }
      }
      this.recipients.set(rootOperationId, live)
      const result = await this.identity.claimCredential(
        {
          operationId: input.requestId,
          taskId: scope.taskId,
          expectedVersion: task.version,
          preparationOperationId: prepared.operationId,
          action: 'CLAIM'
        },
        scope.expiresAt,
        async (intent) => {
          current()
          if (intent.executionInstanceId !== scope.executionInstanceId)
            throw new Error('Original claim instance changed')
          operation = {
            intent,
            sessionRef: context.sessionRef,
            receipt: null,
            materialState: 'UNCONFIRMED'
          }
          owner.credentialOperations ??= []
          owner.credentialOperations.push(operation)
          await this.save(() => this.store.update(owner))
          current()
        },
        async (metadata, material, signal, receipt) => {
          current(signal)
          if (
            !operation ||
            receipt.state !== 'ACCEPTED' ||
            receipt.credential.state !== 'ACTIVE' ||
            receipt.credential.cleanupState !== 'NOT_REQUESTED' ||
            receipt.sessionRef !== scope.sessionRef ||
            receipt.credential.id !== scope.credentialId ||
            receipt.credential.deliveryId !== scope.deliveryId
          )
            throw new Error('Original claim receipt unavailable')
          const delivery = Object.freeze(enterpriseCredentialDeliveryMetadataSchema.parse(metadata))
          if (
            delivery.operationId !== scope.operationId ||
            createHash('sha256').update(material).digest('hex') !== delivery.fingerprint
          )
            throw new Error('Original claim delivery mismatch')
          deliveryExpiresAt = Date.parse(delivery.expiresAt)
          current(signal)
          const active = this.recipients.get(rootOperationId)
          if (!active) throw new Error('Original recipient unavailable')
          clearTimeout(timer)
          timer = setTimeout(
            expire,
            Math.min(Date.parse(scope.expiresAt), deliveryExpiresAt) - Date.now()
          )
          timer.unref()
          active.timer = timer
          active.expiresAt = Math.min(Date.parse(scope.expiresAt), deliveryExpiresAt)
          operation.receipt = receipt
          operation.delivery = delivery
          operation.materialState = 'CONSUMING'
          await this.save(() => this.store.update(owner))
          current(signal)
          await recipient.consume(
            scope,
            delivery,
            material,
            AbortSignal.any([signal, context.signal, authority.signal])
          )
          current(signal)
        }
      )
      current()
      if (!operation || result.receipt.sessionRef !== scope.sessionRef)
        throw new Error('Original claim intent unavailable')
      operation.receipt ??= result.receipt
      if (result.receipt.state === 'REJECTED') operation.materialState = 'NOT_RECEIVED'
      else if (result.delivery === 'CONSUMED' && operation.materialState === 'CONSUMING')
        operation.materialState = 'CONSUMED'
      else operation.materialState = 'CLEANUP_REQUIRED'
      await this.save(() => this.store.update(owner))
      current()
      if (operation.materialState !== 'CONSUMED') {
        clearTimeout(timer)
        authority.abort()
        this.recipients.delete(rootOperationId)
        await recipient.invalidate(scope)
        this.requireWorkflowCurrent(context, owner)
      }
      return this.credentialResult(owner, result.receipt, operation)
    } catch (error) {
      clearTimeout(timer)
      authority.abort()
      this.recipients.delete(rootOperationId)
      await recipient.invalidate(scope).catch(() => undefined)
      if (operation) await this.markClaimCleanup(scope).catch(() => undefined)
      this.requireWorkflowCurrent(context, owner)
      if (error instanceof TaskError) throw error
      throw new TaskError('CREDENTIAL_UNCONFIRMED')
    }
  }
  private credentialResult(
    owner: LocalThreadOwner,
    receipt: DesktopCredentialReceipt,
    operation?: LocalCredentialOperation
  ): EnterpriseTaskResult {
    return {
      ok: true,
      tasks: [this.view(owner)],
      credentialControl:
        receipt.state === 'REJECTED'
          ? {
              operationId: receipt.operationId,
              state: receipt.state,
              reasonCode: receipt.errorCode,
              ...(operation?.materialState ? { materialState: operation.materialState } : {}),
              executionAuthorized: false
            }
          : {
              operationId: receipt.operationId,
              state: receipt.state,
              ...(operation?.materialState ? { materialState: operation.materialState } : {}),
              executionAuthorized: false
            }
    }
  }
  private generationResult(
    owner: LocalThreadOwner,
    receipt: DesktopGenerationReceipt
  ): EnterpriseTaskResult {
    return {
      ok: true,
      tasks: [this.view(owner)],
      generationControl:
        receipt.state === 'REJECTED'
          ? {
              operationId: receipt.operationId,
              state: receipt.state,
              reasonCode: receipt.errorCode,
              executionAuthorized: false
            }
          : {
              operationId: receipt.operationId,
              state: receipt.state,
              executionAuthorized: false
            }
    }
  }
}
