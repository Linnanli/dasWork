import { createHash, randomUUID } from 'node:crypto'
import { generationLifecycleIntentSchema } from './GenerationLifecycle'

import type { EnterpriseChatRejection } from './NativeChatContracts'
import {
  nativeChatWorkflows,
  nativeChatBootstrapForPreparation,
  type NativeChatWorkflow,
  nativeChatStopRequestSchema,
  nativeChatStopIntentSchema,
  nativeChatStopIds,
  nativeChatStepIds,
  type NativeChatSnapshot
} from './NativeChatWorkflow'

import type { CodexHistoryClient } from '@daswork/codex-app-server-client'

import { NativeExecution } from './NativeExecution'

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

import type { DesktopCredentialReceipt } from './DesktopCredentialProof'
import type { DesktopCredentialCleanupReceipt } from './DesktopCredentialCleanupProof'
import type { CredentialReplacementDelivery } from './CredentialReplacementDelivery'
import type { CredentialDeliveryMetadata } from './CredentialDelivery'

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
/** Historical V1 observations and cleanup only; the current TaskService never delegates new execution here. */
export class LegacyTaskService {
  private context?: OwnerContext
  private epoch = 0
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  private controller?: AbortController
  private readonly turns = new Set<Promise<unknown>>()
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly native: NativeThreadHost,
    private readonly identity: ExecutionIdentity,
    private readonly verifySession: () => Promise<boolean>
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
    this.epoch++
    this.controller?.abort()
    this.controller = new AbortController()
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
      credentialCleanup:
        snapshot.stop && 'credentialCleanupState' in snapshot.stop
          ? snapshot.stop.credentialCleanupState
          : null,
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
  execute(
    action: TaskAction,
    input: {
      requestId?: string
      clientTaskId?: string
      credentialRequestId?: string
    }
  ): Promise<EnterpriseTaskResult> {
    if (
      ![
        'list',
        'read',
        'credentialStatus',
        'credentialCleanupStatus',
        'cleanupCredential'
      ].includes(action)
    )
      return Promise.resolve({ ok: false, code: 'INVALID_REQUEST' })
    return this.executeControl(action, input)
  }
  private executeControl(
    action: TaskAction,
    input: {
      requestId?: string
      clientTaskId?: string
      credentialRequestId?: string
    }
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

        const owned = owners.filter((owner) => this.belongs(context, owner))
        if (action === 'list') return { ok: true, tasks: owned.map((owner) => this.view(owner)) }
        const owner = owned.find((owner) => owner.clientTaskId === input.clientTaskId)
        if (!owner) throw new TaskError('NOT_FOUND')

        if (action === 'credentialStatus') {
          const request = enterpriseTaskPrepareSchema.parse(input)
          const original = owner.credentialOperations?.find(
            (entry) => entry.intent.operationId === request.requestId
          )
          if (!original) throw new TaskError('NOT_FOUND')
          return await this.recoverCredential(context, owner, original)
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
      this.trackBackground(this.reportStopFence(context, owner.operationId))
      // Native withdrawal and remote cleanup may complete independently.
      const cleanup = Promise.allSettled([withdrawn.local]).then(async () => {
        this.requireCurrent(context)
        return Promise.allSettled([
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
  private async reportStopFence(context: OwnerContext, ownerOperationId: string): Promise<void> {
    this.requireCurrent(context)
    if (!(await this.verifySession())) throw new TaskError('AUTH_UNAVAILABLE')
    this.requireCurrent(context)
    const owner = (await this.load()).find((entry) => entry.operationId === ownerOperationId)
    this.requireCurrent(context)
    if (!owner?.receipt || !owner.nativeThreadId) return
    this.requireOwner(context, owner)
    const turn = owner.nativeTurns?.find(
      (entry) => entry.intent.operationId === this.currentChatWorkflow(owner)?.turnOperationId
    )
    if (!owner.chatStop || owner.chatStop.sessionRef !== context.sessionRef) return
    const preparationId = this.currentChatWorkflow(owner)?.preparationOperationId
    const prepared = owner.generationOperations?.find(
      (entry) => entry.intent.operationId === preparationId
    )?.receipt
    if (
      !prepared ||
      prepared.state !== 'PREPARED' ||
      owner.generationLifecycles?.some(
        (entry) =>
          entry.intent.generation === prepared.preparation.generation &&
          entry.intent.action === 'STOP'
      )
    )
      return
    const proof = this.identity.currentProof
    if (
      !proof ||
      proof.sessionRef !== context.sessionRef ||
      proof.enterpriseId !== context.enterpriseId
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
      action: 'STOP',
      nativeResult: null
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
  }
  private trackBackground(operation: Promise<unknown>): void {
    this.turns.add(operation)
    void operation.finally(() => this.turns.delete(operation)).catch(() => undefined)
  }
  private withdrawNativeChatLocally(owner: LocalThreadOwner): { local: Promise<unknown> } {
    // Historical runs have no live V1 recipient in this Main. Withdraw cached native resources only.
    return {
      local: Promise.allSettled(
        nativeChatWorkflows(owner).flatMap((entry) => {
          const bootstrap = nativeChatBootstrapForPreparation(owner, entry.preparationOperationId)
          return bootstrap ? [this.native.abortCreation(bootstrap)] : []
        })
      )
    }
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
    let phase: NativeChatSnapshot['phase'] = 'UNKNOWN'
    if (turn?.state === 'COMPLETED' || turn?.state === 'FAILED' || turn?.state === 'INTERRUPTED')
      phase = turn.state
    else if (owner.chatStop) phase = 'STOP_REQUESTED'
    else if (rejection) phase = 'REJECTED'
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
  private requireCurrent(context: OwnerContext): void {
    if (
      this.closed ||
      this.context !== context ||
      context.signal.aborted ||
      context.expiresAt <= Date.now()
    )
      throw new TaskError('AUTH_CHANGED')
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
      await this.recoverCredential(context, owner, originalSource)
    this.requireCurrent(context)
    // Destroy local adoption rights before requesting remote cleanup. Neither result confirms native material destruction.
    for (const claim of owner.credentialOperations ?? []) {
      if (
        claim.intent.action !== 'CLAIM' ||
        claim.intent.preparationOperationId !== preparationOperationId ||
        claim.materialState === 'NOT_RECEIVED'
      )
        continue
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
          // The current identity lazily establishes maintenance proof before this durable callback.
          const proof = this.identity.currentProof
          if (
            !proof ||
            proof.sessionRef !== context.sessionRef ||
            proof.enterpriseId !== context.enterpriseId ||
            intent.executionInstanceId !== proof.executionInstanceId
          )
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
  private async recoverCredential(
    context: OwnerContext,
    owner: LocalThreadOwner,
    operation: LocalCredentialOperation
  ): Promise<EnterpriseTaskResult> {
    this.requireOwner(context, owner)
    if (
      operation.intent.action === 'CLAIM' &&
      operation.materialState !== 'NOT_RECEIVED' &&
      operation.materialState !== 'CLEANUP_REQUIRED'
    ) {
      // A restarted Main cannot resume or redeliver historical material.
      operation.materialState = 'CLEANUP_REQUIRED'
      await this.save(() => this.store.update(owner))
      this.requireCurrent(context)
    }
    try {
      const receipt = await this.identity.readCredentialOperation(operation.intent)
      this.requireCurrent(context)
      if (receipt.sessionRef !== operation.sessionRef)
        throw new Error('Original credential session changed')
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
}
