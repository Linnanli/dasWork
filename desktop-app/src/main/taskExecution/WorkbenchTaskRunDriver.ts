import { randomUUID } from 'node:crypto'
import type { UIMessageChunk } from 'ai'
import type {
  CodexRunDriverInput,
  CodexRunDriverResult,
  CodexRunSession
} from '../codexRun/CodexRunDriver'
import { CodexRunInputAdapter } from '../codexRun/CodexRunInputAdapter'
import { CodexSteerError } from '../codexRun/CodexSteerError'
import type { TaskService, WorkbenchChatOptions } from './TaskService'
import type { ModelCatalogService } from '../models/ModelCatalogService'
import type { NativeChatSnapshot } from './NativeChatWorkflow'
import type { WorkbenchCapabilities } from './WorkbenchCapabilities'
import { mergeDesktopThreadConfig } from '../appTools/DesktopThreadConfigSource'

/** Projects the existing business workflow into the original workbench stream contract. */
export class WorkbenchTaskRunDriver {
  constructor(
    private readonly tasks: TaskService,
    private readonly catalog: ModelCatalogService,
    private readonly readCapabilities?: (
      cwd: string,
      signal: AbortSignal
    ) => Promise<WorkbenchCapabilities>
  ) {}

  async start(input: CodexRunDriverInput): Promise<CodexRunDriverResult> {
    if (
      input.resumeActiveTurn ||
      input.startFreshTerminalRetry ||
      input.request.body?.retryTerminalTurn
    )
      throw new Error('请先核对原任务状态；不能自动重发结果未知的调用。')
    if (input.ephemeral) throw new Error('此任务类型的后台执行上下文尚未接通。')
    const user = input.request.messages.findLast((message) => message.role === 'user')
    if (!user || user.parts.some((part) => part.type !== 'text' && part.type !== 'file'))
      throw new Error('当前输入包含不支持的消息类型。')
    const text =
      user.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n') || '[附件]'
    const cwd = input.executionTarget?.cwd
    if (!text.trim() || !cwd) throw new Error('当前任务缺少有效输入或工作目录。')
    const selection = await this.catalog.currentGenerationSelection()
    if (!selection || selection.modelId !== input.modelId)
      throw new Error('请重新选择当前账户获准使用的模型。')
    const previous = input.resumeThreadId
      ? (await this.tasks.listWorkbenchThreads()).find(
          (entry) => entry.threadId === input.resumeThreadId
        )
      : undefined
    if (input.resumeThreadId && !previous?.workflowRequestId)
      throw new Error('当前账户没有此对话的任务归属。')
    if (input.abortSignal.aborted) throw new Error('任务已取消。')
    const capabilities = await this.readCapabilities?.(cwd, input.abortSignal)
    if (input.abortSignal.aborted) throw new Error('任务已取消。')
    const threadConfig = mergeDesktopThreadConfig(
      capabilities ? { mcp_servers: capabilities.mcpServers } : undefined,
      input.threadConfig
    )

    const tasks = this.tasks,
      requestId = randomUUID(),
      stopRequestId = randomUUID()
    let active = true,
      threadId = input.resumeThreadId,
      turnId: string | undefined
    const pendingSteers = new Set<Promise<{ turnId: string }>>()
    let reserved = false,
      stopped = false,
      sequence = 0
    const chunks: UIMessageChunk[] = []
    let bytes = 0,
      done = false,
      failure: unknown,
      wake: (() => void) | undefined
    const notify = (): void => {
      wake?.()
      wake = undefined
    }
    const stop = async (): Promise<void> => {
      stopped = true
      if (reserved)
        await tasks.stopNativeChat({ requestId: stopRequestId, workflowRequestId: requestId })
    }
    const abort = (): void => {
      void stop().catch(() => undefined)
    }
    const inputAdapter = new CodexRunInputAdapter({
      loadTask: async (id) => ({
        thread: await tasks.withWorkbenchHistory(id, (client) => client.readThread(id))
      })
    })
    const resolved = await inputAdapter
      .resolve(input.request.messages, {
        activeThreadId: input.resumeThreadId,
        developerInstructions: input.request.body?.system,
        goalFirstTurnObjective: input.goalFirstTurnObjective
      })
      .catch(async (error: unknown) => {
        await inputAdapter.cleanup()
        throw error
      })
    const options: WorkbenchChatOptions = {
      context: {
        cwd,
        skills: capabilities?.skills,
        plugins: capabilities?.plugins,
        goalContinuous: input.goalContinuous,
        goalControl: Boolean(input.goalControlObjective),
        developerInstructions: input.request.body?.system,
        clientUserMessageId: input.request.messageId ?? user.id,
        input: resolved.input,
        runtimeWorkspaceRoots: input.executionTarget?.runtimeWorkspaceRoots ?? [cwd],
        approvalSettings: input.approvalSettings,
        collaborationMode: input.collaborationMode,
        dynamicTools: input.dynamicTools,
        threadConfig,
        approvals: input.approvals,
        onDynamicToolCall: input.onDynamicToolCall,
        onAgentLifecycle: input.onAgentLifecycle,
        onTurnActivity: input.onTurnActivity,
        onTurnDiffUpdated: input.onTurnDiffUpdated,
        onThreadSettingsUpdated: input.onThreadSettingsUpdated,
        onThreadGoalUpdated: input.onThreadGoalUpdated,
        onTurnLifecycle: async (event) => {
          await input.onTurnLifecycle?.({ ...event, sequence: ++sequence })
        },
        onTurnStarted: async (id) => {
          turnId = id
          await input.onTurnLifecycle?.({
            type: 'turn-started',
            sequence: ++sequence,
            threadId: threadId!,
            turnId: id
          })
        }
      },
      requireModelCurrent: async () => {
        if (
          input.abortSignal.aborted ||
          stopped ||
          JSON.stringify(await this.catalog.currentGenerationSelection()) !==
            JSON.stringify(selection)
        )
          throw new Error('当前任务的模型授权已变化。')
      },
      onThreadStarted: async (thread) => {
        threadId = thread.threadId
        await input.onThreadStarted?.(thread)
        const session: CodexRunSession = {
          get threadId() {
            return thread.threadId
          },
          get turnId() {
            return turnId
          },
          canInterruptBeforeTurn: true,
          isActive: () => active && !stopped && Boolean(turnId),
          interrupt: stop,
          steerMessage: async (message, clientUserMessageId) => {
            if (!active || stopped || !turnId || input.abortSignal.aborted)
              throw new CodexSteerError('session_inactive', '当前调用已结束。')
            const expectedTurnId = turnId
            const attempt = (async () => {
              await options.requireModelCurrent()
              let addition
              try {
                addition = await inputAdapter.resolve([message], {
                  activeThreadId: thread.threadId
                })
              } catch {
                throw new CodexSteerError(
                  'attachment_resolution_failed',
                  '追加输入的附件或上下文无法读取。'
                )
              }
              if (!active || stopped || turnId !== expectedTurnId || input.abortSignal.aborted)
                throw new CodexSteerError('session_inactive', '当前调用已结束。')
              await options.requireModelCurrent()
              return tasks.steerWorkbench(thread.threadId, {
                expectedTurnId,
                clientUserMessageId,
                input: addition.input
              })
            })()
            pendingSteers.add(attempt)
            try {
              return await attempt
            } finally {
              pendingSteers.delete(attempt)
            }
          },
          setThreadGoal: async (params) => {
            await options.requireModelCurrent()
            return tasks.setWorkbenchGoal(thread.threadId, params)
          },
          clearThreadGoal: async () => tasks.clearWorkbenchGoal(thread.threadId)
        }
        await input.onSessionCreated?.(session)
      }
    }
    const onChunk = (chunk: UIMessageChunk): void => {
      const size = Buffer.byteLength(JSON.stringify(chunk))
      if (chunks.length >= 65_536 || bytes + size > 16 * 1024 * 1024)
        throw new Error('消息流超过可恢复范围。')
      chunks.push(chunk)
      bytes += size
      notify()
    }
    const onReserved = (): void => {
      reserved = true
      if (stopped || input.abortSignal.aborted) abort()
    }
    input.abortSignal.addEventListener('abort', abort, { once: true })
    const operation = previous?.workflowRequestId
      ? tasks.continueNativeChat(
          { requestId, workflowRequestId: previous.workflowRequestId, text },
          onChunk,
          onReserved,
          options
        )
      : tasks.startNativeChat({ requestId, text }, onChunk, onReserved, options)
    let snapshot: NativeChatSnapshot | undefined
    void operation
      .then(
        (result) => {
          snapshot = result
        },
        (error: unknown) => {
          failure = error
        }
      )
      .finally(async () => {
        active = false
        await Promise.allSettled([...pendingSteers])
        await resolved.cleanup()
        done = true
        input.abortSignal.removeEventListener('abort', abort)
        notify()
      })
    return {
      async *toUIMessageStream() {
        try {
          while (!done || chunks.length) {
            if (!chunks.length) {
              await new Promise<void>((resolve) => {
                wake = resolve
              })
              continue
            }
            const chunk = chunks.shift()!
            bytes -= Buffer.byteLength(JSON.stringify(chunk))
            if (threadId && turnId) await input.onTurnActivity?.({ threadId, turnId })
            yield chunk
          }
          if (failure) throw failure
          if (
            snapshot?.nativeTurnId &&
            threadId &&
            ['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(snapshot.phase)
          ) {
            await input.onTurnLifecycle?.({
              type: 'turn-completed',
              sequence: ++sequence,
              threadId,
              turnId: snapshot.nativeTurnId,
              outcome: snapshot.phase.toLowerCase() as 'completed' | 'failed' | 'interrupted'
            })
          }
          if (snapshot?.phase !== 'COMPLETED') throw new Error('本次调用未完成，请核对原任务状态。')
        } finally {
          if (active) await stop().catch(() => undefined)
        }
      }
    }
  }
}
