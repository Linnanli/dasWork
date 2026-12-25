import { isDeepStrictEqual } from 'node:util'
import type { ThreadResumeParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeParams'
import type { ThreadResumeResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadResumeResponse'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import { bindPageClient, type NativePluginConnection } from '../codexRun/NativePluginPolicy'
import {
  NativeCredentialLifetime,
  type NativeCredentialAuthority
} from './NativeCredentialLifetime'
import type { MarketRuntime } from '../pluginCenter/enterprise/MarketRuntimes'
import { bindWorkbenchStores, type WorkbenchCapabilities } from './WorkbenchCapabilities'

export type PluginPageResume = Pick<
  NativeCredentialAuthority,
  'signal' | 'authorityExpiresAt' | 'requireCurrent'
> & {
  prepare(): Promise<{
    cwd: string
    runtimeWorkspaceRoots: string[]
    capabilities: WorkbenchCapabilities
  }>
  requestSignal: AbortSignal
}

/**
 * A stored thread's existing metadata host can become a page owner after an explicit reopen.
 * No model credential or turn controls are installed. The next normal chat takes over the
 * original layout only after this host has shut down.
 */
export class StoredNativeThread {
  readonly host: HostCodexConnection
  private readonly home: string
  private lifetime?: NativeCredentialLifetime
  private marketRuntime?: MarketRuntime
  private page?: Promise<NativePluginConnection>
  private lease?: ReturnType<HostCodexConnection['acquireLease']>

  constructor(
    launch: CodexAppServerLaunchOptions,
    private readonly forget: () => void
  ) {
    this.home = launch.env!.CODEX_HOME!
    this.host = new HostCodexConnection(launch)
  }

  async resume(threadId: string, input: PluginPageResume): Promise<void> {
    input.requestSignal.throwIfAborted()
    if (!this.page) {
      const lifetime = new NativeCredentialLifetime({
        signal: input.signal,
        authorityExpiresAt: input.authorityExpiresAt,
        requireCurrent: input.requireCurrent,
        onInvalidated: () => this.close()
      })
      lifetime.watch()
      this.lifetime = lifetime
      this.page = this.activate(threadId, input, lifetime).catch(async (error) => {
        await lifetime.close()
        throw error
      })
    }
    await this.pluginPage(threadId)
    input.requestSignal.throwIfAborted()
  }

  async pluginPage(threadId: string): Promise<NativePluginConnection> {
    const page = await this.page
    if (!page || page.client.threadId !== threadId || !this.lifetime)
      throw new Error('PLUGIN_THREAD_UNAVAILABLE')
    this.lifetime.requireCurrent()
    return page
  }

  private async activate(
    threadId: string,
    input: PluginPageResume,
    lifetime: NativeCredentialLifetime
  ): Promise<NativePluginConnection> {
    const { cwd, runtimeWorkspaceRoots, capabilities } = await input.prepare()
    lifetime.requireCurrent(input.requestSignal)
    const { plugins } = capabilities
    await bindWorkbenchStores(this.home, plugins)
    const config = {
      features: { plugins: plugins.enabled },
      plugins: plugins.settings,
      ...(plugins.hookState ? { hooks: { state: plugins.hookState } } : {}),
      mcp_servers: capabilities.mcpServers
    }
    lifetime.requireCurrent(input.requestSignal)
    this.lease = this.host.acquireLease()
    const lease = await this.lease
    lease.client.onTransportTermination(() => {
      void lifetime.close().catch(() => undefined)
    })
    lifetime.requireCurrent(input.requestSignal)
    this.marketRuntime = plugins.enterprise?.attach(() => this.shutdown())
    const { thread, sandbox } = await lease.client.request<ThreadResumeResponse>(
      'thread/resume',
      {
        threadId,
        excludeTurns: true,
        cwd,
        runtimeWorkspaceRoots,
        config,
        approvalPolicy: 'on-request',
        approvalsReviewer: 'user',
        sandbox: 'read-only'
      } satisfies ThreadResumeParams,
      undefined,
      input.requestSignal
    )
    lifetime.requireCurrent(input.requestSignal)
    if (
      thread.id !== threadId ||
      thread.status.type !== 'idle' ||
      thread.ephemeral ||
      thread.cwd !== cwd ||
      !isDeepStrictEqual(thread.environments, [
        { environmentId: 'local', cwd, runtimeWorkspaceRoots }
      ]) ||
      sandbox.type !== 'readOnly' ||
      sandbox.networkAccess
    )
      throw new Error('PLUGIN_THREAD_UNAVAILABLE')
    return bindPageClient(lease.client, threadId, config, { cwd, sources: plugins.sources })
  }

  shutdown(): Promise<void> {
    return this.lifetime?.close() ?? this.close()
  }

  private async close(): Promise<void> {
    try {
      // Activation propagates acquire errors. Logout also waits for an outstanding lease.
      const lease = await this.lease?.catch(() => undefined)
      await lease?.release()
    } finally {
      await this.shutdownHost()
    }
  }

  private async shutdownHost(): Promise<void> {
    let verified = false
    try {
      await this.host.shutdown()
      verified = true
    } finally {
      this.marketRuntime?.closed(verified)
      this.forget()
    }
  }
}
