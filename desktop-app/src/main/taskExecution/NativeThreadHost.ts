import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { HostCodexConnection } from '../codexRun/HostCodexConnection'
import { resolveCodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import {
  NativeCreation,
  nativeCreationLaunch,
  nativeCreationResumeInput,
  type NativeCreationResume,
  type NativeCreationStart,
  type NativeCreationTurn,
  type NativeConnectionSource,
  type NativeCreationPaths,
  type NativeWorkbenchSteer
} from './NativeCreation'
import { verifyNativeCredentialHelper } from './NativeCredentialChannel'
import { localNativeConnectionBootstrapSchema } from './NativeThreadBootstrap'
import type { CredentialRecipient } from './TaskService'
import type { PrivateSession } from '../auth/SessionStore'
import { createCodexHistoryClient, type CodexHistoryClient } from '@daswork/codex-app-server-client'
import { createCodexClientInfo } from '../codexClientInfo'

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
  private readonly metadataLayouts = new Map<string, NativeConnectionSource>()
  private creations = new Map<string, Promise<NativeCreation>>()
  private metadata = new Map<string, Promise<HostCodexConnection>>()
  constructor(
    private readonly root: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly paths?: NativeCreationPaths
  ) {}

  async start(input: NativeCreationStart): Promise<string> {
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
    return (await pending).id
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
  async resume(raw: NativeCreationResume): Promise<string> {
    if (this.closed || !this.paths) throw new Error('Enterprise native host closed')
    const input = nativeCreationResumeInput(raw)
    const id = input.bootstrap.intent.creationOperationId,
      layoutId = input.layout.intent.creationOperationId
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
          await previous.retireForResume(input.nativeThreadId, input.closedPosition)
        }
        for (const [key, metadata] of this.metadataLayouts) {
          if (metadata.intent.creationOperationId !== layoutId) continue
          const host = await this.metadata.get(key)?.catch(() => undefined)
          await host?.shutdown()
          this.metadata.delete(key)
          this.metadataLayouts.delete(key)
        }
        return await NativeCreation.resume(this.root, paths, this.env, {
          ...input,
          signal: AbortSignal.any([input.signal, this.controller.signal]),
          requireCurrent: () => {
            if (this.closed) throw new Error('Enterprise native host closed')
            input.requireCurrent()
          }
        })
      } finally {
        this.busyLayouts.delete(layoutId)
      }
    })()
    // Retain rejected attempts as tombstones. An ambiguous resume cannot get another native process.
    this.creations.set(id, pending)
    return (await pending).id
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
    creation.consumeSession(threadId, session, signal)
  }
  async turn(
    threadId: string,
    source: NativeConnectionSource,
    input: NativeCreationTurn
  ): ReturnType<NativeCreation['turn']> {
    if (this.closed) throw new Error('Enterprise native host closed')
    const creation = await this.creations.get(source.intent.creationOperationId)
    if (!creation || !creation.matches(source))
      throw new Error('Original live native creation unavailable')
    return creation.turn(threadId, input)
  }
  async steer(
    threadId: string,
    source: NativeConnectionSource,
    input: NativeWorkbenchSteer
  ): ReturnType<NativeCreation['steer']> {
    if (this.closed) throw new Error('Native host closed')
    const creation = await this.creations.get(source.intent.creationOperationId)
    if (!creation || !creation.matches(source))
      throw new Error('Original live native creation unavailable')
    return creation.steer(threadId, input)
  }
  async setGoal(
    threadId: string,
    source: NativeConnectionSource,
    params: Parameters<NativeCreation['setGoal']>[1]
  ): ReturnType<NativeCreation['setGoal']> {
    const creation = await this.creations.get(source.intent.creationOperationId)
    if (this.closed || !creation?.matches(source)) throw new Error('Original live goal unavailable')
    return creation.setGoal(threadId, params)
  }
  async clearGoal(threadId: string, source: NativeConnectionSource): Promise<boolean> {
    const creation = await this.creations.get(source.intent.creationOperationId)
    if (this.closed || !creation?.matches(source)) throw new Error('Original live goal unavailable')
    return creation.clearGoal(threadId)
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
    operation: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    const pending = this.withHistoryCurrent(threadId, source, operation)
    this.reads.add(pending)
    void pending.finally(() => this.reads.delete(pending)).catch(() => undefined)
    return pending
  }
  private async withHistoryCurrent<T>(
    threadId: string,
    source: NativeConnectionSource | undefined,
    operation: (client: CodexHistoryClient) => Promise<T>
  ): Promise<T> {
    if (this.closed) throw new Error('Enterprise native host closed')
    let layout = source
    if (source) {
      source = localNativeConnectionBootstrapSchema.parse(source)
      layout = this.creationLayouts.get(source.intent.creationOperationId) ?? source
      const layoutId = layout.intent.creationOperationId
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
      if (current && !current.closed) {
        if (!current.matchesLayout(layout)) throw new Error('Original native layout differs')
        return current.withHistory(threadId, operation)
      }
    }
    let host: HostCodexConnection
    if (source) {
      if (!this.paths) throw new Error('Original native config unavailable')
      const id = JSON.stringify(localNativeConnectionBootstrapSchema.parse(layout))
      if (!this.metadata.has(id)) {
        const paths = this.paths
        const pending = (async () => {
          const helperPath = await verifyNativeCredentialHelper(paths.helperPath)
          const launch = await nativeCreationLaunch(
            this.root,
            layout!,
            { ...paths, helperPath },
            this.env,
            false
          )
          if (this.closed) throw new Error('Enterprise native host closed')
          return new HostCodexConnection(launch)
        })()
        this.metadataLayouts.set(id, layout!)
        this.metadata.set(id, pending)
      }
      host = await this.metadata.get(id)!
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
        const host = await pending.catch(() => undefined)
        await host?.shutdown()
      })
    )
  }
  private async ensureReady(): Promise<void> {
    if (this.closed) throw new Error('Enterprise native host closed')
    this.ready ??= this.prepare().catch((error) => {
      this.ready = undefined
      throw error
    })
    await this.ready
  }
  private async prepare(): Promise<void> {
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
