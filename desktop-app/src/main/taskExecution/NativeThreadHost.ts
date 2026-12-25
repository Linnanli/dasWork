import { createCodexHistoryClient, type CodexHistoryClient } from '@daswork/codex-app-server-client'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { PrivateSession } from '../auth/SessionStore'
import { resolveCodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import { createCodexClientInfo } from '../codexClientInfo'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import type { NativePluginConnection } from '../codexRun/NativePluginPolicy'
import { MarketPermissionChanged } from '../pluginCenter/enterprise/MarketRuntimes'
import {
  NativeCreation,
  nativeCreationLaunch,
  nativeCreationResumeInput,
  type NativeConnectionSource,
  type NativeCreationPaths,
  type NativeCreationResume,
  type NativeCreationStart
} from './NativeCreation'
import { verifyNativeCredentialHelper } from './NativeCredentialChannel'
import { localNativeConnectionBootstrapSchema } from './NativeThreadBootstrap'
import { StoredNativeThread, type PluginPageResume } from './StoredNativeThread'
import type { CredentialRecipient } from './TaskService'

const config = [
  'model = "enterprise-unqualified"',
  'model_provider = "daswork_enterprise"',
  '[model_providers.daswork_enterprise]',
  'name = "DasWork Enterprise"',
  'base_url = "http://127.0.0.1:9/v1"',
  'wire_api = "responses"',
  'requires_openai_auth = false',
  ''
].join('\n')

// Native forks share stored history, but cannot share a live process or credential authority.
function layoutKey(layout: NativeConnectionSource, forkThreadId?: string): string {
  const id = layout.intent.creationOperationId
  return forkThreadId ? `${id}:fork:${forkThreadId}` : id
}

/** Main-owned registry. Only the original live creation can run turns; cold reads expose metadata only. */
export class NativeThreadHost {
  private host?: HostCodexConnection
  private ready?: Promise<void>
  private closed = false
  private readonly controller = new AbortController()
  private readonly reads = new Set<Promise<unknown>>()
  private readonly ephemeral = new Set<string>()
  private readonly creationLayouts = new Map<string, NativeConnectionSource>()
  private readonly layoutHeads = new Map<string, string>()
  private readonly busyLayouts = new Set<string>()
  private creations = new Map<string, Promise<NativeCreation>>()
  private readonly metadata = new Map<
    string,
    {
      layout: NativeConnectionSource
      host: Promise<StoredNativeThread>
    }
  >()
  constructor(
    private readonly root: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly paths?: NativeCreationPaths
  ) {}

  async prepare(input: NativeCreationStart): Promise<NativeCreation> {
    if (this.closed || !this.paths) throw new Error('Enterprise native creation unavailable')
    const original = input
    input = {
      ...input,
      bootstrap: localNativeConnectionBootstrapSchema.parse(input.bootstrap),
      requireCurrent: () => original.requireCurrent()
    }
    const id = input.bootstrap.intent.creationOperationId
    if (this.creations.has(id) || this.layoutHeads.has(id) || this.busyLayouts.has(id))
      throw new Error('Original native creation already attempted')
    if (input.lifetime === 'ephemeral') this.ephemeral.add(id)
    this.creationLayouts.set(id, input.bootstrap)
    this.layoutHeads.set(id, id)
    const pending = NativeCreation.start(this.root, this.paths, this.env, {
      ...input,
      signal: AbortSignal.any([input.signal, this.controller.signal]),
      requireCurrent: () => {
        if (this.closed) throw new Error('Enterprise native host closed')
        input.requireCurrent()
      }
    })
    this.creations.set(id, pending)
    return pending
  }
  /** Release only a temporary creation; persistent layout ownership remains untouched. */
  async releaseEphemeral(source: NativeConnectionSource): Promise<void> {
    const id = localNativeConnectionBootstrapSchema.parse(source).intent.creationOperationId
    if (!this.ephemeral.has(id)) return
    const pending = this.creations.get(id)
    const creation = await pending?.catch(() => undefined)
    if (creation && !creation.matches(source))
      throw new Error('Original native configuration differs')
    try {
      await creation?.disposeEphemeral()
    } finally {
      this.ephemeral.delete(id)
      this.creations.delete(id)
      this.creationLayouts.delete(id)
      this.layoutHeads.delete(id)
    }
  }
  /** Explicit new business workflow only; metadata reads never call this entry. */
  async prepareResume(raw: NativeCreationResume): Promise<NativeCreation> {
    if (this.closed || !this.paths) throw new Error('Enterprise native host closed')
    const input = nativeCreationResumeInput(raw)
    const id = input.bootstrap.intent.creationOperationId,
      layoutId = layoutKey(input.layout, input.fork ? input.nativeThreadId : undefined)
    const previousId = this.layoutHeads.get(layoutId)
    if (
      this.creations.has(id) ||
      this.layoutHeads.has(id) ||
      this.busyLayouts.has(layoutId) ||
      (previousId &&
        JSON.stringify(this.creationLayouts.get(previousId)) !== JSON.stringify(input.layout))
    )
      throw new Error('Original native resume already attempted or layout differs')
    this.busyLayouts.add(layoutId)
    this.creationLayouts.set(id, input.layout)
    this.layoutHeads.set(layoutId, id)
    const paths = this.paths
    const pending = (async () => {
      try {
        await Promise.allSettled([...this.reads])
        if (this.closed) throw new Error('Enterprise native host closed')
        if (previousId) {
          const previous = await this.creations.get(previousId)
          if (!previous || !previous.matchesLayout(input.layout))
            throw new Error('Original native layout unavailable')
          await previous.retireForResume(input.nativeThreadId)
        }
        for (const [key, metadata] of this.metadata) {
          if (key !== layoutId) continue
          const host = await metadata.host.catch(() => undefined)
          await host?.shutdown()
          this.metadata.delete(key)
        }
        return await NativeCreation.resume(this.root, paths, this.env, {
          ...input,
          signal: AbortSignal.any([input.signal, this.controller.signal]),
          requireCurrent: () => {
            if (this.closed) throw new Error('Enterprise native host closed')
            input.requireCurrent()
          }
        })
      } catch (error) {
        // A rejected grant never reached thread/resume. Keep the failed ID reserved,
        // but do not let its rejected promise replace the last bound native layout.
        if (error instanceof MarketPermissionChanged) {
          if (previousId) this.layoutHeads.set(layoutId, previousId)
          else this.layoutHeads.delete(layoutId)
        }
        throw error
      } finally {
        this.busyLayouts.delete(layoutId)
      }
    })()
    // Retain rejected attempts as tombstones. An ambiguous resume cannot get another native process.
    this.creations.set(id, pending)
    return pending
  }
  async abortCreation(source: NativeConnectionSource): Promise<void> {
    const original = await this.creations
      .get(source.intent.creationOperationId)
      ?.catch(() => undefined)
    if (original && original.matches(source)) await original.close()
  }
  async recipient(threadId: string, source: NativeConnectionSource): Promise<CredentialRecipient> {
    if (this.closed) throw new Error('Enterprise native host closed')
    const original = this.creations.get(source.intent.creationOperationId)
    if (!original) throw new Error('Original live native recipient unavailable')
    const creation = await original
    if (!creation.matches(source)) throw new Error('Original native configuration differs')
    return creation.recipient(threadId)
  }
  async consumeSession(
    threadId: string,
    source: NativeConnectionSource,
    session: PrivateSession,
    signal: AbortSignal
  ): Promise<void> {
    if (this.closed) throw new Error('Enterprise native host closed')
    const creation = await this.creations.get(source.intent.creationOperationId)
    if (!creation || !creation.matches(source))
      throw new Error('Original live native configuration unavailable')
    await creation.consumeSession(threadId, session, signal)
  }
  read(threadId: string, source?: NativeConnectionSource): Promise<void> {
    const pending = this.readCurrent(threadId, source)
    this.reads.add(pending)
    void pending.finally(() => this.reads.delete(pending)).catch(() => undefined)
    return pending
  }
  private async readCurrent(threadId: string, source?: NativeConnectionSource): Promise<void> {
    await this.withHistory(threadId, source, async (client) => {
      const thread = await client.readThread(threadId, { includeTurns: false })
      if (this.closed || thread.id !== threadId) throw new Error('Native thread identity mismatch')
    })
  }
  withHistory<T>(
    threadId: string,
    source: NativeConnectionSource | undefined,
    operation: (client: CodexHistoryClient) => Promise<T>,
    forkedFromId?: string
  ): Promise<T> {
    const pending = this.withHistoryCurrent(threadId, source, operation, forkedFromId)
    this.reads.add(pending)
    void pending.finally(() => this.reads.delete(pending)).catch(() => undefined)
    return pending
  }
  private async withHistoryCurrent<T>(
    threadId: string,
    source: NativeConnectionSource | undefined,
    operation: (client: CodexHistoryClient) => Promise<T>,
    forkedFromId?: string
  ): Promise<T> {
    if (this.closed) throw new Error('Enterprise native host closed')
    let host: HostCodexConnection
    if (source) {
      const fork = forkedFromId ? threadId : undefined
      const resolved = await this.currentCreation(source, fork)
      if (resolved.current) return resolved.current.withHistory(threadId, operation)
      host = (await this.storedThread(resolved.layout, fork)).host
    } else {
      await this.ensureReady()
      host = this.host!
    }
    return operation(
      createCodexHistoryClient({
        clientInfo: createCodexClientInfo('daswork_workbench_history', 'DasWork Workbench History'),
        experimentalApi: true,
        acquireClient: () => host.acquireLease(threadId)
      })
    )
  }
  private storedThread(layout: NativeConnectionSource, fork?: string): Promise<StoredNativeThread> {
    if (!this.paths) throw new Error('Original native config unavailable')
    const key = layoutKey(layout, fork)
    const existing = this.metadata.get(key)
    if (existing) {
      if (JSON.stringify(existing.layout) !== JSON.stringify(layout))
        throw new Error('Original native configuration differs')
      return existing.host
    }
    const paths = this.paths
    const host = (async () => {
      const helperPath = await verifyNativeCredentialHelper(paths.helperPath)
      const launch = await nativeCreationLaunch(
        this.root,
        layout,
        { ...paths, helperPath },
        this.env,
        false
      )
      if (this.closed) throw new Error('Enterprise native host closed')
      return new StoredNativeThread(launch, () => this.metadata.delete(key))
    })()
    this.metadata.set(key, { layout, host })
    // A cold layout may briefly be unavailable. Share the in-flight attempt,
    // but let a later user retry revalidate its original files from scratch.
    void host.catch(() => {
      if (this.metadata.get(key)?.host === host) this.metadata.delete(key)
    })
    return host
  }
  private async currentCreation(
    source: NativeConnectionSource,
    fork?: string
  ): Promise<{
    layout: NativeConnectionSource
    current?: NativeCreation
  }> {
    if (this.closed) throw new Error('Enterprise native host closed')
    source = localNativeConnectionBootstrapSchema.parse(source)
    const layout = this.creationLayouts.get(source.intent.creationOperationId) ?? source
    const layoutId = layoutKey(layout, fork)
    if (this.busyLayouts.has(layoutId)) throw new Error('Original native layout is resuming')
    const original = await this.creations
      .get(source.intent.creationOperationId)
      ?.catch(() => undefined)
    if (this.busyLayouts.has(layoutId)) throw new Error('Original native layout is resuming')
    if (original && !original.matches(source))
      throw new Error('Original native configuration differs')
    const currentId = this.layoutHeads.get(layoutId)
    const current = currentId
      ? await this.creations.get(currentId)?.catch(() => undefined)
      : undefined
    if (this.busyLayouts.has(layoutId)) throw new Error('Original native layout is resuming')
    if (current && !current.closed && !current.matchesLayout(layout))
      throw new Error('Original native layout differs')
    return { layout, current: current?.closed ? undefined : current }
  }
  async pluginPage(
    threadId: string,
    source: NativeConnectionSource,
    forkedFromId?: string
  ): Promise<NativePluginConnection> {
    const fork = forkedFromId ? threadId : undefined
    const { current, layout } = await this.currentCreation(source, fork)
    if (current) return current.pluginPage(threadId)
    const metadata = this.metadata.get(layoutKey(layout, fork))
    if (!metadata || JSON.stringify(metadata.layout) !== JSON.stringify(layout))
      throw new Error('PLUGIN_THREAD_UNAVAILABLE')
    const stored = await metadata.host
    if (!stored) throw new Error('PLUGIN_THREAD_UNAVAILABLE')
    return stored.pluginPage(threadId)
  }

  async resumePluginPage(
    threadId: string,
    source: NativeConnectionSource,
    input: PluginPageResume,
    forkedFromId?: string
  ): Promise<void> {
    const fork = forkedFromId ? threadId : undefined
    const { current, layout } = await this.currentCreation(source, fork)
    if (current) {
      current.pluginPage(threadId)
      return
    }
    const stored = await this.storedThread(layout, fork)
    await stored.resume(threadId, input)
  }

  async closeWorkbenchThread(
    threadId: string,
    source: NativeConnectionSource,
    forkedFromId?: string
  ): Promise<void> {
    const fork = forkedFromId ? threadId : undefined
    const { current, layout } = await this.currentCreation(source, fork)
    if (current && current.id !== threadId) throw new Error('Original native configuration differs')
    await current?.close()
    const stored = await this.metadata.get(layoutKey(layout, fork))?.host
    await stored?.shutdown()
  }
  async shutdown(): Promise<void> {
    this.closed = true
    this.controller.abort()
    await Promise.allSettled([...this.reads])
    await this.ready?.catch(() => undefined)
    await this.host?.shutdown()
    await Promise.all(
      [...this.creations.entries()].map(async ([id, pending]) => {
        const creation = await pending.catch(() => undefined)
        if (this.ephemeral.has(id)) await creation?.disposeEphemeral()
        else await creation?.close()
      })
    )
    await Promise.all(
      [...this.metadata.values()].map(async (pending) => {
        const host = await pending.host.catch(() => undefined)
        await host?.shutdown()
      })
    )
    await this.paths?.appServerSupervisor?.shutdown()
  }
  private async ensureReady(): Promise<void> {
    if (this.closed) throw new Error('Enterprise native host closed')
    this.ready ??= this.prepareMetadata().catch((error) => {
      this.ready = undefined
      throw error
    })
    await this.ready
  }
  private async prepareMetadata(): Promise<void> {
    const root = await realpath(this.root),
      directory = join(root, 'enterprise')
    const home = join(directory, 'native'),
      workspace = join(directory, 'workspace')
    for (const path of [directory, home, workspace]) {
      await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error
      })
      const info = await lstat(path)
      if (
        !info.isDirectory() ||
        info.isSymbolicLink() ||
        (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new Error('Enterprise native directory unavailable')
    }
    const path = join(home, 'config.toml')
    try {
      const file = await open(path, 'wx', 0o600)
      try {
        await file.writeFile(config)
        await file.sync()
      } finally {
        await file.close()
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const info = await file.stat()
      if (
        !info.isFile() ||
        info.size !== Buffer.byteLength(config) ||
        (process.platform !== 'win32' && (info.mode & 0o077) !== 0) ||
        (await file.readFile('utf8')) !== config
      )
        throw new Error('Unqualified native config changed')
    } finally {
      await file.close()
    }
    // Inherited Provider credentials, proxies, custom CODEX_HOME and personal config stay outside this host.
    const env = Object.fromEntries(
      [
        'PATH',
        'HOME',
        'TMPDIR',
        'SystemRoot',
        'WINDIR',
        'USERPROFILE',
        'LANG',
        'LC_ALL',
        'CODEX_APP_SERVER_BIN'
      ].flatMap((key) => (this.env[key] ? [[key, this.env[key]]] : []))
    ) as NodeJS.ProcessEnv
    env.CODEX_HOME = home
    env.CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG = '1'
    const launch = resolveCodexAppServerLaunchOptions({ env })
    launch.cwd = workspace
    this.host = new HostCodexConnection(launch)
  }
}
