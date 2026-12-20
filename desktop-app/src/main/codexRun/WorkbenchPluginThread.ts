import type { ConfigReadParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ConfigReadParams'
import type { ConfigReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ConfigReadResponse'
import type { ThreadStartParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartParams'
import type { ThreadStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartResponse'
import type { ThreadUnsubscribeParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadUnsubscribeParams'
import { workbenchPluginThread } from '../../shared/pluginPages'
import type { HostCodexConnection } from './HostCodexConnection'
import { bindPageClient, type NativePluginConnection } from './NativePluginPolicy'
import type { PluginPageSources } from './PluginPageSources'

type Host = Pick<HostCodexConnection, 'acquireLease' | 'diagnostics'>
type Session = {
  stop: AbortController
  ready: Promise<NativePluginConnection>
  active: number
}

/** Global apps and settings need an MCP runtime even before the first chat.
 * Borrow the account's metadata connection. This owner never starts a turn. */
export class WorkbenchPluginThread {
  private session?: Session
  private readonly retiring = new Set<Session>()
  private disposed = false

  constructor(
    private readonly host: Host,
    private readonly authority: AbortSignal,
    private readonly pageSources?: PluginPageSources
  ) {
    authority.addEventListener('abort', this.dispose, { once: true })
  }

  async withPluginThread<T>(
    threadId: string,
    operation: (connection: NativePluginConnection, signal: AbortSignal) => Promise<T>
  ): Promise<T> {
    if (threadId !== workbenchPluginThread || this.authority.aborted || this.disposed)
      throw new Error('PLUGIN_THREAD_UNAVAILABLE')
    if (!this.session) {
      const stop = new AbortController()
      this.session = { stop, ready: this.start(stop), active: 0 }
    }
    const session = this.session
    const release = this.retain(session)
    try {
      const connection = await session.ready
      session.stop.signal.throwIfAborted()
      if (this.session !== session) return this.withPluginThread(threadId, operation)
      const value = await operation(connection, session.stop.signal)
      session.stop.signal.throwIfAborted()
      return value
    } finally {
      release()
    }
  }

  private retain(session: Session): () => void {
    session.active++
    return () => {
      if (--session.active === 0 && this.retiring.delete(session)) session.stop.abort()
    }
  }

  // MCP reload applies on a later turn. This read-only thread never starts one.
  // New operations need a fresh thread. Existing calls and event streams keep their original lease.
  async refresh(): Promise<void> {
    const previous = this.session
    if (!previous) return
    this.session = undefined
    if (previous.active) this.retiring.add(previous)
    else previous.stop.abort()
  }

  invalidate(): void {
    const previous = this.session
    this.session = undefined
    previous?.stop.abort()
    for (const session of this.retiring) session.stop.abort()
    this.retiring.clear()
  }

  readonly dispose = (): void => {
    this.disposed = true
    this.authority.removeEventListener('abort', this.dispose)
    this.invalidate()
  }

  private async start(stop: AbortController): Promise<NativePluginConnection> {
    const { signal } = stop
    let lease: Awaited<ReturnType<Host['acquireLease']>> | undefined
    let threadId: string | undefined
    let removeListener: (() => void) | undefined
    let generation: number | undefined
    const retire = async (): Promise<void> => {
      removeListener?.()
      if (!lease) return
      const current = this.host.diagnostics()
      try {
        if (threadId && current?.physicalConnectionActive && current.generation === generation)
          await lease.client.request(
            'thread/unsubscribe',
            { threadId } satisfies ThreadUnsubscribeParams,
            2_000
          )
      } catch {
        console.warn('[plugin-pages] WORKBENCH_UNSUBSCRIBE_FAILED')
      } finally {
        await lease.release().catch(() => console.warn('[plugin-pages] WORKBENCH_RELEASE_FAILED'))
      }
    }
    try {
      lease = await this.host.acquireLease()
      signal.throwIfAborted()
      generation = this.host.diagnostics()?.generation
      removeListener = lease.client.onTransportTermination(() => {
        if (this.session?.stop === stop) this.session = undefined
        stop.abort()
      })
      const sources = this.pageSources?.capture()
      const { config } = await lease.client.request<ConfigReadResponse>(
        'config/read',
        {} satisfies ConfigReadParams,
        undefined,
        signal
      )
      signal.throwIfAborted()
      // A late response can still allocate a thread. Keep its id for cleanup.
      const { thread } = await lease.client.request<ThreadStartResponse>('thread/start', {
        ephemeral: true,
        permissions: ':read-only',
        threadSource: 'mcp_extension_host'
      } satisfies ThreadStartParams)
      threadId = thread.id
      signal.throwIfAborted()
      if (!threadId || !thread.ephemeral || generation !== this.host.diagnostics()?.generation)
        throw new Error('PLUGIN_THREAD_UNAVAILABLE')
      const connection = bindPageClient(lease.client, threadId, config, { sources })
      const session = this.session
      if (session?.stop === stop) connection.retainSubscription = () => this.retain(session)
      signal.addEventListener('abort', () => void retire(), { once: true })
      return connection
    } catch (error) {
      if (this.session?.stop === stop) this.session = undefined
      await retire()
      throw error
    }
  }
}
