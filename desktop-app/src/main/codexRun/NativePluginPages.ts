import type {
  CodexMcpPageClient,
  McpResourceReadParams,
  McpResourceReadResponse,
  McpServerStatus,
  McpServerToolCallParams,
  McpServerToolCallResponse,
  ThreadItem
} from '@daswork/codex-app-server-client'
import type { CodexChatRuntimeService } from '../codexChatRuntimeService'
import { workbenchPluginThread } from '../../shared/pluginPages'
import type { NativePluginConnection } from './NativePluginPolicy'
import type { TaskService } from '../taskExecution/TaskService'
import type { workbenchCapabilitiesReader } from '../taskExecution/WorkbenchCapabilities'

export type {
  McpResourceReadParams,
  McpResourceReadResponse,
  McpServerStatus,
  McpServerToolCallParams,
  McpServerToolCallResponse
}

export type NativePluginOrigin = Extract<ThreadItem, { type: 'mcpToolCall' }>

function requestSignal(authority: AbortSignal, signal?: AbortSignal): AbortSignal {
  return signal ? AbortSignal.any([authority, signal]) : authority
}

/** Main-only native operations. The page host owns resource, visibility and argument checks. */
export class NativePluginPages {
  private readonly catalogs = new WeakMap<McpServerStatus, NativePluginConnection>()
  private readonly originTurns = new WeakMap<NativePluginOrigin, string>()

  constructor(
    private readonly tasks: Pick<
      TaskService,
      'withPluginThread' | 'withWorkbenchHistory' | 'resumePluginThread'
    >,
    private readonly runtime: Pick<CodexChatRuntimeService, 'requestPageElicitation'>,
    private readonly capabilities: ReturnType<typeof workbenchCapabilitiesReader>,
    private readonly workbench?: Pick<TaskService, 'withPluginThread'>
  ) {}

  private owner(threadId: string): Pick<TaskService, 'withPluginThread'> {
    if (threadId !== workbenchPluginThread) return this.tasks
    if (!this.workbench) throw Error('PLUGIN_THREAD_UNAVAILABLE')
    return this.workbench
  }

  context(server: McpServerStatus): NativePluginConnection | undefined {
    return this.catalogs.get(server)
  }

  async reload(threadId: string): Promise<void> {
    await this.owner(threadId).withPluginThread(threadId, ({ client }, signal) =>
      client.reload(signal)
    )
  }

  subscribe(
    threadId: string,
    server: McpServerStatus,
    params: Parameters<CodexMcpPageClient['subscribe']>[0],
    receive: Parameters<CodexMcpPageClient['subscribe']>[1],
    signal: AbortSignal
  ): Promise<() => void> {
    return this.owner(threadId).withPluginThread(
      threadId,
      async ({ client, retainSubscription }, authority) => {
        this.requirePageSource(client, params.server, server)
        const current = requestSignal(authority, signal)
        const stop = await client.subscribe(params, receive, current)
        if (!retainSubscription || current.aborted) return stop
        const release = retainSubscription()
        let active = true
        const unsubscribe = (): void => {
          if (!active) return
          active = false
          current.removeEventListener('abort', unsubscribe)
          try {
            stop()
          } finally {
            release()
          }
        }
        current.addEventListener('abort', unsubscribe, { once: true })
        return unsubscribe
      }
    )
  }

  /** Explicit user gesture only. Listing servers and reading history never activate a plugin. */
  resume(threadId: string, signal?: AbortSignal): Promise<void> {
    return this.tasks.resumePluginThread(threadId, this.capabilities, signal)
  }

  async listServers(threadId: string, signal?: AbortSignal): Promise<McpServerStatus[]> {
    return this.owner(threadId).withPluginThread(threadId, async (connection, authority) => {
      const current = requestSignal(authority, signal)
      const servers = await connection.client.listServers(current)
      const source = { ...connection }
      const { sources } = source
      if (!sources) return []
      const ready = await Promise.all(servers.map((server) => sources.prepare(server)))
      current.throwIfAborted()
      return servers.filter((server, index) => {
        if (!ready[index] || !sources.current(server)) return false
        this.catalogs.set(server, source)
        return true
      })
    })
  }

  async verifyOrigin(
    threadId: string,
    item: NativePluginOrigin,
    server: McpServerStatus
  ): Promise<void> {
    const turn = this.originTurns.get(item)
    const source = this.catalogs.get(server)
    if (!turn || !source?.sources || source.client.threadId !== threadId)
      throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    await source.sources.verify(threadId, turn, item, source.sourceKey(server))
  }

  async readOrigin(
    threadId: string,
    callId: string,
    signal?: AbortSignal
  ): Promise<NativePluginOrigin> {
    const origin = (await this.readOrigins(threadId, [callId], signal)).get(callId)
    if (!origin) throw Error('PLUGIN_ORIGIN_UNAVAILABLE')
    return origin
  }

  async readOrigins(
    threadId: string,
    callIds: readonly string[],
    signal?: AbortSignal
  ): Promise<Map<string, NativePluginOrigin>> {
    return this.tasks.withWorkbenchHistory(threadId, async (history) => {
      const missing = new Set(callIds)
      const result = new Map<string, NativePluginOrigin>()
      const seen = new Set<string>()
      let cursor: string | undefined
      do {
        signal?.throwIfAborted()
        const page = await history.listTurns(threadId, {
          cursor,
          limit: 20,
          sortDirection: 'desc',
          itemsView: 'full'
        })
        signal?.throwIfAborted()
        for (const turn of page.data)
          for (const item of turn.items) {
            if (!missing.delete(item.id)) continue
            if (
              item.type === 'mcpToolCall' &&
              item.status === 'completed' &&
              item.result &&
              !item.error
            ) {
              this.originTurns.set(item, turn.id)
              result.set(item.id, item)
            }
            if (missing.size === 0) return result
          }
        cursor = page.nextCursor ?? undefined
        if (cursor && seen.has(cursor)) break
        if (cursor) seen.add(cursor)
      } while (cursor)
      return result
    })
  }

  readResource(
    threadId: string,
    params: Omit<McpResourceReadParams, 'threadId'>,
    signal: AbortSignal | undefined,
    status: McpServerStatus
  ): Promise<McpResourceReadResponse> {
    return this.owner(threadId).withPluginThread(threadId, ({ client }, authority) => {
      this.requirePageSource(client, params.server, status)
      return client.readResource(
        params,
        (request, cancellation) =>
          this.runtime.requestPageElicitation(
            threadId === workbenchPluginThread ? { ...request, threadId } : request,
            cancellation
          ),
        requestSignal(authority, signal)
      )
    })
  }

  private requirePageSource(
    client: CodexMcpPageClient,
    name: string,
    server: McpServerStatus
  ): void {
    const source = this.catalogs.get(server)
    if (source?.client !== client || server.name !== name || !source.sources?.current(server))
      throw new Error('PLUGIN_THREAD_UNAVAILABLE')
  }

  callTool(
    threadId: string,
    params: Omit<McpServerToolCallParams, 'threadId'>,
    signal: AbortSignal | undefined,
    status: McpServerStatus
  ): Promise<McpServerToolCallResponse> {
    return this.owner(threadId).withPluginThread(
      threadId,
      async ({ client, requireTool }, authority) => {
        const current = requestSignal(authority, signal)
        this.requirePageSource(client, params.server, status)
        requireTool(status, params.tool)
        return client.callTool(
          params,
          (request, cancellation) =>
            this.runtime.requestPageElicitation(
              threadId === workbenchPluginThread ? { ...request, threadId } : request,
              cancellation
            ),
          current
        )
      }
    )
  }
}
