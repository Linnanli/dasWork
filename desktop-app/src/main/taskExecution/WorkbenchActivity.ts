import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { ThreadSettings } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettings'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import type { NativeActivityReader } from './NativeActivity'
import { nativeTurnPositionSchema, type NativeTurnPosition } from './NativeTurnPosition'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const latestPageSchema = z.object({
  data: z
    .array(
      z.object({
        id: nativeId,
        status: z.enum(['inProgress', 'completed', 'failed', 'interrupted']),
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
  forkedFromId?: string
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

/** Read one native tail on the caller's original connection/layout. */
export async function readNativeTurnPosition(
  read: NativeActivityReader,
  threadId: string,
  turnId: string,
  requireCurrent: () => void,
  scope?: WorkbenchActivityScope
): Promise<NativeTurnPosition> {
  const checkedRead: NativeActivityReader = async (method, params) => {
    requireCurrent()
    const value = await read(method, params)
    requireCurrent()
    return value
  }
  let environment: unknown
  let originalCwd: string | undefined
  const requireMetadata = async (): Promise<void> => {
    const value = z
      .object({
        thread: z.object({
          id: z.literal(threadId),
          historyMode: z.literal('paginated'),
          ephemeral: z.literal(false),
          parentThreadId: z.null(),
          forkedFromId: scope?.forkedFromId ? z.literal(scope.forkedFromId) : z.null(),
          environments: z
            .array(
              z
                .object({
                  environmentId: z.literal('local'),
                  cwd: z.string(),
                  runtimeWorkspaceRoots: z.array(z.string())
                })
                .strict()
            )
            .max(1)
            .nullable(),
          cwd: z.string().min(1).optional(),
          status: z.object({ type: z.enum(['idle', 'systemError', 'notLoaded', 'active']) })
        })
      })
      .parse(await checkedRead('thread/read', { threadId, includeTurns: false }))
    const { environments: actual, status, cwd } = value.thread
    if (status.type === 'active') throw new Error('NATIVE_THREAD_ACTIVE')
    if (actual === null) {
      // Unloaded stored threads expose persisted cwd, not a live environment selection.
      // Resume must still verify the actual environment before the next turn/start.
      if (status.type !== 'notLoaded' || scope?.requireLocalEnvironment || !cwd)
        throw new Error('NATIVE_ENVIRONMENT_MISSING')
      if ((scope && cwd !== scope.cwd) || (originalCwd && cwd !== originalCwd))
        throw new Error('NATIVE_ENVIRONMENT_CHANGED')
      originalCwd = cwd
    } else {
      if (actual.length !== 1) throw new Error('NATIVE_ENVIRONMENT_MISSING')
      if (
        scope &&
        actual.some(
          (entry) =>
            entry.cwd !== scope.cwd ||
            !isDeepStrictEqual(entry.runtimeWorkspaceRoots, scope.runtimeWorkspaceRoots)
        )
      )
        throw new Error('NATIVE_ENVIRONMENT_CHANGED')
    }
    if (environment !== undefined && !isDeepStrictEqual(environment, actual))
      throw new Error('NATIVE_ENVIRONMENT_CHANGED')
    environment = actual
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
  const turn = page.data[0]
  if (turn.id !== turnId) throw new Error('NATIVE_TURN_IDENTITY_CHANGED')
  if (turn.status === 'inProgress') throw new Error('NATIVE_TURN_NOT_TERMINAL')
  await requireMetadata()
  return nativeTurnPositionSchema.parse({
    nativeThreadId: threadId,
    nativeTurnId: turnId,
    nativeResult: turn.status.toUpperCase()
  })
}

/** Recheck mutable native state immediately before a new explicit turn. */
export async function verifyNativeTurnPosition(
  read: NativeActivityReader,
  threadId: string,
  raw: NativeTurnPosition,
  requireCurrent: () => void,
  scope: WorkbenchActivityScope
): Promise<void> {
  const expected = nativeTurnPositionSchema.parse(raw)
  if (expected.nativeThreadId !== threadId) throw new Error('NATIVE_THREAD_IDENTITY_CHANGED')
  const actual = await readNativeTurnPosition(
    read,
    threadId,
    expected.nativeTurnId,
    requireCurrent,
    scope
  )
  if (actual.nativeResult !== expected.nativeResult) throw new Error('NATIVE_RESULT_CHANGED')
}

/** Current execution observation; no historical item list or whole-Goal snapshot is retained. */
export class WorkbenchActivity {
  private blocked = false
  private current?: { id: string; terminal: boolean }
  constructor(
    private readonly threadId: string,
    private readonly settings: WorkbenchActivitySettings,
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

  requireTerminal(terminal: Pick<Turn, 'id' | 'status'>): void {
    if (this.blocked || !this.current?.terminal || this.current.id !== terminal.id)
      throw new Error('native_terminal_activity_changed')
  }
}
