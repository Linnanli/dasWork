import {
  AppServerClient,
  type CodexAppServerConnection,
  type CodexAppServerConnectionDiagnostics,
  type InitializeCapabilities,
  type TransportContext
} from '@daswork/codex-app-server-client'

import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import { createCodexClientInfo } from '../codexClientInfo'
import { verifyCodexAppServerVersion } from './codexAppServerVersionPolicy'
import { createCodexNativeSharedConnection } from './codexNativeConnection'

const CANONICAL_CAPABILITIES = {
  experimentalApi: true,
  extensions: { 'openai/form': {} },
  requestAttestation: false
} satisfies InitializeCapabilities

/**
 * Host-scoped owner of physical connection setup. Logical clients can only be
 * issued after a single fixed initialize handshake and version proof.
 */
export class HostCodexConnection {
  private connection: CodexAppServerConnection | undefined
  private initializing: Promise<void> | undefined
  private initializedGeneration: number | undefined
  private hostHandlerConnection: CodexAppServerConnection | undefined
  private unregisterHostHandlers: (() => void) | undefined
  private closed = false
  private reconnectListener: (() => void) | undefined

  constructor(
    private readonly launch: CodexAppServerLaunchOptions,
    sharedConnection?: CodexAppServerConnection,
    private readonly verifyVersion: typeof verifyCodexAppServerVersion = verifyCodexAppServerVersion
  ) {
    this.connection = sharedConnection
    if (sharedConnection) this.ensureHostHandlers(sharedConnection)
  }

  async acquire(context?: string | TransportContext): Promise<AppServerClient> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await this.ensureReady()
      if (!this.connection) throw new Error('Codex host connection is not available')
      const expectedGeneration = this.initializedGeneration
      const client = new AppServerClient(
        this.connection.createTransport(normalizeTransportContext(context))
      )
      try {
        await client.connect()
        if (expectedGeneration === this.connection.getDiagnostics().generation) return client
      } catch (error) {
        await client.disconnect()
        throw error
      }
      await client.disconnect()
    }
    throw new Error('Codex host connection could not stabilize after transport recovery')
  }

  async acquireLease(context?: string | TransportContext): Promise<{
    client: AppServerClient
    release(): Promise<void>
  }> {
    const client = await this.acquire(context)
    return {
      client,
      release: () => client.disconnect()
    }
  }

  diagnostics(): CodexAppServerConnectionDiagnostics | undefined {
    return this.connection?.getDiagnostics()
  }

  setReconnectListener(listener: () => void): void {
    this.reconnectListener = listener
  }

  /**
   * Reads the server's persisted terminal state after a transport interruption.
   * This stays on the host-owned connection so recovery cannot accidentally
   * create an uninitialised second app-server session.
   */
  async readTurnOutcome(
    threadId: string,
    turnId: string
  ): Promise<'completed' | 'interrupted' | 'failed' | undefined> {
    const client = await this.acquire(threadId)
    try {
      const response = await client.request<{
        thread?: { turns?: Array<{ id?: string; status?: unknown }> }
      }>('thread/read', { threadId, includeTurns: true })
      const status = response.thread?.turns?.find((turn) => turn.id === turnId)?.status
      return status === 'completed' || status === 'interrupted' || status === 'failed'
        ? status
        : undefined
    } finally {
      await client.disconnect()
    }
  }

  async shutdown(): Promise<void> {
    this.closed = true
    this.reconnectListener = undefined
    this.unregisterHostHandlers?.()
    this.unregisterHostHandlers = undefined
    this.hostHandlerConnection = undefined
    await this.connection?.shutdown()
  }

  private async ensureReady(): Promise<void> {
    if (this.closed) throw new Error('Codex host connection is shutting down')
    const diagnostics = this.connection?.getDiagnostics()
    if (
      diagnostics?.physicalConnectionActive &&
      diagnostics.generation === this.initializedGeneration
    )
      return
    this.initializing ??= this.initialize().finally(() => {
      this.initializing = undefined
    })
    await this.initializing
  }

  private async initialize(): Promise<void> {
    await this.verifyVersion(this.launch)
    if (this.closed) throw new Error('Codex host connection is shutting down')
    const connection = this.connection ?? createCodexNativeSharedConnection(this.launch).connection
    this.ensureHostHandlers(connection)
    const client = new AppServerClient(connection.createTransport())
    try {
      await client.connect()
      await client.request('initialize', {
        clientInfo: createCodexClientInfo('daswork_desktop', 'DasWork Desktop'),
        capabilities: CANONICAL_CAPABILITIES
      })
      await client.notification('initialized')
      this.connection = connection
      const previousGeneration = this.initializedGeneration
      this.initializedGeneration = connection.getDiagnostics().generation
      if (previousGeneration !== undefined && previousGeneration !== this.initializedGeneration) {
        queueMicrotask(() => this.reconnectListener?.())
      }
    } catch (error) {
      await connection.shutdown()
      throw error
    } finally {
      await client.disconnect()
    }
  }

  private ensureHostHandlers(connection: CodexAppServerConnection): void {
    if (this.hostHandlerConnection === connection) return
    this.unregisterHostHandlers?.()
    this.unregisterHostHandlers = connection.registerHostRequestHandler(
      'currentTime/read',
      (params) => {
        if (!isCurrentTimeReadParams(params)) {
          throw new Error('currentTime/read requires a threadId.')
        }
        return { currentTimeAt: Math.floor(Date.now() / 1_000) }
      }
    )
    this.hostHandlerConnection = connection
  }
}

function normalizeTransportContext(
  context: string | TransportContext | undefined
): TransportContext {
  return typeof context === 'string' ? { threadId: context } : (context ?? {})
}

function isCurrentTimeReadParams(value: unknown): value is { threadId: string } {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as { threadId?: unknown }).threadId === 'string'
  )
}
