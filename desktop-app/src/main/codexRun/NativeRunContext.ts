import type { AppServerClient } from '@daswork/codex-app-server-client'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { CodexRunDriverInput } from './CodexRunDriver'
import type { NativeCodexRunDriverInput } from './NativeCodexRunDriver'
import type { NativeTurnPosition } from '../taskExecution/NativeTurnPosition'
import type { NativePluginOrigin } from './NativePluginPages'
import type {
  WorkbenchActivitySettings,
  WorkbenchActivityScope
} from '../taskExecution/WorkbenchActivity'

export type NativeTerminalTurn = Pick<Turn, 'id' | 'status'>

/** Main-only lease tied to one connection generation of the original process. */
export type NativeRunConnection = {
  readonly marketRuntime?: import('../pluginCenter/enterprise/MarketRuntimes').MarketRuntime
  readonly client: AppServerClient
  readonly generation: number
  readonly thread: {
    readonly method: 'thread/start' | 'thread/resume'
    readonly params: Readonly<Record<string, unknown>>
    readonly previousTurn?: NativeTurnPosition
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
  readonly boundary: {
    settings: WorkbenchActivitySettings
    scope: WorkbenchActivityScope
  }
  reconnect?(threadId: string): Promise<NativeRunConnection>
  recordMcpOrigin?(threadId: string, turnId: string, item: NativePluginOrigin): Promise<void>
  requireConnection(): void
  bindThread(threadId: string): void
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
  onStop(): Promise<void>
  finish(error?: unknown, delivery?: 'not-sent'): Promise<void>
  loadTask(threadId: string): Promise<{ thread: unknown }>
}

export type PrepareNativeRunContext = (input: CodexRunDriverInput) => Promise<NativeRunContext>
