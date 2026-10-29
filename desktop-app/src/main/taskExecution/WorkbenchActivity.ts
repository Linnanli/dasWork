import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { ThreadSettings } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettings'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import type { NativeActivityReader } from './NativeActivity'
import {
  nativeClosedPositionSchema,
  nativeExecutionTerminalSchema,
  type NativeClosedPosition,
  type NativeExecutionTerminal
} from './NativeActivityEvidence'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const latestPageSchema = z.object({
  data: z
    .array(
      z.object({
        id: nativeId,
        status: z.enum(['completed', 'failed', 'interrupted']),
        itemsView: z.literal('notLoaded')
      })
    )
    .length(1),
  nextCursor: z.string().min(1).max(4096).nullable()
})
export type WorkbenchActivityScope = {
  cwd: string
  runtimeWorkspaceRoots: readonly string[]
  requireLocalEnvironment?: true
}
export type WorkbenchActivitySettings = Pick<
  ThreadSettings,
  'cwd' | 'model' | 'modelProvider' | 'approvalPolicy' | 'sandboxPolicy'
>

/** cwd is an implicit workspace-write root; native settings omit it from additional roots. */
export function matchesWorkbenchSandboxPolicy(
  actual: unknown,
  expected: SandboxPolicy,
  cwd: string
): boolean {
  const normalize = (policy: unknown): unknown => {
    if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return policy
    const value = policy as Record<string, unknown>
    if (
      value.type !== 'workspaceWrite' ||
      !Array.isArray(value.writableRoots) ||
      value.writableRoots.some((root) => typeof root !== 'string')
    )
      return policy
    return { ...value, writableRoots: [...new Set([cwd, ...value.writableRoots])].sort() }
  }
  return isDeepStrictEqual(normalize(actual), normalize(expected))
}

/** Read only the native tail. Old pages/items and their availability cannot affect this check. */
export async function verifyClosedWorkbenchPosition(
  read: NativeActivityReader,
  threadId: string,
  raw: NativeClosedPosition,
  requireCurrent: () => void,
  scope: WorkbenchActivityScope
): Promise<void> {
  const expected = nativeClosedPositionSchema.parse(raw)
  if (expected.nativeThreadId !== threadId) throw new Error('Closed position has a foreign thread')
  const checkedRead: NativeActivityReader = async (method, params) => {
    requireCurrent()
    const value = await read(method, params)
    requireCurrent()
    return value
  }
  const requireMetadata = async (): Promise<void> => {
    const value = z
      .object({
        thread: z.object({
          id: z.literal(threadId),
          historyMode: z.literal('paginated'),
          ephemeral: z.literal(false),
          parentThreadId: z.null(),
          forkedFromId: z.null(),
          environments: z
            .array(
              z
                .object({
                  environmentId: z.literal('local'),
                  cwd: z.literal(scope.cwd),
                  runtimeWorkspaceRoots: z.array(z.string())
                })
                .strict()
            )
            .max(1),
          status: z.object({ type: z.literal('idle') })
        })
      })
      .parse(await checkedRead('thread/read', { threadId, includeTurns: false }))
    if (scope.requireLocalEnvironment && value.thread.environments.length !== 1)
      throw new Error('Original local environment is missing')
    if (
      value.thread.environments.some(
        (environment) =>
          !isDeepStrictEqual(environment.runtimeWorkspaceRoots, scope.runtimeWorkspaceRoots)
      )
    )
      throw new Error('Original workspace roots changed')
  }
  await requireMetadata()
  const page = latestPageSchema.parse(
    await checkedRead('thread/turns/list', {
      threadId,
      cursor: null,
      limit: 1,
      sortDirection: 'desc',
      itemsView: 'notLoaded'
    })
  )
  const actual = page.data[0]
  if (actual.id !== expected.nativeTurnId || actual.status.toUpperCase() !== expected.nativeResult)
    throw new Error('Native tail differs from the accepted closed position')
  await requireMetadata()
}

/** Current execution observation; no historical item list or whole-Goal snapshot is retained. */
export class WorkbenchActivity {
  private blocked = false
  private revision = 0
  private current?: { id: string; terminal: boolean }
  constructor(
    private readonly threadId: string,
    private readonly settings: WorkbenchActivitySettings,
    private readonly scope: WorkbenchActivityScope,
    private readonly continuous = false
  ) {}

  observe(method: string, raw: unknown): void {
    if (this.blocked) return
    const value = raw as {
      threadId?: unknown
      turnId?: unknown
      turn?: { id?: unknown; status?: unknown }
    }
    if (typeof value?.threadId === 'string' && value.threadId !== this.threadId) return
    if (method === 'thread/settings/updated') {
      this.revision++
      try {
        const event = z
          .object({
            threadId: z.literal(this.threadId),
            threadSettings: z.record(z.string(), z.unknown())
          })
          .parse(raw)
        for (const [key, expected] of Object.entries(this.settings))
          if (
            !(key === 'sandboxPolicy'
              ? matchesWorkbenchSandboxPolicy(
                  event.threadSettings[key],
                  this.settings.sandboxPolicy,
                  this.settings.cwd
                )
              : isDeepStrictEqual(event.threadSettings[key], expected))
          )
            throw new Error('Original settings changed')
      } catch {
        this.blocked = true
      }
      return
    }
    if (
      /^(modelProvider\/authRecovery|thread\/realtime\/)/.test(method) ||
      [
        'thread/reverted',
        'thread/deleted',
        'thread/closed',
        'thread/environment/connected',
        'thread/environment/disconnected'
      ].includes(method)
    ) {
      this.blocked = true
      return
    }
    if (!method.startsWith('item/') && !method.startsWith('turn/')) return
    this.revision++
    try {
      if (value?.threadId !== this.threadId) throw new Error('Foreign activity')
      const id = nativeId.parse(
        method === 'turn/started' || method === 'turn/completed' ? value.turn?.id : value.turnId
      )
      if (this.current && this.current.id !== id && (!this.continuous || !this.current.terminal))
        throw new Error('Concurrent or unauthorized turn')
      if (!this.current || this.current.id !== id) this.current = { id, terminal: false }
      if (method === 'turn/completed') this.current.terminal = true
    } catch {
      this.blocked = true
    }
  }

  requireQuiescent(): void {
    if (this.blocked || this.current) throw new Error('Unexpected activity while resuming')
  }

  async collectTerminal(
    read: NativeActivityReader,
    terminal: Pick<Turn, 'id' | 'status'>,
    requireCurrent: () => void
  ): Promise<NativeExecutionTerminal | undefined> {
    if (this.blocked || !this.current?.terminal || this.current.id !== terminal.id) return undefined
    const revision = this.revision
    const requireStable = (): void => {
      requireCurrent()
      if (this.blocked || revision !== this.revision)
        throw new Error('Activity changed during read')
    }
    try {
      const evidence = nativeExecutionTerminalSchema.parse({
        schemaVersion: 3,
        profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3',
        nativeThreadId: this.threadId,
        nativeTurnId: terminal.id,
        nativeResult: terminal.status.toUpperCase()
      })
      await verifyClosedWorkbenchPosition(
        read,
        this.threadId,
        {
          nativeThreadId: evidence.nativeThreadId,
          nativeTurnId: evidence.nativeTurnId,
          nativeResult: evidence.nativeResult
        },
        requireStable,
        this.scope
      )
      return evidence
    } catch {
      console.warn('[workbench-activity] TERMINAL_UNAVAILABLE')
      return undefined
    }
  }
}
