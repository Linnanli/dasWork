import type { PrepareNativeRunContext } from './NativeRunContext'
import { MarketPermissionChanged } from '../pluginCenter/enterprise/MarketRuntimes'
import type { UIMessage, UIMessageChunk } from 'ai'
import {
  CodexProviderError,
  isCodedCodexProviderError,
  type CollaborationMode,
  type ChildToolCallHandler,
  type CodexExistingTurnRecoveryState
} from '@daswork/codex-app-server-client'

import type { LocalClientModel } from '../localModels/LocalClientModel'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import type { ConversationExecutionTarget } from '../threads/startConversation'
import type {
  CodexChatRequest,
  CodexTurnLifecycleEvent,
  ThreadGoalSummary
} from '../../shared/codexIpcApi'
import { CodexUiMessageAdapter } from './CodexUiMessageAdapter'
import { NativeCodexRunDriver, type NativeCodexRunDriverInput } from './NativeCodexRunDriver'
import { HostCodexConnection } from './HostCodexConnection'
import type { NativeDynamicToolSpec } from '../appTools/DynamicAppToolRegistry'
import type { DesktopThreadConfig } from '../appTools/DesktopThreadConfigSource'
import type { CodexTurnActivityEvent } from './CodexTurnActivity'

export type CodexRunApprovalHandlers = {
  command?(params: unknown): Promise<unknown>
  fileChange?(params: unknown): Promise<unknown>
  toolUserInput?(params: unknown): Promise<unknown>
  elicitation?(params: unknown): Promise<unknown>
  permissions?(params: unknown): Promise<unknown>
}

export type CodexRunApprovalSettings = {
  approvalPolicy: 'never' | 'on-request'
  approvalsReviewer: 'user' | 'auto_review'
  sandbox: 'workspace-write' | 'danger-full-access'
  sandboxPolicy: Record<string, unknown>
}

export type CodexRunDriverInput = {
  request: CodexChatRequest
  additionalContext?: NativeCodexRunDriverInput['additionalContext']
  browserComments?: readonly string[]
  modelId: string
  abortSignal: AbortSignal
  clientModel?: LocalClientModel
  executionTarget?: ConversationExecutionTarget
  resumeThreadId?: string
  resumeActiveTurn?: boolean
  existingTurnRecoveryState?: CodexExistingTurnRecoveryState
  startFreshTerminalRetry?: boolean
  onThreadStarted?(thread: { threadId: string; threadPath?: string }): void | Promise<void>
  onAgentLifecycle?(event: unknown): void | Promise<void>
  onTurnLifecycle?(event: CodexTurnLifecycleEvent | Record<string, unknown>): void | Promise<void>
  onTurnActivity?(event: CodexTurnActivityEvent): void | Promise<void>
  onTurnDiffUpdated?(event: {
    threadId: string
    turnId: string
    diff: string
  }): void | Promise<void>
  onThreadSettingsUpdated?(event: {
    threadId: string
    modeKind: 'default' | 'plan'
    [key: string]: unknown
  }): void | Promise<void>
  onThreadGoalUpdated?(event: {
    threadId: string
    goal: ThreadGoalSummary | null
  }): void | Promise<void>
  onSessionCreated?(session: CodexRunSession): void | Promise<void>
  onChildToolCall?: ChildToolCallHandler
  onDynamicToolCall?(params: unknown, signal?: AbortSignal): Promise<unknown>
  /** Immutable host-tool directory selected before this new thread starts. */
  dynamicTools?: readonly NativeDynamicToolSpec[]
  /** Main-process-only MCP/runtime configuration merged with the model config. */
  threadConfig?: DesktopThreadConfig
  onExistingTurnRecoveryState?(state: CodexExistingTurnRecoveryState): void
  collaborationMode?: CollaborationMode
  approvalSettings?: CodexRunApprovalSettings
  /** Creates an unpersisted, isolated app-server thread for utility work. */
  ephemeral?: boolean
  goalFirstTurnObjective?: string
  goalControlObjective?: string
  goalContinuous?: boolean
  approvals?: CodexRunApprovalHandlers
}

/** The only controls the chat service needs from an active native run. */
export type CodexRunSession = {
  readonly threadId: string
  readonly turnId: string | undefined
  /** The session can persist a stop before a native turn has started. */
  readonly canInterruptBeforeTurn?: boolean
  isActive(): boolean
  steerMessage(
    message: UIMessage,
    clientUserMessageId: string,
    additionalContext?: NativeCodexRunDriverInput['additionalContext']
  ): Promise<{ turnId: string }>
  setThreadGoal(params: { objective: string; status: 'active' }): Promise<ThreadGoalSummary>
  clearThreadGoal(): Promise<boolean>
  interrupt(): Promise<void>
}

export type CodexRunDriverResult = {
  toUIMessageStream(options?: {
    originalMessages?: readonly UIMessage[]
    onError?(error: unknown): string
    messageMetadata?(input: { part: unknown }): unknown
  }): AsyncIterable<UIMessageChunk>
}

export interface CodexRunDriver {
  start(input: CodexRunDriverInput): Promise<CodexRunDriverResult> | CodexRunDriverResult
  listModels(): Promise<
    Array<{
      id: string
      displayName: string
      model?: string
      description?: string
      inputModalities?: string[]
      isDefault?: boolean
    }>
  >
  shutdown(): Promise<void>
}

export function createNativeCodexRunDriver(
  launch: CodexAppServerLaunchOptions,
  host?: HostCodexConnection,
  prepareContext?: PrepareNativeRunContext
): CodexRunDriver {
  const native = new NativeCodexRunDriver(launch, host)
  return {
    async start(input) {
      const context = await prepareContext?.(input)
      const nativeRun = native.start({
        context,
        messages: input.request.messages,
        additionalContext: input.additionalContext,
        browserComments: input.browserComments,
        modelId: context?.settings.modelId ?? input.modelId,
        clientUserMessageId:
          input.request.messageId ??
          input.request.messages.findLast((message) => message.role === 'user')?.id,
        clientModel: input.clientModel,
        cwd: context?.settings.cwd ?? input.executionTarget?.cwd,
        runtimeWorkspaceRoots:
          context?.settings.runtimeWorkspaceRoots ?? input.executionTarget?.runtimeWorkspaceRoots,
        approvalPolicy: context?.settings.approvalPolicy ?? input.approvalSettings?.approvalPolicy,
        approvalsReviewer:
          context?.settings.approvalsReviewer ?? input.approvalSettings?.approvalsReviewer,
        sandbox: input.approvalSettings?.sandbox,
        sandboxPolicy: context?.settings.sandboxPolicy ?? input.approvalSettings?.sandboxPolicy,
        developerInstructions: input.request.body?.system,
        collaborationMode:
          context && input.collaborationMode
            ? {
                ...input.collaborationMode,
                settings: { ...input.collaborationMode.settings, model: context.settings.modelId }
              }
            : input.collaborationMode,
        resumeThreadId: input.startFreshTerminalRetry ? undefined : input.resumeThreadId,
        resumeActiveTurn: input.resumeActiveTurn,
        existingTurnRecoveryState: input.existingTurnRecoveryState,
        goalFirstTurnObjective: input.goalFirstTurnObjective,
        goalControl: Boolean(input.goalControlObjective),
        goalContinuous: input.goalContinuous,
        ephemeral: input.ephemeral,
        signal: input.abortSignal,
        onThreadStarted: input.onThreadStarted,
        onLifecycle: input.onTurnLifecycle,
        onTurnActivity: input.onTurnActivity,
        onAgentLifecycle: input.onAgentLifecycle,
        onTurnDiffUpdated: input.onTurnDiffUpdated,
        onThreadSettingsUpdated: input.onThreadSettingsUpdated,
        onThreadGoalUpdated: input.onThreadGoalUpdated,
        onSessionCreated: input.onSessionCreated,
        onExistingTurnRecoveryState: input.onExistingTurnRecoveryState,
        onChildToolCall: input.onChildToolCall,
        onDynamicToolCall: input.onDynamicToolCall,
        dynamicTools: input.dynamicTools,
        threadConfig: input.threadConfig,
        onApprovalRequest: (kind, params) => {
          switch (kind) {
            case 'command':
              return input.approvals?.command?.(params) ?? Promise.resolve('cancel')
            case 'file-change':
              return input.approvals?.fileChange?.(params) ?? Promise.resolve('cancel')
            case 'tool-user-input':
              return input.approvals?.toolUserInput?.(params) ?? Promise.resolve({ answers: {} })
            case 'mcp-elicitation':
              return (
                input.approvals?.elicitation?.(params) ?? Promise.resolve({ action: 'decline' })
              )
            case 'permission-request':
              return (
                input.approvals?.permissions?.(params) ??
                Promise.resolve({ permissions: {}, scope: 'turn' })
              )
          }
        }
      })
      void nativeRun.session.catch(() => undefined)
      return {
        toUIMessageStream: (options) =>
          mapNativeEventsToUiChunks(nativeRun.events, options, Boolean(context))
      }
    },
    listModels: () => native.listModels(),
    shutdown: () => native.shutdown()
  }
}

const enterpriseCallError = '企业模型调用未完成，请核对本次调用状态。'

async function* mapNativeEventsToUiChunks(
  events: AsyncIterable<Parameters<CodexUiMessageAdapter['map']>[0]>,
  options?: Parameters<CodexRunDriverResult['toUIMessageStream']>[0],
  enterprise = false
): AsyncGenerator<UIMessageChunk> {
  const adapter = new CodexUiMessageAdapter()
  try {
    for await (const event of events) {
      const projected = enterprise
        ? {
            ...event,
            metadata: Object.fromEntries(
              Object.entries(event.metadata ?? {}).filter(([key]) =>
                ['threadId', 'turnId', 'messagePhase'].includes(key)
              )
            ),
            ...(event.type === 'error' ? { error: enterpriseCallError } : {})
          }
        : event
      for (const chunk of adapter.map(projected)) yield chunk
    }
  } catch (error) {
    const redact = enterprise && !(error instanceof MarketPermissionChanged)
    if (redact)
      console.warn('[native-run] STREAM_FAILED', {
        category: error instanceof Error ? error.name : 'UNKNOWN',
        checkpoint:
          error instanceof Error && /^[a-z_]{1,64}$/.test(error.message)
            ? error.message
            : 'UNCONFIRMED',
        frames:
          error instanceof Error
            ? error.stack
                ?.split('\n')
                .filter((line) => /^\s+at /.test(line))
                .slice(0, 3)
            : undefined
      })
    const safeError = redact
      ? new CodexProviderError(enterpriseCallError, {
          code: isCodedCodexProviderError(error) ? error.code : undefined
        })
      : error
    yield {
      type: 'error',
      errorText:
        options?.onError?.(safeError) ??
        (safeError instanceof Error ? safeError.message : String(safeError))
    }
  }
}
