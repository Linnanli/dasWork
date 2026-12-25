import { readNativeTurnPosition } from './WorkbenchActivity'
import { WorkbenchMutation, type SessionEnvironment } from './WorkbenchMutation'
import type { CodexHistoryClient } from '@daswork/codex-app-server-client'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  workbenchExecutionRecoverySchema,
  type WorkbenchExecutionRecovery
} from '../../shared/codexIpcApi'
import { withManagedMcp } from '../pluginCenter/ManagedConnectors'
import { MarketPermissionChanged } from '../pluginCenter/enterprise/MarketRuntimes'
import { mergeDesktopThreadConfig } from '../appTools/DesktopThreadConfigSource'
import { privateSessionSchema, type PrivateSession } from '../auth/SessionStore'
import { resolveCodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import type { CodexRunDriverInput, CodexRunSession } from '../codexRun/CodexRunDriver'
import { createNativeCodexRunDriver } from '../codexRun/CodexRunDriver'
import type { NativeRunConnection, NativeRunContext } from '../codexRun/NativeRunContext'
import type { NativePluginConnection } from '../codexRun/NativePluginPolicy'
import { nativeSessionModelSelectionSchema } from '../models/ModelCatalogContracts'
import type { ModelCatalogService } from '../models/ModelCatalogService'
import type { ExecutionIdentity } from './ExecutionIdentity'
import { LegacyTaskService } from './LegacyTaskService'
import { nativeChatContinuationSource } from './NativeChatContinuation'
import { enterpriseChatSnapshotSchema } from './NativeChatContracts'
import {
  nativeChatStartSchema,
  nativeChatTextHash,
  type NativeChatSnapshot
} from './NativeChatWorkflow'
import type { NativeConnectionSource, NativeCreationStart } from './NativeCreation'
import { NativeCreation } from './NativeCreation'
import {
  NativeSessionBootstrapError,
  readNativeSessionBootstrap
} from './NativeSessionBootstrapReader'
import {
  localSessionThreadOwnerSchema,
  nativeSessionWorkflowSchema,
  sessionNativePosition,
  type LocalSessionThreadOwner
} from './NativeSessionWorkflow'
import { NativeThreadHost } from './NativeThreadHost'
import type { EnterpriseTaskResult } from './TaskControlContracts'
import { ThreadOwnerStore, type LocalThreadOwner } from './ThreadOwnerStore'
import type { WorkbenchCapabilities } from './WorkbenchCapabilities'

export type { CredentialClaimScope, CredentialRecipient } from './LegacyTaskService'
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
  stopRequestId?: string
  session?: CodexRunSession
}
type TaskAction = Parameters<LegacyTaskService['execute']>[0]
type WorkbenchThread = { threadId: string; workflowRequestId?: string }
export type HistoryReader = Pick<
  CodexHistoryClient,
  'listAllThreads' | 'searchThread' | 'readThread' | 'listTurns'
>
export type HistorySource = <T>(
  read: (client: HistoryReader, initialForkOf?: string) => Promise<T>
) => Promise<T>
const failure = (code: string): Error => new Error(code)
const now = (): string => new Date().toISOString()

/** Current Main workflow. Legacy services are reachable only for original reads and exact cleanup. */
export class TaskService {
  private context?: Context
  private closed = false
  private singleShots = 0
  private queue: Promise<unknown> = Promise.resolve()
  private readonly active = new Map<string, Active>()
  private readonly changing = new Set<string>()
  private readonly operations = new Set<Promise<unknown>>()
  private readonly legacy: LegacyTaskService
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly native: NativeThreadHost,
    identity: ExecutionIdentity,
    private readonly verifySession: () => Promise<boolean>,
    private readonly catalog?: Pick<ModelCatalogService, 'currentGenerationSelection'>,
    private readonly options: {
      allowLoopback: boolean
      fetch?: typeof fetch
      managedAliases?: () => Promise<string[]>
      approvedEnvironment?: (
        threadId: string,
        previousRequestId: string
      ) => Promise<SessionEnvironment | undefined>
    } = {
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
        return // Same-session redelivery cannot replace or renew an already delivered Key.
      }
      // AuthService may finish redelivery after login. Refresh the private copy without restarting work.
      previous.session = session
      return
    }
    previous?.controller.abort()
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
    if (owner && (owner.deletedAt || !this.belongs(context, owner))) throw failure('NOT_FOUND')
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
    const phase: NativeChatSnapshot['phase'] =
      workflow.turn?.nativeResult ??
      (workflow.stop
        ? 'STOP_REQUESTED'
        : live && live.context === this.context
          ? workflow.turn?.nativeTurnId
            ? 'ACTIVE'
            : live.phase
          : 'UNKNOWN')
    return enterpriseChatSnapshotSchema.parse({
      requestId: workflow.intent.requestId,
      clientTaskId: owner.clientTaskId,
      phase,
      nativeTurnId: workflow.turn?.nativeTurnId ?? null,
      runtimeQualified: false,
      rejection: null,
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
  /** Reconcile only the original turn; reads never submit or replay model input. */
  private async observe(
    context: Context,
    owner: LocalSessionThreadOwner,
    environment = owner.environment
  ): Promise<{
    owner: LocalSessionThreadOwner
    unavailable: boolean
  }> {
    const workflow = owner.workflow
    const turnId = workflow.turn?.nativeTurnId ?? sessionNativePosition(owner)?.nativeTurnId
    if (
      !turnId ||
      !owner.nativeThreadId ||
      !owner.layout?.receipt ||
      this.active.has(workflow.intent.requestId)
    )
      return { owner, unavailable: false }
    let checkpoint = 'NATIVE_TAIL'
    try {
      const position = await this.native.withHistory(
        owner.nativeThreadId,
        owner.layout,
        async (client) => {
          const position = await readNativeTurnPosition(
            async (method) => {
              if (method === 'thread/read')
                return {
                  thread: await client.readThread(owner.nativeThreadId!, { includeTurns: false })
                }
              return client.listTurns(owner.nativeThreadId!, {
                limit: 1,
                sortDirection: 'desc',
                itemsView: 'notLoaded'
              })
            },
            owner.nativeThreadId!,
            turnId,
            () => this.current(context),
            owner.fork && environment
              ? { ...environment, forkedFromId: owner.fork.threadId }
              : environment
          )
          if (
            (workflow.turn?.nativeResult && workflow.turn.nativeResult !== position.nativeResult) ||
            (!workflow.turn && position.nativeResult !== 'COMPLETED')
          )
            throw failure('NATIVE_RESULT_CHANGED')
          if (workflow.intent.executionMode === 'GOAL' && position.nativeResult === 'COMPLETED') {
            checkpoint = 'NATIVE_GOAL'
            const goal = await client.getThreadGoal(owner.nativeThreadId!)
            this.current(context)
            if (goal?.status === 'active') throw failure('NATIVE_GOAL_ACTIVE')
          }
          return position
        },
        owner.fork?.threadId
      )
      if (workflow.turn && !workflow.turn.nativeResult)
        owner = await this.edit(workflow.intent.requestId, (value) => {
          this.current(context)
          if (
            this.active.has(workflow.intent.requestId) ||
            value.workflow.turn?.nativeTurnId !== position.nativeTurnId
          )
            throw failure('NATIVE_POSITION_CHANGED')
          value.workflow.turn.nativeResult = position.nativeResult
        })
      return { owner, unavailable: false }
    } catch (error) {
      this.current(context)
      console.warn('[workbench-session] ORIGINAL_OBSERVATION_UNAVAILABLE', {
        requestId: workflow.intent.requestId,
        checkpoint,
        category:
          error instanceof Error && /^NATIVE_[A-Z_]+$/.test(error.message)
            ? error.message
            : 'NATIVE_READ_UNCONFIRMED'
      })
      return { owner, unavailable: true }
    }
  }
  /** Main enterprise boundary. No stream, RPC loop or alternate execution implementation. */
  async prepareNativeRun(
    input: CodexRunDriverInput,
    readCapabilities?: (cwd: string, signal: AbortSignal) => Promise<WorkbenchCapabilities>
  ): Promise<NativeRunContext> {
    const ephemeral = Boolean(input.ephemeral)
    const retry = input.startFreshTerminalRetry === true
    const previousThreadId = retry ? input.request.body?.threadId : input.resumeThreadId
    if (
      input.resumeActiveTurn ||
      retry !== (input.request.body?.retryTerminalTurn === true) ||
      (retry && (ephemeral || !previousThreadId || input.request.trigger !== 'regenerate-message'))
    )
      throw failure('请先核对原任务状态；不能自动重发结果未知的调用。')
    if (ephemeral && input.resumeThreadId) throw failure('INVALID_REQUEST')
    const user = input.request.messages.findLast((message) => message.role === 'user')
    if (!user || user.parts.some((part) => part.type !== 'text' && part.type !== 'file'))
      throw failure('INVALID_REQUEST')
    const text =
      user.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n') || '[附件]'
    nativeChatStartSchema.shape.text.parse(text)
    const context = await this.authenticated()
    const selection = nativeSessionModelSelectionSchema.parse(
      await this.catalog?.currentGenerationSelection()
    )
    if (selection.modelId !== input.modelId) throw failure('MODEL_CHANGED')
    const requestId = randomUUID()
    const stopRequestId = randomUUID()
    let owner: LocalSessionThreadOwner | undefined
    let bootstrap: NativeConnectionSource | undefined
    let resource: NativeCreation | undefined
    let connection: NativeRunConnection | undefined
    let finished = false
    let checkpoint = 'RESERVATION'
    const controller = new AbortController()
    const authority = (): void => this.current(context)
    const current = (): void => {
      authority()
      if (input.abortSignal.aborted || controller.signal.aborted || owner?.workflow.stop)
        throw failure('NATIVE_UNAVAILABLE')
    }
    const requireModel = async (): Promise<void> => {
      current()
      const selected = await this.catalog?.currentGenerationSelection()
      current()
      if (!isDeepStrictEqual(selected, selection)) throw failure('MODEL_CHANGED')
    }
    const finish: NativeRunContext['finish'] = async (error, delivery) => {
      if (finished) return
      finished = true
      // Persistence failure cannot retain a stopped execution's local connection.
      // An ordinary completed connection remains anchored until its next explicit resume.
      try {
        if (
          ephemeral ||
          error ||
          controller.signal.aborted ||
          owner?.workflow.stop ||
          !owner?.workflow.turn?.nativeResult
        ) {
          if (ephemeral && bootstrap) await this.native.releaseEphemeral(bootstrap)
          else await resource?.close()
          if (owner?.workflow.stop)
            owner = await this.edit(requestId, (value) => {
              value.workflow.stop!.localCacheState = 'CLEARED'
            })
          else if (owner && delivery === 'not-sent')
            await this.store.discardUnsentSessionWorkflow(requestId)
        }
      } finally {
        connection?.marketRuntime?.settle()
        this.active.delete(requestId)
      }
    }
    try {
      current()
      const cwd = input.executionTarget?.cwd
      if (!ephemeral && !cwd) throw failure('WORKSPACE_UNAVAILABLE')
      const capabilities =
        cwd && !ephemeral ? await readCapabilities?.(cwd, input.abortSignal) : undefined
      current()
      if (!ephemeral) {
        if (previousThreadId) {
          const recovery = await this.readWorkbenchExecution(previousThreadId, {
            cwd: cwd!,
            runtimeWorkspaceRoots: input.executionTarget?.runtimeWorkspaceRoots ?? [cwd!]
          })
          if (recovery) throw failure('NATIVE_UNAVAILABLE')
          current()
        }
        owner = await this.serial(async () => {
          current()
          if (this.active.size >= 16) throw failure('OWNER_UNAVAILABLE')
          const previous = previousThreadId
            ? (await this.listWorkbenchThreads()).find(
                (entry) => entry.threadId === previousThreadId
              )
            : undefined
          if (
            previousThreadId &&
            (!previous?.workflowRequestId || this.changing.has(previousThreadId))
          )
            throw failure('NOT_FOUND')
          const predecessor = previous?.workflowRequestId
          const prior = predecessor ? await this.original(context, predecessor) : undefined
          const old = predecessor && !prior ? await this.store.readOriginal(predecessor) : undefined
          const legacySource =
            old && this.belongs(context, old) && !old.chatWorkflow?.gitCommitMessage
              ? nativeChatContinuationSource(old)
              : undefined
          const position = prior ? sessionNativePosition(prior) : legacySource?.position
          current()
          if (
            predecessor &&
            (this.active.has(predecessor) ||
              (prior
                ? !position || prior.workflow.intent.gitCommitMessage
                : legacySource?.predecessor.workflowRequestId !== predecessor))
          )
            throw failure('NATIVE_UNAVAILABLE')
          if (retry && (!prior || !position || position.nativeResult === 'COMPLETED'))
            throw failure('原任务尚未确认失败或中断，暂不能重试。')
          const approved = prior && (await this.approvedEnvironment(prior))
          current()
          if (
            prior?.environment &&
            !isDeepStrictEqual(approved ?? prior.environment, {
              cwd,
              runtimeWorkspaceRoots: input.executionTarget?.runtimeWorkspaceRoots ?? [cwd!]
            })
          )
            throw failure('NATIVE_ENVIRONMENT_CHANGED')
          const continuation = retry ? undefined : prior
          const legacyContinuation = retry ? undefined : legacySource
          const workflow = nativeSessionWorkflowSchema.parse({
            schemaVersion: 3,
            profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V2',
            intent: {
              requestId,
              sessionRef: context.session.sessionRef,
              sessionExpiresAt: context.session.expiresAt,
              textHash: nativeChatTextHash(text),
              selection,
              executionMode: input.goalContinuous ? 'GOAL' : 'TURN',
              predecessor:
                !retry && predecessor && position ? { requestId: predecessor, position } : null
            }
          })
          const value =
            old && legacyContinuation
              ? await this.store.adoptSessionWorkflow(old.operationId, workflow)
              : localSessionThreadOwnerSchema.parse(
                  continuation
                    ? { ...continuation, ...(approved && { environment: approved }), workflow }
                    : {
                        schemaVersion: 3,
                        source: 'MAIN_NATIVE_SESSION_THREAD_V2',
                        enterpriseId: context.session.enterpriseId,
                        subjectId: context.session.user.id,
                        operationId: requestId,
                        clientTaskId: randomUUID(),
                        nativeThreadId: null,
                        environment: {
                          cwd: cwd!,
                          runtimeWorkspaceRoots: input.executionTarget?.runtimeWorkspaceRoots ?? [
                            cwd!
                          ]
                        },
                        workflow
                      }
                )
          if (continuation)
            await this.store.appendSessionWorkflow(continuation.operationId, workflow, approved)
          else if (!legacyContinuation) await this.store.addSession(value)
          this.active.set(requestId, { context, controller, phase: 'CREATING' })
          return value
        })
      }
      const credential = context.session.modelCredential
      if (credential?.state !== 'READY' || Date.parse(credential.expiresAt) <= Date.now())
        throw failure('NATIVE_UNAVAILABLE')
      checkpoint = 'BOOTSTRAP_READ'
      const receipt = await readNativeSessionBootstrap(
        { creationOperationId: requestId, clientTaskId: owner?.clientTaskId ?? randomUUID() },
        {
          ...this.options,
          session: context.session,
          signal: AbortSignal.any([
            input.abortSignal,
            context.controller.signal,
            controller.signal
          ]),
          requireCurrent: current,
          persistIntent: async (intent) => {
            current()
            bootstrap = { intent: { ...intent }, receipt: null }
            if (owner)
              owner = await this.edit(requestId, (value) => {
                value.workflow.bootstrap = { intent: { ...intent }, receipt: null }
              })
          }
        }
      )
      bootstrap!.receipt = receipt
      if (owner)
        owner = await this.edit(requestId, (value) => {
          value.workflow.bootstrap!.receipt = receipt
          value.layout ??= value.workflow.bootstrap
        })
      await requireModel()
      if (owner)
        owner = await this.edit(requestId, (value) => {
          current()
          value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
        })
      checkpoint = 'CONNECTION_PREPARATION'
      const aliases =
        !ephemeral && this.options.managedAliases
          ? await this.options.managedAliases().catch(() => [] as string[])
          : []
      current()
      const creation: NativeCreationStart = {
        bootstrap: bootstrap!,
        lifetime: ephemeral ? 'ephemeral' : 'persistent',
        authorityExpiresAt: context.session.expiresAt,
        // User Stop withdraws execution, not the credential channel needed to observe its outcome.
        signal: context.controller.signal,
        requireCurrent: authority,
        ...(!ephemeral
          ? {
              workbench: {
                cwd: cwd!,
                runtimeWorkspaceRoots: input.executionTarget?.runtimeWorkspaceRoots ?? [cwd!],
                developerInstructions: input.request.body?.system,
                clientUserMessageId: input.request.messageId ?? user.id,
                skills: capabilities?.skills,
                plugins: capabilities?.plugins,
                approvalSettings: input.approvalSettings,
                dynamicTools: input.dynamicTools,
                threadConfig: withManagedMcp(
                  mergeDesktopThreadConfig(
                    capabilities ? { mcp_servers: capabilities.mcpServers } : undefined,
                    input.threadConfig
                  ),
                  receipt.inferenceBaseUrl,
                  credential.key,
                  aliases
                )
              }
            }
          : {})
      }
      resource = owner?.workflow.intent.predecessor
        ? await this.native.prepareResume({
            ...creation,
            layout: owner.layout!,
            nativeThreadId: owner.nativeThreadId!,
            ...(owner.fork && { fork: { ...owner.fork, clientTaskId: owner.clientTaskId } }),
            previousTurn: owner.workflow.intent.predecessor.position
          })
        : await this.native.prepare(creation)
      connection = resource.connection(selection.route)
      current()
      return {
        ...connection,
        purpose: ephemeral ? 'ephemeral-generation' : 'persistent-chat',
        authoritySignal: context.controller.signal,
        requireCurrent: current,
        requireModelCurrent: requireModel,
        loadTask: async (id) => ({
          thread: await this.withWorkbenchHistory(id, (client) => client.readThread(id))
        }),
        onSessionCreated: (session) => {
          const active = this.active.get(requestId)
          if (active) active.session = session
          resource!.setInterrupt(() => session.interrupt())
        },
        onThreadBound: async (threadId) => {
          if (owner)
            owner = await this.edit(requestId, (value) => {
              value.nativeThreadId ??= threadId
              value.workflow.creation!.nativeThreadId = threadId
            })
          current()
          connection!.bindThread(threadId)
          await resource!.consumeSession(threadId, context.session, context.controller.signal)
          if (owner)
            owner = await this.edit(requestId, (value) => {
              value.workflow.credentialInstalledAt = now()
            })
          current()
        },
        beforeExecution: async () => {
          await requireModel()
          if (owner && !owner.workflow.turn)
            owner = await this.edit(requestId, (value) => {
              current()
              value.workflow.turn = {
                attemptedAt: now(),
                firstNativeTurnId: null,
                nativeTurnId: null,
                nativeResult: null
              }
            })
          current()
          const active = this.active.get(requestId)
          if (active) active.phase = 'STARTING'
        },
        recordTurn: async (turn) => {
          if (!owner) return
          if (owner.workflow.turn?.nativeTurnId !== turn.id)
            owner = await this.edit(requestId, (value) => {
              const previous = value.workflow.turn
              if (!previous) throw failure('NATIVE_UNAVAILABLE')
              previous.firstNativeTurnId ??= turn.id
              previous.nativeTurnId = turn.id
              previous.nativeResult = null
            })
          if (turn.status !== 'inProgress')
            owner = await this.edit(requestId, (value) => {
              value.workflow.turn!.nativeResult = turn.status.toUpperCase() as
                | 'COMPLETED'
                | 'FAILED'
                | 'INTERRUPTED'
            })
        },
        onStop: async () => {
          controller.abort()
          if (owner)
            owner = await this.edit(requestId, (value) => {
              value.workflow.stop ??= {
                requestId: this.active.get(requestId)?.stopRequestId ?? stopRequestId,
                requestedAt: now(),
                localCacheState: 'UNCONFIRMED'
              }
            })
        },
        finish
      }
    } catch (error) {
      if (error instanceof MarketPermissionChanged) {
        await finish(error, 'not-sent')
        throw error
      }
      console.warn('[workbench-session]', {
        requestId,
        checkpoint,
        category:
          error instanceof NativeSessionBootstrapError ? error.code : 'OPERATION_UNCONFIRMED'
      })
      await finish(error)
      throw failure('企业执行准备未完成，请核对原任务状态。')
    }
  }

  /** Ephemeral Git utility, using the same native core; never persists a chat/workflow. */
  generateTextOnce(input: {
    requestId: string
    text: string
    signal: AbortSignal
  }): Promise<string> {
    if (this.singleShots >= 16) return Promise.reject(failure('提交信息生成繁忙，请稍后重试。'))
    this.singleShots++
    const operation = (async () => {
      const request = nativeChatStartSchema.parse({ requestId: input.requestId, text: input.text })
      const selected = await this.catalog?.currentGenerationSelection()
      if (!selected) throw failure('MODEL_CHANGED')
      const driver = createNativeCodexRunDriver(
        resolveCodexAppServerLaunchOptions(),
        undefined,
        (value) => this.prepareNativeRun(value)
      )
      let text = '',
        failed = false
      try {
        const result = await driver.start({
          request: {
            chatId: request.requestId,
            trigger: 'submit-message',
            messages: [
              { id: request.requestId, role: 'user', parts: [{ type: 'text', text: request.text }] }
            ]
          },
          modelId: selected.modelId,
          abortSignal: input.signal,
          ephemeral: true,
          onSessionCreated: (session) => {
            if (input.signal.aborted) void session.interrupt().catch(() => undefined)
          },
          onTurnLifecycle: (event) => {
            if (event.type === 'turn-completed' && event.outcome !== 'completed') failed = true
          }
        })
        for await (const chunk of result.toUIMessageStream()) {
          input.signal.throwIfAborted()
          if (chunk.type === 'error') failed = true
          if (chunk.type === 'text-delta') {
            text += chunk.delta
            if (text.length > 16_000) throw failure('OUTPUT_TOO_LARGE')
          }
        }
        if (failed || !text) throw failure('GENERATION_FAILED')
        input.signal.throwIfAborted()
        return text
      } finally {
        await driver.shutdown()
      }
    })()
      .catch(() => {
        throw failure('提交信息生成未完成，请核对原结果。')
      })
      .finally(() => {
        this.singleShots--
      })
    return this.track(operation)
  }

  async listNativeChats(): Promise<NativeChatSnapshot[]> {
    const context = await this.authenticated()
    const current = (await this.store.readSessions())
      .filter(
        (owner) =>
          this.belongs(context, owner) &&
          !owner.deletedAt &&
          !owner.workflow.intent.gitCommitMessage &&
          !(owner.fork && !owner.workflow.intent.predecessor)
      )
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
    const active = this.active.get(input.workflowRequestId)
    if (active?.context === context && active.session) {
      active.stopRequestId ??= input.requestId
      await active.session.interrupt()
      return this.snapshot((await this.original(context, input.workflowRequestId))!)
    }
    const owner = await this.edit(input.workflowRequestId, (value) => {
      this.current(context)
      value.workflow.stop ??= {
        requestId: input.requestId,
        requestedAt: now(),
        localCacheState: 'UNCONFIRMED'
      }
    })
    active?.controller.abort()
    // No live original session: metadata cleanup never impersonates an upstream interrupt.
    if (owner.workflow.bootstrap && !active)
      await this.native.abortCreation(owner.workflow.bootstrap)
    return this.snapshot(owner)
  }

  private async workbenchOwners(): Promise<{
    context: Context
    owners: Map<string, LocalSessionThreadOwner>
    threads: WorkbenchThread[]
  }> {
    const context = await this.authenticated()
    const owners = new Map<string, LocalSessionThreadOwner>()
    for (const owner of await this.store.readSessions()) {
      if (owner.nativeThreadId && this.belongs(context, owner))
        owners.set(owner.nativeThreadId, owner)
    }
    const threads = (await this.legacy.listWorkbenchThreads()).filter(
      (thread) => !owners.has(thread.threadId)
    )
    this.current(context)
    for (const [threadId, owner] of owners) {
      if (!owner.deletedAt && owner.layout?.receipt && !owner.workflow.intent.gitCommitMessage)
        threads.push({ threadId, workflowRequestId: owner.workflow.intent.requestId })
    }
    return { context, owners, threads }
  }

  async listWorkbenchThreads(): Promise<WorkbenchThread[]> {
    return (await this.workbenchOwners()).threads
  }

  /** Share one authorized owner snapshot for a read-only scan, never for mutations. */
  async withWorkbenchHistoryScan<T>(
    scan: (sources: ReadonlyMap<string, HistorySource>) => Promise<T>
  ): Promise<T> {
    const { context, owners, threads } = await this.workbenchOwners()
    const sources = new Map<string, HistorySource>()
    for (const { threadId } of threads) {
      const owner = owners.get(threadId)
      sources.set(threadId, async (read) => {
        this.current(context)
        return owner
          ? this.native.withHistory(
              threadId,
              owner.layout!,
              (client) =>
                read(client, owner.workflow.intent.predecessor ? undefined : owner.fork?.threadId),
              owner.fork?.threadId
            )
          : this.legacy.withWorkbenchHistory(threadId, read)
      })
    }
    const result = await scan(sources)
    this.current(context)
    return result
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
    if (owner?.workflow.intent.gitCommitMessage || owner?.deletedAt) throw failure('NOT_FOUND')
    return { context, owner }
  }
  private async approvedEnvironment(
    owner: LocalSessionThreadOwner
  ): Promise<SessionEnvironment | undefined> {
    if (!owner.nativeThreadId || !owner.environment) return undefined
    return this.options.approvedEnvironment?.(owner.nativeThreadId, owner.workflow.intent.requestId)
  }

  /** Reserve only affected idle threads. Disk and native reads do not hold the turn journal lock. */
  async withWorkbenchMutation<T>(work: (mutation: WorkbenchMutation) => Promise<T>): Promise<T> {
    const context = await this.authenticated()
    const claimed = new Set<string>()
    const mutation = new WorkbenchMutation({
      store: this.store,
      native: this.native,
      session: context.session,
      current: () => this.current(context),
      reserve: (ids) =>
        this.serial(async () => {
          const wanted = new Set(ids)
          const owners = new Map<string, LocalSessionThreadOwner>()
          for (const owner of await this.store.readSessions()) {
            const id = owner.nativeThreadId
            if (id && wanted.has(id) && this.belongs(context, owner)) owners.set(id, owner)
          }
          this.current(context)
          return ids.map((id) => {
            const owner = owners.get(id)
            if (
              !owner ||
              owner.deletedAt ||
              owner.legacyBoundary ||
              !owner.environment ||
              !owner.layout?.receipt ||
              owner.workflow.intent.gitCommitMessage
            )
              throw failure('找不到可管理的本地会话。')
            if (
              this.active.has(owner.workflow.intent.requestId) ||
              !sessionNativePosition(owner) ||
              (this.changing.has(id) && !claimed.has(id))
            )
              throw failure('会话仍在运行或操作尚未完成，请稍后重试。')
            claimed.add(id)
            this.changing.add(id)
            return owner
          })
        }),
      verify: async (owner) => {
        if ((await this.observe(context, owner)).unavailable)
          throw failure('无法核对原会话的目录或运行状态，请稍后重试。')
      }
    })
    try {
      const result = await this.track(work(mutation))
      this.current(context)
      return result
    } finally {
      for (const id of claimed) this.changing.delete(id)
    }
  }
  async resumePluginThread(
    threadId: string,
    readCapabilities: (cwd: string, signal: AbortSignal) => Promise<WorkbenchCapabilities>,
    signal?: AbortSignal
  ): Promise<void> {
    signal?.throwIfAborted()
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner?.layout?.receipt) throw failure('NOT_FOUND')
    const requestSignal = signal
      ? AbortSignal.any([context.controller.signal, signal])
      : context.controller.signal
    if (this.changing.has(threadId) || (await this.approvedEnvironment(owner)))
      throw failure('PLUGIN_THREAD_UNAVAILABLE')
    await this.native.resumePluginPage(
      threadId,
      owner.layout,
      {
        signal: context.controller.signal,
        authorityExpiresAt: context.session.expiresAt,
        requireCurrent: () => this.current(context),
        requestSignal,
        prepare: async () => {
          // Cold page activation must never reconcile or replay an uncertain user turn.
          if (
            !owner.environment ||
            !sessionNativePosition(owner) ||
            this.active.has(owner.workflow.intent.requestId)
          )
            throw failure('PLUGIN_THREAD_UNAVAILABLE')
          const observed = await this.observe(context, owner)
          requestSignal.throwIfAborted()
          if (observed.unavailable) throw failure('PLUGIN_THREAD_UNAVAILABLE')
          const capabilities = await readCapabilities(owner.environment.cwd, requestSignal)
          this.current(context)
          return { ...owner.environment, capabilities }
        }
      },
      owner.fork?.threadId
    )
    this.current(context)
  }
  async withPluginThread<T>(
    threadId: string,
    operation: (connection: NativePluginConnection, signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner?.layout?.receipt) throw failure('NOT_FOUND')
    if (this.changing.has(threadId) || (await this.approvedEnvironment(owner)))
      throw failure('PLUGIN_THREAD_UNAVAILABLE')
    const connection = await this.native.pluginPage(threadId, owner.layout, owner.fork?.threadId)
    this.current(context)
    const value = await operation(connection, context.controller.signal)
    this.current(context)
    return value
  }
  // A restore and an archive deletion must not commit concurrently in sibling windows.
  async restoreWorkbenchThread(id: string): Promise<void> {
    if (this.changing.has(id)) throw failure('会话操作尚未完成，请稍后重试。')
    this.changing.add(id)
    try {
      await this.withWorkbenchHistory(id, (client) => client.unarchiveThread(id))
    } finally {
      this.changing.delete(id)
    }
  }

  async withWorkbenchHistory<T>(
    threadId: string,
    work: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner) return this.legacy.withWorkbenchHistory(threadId, work)
    if (!owner.layout?.receipt) throw failure('NOT_FOUND')
    const result = await this.native.withHistory(threadId, owner.layout, work, owner.fork?.threadId)
    this.current(context)
    return result
  }
  async readWorkbenchExecution(
    threadId: string,
    environment?: LocalSessionThreadOwner['environment']
  ): Promise<WorkbenchExecutionRecovery | undefined> {
    const { context, owner } = await this.threadOwner(threadId)
    if (!owner) return this.legacy.readWorkbenchExecution(threadId)
    if (this.active.get(owner.workflow.intent.requestId)?.context === context) return undefined
    if (
      environment &&
      owner.environment &&
      !isDeepStrictEqual(environment, owner.environment) &&
      !isDeepStrictEqual(await this.approvedEnvironment(owner), environment)
    )
      throw failure('NATIVE_ENVIRONMENT_CHANGED')
    // Verify the original tail in its last actual environment. Resume checks the approved new one.
    const observed = await this.observe(context, owner, owner.environment ?? environment)
    if (!observed.unavailable && sessionNativePosition(observed.owner)) return undefined
    const snapshot = this.snapshot(observed.owner)
    return workbenchExecutionRecoverySchema.parse({
      source: 'native',
      phase: snapshot.stop ? 'STOP_REQUESTED' : 'UNKNOWN',
      observation: observed.unavailable ? 'UNAVAILABLE' : 'CURRENT',
      localCacheState: observed.owner.workflow.stop?.localCacheState ?? null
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
