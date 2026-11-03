import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { UIMessageChunk } from 'ai'
import type { CodexHistoryClient } from '@daswork/codex-app-server-client'
import { privateSessionSchema, type PrivateSession } from '../auth/SessionStore'
import type { ModelCatalogService } from '../models/ModelCatalogService'
import { nativeSessionModelSelectionSchema } from '../models/ModelCatalogContracts'
import type { ExecutionIdentity } from './ExecutionIdentity'
import { LegacyTaskService } from './LegacyTaskService'
import { ThreadOwnerStore, type LocalThreadOwner } from './ThreadOwnerStore'
import { NativeThreadHost } from './NativeThreadHost'
import type {
  NativeCreationStart,
  NativeWorkbenchSteer,
  NativeConnectionSource
} from './NativeCreation'
import { NativeMessageStream } from './NativeMessageStream'
import { nativeChatContinuationSource } from './NativeChatContinuation'
import { NativeChatJournal } from './NativeChatJournal'
import {
  readNativeSessionBootstrap,
  NativeSessionBootstrapError
} from './NativeSessionBootstrapReader'
import {
  localSessionThreadOwnerSchema,
  nativeSessionWorkflowSchema,
  type LocalSessionThreadOwner
} from './NativeSessionWorkflow'
import {
  enterpriseChatAttachSchema,
  enterpriseChatSnapshotSchema,
  type EnterpriseChatRecoveryResult,
  type EnterpriseChatSubscriber
} from './NativeChatContracts'
import {
  nativeChatStartSchema,
  nativeChatTextHash,
  type NativeChatSnapshot
} from './NativeChatWorkflow'
import { CodexSteerError } from '../codexRun/CodexSteerError'
import {
  workbenchExecutionRecoverySchema,
  type WorkbenchExecutionRecovery
} from '../../shared/codexIpcApi'
import type { EnterpriseTaskResult } from './TaskControlContracts'

export type { CredentialClaimScope, CredentialRecipient } from './LegacyTaskService'
export type WorkbenchChatOptions = {
  context: NonNullable<NativeCreationStart['workbench']>
  requireModelCurrent(): Promise<void>
  onThreadStarted(thread: { threadId: string }): Promise<void>
}
type Context = {
  session: PrivateSession
  controller: AbortController
  started: number
  monotonic: number
}
type Active = {
  context: Context
  controller: AbortController
  phase: 'CREATING' | 'STARTING'
  done: Promise<NativeChatSnapshot>
}
type TaskAction = Parameters<LegacyTaskService['execute']>[0]
const failure = (code: string): Error => new Error(code)
const now = (): string => new Date().toISOString()

/** Current Main workflow. Legacy services are reachable only for original reads and exact cleanup. */
export class TaskService {
  private context?: Context
  private closed = false
  private singleShots = 0
  private queue: Promise<unknown> = Promise.resolve()
  private readonly active = new Map<string, Active>()
  private readonly operations = new Set<Promise<unknown>>()
  private readonly journals = new Map<string, { context: Context; journal: NativeChatJournal }>()
  private readonly legacy: LegacyTaskService
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly native: NativeThreadHost,
    identity: ExecutionIdentity,
    private readonly verifySession: () => Promise<boolean>,
    private readonly catalog?: Pick<ModelCatalogService, 'currentGenerationSelection'>,
    private readonly options: { allowLoopback: boolean; fetch?: typeof fetch } = {
      allowLoopback: false
    }
  ) {
    this.legacy = new LegacyTaskService(store, native, identity, verifySession)
  }

  updateSession(raw: PrivateSession | null): void {
    this.legacy.updateSession(raw)
    const parsed = privateSessionSchema.safeParse(raw)
    const session = parsed.success ? parsed.data : undefined
    const previous = this.context
    if (
      !this.closed &&
      previous &&
      session &&
      session.purpose === 'NORMAL' &&
      session.user.state === 'ACTIVE' &&
      ['enterpriseId', 'sessionRef', 'token', 'baseUrl', 'expiresAt'].every(
        (field) =>
          previous.session[field as keyof PrivateSession] === session[field as keyof PrivateSession]
      ) &&
      previous.session.user.id === session.user.id
    ) {
      if (
        previous.session.modelCredential?.state === 'READY' &&
        !isDeepStrictEqual(previous.session.modelCredential, session.modelCredential)
      ) {
        previous.controller.abort()
        for (const entry of this.journals.values()) entry.journal.invalidate()
        this.journals.clear()
        return // Same-session redelivery cannot replace or renew an already delivered Key.
      }
      // AuthService may finish redelivery after login. Refresh the private copy without restarting work.
      previous.session = session
      return
    }
    previous?.controller.abort()
    for (const entry of this.journals.values()) entry.journal.invalidate()
    this.journals.clear()
    this.context =
      !this.closed &&
      session?.purpose === 'NORMAL' &&
      session.user.state === 'ACTIVE' &&
      Date.parse(session.expiresAt) > Date.now()
        ? {
            session,
            controller: new AbortController(),
            started: Date.now(),
            monotonic: performance.now()
          }
        : undefined
  }
  private current(context: Context): void {
    const time = Math.max(Date.now(), context.started + performance.now() - context.monotonic)
    if (
      this.closed ||
      this.context !== context ||
      context.controller.signal.aborted ||
      time >= Date.parse(context.session.expiresAt)
    )
      throw failure('AUTH_CHANGED')
  }
  private async authenticated(): Promise<Context> {
    const context = this.context
    if (!context) throw failure('AUTH_UNAVAILABLE')
    this.current(context)
    if (!(await this.verifySession())) throw failure('AUTH_UNAVAILABLE')
    this.current(context)
    return context
  }
  private belongs(context: Context, owner: LocalSessionThreadOwner | LocalThreadOwner): boolean {
    return (
      owner.enterpriseId === context.session.enterpriseId &&
      owner.subjectId === context.session.user.id
    )
  }
  private async original(
    context: Context,
    requestId: string
  ): Promise<LocalSessionThreadOwner | undefined> {
    const owner = await this.store.readSessionOriginal(requestId)
    this.current(context)
    if (owner && !this.belongs(context, owner)) throw failure('NOT_FOUND')
    return owner
  }
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work)
    this.queue = result.catch(() => undefined)
    return result
  }
  private track<T>(work: Promise<T>): Promise<T> {
    this.operations.add(work)
    void work.finally(() => this.operations.delete(work)).catch(() => undefined)
    return work
  }
  /** Factual late responses can be saved after logout/Stop; this grants no further execution. */
  private edit(
    requestId: string,
    change: (owner: LocalSessionThreadOwner) => void
  ): Promise<LocalSessionThreadOwner> {
    return this.serial(async () => {
      const owner = await this.store.readSessionOriginal(requestId)
      if (!owner || owner.workflow.intent.requestId !== requestId)
        throw failure('OWNER_UNAVAILABLE')
      change(owner)
      await this.store.updateSession(owner)
      return owner
    })
  }
  private snapshot(owner: LocalSessionThreadOwner): NativeChatSnapshot {
    const workflow = owner.workflow
    const live = this.active.get(workflow.intent.requestId)
    const phase: NativeChatSnapshot['phase'] = workflow.stop
      ? 'STOP_REQUESTED'
      : (workflow.turn?.nativeResult ??
        (workflow.state === 'ABANDONED'
          ? 'FAILED'
          : workflow.state === 'OPEN' && live?.context === this.context
            ? workflow.turn?.nativeTurnId
              ? 'ACTIVE'
              : live!.phase
            : 'UNKNOWN'))
    return enterpriseChatSnapshotSchema.parse({
      requestId: workflow.intent.requestId,
      clientTaskId: owner.clientTaskId,
      phase,
      nativeTurnId: workflow.turn?.nativeTurnId ?? null,
      runtimeQualified: false,
      rejection: null,
      closure:
        !workflow.stop && workflow.turn?.nativeResult
          ? {
              state: workflow.state === 'CLOSED' ? 'CLOSED' : 'UNCONFIRMED',
              closedAt: workflow.closedAt ?? null,
              upstreamStopState: 'UNKNOWN',
              costSettlementState: 'UNKNOWN'
            }
          : null,
      stop: workflow.stop
        ? {
            profile: 'SESSION_LOCAL_STOP_V1',
            requestId: workflow.stop.requestId,
            localCacheState: workflow.stop.localCacheState,
            upstreamStopState: 'UNKNOWN'
          }
        : null
    })
  }
  /** Cold reconciliation reads only the latest actual known turn; it never grants send/closure rights. */
  private async observe(
    context: Context,
    owner: LocalSessionThreadOwner
  ): Promise<{
    owner: LocalSessionThreadOwner
    unavailable: boolean
  }> {
    if (owner.workflow.state === 'OPEN' && !this.active.has(owner.workflow.intent.requestId)) {
      owner = await this.edit(owner.workflow.intent.requestId, (value) => {
        this.current(context)
        if (value.workflow.state === 'OPEN' && !this.active.has(value.workflow.intent.requestId))
          value.workflow.state =
            value.workflow.turn ||
            (value.workflow.creation && !value.workflow.creation.nativeThreadId)
              ? 'UNKNOWN'
              : 'ABANDONED'
      })
    }
    const workflow = owner.workflow
    if (
      workflow.state !== 'UNKNOWN' ||
      !workflow.turn?.nativeTurnId ||
      workflow.turn.nativeResult ||
      !owner.nativeThreadId ||
      !owner.layout?.receipt ||
      this.active.has(workflow.intent.requestId)
    )
      return { owner, unavailable: false }
    try {
      const page = await this.native.withHistory(owner.nativeThreadId, owner.layout, (client) =>
        client.listTurns(owner.nativeThreadId!, { limit: 1, itemsView: 'summary' })
      )
      this.current(context)
      const turn = page.data[0]
      const results = {
        completed: 'COMPLETED',
        failed: 'FAILED',
        interrupted: 'INTERRUPTED'
      } as const
      if (turn?.id === workflow.turn.nativeTurnId && turn.status in results)
        owner = await this.edit(workflow.intent.requestId, (value) => {
          this.current(context)
          if (value.workflow.state !== 'UNKNOWN' || value.workflow.turn?.nativeTurnId !== turn.id)
            throw failure('NATIVE_UNAVAILABLE')
          value.workflow.turn.nativeResult = results[turn.status as keyof typeof results]
        })
      return { owner, unavailable: false }
    } catch {
      this.current(context)
      console.warn('[workbench-session] ORIGINAL_OBSERVATION_UNAVAILABLE')
      return { owner, unavailable: true }
    }
  }
  startNativeChat(
    raw: { requestId: string; text: string },
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot) => void,
    workbench?: WorkbenchChatOptions
  ): Promise<NativeChatSnapshot> {
    return this.run(raw, undefined, onChunk, onReserved, workbench)
  }
  continueNativeChat(
    raw: { requestId: string; workflowRequestId: string; text: string },
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot) => void,
    workbench?: WorkbenchChatOptions
  ): Promise<NativeChatSnapshot> {
    const { workflowRequestId, ...input } = z
      .object({
        requestId: z.string().uuid(),
        workflowRequestId: z.string().uuid(),
        text: nativeChatStartSchema.shape.text
      })
      .strict()
      .parse(raw)
    if (input.requestId === workflowRequestId) throw failure('INVALID_REQUEST')
    return this.run(input, workflowRequestId, onChunk, onReserved, workbench)
  }
  /** One live session-bound execution; no owner, workflow, journal, history or retry. */
  generateTextOnce(input: {
    requestId: string
    text: string
    signal: AbortSignal
  }): Promise<string> {
    const context = this.context
    if (this.singleShots >= 16) return Promise.reject(failure('提交信息生成繁忙，请稍后重试。'))
    this.singleShots++
    const operation = (async (): Promise<string> => {
      if (!context) throw failure('AUTH_UNAVAILABLE')
      const signal = AbortSignal.any([input.signal, context.controller.signal])
      const current = (): void => {
        this.current(context)
        if (signal.aborted) throw failure('GENERATION_CANCELLED')
      }
      current()
      const request = nativeChatStartSchema.parse({ requestId: input.requestId, text: input.text })
      if ((await this.authenticated()) !== context) throw failure('AUTH_CHANGED')
      const selected = await this.catalog?.currentGenerationSelection()
      current()
      if (!selected) throw failure('请先选择当前账户获准使用的模型。')
      const selection = nativeSessionModelSelectionSchema.parse(selected)
      current()
      const requireModel = async (): Promise<void> => {
        current()
        const selected = await this.catalog?.currentGenerationSelection()
        current()
        if (!isDeepStrictEqual(selected, selection)) throw failure('MODEL_CHANGED')
      }
      let bootstrap: NativeConnectionSource | undefined
      let checkpoint = 'BOOTSTRAP_READ'
      let output = '',
        generationError: Error | undefined
      try {
        const receipt = await readNativeSessionBootstrap(
          { creationOperationId: request.requestId, clientTaskId: randomUUID() },
          {
            ...this.options,
            session: context.session,
            signal,
            requireCurrent: current,
            persistIntent: async (intent) => {
              current()
              bootstrap = { intent: { ...intent }, receipt: null }
            }
          }
        )
        bootstrap!.receipt = receipt
        await requireModel()
        checkpoint = 'NATIVE_CREATION'
        const threadId = await this.native.start({
          bootstrap: bootstrap!,
          lifetime: 'ephemeral',
          authorityExpiresAt: context.session.expiresAt,
          signal,
          requireCurrent: current
        })
        current()
        checkpoint = 'SESSION_KEY_INSTALLATION'
        await this.native.consumeSession(threadId, bootstrap!, context.session, signal)
        await requireModel()
        checkpoint = 'NATIVE_TURN'
        let text = '',
          streamFailed = false
        const stream = new NativeMessageStream((chunk) => {
          current()
          if (chunk.type === 'error') streamFailed = true
          if (chunk.type === 'text-delta') {
            text += chunk.delta
            if (text.length > 16_000) throw failure('OUTPUT_TOO_LARGE')
          }
        })
        const result = await this.native.turn(threadId, bootstrap!, {
          text: request.text,
          model: selection.route,
          signal,
          requireCurrent: current,
          onKnownTurn: async () => undefined,
          onTerminal: () => undefined,
          onEvent: (event) => stream.write(event)
        })
        current()
        if (result.status !== 'completed' || streamFailed) throw failure('GENERATION_FAILED')
        output = text
      } catch (error) {
        const category =
          error instanceof NativeSessionBootstrapError ? error.code : 'GENERATION_FAILED'
        console.warn(
          `[git-commit-message] ${category} at ${checkpoint} request=${request.requestId}`
        )
        generationError = failure('提交信息生成未完成，请重试。')
      } finally {
        if (bootstrap) {
          try {
            await this.native.releaseEphemeral(bootstrap)
          } catch {
            console.warn(`[git-commit-message] CLEANUP_FAILED request=${request.requestId}`)
            generationError ??= failure('提交信息生成收尾未完成，未执行提交。')
          }
        }
      }
      if (generationError) throw generationError
      return output
    })()
    return this.track(
      operation
        .then((text) => {
          this.current(context!)
          input.signal.throwIfAborted()
          return text
        })
        .finally(() => {
          this.singleShots--
        })
    )
  }
  private run(
    raw: { requestId: string; text: string },
    predecessor: string | undefined,
    onChunk?: (chunk: UIMessageChunk) => void,
    onReserved?: (snapshot: NativeChatSnapshot, fresh: boolean) => void,
    workbench?: WorkbenchChatOptions
  ): Promise<NativeChatSnapshot> {
    const input = nativeChatStartSchema.parse(raw)
    const preflight = (async () => {
      const context = await this.authenticated()
      const original = await this.original(context, input.requestId)
      const selection = original
        ? undefined
        : nativeSessionModelSelectionSchema.parse(await this.catalog?.currentGenerationSelection())
      this.current(context)
      return { context, selection }
    })()
    // Remote account/catalog checks must not hold the journal queue or delay another dialog's Stop.
    const reserved = preflight.then(({ context, selection }) =>
      this.serial(async () => {
        this.current(context)
        // A concurrent submission may have reserved this ID while preflight was awaiting the catalog.
        const original = await this.original(context, input.requestId)
        if (original) {
          const intent = original.workflow.intent
          if (
            intent.textHash !== nativeChatTextHash(input.text) ||
            intent.executionMode !== (workbench?.context.goalContinuous ? 'GOAL' : 'TURN') ||
            Boolean(intent.gitCommitMessage) ||
            intent.predecessor?.requestId !== predecessor
          )
            throw failure('INVALID_REQUEST')
          onReserved?.(this.snapshot(original), false)
          return { owner: original, context, fresh: false }
        }
        // An old original is observation-only. Never reinterpret its ID or replay its effects.
        if (await this.store.readOriginal(input.requestId)) throw failure('INVALID_REQUEST')
        if (this.active.size >= 16) throw failure('OWNER_UNAVAILABLE')
        if (this.journals.size >= 16) {
          const previous = [...this.journals].find(([, entry]) => entry.journal.settled)
          if (!previous) throw failure('OWNER_UNAVAILABLE')
          previous[1].journal.invalidate('STREAM_UNAVAILABLE')
          this.journals.delete(previous[0])
        }
        this.current(context)
        if (!selection) throw failure('NATIVE_UNAVAILABLE')
        const credential = context.session.modelCredential
        if (credential?.state !== 'READY' || Date.parse(credential.expiresAt) <= Date.now())
          throw failure('NATIVE_UNAVAILABLE')
        const prior = predecessor ? await this.original(context, predecessor) : undefined
        const old = predecessor && !prior ? await this.store.readOriginal(predecessor) : undefined
        this.current(context)
        const legacySource =
          old && this.belongs(context, old) && !old.chatWorkflow?.gitCommitMessage
            ? nativeChatContinuationSource(old)
            : undefined
        if (
          predecessor &&
          (this.active.has(predecessor) ||
            (prior
              ? prior.workflow.state !== 'CLOSED' ||
                !prior.workflow.terminal ||
                prior.workflow.intent.gitCommitMessage
              : legacySource?.predecessor.workflowRequestId !== predecessor))
        )
          throw failure('NATIVE_UNAVAILABLE')
        const workflow = nativeSessionWorkflowSchema.parse({
          schemaVersion: 2,
          profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V1',
          state: 'OPEN',
          intent: {
            requestId: input.requestId,
            sessionRef: context.session.sessionRef,
            sessionExpiresAt: context.session.expiresAt,
            textHash: nativeChatTextHash(input.text),
            selection,
            executionMode: workbench?.context.goalContinuous ? 'GOAL' : 'TURN',
            predecessor: prior
              ? {
                  requestId: predecessor,
                  position: {
                    nativeThreadId: prior.workflow.terminal!.nativeThreadId,
                    nativeTurnId: prior.workflow.terminal!.nativeTurnId,
                    nativeResult: prior.workflow.terminal!.nativeResult
                  }
                }
              : legacySource
                ? { requestId: predecessor, position: legacySource.position }
                : null
          }
        })
        const owner =
          old && legacySource
            ? await this.store.adoptSessionWorkflow(old.operationId, workflow)
            : localSessionThreadOwnerSchema.parse(
                prior
                  ? { ...prior, workflow }
                  : {
                      schemaVersion: 2,
                      source: 'MAIN_NATIVE_SESSION_THREAD_V1',
                      enterpriseId: context.session.enterpriseId,
                      subjectId: context.session.user.id,
                      operationId: input.requestId,
                      clientTaskId: randomUUID(),
                      nativeThreadId: null,
                      workflow
                    }
              )
        if (prior) await this.store.appendSessionWorkflow(prior.operationId, workflow)
        else if (!legacySource) await this.store.addSession(owner)
        this.current(context)
        const journal = new NativeChatJournal(
          input.requestId,
          (bytes) =>
            [...this.journals.values()].reduce((total, entry) => total + entry.journal.bytes, 0) +
              bytes <=
            64 * 1024 * 1024,
          input.text
        )
        this.active.set(input.requestId, {
          context,
          controller: new AbortController(),
          phase: 'CREATING',
          done: operation
        })
        this.journals.set(input.requestId, { context, journal })
        try {
          onReserved?.(this.snapshot(owner), true)
        } catch (error) {
          this.active.delete(input.requestId)
          journal.invalidate()
          this.journals.delete(input.requestId)
          await this.store.updateSession(
            localSessionThreadOwnerSchema.parse({
              ...owner,
              workflow: { ...owner.workflow, state: 'ABANDONED' }
            })
          )
          throw error
        }
        return { owner, context, fresh: true }
      })
    )
    const operation = reserved.then(async ({ owner: initial, context, fresh }) => {
      if (!fresh) return this.snapshot(initial)
      let owner = initial
      const active = this.active.get(input.requestId)!
      const signal = AbortSignal.any([context.controller.signal, active.controller.signal])
      const current = (): void => {
        this.current(context)
        if (
          signal.aborted ||
          owner.workflow.stop ||
          owner.workflow.state !== 'OPEN' ||
          owner.workflow.intent.sessionRef !== context.session.sessionRef
        )
          throw failure('NATIVE_UNAVAILABLE')
      }
      const requireModel = async (): Promise<void> => {
        current()
        await workbench?.requireModelCurrent()
        const selected = await this.catalog?.currentGenerationSelection()
        current()
        if (!isDeepStrictEqual(selected, owner.workflow.intent.selection))
          throw failure('NATIVE_UNAVAILABLE')
      }
      let checkpoint = 'MODEL_SELECTION'
      try {
        await requireModel()
        checkpoint = 'BOOTSTRAP_READ'
        const receipt = await readNativeSessionBootstrap(
          {
            creationOperationId: input.requestId,
            clientTaskId: owner.clientTaskId
          },
          {
            ...this.options,
            session: context.session,
            signal,
            requireCurrent: current,
            persistIntent: async (intent) => {
              current()
              owner = await this.edit(input.requestId, (value) => {
                value.workflow.bootstrap = { intent: { ...intent }, receipt: null }
              })
            }
          }
        )
        owner = await this.edit(input.requestId, (value) => {
          value.workflow.bootstrap!.receipt = receipt
          value.layout ??= value.workflow.bootstrap
        })
        await requireModel()
        owner = await this.edit(input.requestId, (value) => {
          value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
        })
        current()
        checkpoint = 'NATIVE_CREATION'
        const bootstrap = owner.workflow.bootstrap!
        const creation: NativeCreationStart = {
          bootstrap,
          signal,
          requireCurrent: current,
          authorityExpiresAt: owner.workflow.intent.sessionExpiresAt,
          ...(workbench
            ? {
                workbench: {
                  ...workbench.context,
                  onReady: () => workbench.onThreadStarted({ threadId: owner.nativeThreadId! })
                }
              }
            : {})
        }
        const nativeThreadId = owner.workflow.intent.predecessor
          ? await this.native.resume({
              ...creation,
              layout: owner.layout!,
              nativeThreadId: owner.nativeThreadId!,
              closedPosition: owner.workflow.intent.predecessor.position
            })
          : await this.native.start(creation)
        owner = await this.edit(input.requestId, (value) => {
          value.nativeThreadId ??= nativeThreadId
          value.workflow.creation!.nativeThreadId = nativeThreadId
        })
        current()
        checkpoint = 'SESSION_KEY_INSTALLATION'
        await this.native.consumeSession(nativeThreadId, bootstrap, context.session, signal)
        owner = await this.edit(input.requestId, (value) => {
          value.workflow.credentialInstalledAt = now()
        })
        current()
        checkpoint = 'NATIVE_TURN'
        if (workbench && !workbench.context.goalContinuous)
          await workbench.onThreadStarted({ threadId: nativeThreadId })
        await requireModel()
        active.phase = 'STARTING'
        owner = await this.edit(input.requestId, (value) => {
          value.workflow.turn = {
            attemptedAt: now(),
            firstNativeTurnId: null,
            nativeTurnId: null,
            nativeResult: null
          }
        })
        current()
        const stream = new NativeMessageStream((chunk) => {
          current()
          const entry = this.journals.get(input.requestId)
          if (!entry || entry.context !== context) throw failure('STREAM_UNAVAILABLE')
          entry.journal.append({ type: 'chunk', chunk })
          onChunk?.(chunk)
        })
        const selection = nativeSessionModelSelectionSchema.parse(owner.workflow.intent.selection)
        const result = await this.native.turn(nativeThreadId, bootstrap, {
          text: input.text,
          model: selection.route,
          signal,
          requireCurrent: current,
          requireActivityCurrent: current,
          onKnownTurn: async (id) => {
            owner = await this.edit(input.requestId, (value) => {
              value.workflow.turn!.firstNativeTurnId ??= id
              value.workflow.turn!.nativeTurnId = id
              value.workflow.turn!.nativeResult = null
            })
          },
          onTurnTerminal: async (turn) => {
            const state = {
              completed: 'COMPLETED',
              failed: 'FAILED',
              interrupted: 'INTERRUPTED'
            } as const
            if (!(turn.status in state)) throw failure('NATIVE_UNAVAILABLE')
            owner = await this.edit(input.requestId, (value) => {
              if (value.workflow.turn!.nativeTurnId !== turn.id) throw failure('NATIVE_UNAVAILABLE')
              value.workflow.turn!.nativeResult = state[turn.status as keyof typeof state]
            })
          },
          onTerminal: () => undefined,
          onEvent: (event) => stream.write(event)
        })
        current()
        // Only the original live connection's bounded terminal check can close a workflow.
        if (result.activityEvidence?.schemaVersion !== 3) throw failure('NATIVE_UNAVAILABLE')
        checkpoint = 'NATIVE_TERMINAL_COMMIT'
        owner = await this.edit(input.requestId, (value) => {
          if (value.workflow.stop) throw failure('NATIVE_UNAVAILABLE')
          value.workflow.state = 'CLOSED'
          value.workflow.terminal = result.activityEvidence as NonNullable<
            typeof value.workflow.terminal
          >
          value.workflow.closedAt = now()
        })
      } catch (error) {
        const category =
          error instanceof NativeSessionBootstrapError
            ? error.code
            : error instanceof z.ZodError
              ? 'CONTRACT_INVALID'
              : error instanceof Error &&
                  /^(AUTH_CHANGED|NATIVE_UNAVAILABLE|OWNER_UNAVAILABLE|STREAM_UNAVAILABLE)$/.test(
                    error.message
                  )
                ? error.message
                : 'OPERATION_UNCONFIRMED'
        console.warn('[workbench-session]', {
          requestId: input.requestId,
          checkpoint,
          category,
          ...(error instanceof NativeSessionBootstrapError
            ? { bootstrapCheckpoint: error.checkpoint }
            : {})
        })
        try {
          owner = await this.edit(input.requestId, (value) => {
            if (value.workflow.state !== 'OPEN') return
            value.workflow.state =
              value.workflow.turn ||
              (value.workflow.creation && !value.workflow.creation.nativeThreadId)
                ? 'UNKNOWN'
                : 'ABANDONED'
          })
        } catch {
          console.warn('[workbench-session] JOURNAL_FINALIZATION_UNCONFIRMED')
        }
        if (owner.workflow.bootstrap)
          await this.native
            .abortCreation(owner.workflow.bootstrap)
            .catch(() => console.warn('[workbench-session] LOCAL_CACHE_CLEANUP_UNCONFIRMED'))
      } finally {
        this.active.delete(input.requestId)
      }
      this.current(context)
      const latest = await this.original(context, input.requestId)
      if (!latest) throw failure('OWNER_UNAVAILABLE')
      return this.snapshot(latest)
    })
    void operation.then(
      (snapshot) => {
        this.journals.get(input.requestId)?.journal.complete(snapshot.phase)
      },
      () => {
        this.journals.get(input.requestId)?.journal.complete('UNKNOWN')
      }
    )
    return this.track(operation)
  }

  async listNativeChats(): Promise<NativeChatSnapshot[]> {
    const context = await this.authenticated()
    const current = (await this.store.readSessions())
      .filter((owner) => this.belongs(context, owner) && !owner.workflow.intent.gitCommitMessage)
      .map((owner) => this.snapshot(owner))
    const old = await this.legacy.listNativeChats()
    this.current(context)
    return [
      ...old.filter((value) => !current.some((next) => next.clientTaskId === value.clientTaskId)),
      ...current
    ]
  }
  async readNativeChat(raw: { requestId: string }): Promise<NativeChatSnapshot> {
    const requestId = z.string().uuid().parse(raw.requestId)
    const context = await this.authenticated()
    const owner = await this.original(context, requestId)
    return owner
      ? this.snapshot((await this.observe(context, owner)).owner)
      : this.legacy.readNativeChat(raw)
  }
  launchNativeChat(raw: { requestId: string; text: string }): Promise<NativeChatSnapshot> {
    return new Promise((resolve, reject) => {
      void this.startNativeChat(raw, undefined, resolve).catch(reject)
    })
  }
  launchNativeChatContinuation(raw: {
    requestId: string
    workflowRequestId: string
    text: string
  }): Promise<NativeChatSnapshot> {
    return new Promise((resolve, reject) => {
      void this.continueNativeChat(raw, undefined, resolve).catch(reject)
    })
  }
  async recoverNativeChat(raw: {
    requestId: string
  }): Promise<Extract<EnterpriseChatRecoveryResult, { ok: true }>> {
    const snapshot = await this.readNativeChat(raw)
    const context = this.context!
    const entry = this.journals.get(snapshot.requestId)
    const text = entry?.context === context ? entry.journal.readOriginalText() : null
    return {
      ok: true,
      snapshot,
      replay: text === null ? { state: 'UNAVAILABLE' } : { state: 'AVAILABLE', originalText: text }
    }
  }
  async attachNativeChat(
    raw: { requestId: string; streamId: string; afterSequence: number },
    subscriber: EnterpriseChatSubscriber
  ): Promise<() => void> {
    const input = enterpriseChatAttachSchema.parse(raw)
    await this.readNativeChat({ requestId: input.requestId })
    const context = this.context!
    const entry = this.journals.get(input.requestId)
    if (!entry || entry.context !== context) throw failure('STREAM_UNAVAILABLE')
    return entry.journal.attach(input.afterSequence, {
      send: (message) => {
        this.current(context)
        subscriber.send(message)
      },
      close: () => subscriber.close()
    })
  }
  async stopNativeChat(raw: {
    requestId: string
    workflowRequestId: string
  }): Promise<NativeChatSnapshot> {
    const input = z
      .object({ requestId: z.string().uuid(), workflowRequestId: z.string().uuid() })
      .strict()
      .parse(raw)
    const context = await this.authenticated()
    const original = await this.original(context, input.workflowRequestId)
    if (!original) return this.legacy.stopNativeChat(raw)
    let owner: LocalSessionThreadOwner
    try {
      owner = await this.edit(input.workflowRequestId, (value) => {
        this.current(context)
        if (value.workflow.stop && value.workflow.stop.requestId !== input.requestId)
          throw failure('INVALID_REQUEST')
        value.workflow.stop ??= {
          requestId: input.requestId,
          requestedAt: now(),
          localCacheState: 'UNCONFIRMED'
        }
      })
    } catch (error) {
      this.active.get(input.workflowRequestId)?.controller.abort()
      if (original.workflow.bootstrap)
        this.track(
          this.native
            .abortCreation(original.workflow.bootstrap)
            .catch(() => console.warn('[workbench-session] STOP_CACHE_CLEANUP_UNCONFIRMED'))
        )
      throw error
    }
    this.active.get(input.workflowRequestId)?.controller.abort()
    const cleanup = (async (): Promise<void> => {
      if (owner.workflow.bootstrap) await this.native.abortCreation(owner.workflow.bootstrap)
      await this.edit(input.workflowRequestId, (value) => {
        value.workflow.stop!.localCacheState = 'CLEARED'
      })
    })().catch(() => console.warn('[workbench-session] STOP_CACHE_CLEANUP_UNCONFIRMED'))
    this.track(cleanup)
    return this.snapshot(owner)
  }
  async listWorkbenchThreads(): Promise<Array<{ threadId: string; workflowRequestId?: string }>> {
    const context = await this.authenticated()
    const current = (await this.store.readSessions())
      .filter(
        (owner) =>
          this.belongs(context, owner) &&
          owner.nativeThreadId &&
          owner.layout?.receipt &&
          !owner.workflow.intent.gitCommitMessage
      )
      .map((owner) => ({
        threadId: owner.nativeThreadId!,
        workflowRequestId: owner.workflow.intent.requestId
      }))
    const old = await this.legacy.listWorkbenchThreads()
    this.current(context)
    return [
      ...old.filter((value) => !current.some((next) => next.threadId === value.threadId)),
      ...current
    ]
  }
  private async threadOwner(
    threadId: string
  ): Promise<{ context: Context; owner?: LocalSessionThreadOwner }> {
    z.string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/)
      .parse(threadId)
    const context = await this.authenticated()
    const owner = (await this.store.readSessions()).find(
      (value) => value.nativeThreadId === threadId && this.belongs(context, value)
    )
    this.current(context)
    if (owner?.workflow.intent.gitCommitMessage) throw failure('NOT_FOUND')
    return { context, owner }
  }
  async withWorkbenchHistory<T>(
    threadId: string,
    work: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner) return this.legacy.withWorkbenchHistory(threadId, work)
    if (!owner.layout?.receipt) throw failure('NOT_FOUND')
    const result = await this.native.withHistory(threadId, owner.layout, work)
    this.current(context)
    return result
  }
  async readWorkbenchExecution(threadId: string): Promise<WorkbenchExecutionRecovery | undefined> {
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner) return this.legacy.readWorkbenchExecution(threadId)
    if (
      this.active.get(owner.workflow.intent.requestId)?.context === context ||
      (owner.workflow.state === 'CLOSED' && !owner.workflow.stop)
    )
      return undefined
    const observed = await this.observe(context, owner)
    const snapshot = this.snapshot(observed.owner)
    return workbenchExecutionRecoverySchema.parse({
      phase: snapshot.stop
        ? 'STOP_REQUESTED'
        : ['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(snapshot.phase)
          ? snapshot.phase
          : 'UNKNOWN',
      observation: observed.unavailable ? 'UNAVAILABLE' : 'CURRENT',
      closure: snapshot.closure?.state === 'UNCONFIRMED' ? 'UNCONFIRMED' : null,
      credentialCleanup: null,
      localCacheState: owner.workflow.stop?.localCacheState ?? null,
      upstreamStopState: 'UNKNOWN',
      costSettlementState: 'UNKNOWN'
    })
  }
  async stopWorkbenchThread(threadId: string): Promise<void> {
    const { owner } = await this.threadOwner(threadId)
    if (!owner) return this.legacy.stopWorkbenchThread(threadId)
    await this.stopNativeChat({
      requestId: owner.workflow.stop?.requestId ?? randomUUID(),
      workflowRequestId: owner.workflow.intent.requestId
    })
  }
  private async liveWorkbench(threadId: string): Promise<{
    owner: LocalSessionThreadOwner
    current(): void
  }> {
    const { context, owner } = await this.threadOwner(threadId)
    if (
      !owner?.workflow.bootstrap ||
      owner.workflow.state !== 'OPEN' ||
      owner.workflow.stop ||
      owner.workflow.intent.sessionRef !== context.session.sessionRef
    )
      throw failure('NATIVE_UNAVAILABLE')
    const active = this.active.get(owner.workflow.intent.requestId)
    const current = (): void => {
      this.current(context)
      if (
        !active ||
        active.controller.signal.aborted ||
        this.active.get(owner.workflow.intent.requestId) !== active
      )
        throw failure('NATIVE_UNAVAILABLE')
    }
    current()
    return { owner, current }
  }
  async steerWorkbench(
    threadId: string,
    input: NativeWorkbenchSteer
  ): ReturnType<NativeThreadHost['steer']> {
    const { owner, current } = await this.liveWorkbench(threadId)
    if (
      !owner.workflow.turn ||
      owner.workflow.turn.nativeTurnId !== input.expectedTurnId ||
      owner.workflow.turn.nativeResult
    )
      throw failure('NATIVE_UNAVAILABLE')
    const result = await this.native.steer(threadId, owner.workflow.bootstrap!, input)
    try {
      current()
    } catch {
      throw new CodexSteerError('steer_result_unknown', '追加输入的原结果尚未确认。')
    }
    return result
  }
  async setWorkbenchGoal(
    threadId: string,
    params: Parameters<NativeThreadHost['setGoal']>[2]
  ): ReturnType<NativeThreadHost['setGoal']> {
    const { owner, current } = await this.liveWorkbench(threadId)
    if (owner.workflow.intent.executionMode !== 'GOAL') throw failure('NATIVE_UNAVAILABLE')
    const result = await this.native.setGoal(threadId, owner.workflow.bootstrap!, params)
    current()
    return result
  }
  async clearWorkbenchGoal(threadId: string): Promise<boolean> {
    const { owner, current } = await this.liveWorkbench(threadId)
    if (owner.workflow.intent.executionMode !== 'GOAL') throw failure('NATIVE_UNAVAILABLE')
    const result = await this.native.clearGoal(threadId, owner.workflow.bootstrap!)
    current()
    return result
  }
  async readNativeChatHistory(raw: {
    requestId: string
    beforeRequestId?: string
    beforeGeneration?: string
    limit?: number
  }): Promise<{
    clientTaskId: string
    snapshots: NativeChatSnapshot[]
    nextBeforeRequestId?: string | null
    nextBeforeGeneration?: string | null
    legacyBoundaryRequestId?: string
  }> {
    const context = await this.authenticated()
    const owner = await this.original(context, z.string().uuid().parse(raw.requestId))
    if (!owner) return this.legacy.readNativeChatHistory(raw)
    if (raw.beforeGeneration !== undefined) throw failure('INVALID_REQUEST')
    const page = await this.store.readSessionHistoryPage(
      owner.operationId,
      raw.beforeRequestId,
      raw.limit
    )
    this.current(context)
    return {
      clientTaskId: owner.clientTaskId,
      snapshots: page.entries.map((value) => this.snapshot(value)).reverse(),
      nextBeforeRequestId: page.nextBeforeRequestId,
      ...(owner.legacyBoundary ? { legacyBoundaryRequestId: owner.legacyBoundary.requestId } : {})
    }
  }
  /** No current caller can create a V1 task, generation, credential or native turn. */
  execute(
    action: TaskAction,
    input: Parameters<LegacyTaskService['execute']>[1]
  ): Promise<EnterpriseTaskResult> {
    return this.legacy.execute(action, input)
  }
  async shutdown(): Promise<void> {
    this.closed = true
    this.updateSession(null)
    await this.queue
    await Promise.allSettled([...this.operations])
    await this.legacy.shutdown()
  }
}
