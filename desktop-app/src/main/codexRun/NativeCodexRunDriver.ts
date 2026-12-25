import {
  checkMarketInputs,
  MarketPermissionChanged
} from '../pluginCenter/enterprise/MarketRuntimes'
import type { NativeRunConnection, NativeRunContext, NativeTerminalTurn } from './NativeRunContext'
import type { TurnStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnStartParams'
import {
  WorkbenchActivity,
  verifyNativeTurnPosition,
  matchesWorkbenchSandboxPolicy
} from '../taskExecution/WorkbenchActivity'
import { CodexSteerError } from './CodexSteerError'
import {
  registerNativeServerRequestHandlers,
  routeNativeServerRequest
} from './NativeServerRequestRouter'
import type { UIMessage } from 'ai'
import {
  agentLifecycleEvents,
  type AppServerClient,
  type ChildToolCallHandler,
  type JsonRpcId,
  type CollaborationMode,
  type CodexExistingTurnRecoveryState,
  CodexRunEventNormalizer,
  type CodexRunEvent,
  type ThreadGoalSetResponse,
  TurnLifecycleNormalizer,
  CodexProviderError,
  isCodexTransportLossCode,
  JsonRpcError
} from '@daswork/codex-app-server-client'

import type { ThreadResumeResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeResponse'
import type { ItemCompletedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ItemCompletedNotification'
import type { LocalClientModel } from '../localModels/LocalClientModel'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import type { CodexTurnLifecycleEvent, ThreadGoalSummary } from '../../shared/codexIpcApi'
import { CodexRunInputAdapter, type CodexRunInput } from './CodexRunInputAdapter'
import { HostCodexConnection } from './HostCodexConnection'
import type { NativeDynamicToolSpec } from '../appTools/DynamicAppToolRegistry'
import {
  mergeDesktopThreadConfig,
  type DesktopThreadConfig
} from '../appTools/DesktopThreadConfigSource'
import { codexTurnActivityFromNotification, type CodexTurnActivityEvent } from './CodexTurnActivity'

export type NativeApprovalKind =
  | 'command'
  | 'file-change'
  | 'tool-user-input'
  | 'mcp-elicitation'
  | 'permission-request'

export type NativeCodexRunDriverInput = {
  context?: NativeRunContext
  messages: readonly UIMessage[]
  additionalContext?: TurnStartParams['additionalContext']
  browserComments?: readonly string[]
  modelId: string
  clientUserMessageId?: string
  clientModel?: LocalClientModel
  cwd?: string
  runtimeWorkspaceRoots?: string[]
  approvalPolicy?: 'never' | 'on-request'
  approvalsReviewer?: 'user' | 'auto_review'
  sandbox?: 'workspace-write' | 'danger-full-access'
  sandboxPolicy?: Record<string, unknown>
  developerInstructions?: string
  collaborationMode?: CollaborationMode
  resumeThreadId?: string
  resumeActiveTurn?: boolean
  existingTurnRecoveryState?: CodexExistingTurnRecoveryState
  goalFirstTurnObjective?: string
  goalControl?: boolean
  goalContinuous?: boolean
  ephemeral?: boolean
  signal: AbortSignal
  onThreadStarted?(thread: { threadId: string; threadPath?: string }): void | Promise<void>
  onLifecycle?(event: CodexTurnLifecycleEvent): void | Promise<void>
  onTurnActivity?(event: CodexTurnActivityEvent): void | Promise<void>
  onAgentLifecycle?(event: unknown): void | Promise<void>
  onTurnDiffUpdated?(event: {
    threadId: string
    turnId: string
    diff: string
  }): void | Promise<void>
  onThreadSettingsUpdated?(event: {
    threadId: string
    modeKind: 'default' | 'plan'
  }): void | Promise<void>
  onThreadGoalUpdated?(event: {
    threadId: string
    goal: ThreadGoalSummary | null
  }): void | Promise<void>
  onSessionCreated?(session: NativeCodexRunSession): void | Promise<void>
  onExistingTurnRecoveryState?(state: CodexExistingTurnRecoveryState): void
  onApprovalRequest?(kind: NativeApprovalKind, params: unknown): Promise<unknown>
  onChildToolCall?: ChildToolCallHandler
  onDynamicToolCall?(params: unknown): Promise<unknown>
  /** Published only with thread/start; thread/resume has no matching protocol field. */
  dynamicTools?: readonly NativeDynamicToolSpec[]
  /** Main-process-only MCP/runtime configuration merged with the model config. */
  threadConfig?: DesktopThreadConfig
}

export type NativeCodexRun = {
  events: AsyncIterable<CodexRunEvent>
  session: Promise<NativeCodexRunSession>
}

/** Direct app-server driver. It never imports AI SDK model/provider interfaces. */
export class NativeCodexRunDriver {
  private host?: HostCodexConnection

  constructor(
    private readonly launch: CodexAppServerLaunchOptions,
    host?: HostCodexConnection
  ) {
    this.host = host
  }

  private getHost(): HostCodexConnection {
    return (this.host ??= new HostCodexConnection(this.launch))
  }

  start(input: NativeCodexRunDriverInput): NativeCodexRun {
    const queue = new AsyncEventQueue<CodexRunEvent>()
    const session = deferred<NativeCodexRunSession>()
    const operation = this.run(input, queue, session.resolve, session.reject)
    return {
      events: {
        async *[Symbol.asyncIterator]() {
          let interruptOnExit = true
          try {
            yield* queue
            interruptOnExit = false
          } catch (error) {
            // A lost connection cannot carry a Stop. The original run still owns cleanup.
            interruptOnExit = !(
              error instanceof CodexProviderError && isCodexTransportLossCode(error.code)
            )
            throw error
          } finally {
            if (interruptOnExit) {
              const control = await session.promise.catch(() => undefined)
              void control?.interrupt().catch(() => undefined)
              queue.end()
            }
            await operation
          }
        }
      },
      session: session.promise
    }
  }

  shutdown(): Promise<void> {
    return this.host?.shutdown() ?? Promise.resolve()
  }

  async listModels(): Promise<
    Array<{
      id: string
      model: string
      displayName: string
      description?: string
      inputModalities?: string[]
      isDefault?: boolean
    }>
  > {
    const client = await this.getHost().acquire()
    try {
      const models: Array<{
        id: string
        model: string
        displayName: string
        description: string
        inputModalities: string[]
        isDefault: boolean
      }> = []
      let cursor: string | null | undefined
      do {
        const page = await client.request<{
          data: typeof models
          nextCursor: string | null
        }>('model/list', { cursor, includeHidden: false })
        models.push(...page.data)
        cursor = page.nextCursor
      } while (cursor)
      return models.map((model) => ({
        id: model.id,
        model: model.model,
        displayName: model.displayName,
        ...(model.description ? { description: model.description } : {}),
        inputModalities: model.inputModalities,
        isDefault: model.isDefault
      }))
    } finally {
      await client.disconnect()
    }
  }

  private async run(
    input: NativeCodexRunDriverInput,
    queue: AsyncEventQueue<CodexRunEvent>,
    resolveSession: (session: NativeCodexRunSession) => void,
    rejectSession: (error: unknown) => void
  ): Promise<void> {
    const context = input.context
    let connection: NativeRunConnection | undefined = context
    let recovery: Promise<void> | undefined
    let removeClientListeners: (() => void) | undefined
    const requestResults = new Map<JsonRpcId, Promise<unknown>>()
    const fileChangeBatches = new Map<string, unknown[]>()
    let client: AppServerClient | undefined
    let inputAdapter: CodexRunInputAdapter | undefined
    let nativeSession: NativeCodexRunSession | undefined
    let failure: unknown
    const removers: Array<() => void> = []
    let observations = Promise.resolve()
    let pendingRequests = 0
    let pendingEvents = 0
    let pendingBytes = 0
    let latestTerminal: NativeTerminalTurn | undefined
    let goalEnded = false
    let goalReady = false
    let ending = false
    let activity: WorkbenchActivity | undefined
    let resumeFence: WorkbenchActivity | undefined
    let threadId = input.resumeThreadId
    let managedStartup: ManagedMcpStartup | undefined
    const normalizer = new CodexRunEventNormalizer()
    const lifecycleNormalizer = new TurnLifecycleNormalizer()
    let sequence = 0
    let finalEvent: CodexRunEvent | undefined
    const publishRecovery = (): void =>
      input.onExistingTurnRecoveryState?.(normalizer.snapshotExistingTurnRecoveryState())
    const current = (): void => {
      context?.requireCurrent()
      connection?.requireConnection()
      if (input.signal.aborted || nativeSession?.stopRequested) throw new Error('session_stopped')
    }
    const emit = (method: string, params: unknown): void => {
      for (const event of normalizer.map({ method, params })) {
        if (input.goalContinuous && event.type === 'finish') finalEvent = event
        else queue.push(event)
      }
      publishRecovery()
    }
    const finish = async (): Promise<void> => {
      if (ending || !latestTerminal) return
      if (
        input.goalContinuous &&
        latestTerminal.status === 'completed' &&
        !goalEnded &&
        !nativeSession?.stopRequested
      )
        return
      if (pendingRequests !== 0) return
      activity?.requireTerminal(latestTerminal)
      ending = true
      nativeSession?.complete()
      if (finalEvent) queue.push(finalEvent)
      queue.end()
    }
    const observeTurn = async (turn: NativeTerminalTurn, fromStart = false): Promise<void> => {
      if (!turn.id || !['inProgress', 'completed', 'failed', 'interrupted'].includes(turn.status))
        throw new Error('invalid_native_turn')
      // A late start response must not roll the current or already completed Goal turn backwards.
      if (fromStart && latestTerminal?.id === turn.id) return
      if (fromStart && nativeSession?.turnId && nativeSession.turnId !== turn.id) return
      if (latestTerminal?.id === turn.id && turn.status === 'inProgress') return
      const previous = nativeSession?.turnId
      if (
        previous &&
        previous !== turn.id &&
        (!input.goalContinuous || latestTerminal?.id !== previous)
      )
        throw new Error('unexpected_native_turn')
      if (previous !== turn.id) latestTerminal = undefined
      await context?.recordTurn(turn)
      normalizer.setTurnId(turn.id)
      nativeSession?.setTurnId(turn.id)
      activity?.observe(turn.status === 'inProgress' ? 'turn/started' : 'turn/completed', {
        threadId,
        turn
      })
      const lifecycle = lifecycleNormalizer.normalize(
        turn.status === 'inProgress' ? 'turn/started' : 'turn/completed',
        { threadId, turn }
      )
      if (lifecycle) await input.onLifecycle?.({ ...lifecycle, sequence: ++sequence })
      emit(turn.status === 'inProgress' ? 'turn/started' : 'turn/completed', { threadId, turn })
      if (turn.status !== 'inProgress') {
        latestTerminal = turn
        await finish()
      }
    }
    const enqueue = (work: () => Promise<void>): Promise<void> => {
      observations = observations.then(work)
      void observations.catch((error) => queue.fail(error))
      return observations
    }
    const subscribe = (attached: AppServerClient): void => {
      const unsubscribers: Array<() => void> = []
      unsubscribers.push(
        attached.onAnyNotification((method, params) => {
          const scope = isRecord(params) ? params : undefined
          if (threadId && typeof scope?.threadId === 'string' && scope.threadId !== threadId) return
          if (method === 'mcpServer/startupStatus/updated') managedStartup?.observe(scope)
          resumeFence?.observe(method, params)
          // Bound queued packets while durable observation is serialized.
          const bytes = Buffer.byteLength(JSON.stringify(params) ?? '')
          if (++pendingEvents > 512 || (pendingBytes += bytes) > 4 * 1024 * 1024) {
            queue.fail(new Error('native_observation_capacity_exceeded'))
            return
          }
          return enqueue(async () => {
            if (method === 'turn/started' || method === 'turn/completed') {
              if (!threadId || scope?.threadId !== threadId || !isRecord(scope.turn)) return
              await observeTurn(scope.turn as NativeTerminalTurn)
              return
            }
            if (method === 'serverRequest/resolved') {
              const id = scope?.requestId
              if (typeof id === 'number' || typeof id === 'string') requestResults.delete(id)
            }
            activity?.observe(method, params)
            if (
              method === 'item/completed' &&
              threadId &&
              scope?.threadId === threadId &&
              nativeSession?.turnId &&
              scope.turnId === nativeSession.turnId &&
              connection?.recordMcpOrigin
            ) {
              const { item, turnId } = params as ItemCompletedNotification
              if (
                item?.type === 'mcpToolCall' &&
                item.status === 'completed' &&
                item.result &&
                !item.error
              )
                await connection.recordMcpOrigin(threadId, turnId, item).catch(() => {
                  // Unverifiable cards stay textual. Saving their origin must never fail a turn.
                  console.warn('[plugin-pages] ORIGIN_RECORD_UNAVAILABLE')
                })
            }
            if (context && /^(modelProvider\/authRecovery|thread\/realtime\/)/.test(method))
              throw new Error('native_authority_changed')
            const lifecycle = lifecycleNormalizer.normalize(method, params)
            if (lifecycle) await input.onLifecycle?.({ ...lifecycle, sequence: ++sequence })
            const event = codexTurnActivityFromNotification(method, params)
            if (event) await input.onTurnActivity?.(event)
            for (const agent of agentLifecycleEvents(method, params))
              await input.onAgentLifecycle?.(agent)
            if (
              method === 'turn/diff/updated' &&
              typeof scope?.diff === 'string' &&
              typeof scope.turnId === 'string' &&
              typeof scope.threadId === 'string'
            )
              await input.onTurnDiffUpdated?.({
                threadId: scope.threadId,
                turnId: scope.turnId,
                diff: scope.diff
              })
            if (method === 'thread/settings/updated' && typeof scope?.threadId === 'string') {
              const settings = scope.threadSettings ?? scope.settings
              const mode =
                isRecord(settings) && isRecord(settings.collaborationMode)
                  ? settings.collaborationMode.mode
                  : undefined
              await input.onThreadSettingsUpdated?.({
                threadId: scope.threadId,
                modeKind: mode === 'plan' ? 'plan' : 'default'
              })
            }
            if (
              (method === 'thread/goal/updated' || method === 'thread/goal/cleared') &&
              typeof scope?.threadId === 'string'
            ) {
              const goal =
                method === 'thread/goal/cleared' ? null : (scope.goal as ThreadGoalSummary | null)
              await input.onThreadGoalUpdated?.({ threadId: scope.threadId, goal })
              if (goalReady) {
                goalEnded = isTerminalGoal(goal)
                if (input.goalContinuous && goalEnded) {
                  if (!context && !latestTerminal) queue.end()
                  else await finish()
                }
              }
            }
            emit(method, params)
          }).finally(() => {
            pendingEvents--
            pendingBytes -= bytes
          })
        })
      )
      const childHandler = input.onChildToolCall
      if (childHandler && !input.ephemeral) {
        unsubscribers.push(
          attached.onChildToolCall(async (params, parent) => {
            await observations
            current()
            if (
              parent.threadId !== threadId ||
              parent.turnId !== nativeSession?.turnId ||
              parent.signal.aborted ||
              ending ||
              latestTerminal
            )
              throw new Error('foreign_server_request')
            return childHandler(params, parent)
          })
        )
      }
      unsubscribers.push(
        registerNativeServerRequestHandlers(
          attached,
          async (request, batches) => {
            pendingRequests++
            try {
              await observations
              current()
              const scope = request.params as { threadId?: unknown; turnId?: unknown }
              if (
                context &&
                (scope.threadId !== threadId ||
                  !nativeSession?.turnId ||
                  (scope.turnId !== nativeSession.turnId &&
                    !(request.method === 'mcpServer/elicitation/request' && scope.turnId === null)))
              )
                throw new Error('foreign_server_request')
              let result = requestResults.get(request.id)
              if (!result) {
                if (requestResults.size >= 512) throw new Error('native_request_capacity_exceeded')
                result = routeNativeServerRequest(request, input, batches)
                if (context?.reconnect) requestResults.set(request.id, result)
              }
              const value = await result
              current()
              return value
            } finally {
              pendingRequests--
              if (pendingRequests === 0 && latestTerminal)
                void enqueue(finish).catch((error) => queue.fail(error))
            }
          },
          fileChangeBatches
        )
      )
      unsubscribers.push(
        attached.onTransportTermination((error) => {
          const reconnect = connection?.reconnect
          if (!reconnect || recovery) {
            queue.fail(error)
            return
          }
          recovery = attached.waitForQueuedNotifications().then(() =>
            enqueue(async () => {
              if (ending) return
              let checkpoint = 'ORIGINAL_TURN'
              try {
                const turnId = nativeSession?.turnId
                if (!threadId || !nativeSession?.submitted || !turnId)
                  throw new Error('active_turn_unavailable')
                context?.requireCurrent()
                checkpoint = 'ATTACH_CONNECTION'
                connection = await reconnect(threadId)
                current()
                client = connection.client
                nativeSession.replaceConnection(connection)
                removeClientListeners?.()
                subscribe(client)
                checkpoint = 'RESUME_SNAPSHOT'
                const result = await client.request<ThreadResumeResponse>(
                  'thread/resume',
                  {
                    threadId,
                    excludeTurns: true,
                    initialTurnsPage: { limit: 1, itemsView: 'full', sortDirection: 'desc' }
                  },
                  5_000
                )
                current()
                const turn = result.initialTurnsPage?.data.find((entry) => entry.id === turnId)
                const settings = connection.boundary.settings
                if (
                  result.thread.id !== threadId ||
                  result.modelProvider !== settings.modelProvider ||
                  result.cwd !== settings.cwd ||
                  result.approvalPolicy !== settings.approvalPolicy ||
                  !matchesWorkbenchSandboxPolicy(
                    result.sandbox,
                    settings.sandboxPolicy,
                    settings.cwd
                  ) ||
                  !turn
                )
                  throw new Error('active_turn_unavailable')
                for (const event of normalizer.mapExistingTurnSnapshot(turn)) queue.push(event)
                publishRecovery()
                if (turn.status !== 'inProgress') await observeTurn(turn)
              } catch {
                console.warn('[workbench-native] ATTACH_FAILED', { checkpoint })
                // Leave the actual transport loss as the terminal cause so the
                // workflow reconciles only its original history and outcome.
                throw error
              }
            })
          )
          void recovery.catch((failure) => queue.fail(failure))
        })
      )
      removeClientListeners = () => unsubscribers.forEach((unsubscribe) => unsubscribe())
    }
    try {
      current()
      client = context?.client ?? (await this.getHost().acquire(input.resumeThreadId))
      normalizer.restoreExistingTurnRecoveryState(input.existingTurnRecoveryState)
      subscribe(client)
      inputAdapter = new CodexRunInputAdapter({
        loadTask: (id) =>
          context
            ? context.loadTask(id)
            : client!.request('thread/read', { threadId: id, includeTurns: true })
      })
      const thread = context?.thread
      if (thread?.previousTurn) {
        resumeFence = new WorkbenchActivity(thread.previousTurn.nativeThreadId, {
          ...context!.boundary.settings,
          model: String(thread.params.model)
        })
      }
      const method = thread?.method ?? (input.resumeThreadId ? 'thread/resume' : 'thread/start')
      const resolveInput = async (): Promise<CodexRunInput> => {
        const resolved = await inputAdapter!.resolve(input.messages, {
          developerInstructions: input.developerInstructions,
          activeThreadId: threadId,
          browserComments: input.browserComments,
          goalFirstTurnObjective: input.goalFirstTurnObjective
        })
        checkMarketInputs(resolved.input, context?.marketRuntime)
        return resolved
      }
      // Reject stale references before publishing a new conversation. Resumes first bind
      // and verify the existing native thread. submit() still checks the live lease.
      const prepared =
        context && method === 'thread/start' && !input.goalControl && !input.resumeActiveTurn
          ? await resolveInput()
          : undefined
      current()
      const params =
        thread?.params ??
        (input.resumeThreadId ? threadResumeParams(input) : threadStartParams(input))
      if (!input.resumeActiveTurn && !input.goalControl)
        managedStartup = managedMcpStartup(params.config)
      const response =
        thread?.method === 'thread/resume'
          ? await client.request<Record<string, unknown>>(method, params, 30_000)
          : await client.request<Record<string, unknown>>(method, params)
      const nativeThread = isRecord(response.thread) ? response.thread : undefined
      threadId =
        typeof response.threadId === 'string'
          ? response.threadId
          : typeof nativeThread?.id === 'string'
            ? nativeThread.id
            : undefined
      if (!threadId) throw new Error('native_thread_id_missing')
      // Save actual identity before checking cancellation; a late response is never replayable.
      await context?.onThreadBound(threadId)
      current()
      if (thread?.previousTurn) {
        const settings = context!.boundary.settings
        if (
          threadId !== thread.previousTurn.nativeThreadId ||
          response.model !== thread.params.model ||
          response.modelProvider !== settings.modelProvider ||
          response.cwd !== settings.cwd ||
          response.approvalPolicy !== settings.approvalPolicy ||
          !matchesWorkbenchSandboxPolicy(response.sandbox, settings.sandboxPolicy, settings.cwd)
        )
          throw new Error('resume_settings_changed')
        await verifyNativeTurnPosition(
          (method, params) => client!.request(method, params, 5_000),
          threadId,
          thread.previousTurn,
          () => {
            current()
            resumeFence!.requireQuiescent()
          },
          context!.boundary.scope
        )
      }
      normalizer.setThreadId(threadId)
      normalizer.setThreadPath(
        typeof nativeThread?.path === 'string' ? nativeThread.path : undefined
      )
      normalizer.setThreadCwd(input.cwd)
      await input.onThreadStarted?.({
        threadId,
        ...(typeof nativeThread?.path === 'string' ? { threadPath: nativeThread.path } : {})
      })
      activity =
        context?.purpose === 'persistent-chat'
          ? new WorkbenchActivity(
              threadId,
              context.boundary.settings,
              Boolean(input.goalContinuous)
            )
          : undefined
      nativeSession = new NativeCodexRunSession({
        client,
        threadId,
        inputAdapter,
        runInput: input,
        marketRuntime: context?.marketRuntime,
        requireCurrent: async () => {
          current()
          await context?.requireModelCurrent()
          current()
        },
        beforeExecution: async () => {
          current()
          await context?.beforeExecution()
          current()
        },
        onTurnId: (id) => {
          normalizer.setTurnId(id)
          publishRecovery()
        },
        onThreadGoalSet: () => {
          goalReady = true
        },
        onGoalPauseFailed: () =>
          enqueue(async () => {
            // Do not wait indefinitely for a goal update after a failed pause.
            // finish() still requires the actual terminal turn and all approvals.
            goalEnded = true
            await finish()
          }),
        beforeGoal: async () => {
          if (input.goalFirstTurnObjective && !input.goalControl) await ensureInitialTurn()
        },
        onStop: () => {
          managedStartup?.finish()
          return context?.onStop() ?? Promise.resolve()
        }
      })
      context?.onSessionCreated(nativeSession)
      const abort = (): void => {
        void nativeSession!.interrupt().catch(() => undefined)
        queue.end()
      }
      input.signal.addEventListener('abort', abort, { once: true })
      removers.push(() => input.signal.removeEventListener('abort', abort))
      const authorityAbort = (): void => {
        void nativeSession!.interrupt().catch(() => undefined)
      }
      context?.authoritySignal.addEventListener('abort', authorityAbort, { once: true })
      removers.push(() => context?.authoritySignal.removeEventListener('abort', authorityAbort))
      resumeFence?.requireQuiescent()
      resumeFence = undefined
      if (context && input.goalContinuous) {
        await nativeSession.requireCurrent()
        await client.request('thread/settings/update', {
          threadId,
          model: input.modelId,
          cwd: input.cwd,
          approvalPolicy: input.approvalPolicy,
          approvalsReviewer: input.approvalsReviewer,
          sandboxPolicy: input.sandboxPolicy,
          collaborationMode: input.collaborationMode
        })
      }
      // Fresh Goals submit their framed first turn before enabling automatic Goal execution.
      const startTurn = async (): Promise<void> => {
        if (managedStartup) {
          await managedStartup.wait(threadId!)
          if (!nativeSession!.isActive()) return
        }
        await nativeSession!.requireCurrent()
        const resolved = prepared ?? (await resolveInput())
        await nativeSession!.beforeExecution()
        nativeSession!.markSubmitted()
        const result = await client!
          .request<{ turnId?: string; turn?: NativeTerminalTurn }>('turn/start', {
            threadId,
            clientUserMessageId: input.clientUserMessageId,
            input: resolved.input,
            ...(input.additionalContext ? { additionalContext: input.additionalContext } : {}),
            cwd: input.cwd,
            runtimeWorkspaceRoots: input.runtimeWorkspaceRoots,
            approvalPolicy: input.approvalPolicy,
            approvalsReviewer: input.approvalsReviewer,
            sandboxPolicy: input.sandboxPolicy,
            model: input.modelId,
            summary: 'auto',
            collaborationMode: input.collaborationMode,
            ...(context?.purpose === 'ephemeral-generation' ? { environments: [] } : {})
          })
          .catch(async (error) => {
            if (
              !recovery ||
              !(error instanceof CodexProviderError) ||
              !isCodexTransportLossCode(error.code)
            )
              throw error
            await recovery
            return undefined
          })
        if (!result) return
        const turn =
          result.turn ??
          (result.turnId ? { id: result.turnId, status: 'inProgress' as const } : undefined)
        if (!turn) throw new Error('native_turn_id_missing')
        await enqueue(() => observeTurn(turn, true))
      }
      if (input.resumeActiveTurn) {
        const turns = (nativeThread?.turns ?? []) as Array<NativeTerminalTurn>
        const active = turns.filter((turn) => turn.status === 'inProgress')
        const turn = input.existingTurnRecoveryState?.turnId
          ? active.find((turn) => turn.id === input.existingTurnRecoveryState!.turnId)
          : active.length === 1
            ? active[0]
            : undefined
        if (!turn) throw new Error('active_turn_unavailable')
        nativeSession.setTurnId(turn.id)
        normalizer.setTurnId(turn.id)
        for (const event of normalizer.mapExistingTurnSnapshot(turn as never)) queue.push(event)
      }
      let startingTurn: Promise<void> | undefined
      const ensureInitialTurn = (): Promise<void> => (startingTurn ??= startTurn())
      // Publish control even while a fresh Goal's framed turn awaits its native ID.
      // setThreadGoal waits for that same first turn; Stop never starts a replacement.
      await Promise.race([
        (async () => {
          try {
            await input.onSessionCreated?.(nativeSession!)
          } catch (error) {
            if (
              error instanceof MarketPermissionChanged &&
              input.goalFirstTurnObjective &&
              nativeSession!.submitted
            ) {
              // The first turn was already accepted before Goal activation.
              // Let it finish without starting automatic continuation.
              goalEnded = true
              await finish()
            } else if (!nativeSession!.stopRequested) throw error
          }
          if (!input.resumeActiveTurn && !input.goalControl && !nativeSession!.stopRequested)
            await ensureInitialTurn()
        })(),
        queue.waitForEnd()
      ])
      resolveSession(nativeSession)
      if (input.signal.aborted) abort()
      if (nativeSession.stopRequested && !nativeSession.submitted && !nativeSession.turnId)
        queue.end()
      await queue.waitForEnd()
      await observations
    } catch (error) {
      failure = error
      rejectSession(error)
      queue.fail(error)
    } finally {
      managedStartup?.finish()
      removeClientListeners?.()
      for (const remove of removers.reverse()) remove()
      await nativeSession?.settleStop()
      nativeSession?.complete()
      try {
        if (failure instanceof MarketPermissionChanged && !nativeSession?.submitted)
          await context?.finish(failure, 'not-sent')
        else await context?.finish(failure)
      } catch (error) {
        queue.fail(error)
      } finally {
        if (!context) await client?.disconnect()
        await inputAdapter?.cleanup()
      }
    }
  }
}

type ManagedMcpStartup = {
  observe(event: Record<string, unknown> | undefined): void
  wait(threadId: string): Promise<void>
  finish(): void
}

// Codex can omit optional servers still starting when it snapshots tools for the turn.
// Keep the gateway optional so a failed or missing notification cannot prevent chat.
function managedMcpStartup(config: unknown): ManagedMcpStartup | undefined {
  const servers = isRecord(config) ? config.mcp_servers : undefined
  const server = isRecord(servers) ? servers.daswork_managed : undefined
  if (!isRecord(server) || server.enabled !== true) return
  const seconds = server.startup_timeout_sec
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return
  const { promise, resolve: finish } = deferred<void>()
  // A network policy refresh can start a replacement before the old server
  // reports failure. Each startup has a terminal event, but no generation ID.
  const pending = new Map<string, number>()
  let target: string | undefined
  return {
    finish,
    observe(event: Record<string, unknown> | undefined) {
      if (event?.name !== 'daswork_managed' || typeof event.threadId !== 'string') return
      const { threadId, status } = event
      const count = pending.get(threadId) ?? 0
      if (status === 'starting') {
        pending.set(threadId, count + 1)
      } else if (status === 'ready' || status === 'failed' || status === 'cancelled') {
        pending.set(threadId, Math.max(0, count - 1))
        if (threadId === target && count <= 1) finish()
      }
    },
    async wait(threadId: string) {
      // Notifications may precede the thread/start reply on a shared connection.
      if (pending.get(threadId) === 0) return
      target = threadId
      const timer = setTimeout(finish, seconds * 1000)
      try {
        await promise
      } finally {
        clearTimeout(timer)
      }
    }
  }
}

export class NativeCodexRunSession {
  readonly canInterruptBeforeTurn = true
  private active = true
  private currentTurnId: string | undefined
  private interruptPromise?: Promise<void>
  private stopPromise?: Promise<void>
  private attachedConnection?: NativeRunConnection
  private readonly steerAttempts = new Set<string>()
  stopRequested = false
  submitted = false
  constructor(
    private readonly options: {
      client: AppServerClient
      threadId: string
      inputAdapter: CodexRunInputAdapter
      runInput: NativeCodexRunDriverInput
      marketRuntime?: NativeRunConnection['marketRuntime']
      requireCurrent(): Promise<void>
      beforeExecution(): Promise<void>
      onStop(): Promise<void>
      onTurnId(id: string): void
      onThreadGoalSet(): void
      onGoalPauseFailed?(): Promise<void>
      beforeGoal?(): Promise<void>
    }
  ) {}
  get threadId(): string {
    return this.options.threadId
  }
  get turnId(): string | undefined {
    return this.currentTurnId
  }
  isActive(): boolean {
    return this.active && !this.stopRequested
  }
  replaceConnection(connection: NativeRunConnection): void {
    this.options.client = connection.client
    this.attachedConnection = connection
  }

  requireCurrent(): Promise<void> {
    return this.options.requireCurrent()
  }
  beforeExecution(): Promise<void> {
    return this.options.beforeExecution()
  }
  markSubmitted(): void {
    this.options.marketRuntime?.submit()
    this.submitted = true
  }
  setTurnId(id: string | undefined): void {
    this.currentTurnId = id
    if (this.stopRequested) void this.sendInterrupt().catch(() => undefined)
  }
  complete(): void {
    this.active = false
  }
  async steerMessage(
    message: UIMessage,
    clientUserMessageId: string,
    additionalContext?: TurnStartParams['additionalContext']
  ): Promise<{ turnId: string }> {
    if (!this.isActive() || !this.turnId)
      throw new CodexSteerError('session_inactive', '当前调用已结束。')
    await this.requireCurrent()
    const expectedTurnId = this.turnId
    if (this.steerAttempts.has(clientUserMessageId) || this.steerAttempts.size >= 1024)
      throw new CodexSteerError('steer_result_unknown', '该输入已提交，请先核对原结果。')
    let resolved: Awaited<ReturnType<CodexRunInputAdapter['resolve']>>
    try {
      resolved = await this.options.inputAdapter.resolve([message], {
        activeThreadId: this.threadId
      })
    } catch {
      throw new CodexSteerError('attachment_resolution_failed', '追加输入的附件读取失败。')
    }
    await this.requireCurrent()
    if (this.turnId !== expectedTurnId)
      throw new CodexSteerError('expected_turn_mismatch', '当前调用已变化。')
    try {
      checkMarketInputs(resolved.input, this.options.marketRuntime)
    } catch {
      throw new CodexSteerError(
        'attachment_resolution_failed',
        '企业插件或技能已停用，请移除相关引用。'
      )
    }
    this.steerAttempts.add(clientUserMessageId)
    try {
      const result = await this.options.client.request<{ turnId: string }>('turn/steer', {
        threadId: this.threadId,
        clientUserMessageId,
        input: resolved.input,
        ...(additionalContext ? { additionalContext } : {}),
        expectedTurnId
      })
      await this.requireCurrent()
      if (result.turnId !== expectedTurnId || this.turnId !== expectedTurnId)
        throw new Error('steer_result_unknown')
      return result
    } catch (error) {
      if (error instanceof JsonRpcError)
        throw new CodexSteerError('app_server_rejected', '原生运行时拒绝了本次追加输入。')
      throw new CodexSteerError('steer_result_unknown', '追加输入的结果尚未确认，请先核对原结果。')
    }
  }

  async setThreadGoal(params: { objective: string; status: 'active' }): Promise<ThreadGoalSummary> {
    await this.options.beforeGoal?.()
    await this.requireCurrent()
    if (!this.submitted) {
      await this.beforeExecution()
      this.markSubmitted()
    }
    this.options.marketRuntime?.submit(async () => {
      try {
        // A revocation can arrive while the active Goal write is outstanding.
        // The subsequent pause must be applied after that write.
        await activation
        const { goal } = await this.options.client.request<ThreadGoalSetResponse>(
          'thread/goal/set',
          {
            threadId: this.threadId,
            status: 'paused'
          }
        )
        if (!isTerminalGoal(goal)) throw new Error('GOAL_PAUSE_FAILED')
      } catch (error) {
        await this.options.onGoalPauseFailed?.()
        throw error
      }
    })
    const activation = this.options.client.request<ThreadGoalSetResponse>('thread/goal/set', {
      threadId: this.threadId,
      ...params
    })
    const response = await activation
    this.options.onThreadGoalSet()
    return response.goal
  }
  async clearThreadGoal(): Promise<boolean> {
    await this.requireCurrent()
    const result = await this.options.client.request<{ cleared?: boolean }>('thread/goal/clear', {
      threadId: this.threadId
    })
    return result.cleared ?? true
  }
  interrupt(): Promise<void> {
    if (!this.active) return Promise.resolve()
    this.stopRequested = true
    this.stopPromise ??= this.options.onStop()
    return this.stopPromise.then(
      () => this.sendInterrupt(),
      async (error) => {
        await this.sendInterrupt()
        throw error
      }
    )
  }
  async settleStop(): Promise<void> {
    if (!this.stopRequested) return
    await this.stopPromise?.catch(() => undefined)
    void this.sendInterrupt().catch(() => undefined)
  }
  private sendInterrupt(): Promise<void> {
    if (this.interruptPromise) return this.interruptPromise
    if (!this.currentTurnId || !this.active) return Promise.resolve()
    // Keep observing the original connection. An interrupt ACK is not a terminal outcome.
    this.interruptPromise = (async () => {
      // Authority can expire while Stop is needed; only the original connection may carry it.
      ;(this.attachedConnection ?? this.options.runInput.context)?.requireConnection()
      await this.options.client.request(
        'turn/interrupt',
        { threadId: this.threadId, turnId: this.currentTurnId },
        1_000
      )
    })()
    return this.interruptPromise
  }
}

function threadStartParams(input: NativeCodexRunDriverInput): Record<string, unknown> {
  const customModel = customModelConfig(input.clientModel)
  return omitUndefined({
    model: input.modelId,
    modelProvider: customModel.modelProvider,
    cwd: input.cwd,
    runtimeWorkspaceRoots: input.runtimeWorkspaceRoots,
    approvalPolicy: input.approvalPolicy,
    approvalsReviewer: input.approvalsReviewer,
    sandbox: input.sandbox,
    config: mergeDesktopThreadConfig(customModel.config, input.threadConfig),
    developerInstructions: input.developerInstructions,
    ephemeral: input.ephemeral,
    historyMode: input.ephemeral ? undefined : 'paginated',
    dynamicTools: input.ephemeral ? [] : [...(input.dynamicTools ?? [])]
  })
}

function threadResumeParams(input: NativeCodexRunDriverInput): Record<string, unknown> {
  const customModel = customModelConfig(input.clientModel)
  return omitUndefined({
    threadId: input.resumeThreadId,
    model: input.modelId,
    modelProvider: customModel.modelProvider,
    cwd: input.cwd,
    runtimeWorkspaceRoots: input.runtimeWorkspaceRoots,
    approvalPolicy: input.approvalPolicy,
    approvalsReviewer: input.approvalsReviewer,
    sandbox: input.sandbox,
    config: customModel.config,
    initialTurnsPage: { limit: 5, itemsView: 'full', sortDirection: 'desc' }
  })
}

function customModelConfig(model: LocalClientModel | undefined): {
  modelProvider?: string
  config?: Record<string, unknown>
} {
  if (!model) return {}
  if (model.api_format.trim().toLowerCase() !== 'openai' || !model.api_base_url?.trim()) {
    throw new Error(`Unsupported local model configuration: ${model.model_id}`)
  }
  return {
    modelProvider: model.provider,
    config: {
      model_provider: model.provider,
      model_providers: {
        [model.provider]: omitUndefined({
          name: model.provider,
          base_url: model.api_base_url.trim(),
          query_params: model.api_query_params,
          experimental_bearer_token: model.api_key?.trim(),
          wire_api: 'responses',
          requires_openai_auth: false,
          supports_websockets: false,
          request_max_retries: 0,
          stream_max_retries: 0
        })
      }
    }
  }
}

function omitUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter((entry) => entry[1] !== undefined)) as T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isTerminalGoal(goal: ThreadGoalSummary | null): boolean {
  return (
    goal === null ||
    ['paused', 'blocked', 'usageLimited', 'budgetLimited', 'complete'].includes(goal.status)
  )
}

class AsyncEventQueue<T> implements AsyncIterable<T> {
  private readonly values: T[] = []
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = []
  private done = false
  private bytes = 0
  private failure: unknown
  private resolveCompletion!: () => void
  private readonly completion = new Promise<void>((resolve) => {
    this.resolveCompletion = resolve
  })

  push(value: T): void {
    if (this.done) return
    const waiter = this.waiters.shift()
    if (waiter) waiter({ value, done: false })
    else {
      if (
        this.values.length >= 65_536 ||
        this.bytes + Buffer.byteLength(JSON.stringify(value)) > 16 * 1024 * 1024
      ) {
        this.fail(new Error('native_stream_capacity_exceeded'))
        return
      }
      this.values.push(value)
      this.bytes += Buffer.byteLength(JSON.stringify(value))
    }
  }

  end(): void {
    if (this.done) return
    this.done = true
    this.resolveCompletion()
    while (this.waiters.length > 0) this.waiters.shift()!({ value: undefined as never, done: true })
  }

  fail(error: unknown): void {
    this.failure = error
    this.end()
  }

  waitForEnd(): Promise<void> {
    return this.completion
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    while (true) {
      if (this.values.length > 0) {
        const value = this.values.shift()!
        this.bytes -= Buffer.byteLength(JSON.stringify(value))
        yield value
      } else if (this.done) {
        if (this.failure) throw this.failure
        return
      } else {
        const result = await new Promise<IteratorResult<T>>((resolve) => this.waiters.push(resolve))
        if (result.done) {
          if (this.failure) throw this.failure
          return
        }
        yield result.value
      }
    }
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
} {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })
  return { promise, resolve, reject }
}
