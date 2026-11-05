import type { AppServerClient } from '@daswork/codex-app-server-client'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { CodexRunDriverInput } from './CodexRunDriver'
import type { NativeCodexRunDriverInput } from './NativeCodexRunDriver'
import type {
  NativeClosedPosition,
  NativeExecutionTerminal
} from '../taskExecution/NativeActivityEvidence'
import type {
  WorkbenchActivitySettings,
  WorkbenchActivityScope
} from '../taskExecution/WorkbenchActivity'

export type NativeTerminalTurn = Pick<Turn, 'id' | 'status'>

/** Main only. A pinned original connection, never an RPC/credential bridge to Renderer. */
export type NativeRunConnection = {
  readonly client: AppServerClient
  readonly generation: number
  readonly thread: {
    readonly method: 'thread/start' | 'thread/resume'
    readonly params: Readonly<Record<string, unknown>>
    readonly closedPosition?: NativeClosedPosition
  }
  readonly settings: Pick<
    NativeCodexRunDriverInput,
    | 'modelId'
    | 'cwd'
    | 'runtimeWorkspaceRoots'
    | 'approvalPolicy'
    | 'approvalsReviewer'
    | 'sandboxPolicy'
  >
  readonly closure: {
    settings: WorkbenchActivitySettings
    scope: WorkbenchActivityScope
  }
  requireConnection(): void
  bindThread(threadId: string): void
  rememberTerminal(position: NativeClosedPosition): void
  release(): Promise<void>
}

/** Enterprise authority and immutable ownership are prepared once; the native driver owns execution. */
export type NativeRunContext = NativeRunConnection & {
  readonly purpose: 'persistent-chat' | 'ephemeral-generation'
  readonly authoritySignal: AbortSignal
  onSessionCreated(session: import('./CodexRunDriver').CodexRunSession): void
  requireCurrent(): void
  requireModelCurrent(): Promise<void>
  onThreadBound(threadId: string): Promise<void>
  beforeExecution(): Promise<void>
  recordTurn(turn: NativeTerminalTurn): Promise<void>
  onTerminal(turn: NativeTerminalTurn, evidence?: NativeExecutionTerminal): Promise<void>
  onStop(): Promise<void>
  finish(error?: unknown): Promise<void>
  loadTask(threadId: string): Promise<{ thread: unknown }>
}

export type PrepareNativeRunContext = (input: CodexRunDriverInput) => Promise<NativeRunContext>
