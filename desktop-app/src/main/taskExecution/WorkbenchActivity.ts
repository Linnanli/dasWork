import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { ThreadSettings } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettings'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'
import type { SandboxPolicy } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SandboxPolicy'
import type { NativeActivityReader } from './NativeActivity'
import {
  nativeActivityItemSchema,
  nativeActivitySnapshotSchema,
  nativeWorkbenchSnapshotSchema,
  workbenchActivityDigest,
  type NativeActivityItem,
  type NativeActivitySnapshot,
  type NativeWorkbenchSnapshot
} from './NativeActivityEvidence'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const historyItem = nativeActivityItemSchema
  .passthrough()
  .transform(({ id, type }) => ({ id, type }))
const pageSchema = z.object({
  data: z
    .array(
      z.object({
        id: nativeId,
        status: z.enum(['completed', 'failed', 'interrupted']),
        itemsView: z.literal('full'),
        items: z.array(historyItem).min(1).max(4096)
      })
    )
    .min(1)
    .max(64),
  nextCursor: z.null()
})
export type WorkbenchActivityScope = {
  cwd: string
  runtimeWorkspaceRoots: readonly string[]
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

function snapshots(
  threadId: string,
  prior: readonly NativeActivitySnapshot[]
): NativeActivitySnapshot[] {
  const parsed = z.array(nativeActivitySnapshotSchema).max(63).parse(prior)
  if (
    parsed.some((entry) => entry.activity.nativeThreadId !== threadId) ||
    new Set(parsed.map((entry) => entry.activity.nativeTurnId)).size !== parsed.length
  )
    throw new Error('Original history has a foreign or repeated turn')
  return parsed
}

function goalSnapshotIds(prior: readonly NativeActivitySnapshot[]): Set<string> {
  return new Set(
    prior
      .filter((snapshot) => snapshot.schemaVersion === 2 && snapshot.goalContinuation)
      .map((snapshot) => snapshot.activity.nativeTurnId)
  )
}

async function readHistory(
  read: NativeActivityReader,
  threadId: string,
  count: number,
  scope: WorkbenchActivityScope,
  goalTurns: ReadonlySet<string> = new Set()
): Promise<z.infer<typeof pageSchema>['data']> {
  const requireMetadata = (raw: unknown): void => {
    const response = z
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
      .parse(raw)
    for (const environment of response.thread.environments)
      if (
        JSON.stringify(environment.runtimeWorkspaceRoots) !==
        JSON.stringify(scope.runtimeWorkspaceRoots)
      )
        throw new Error('Original workspace roots changed')
  }
  requireMetadata(await read('thread/read', { threadId, includeTurns: false }))
  const page = pageSchema.parse(
    await read('thread/turns/list', {
      threadId,
      cursor: null,
      limit: count + 1,
      sortDirection: 'asc',
      itemsView: 'full'
    })
  )
  if (page.data.length !== count || new Set(page.data.map((turn) => turn.id)).size !== count)
    throw new Error('Original history is incomplete')
  for (const turn of page.data) {
    if (
      new Set(turn.items.map((item) => item.id)).size !== turn.items.length ||
      (!goalTurns.has(turn.id) && !turn.items.some((item) => item.type === 'userMessage'))
    )
      throw new Error('Original activity items are incomplete')
  }
  requireMetadata(await read('thread/read', { threadId, includeTurns: false }))
  return page.data
}

function requirePrior(
  turns: z.infer<typeof pageSchema>['data'],
  prior: readonly NativeActivitySnapshot[]
): void {
  for (const [index, snapshot] of prior.entries()) {
    const turn = turns[index]
    if (
      !turn ||
      turn.id !== snapshot.activity.nativeTurnId ||
      turn.status.toUpperCase() !== snapshot.activity.nativeResult ||
      JSON.stringify(turn.items) !== JSON.stringify(snapshot.items)
    )
      throw new Error('History differs from the accepted activity chain')
  }
}

/** Verifies the original accepted chain before resuming, without creating a turn. */
export async function verifyClosedWorkbenchHistory(
  read: NativeActivityReader,
  threadId: string,
  prior: readonly NativeActivitySnapshot[],
  requireCurrent: () => void,
  scope: WorkbenchActivityScope
): Promise<void> {
  const expected = snapshots(threadId, prior)
  if (!expected.length) throw new Error('Original closure chain is missing')
  const turns = await readHistory(
    async (method, params) => {
      requireCurrent()
      const response = await read(method, params)
      requireCurrent()
      return response
    },
    threadId,
    expected.length,
    scope,
    goalSnapshotIds(expected)
  )
  requirePrior(turns, expected)
}

const deltaTypes: Record<string, NativeActivityItem['type']> = {
  'item/agentMessage/delta': 'agentMessage',
  'item/plan/delta': 'plan',
  'item/reasoning/summaryTextDelta': 'reasoning',
  'item/reasoning/summaryPartAdded': 'reasoning',
  'item/reasoning/textDelta': 'reasoning',
  'item/commandExecution/outputDelta': 'commandExecution',
  'item/commandExecution/terminalInteraction': 'commandExecution',
  'item/fileChange/outputDelta': 'fileChange',
  'item/fileChange/patchUpdated': 'fileChange',
  'item/mcpToolCall/progress': 'mcpToolCall'
}
const turnMetadata = new Set(['turn/plan/updated', 'turn/diff/updated', 'turn/moderationMetadata'])

/** Main's terminal activity report. It does not claim tools/processes stopped or costs settled. */
export class WorkbenchActivity {
  private blocked = false
  private revision = 0
  private readonly turns = new Set<string>()
  private readonly items = new Map<string, Map<string, NativeActivityItem['type']>>()
  private readonly prior: NativeActivitySnapshot[]

  constructor(
    private readonly threadId: string,
    private readonly settings: WorkbenchActivitySettings,
    private readonly scope: WorkbenchActivityScope,
    prior: readonly NativeActivitySnapshot[] = [],
    private readonly continuous = false
  ) {
    this.prior = snapshots(threadId, prior)
  }

  observe(method: string, raw: unknown): void {
    if (this.blocked) return
    const value = raw as {
      threadId?: unknown
      turnId?: unknown
      turn?: { id?: unknown }
      item?: unknown
      itemId?: unknown
    }
    // The same native process can publish child-thread activity. It is not parent-turn evidence.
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
      if (method === 'turn/started' || method === 'turn/completed') {
        this.turns.add(nativeId.parse(value.turn?.id))
      } else {
        this.turns.add(nativeId.parse(value.turnId))
        if (method === 'item/started' || method === 'item/completed') {
          this.remember(historyItem.parse(value.item), nativeId.parse(value.turnId))
        } else if (deltaTypes[method]) {
          this.remember(
            { id: nativeId.parse(value.itemId), type: deltaTypes[method] },
            nativeId.parse(value.turnId)
          )
        } else if (
          !turnMetadata.has(method) &&
          !['item/autoApprovalReview/started', 'item/autoApprovalReview/completed'].includes(method)
        ) {
          throw new Error('Unknown activity')
        }
      }
      if ((!this.continuous && this.turns.size > 1) || this.turns.size + this.prior.length > 64)
        throw new Error('Unexpected additional turn')
    } catch {
      this.blocked = true
    }
  }

  requireQuiescent(): void {
    if (this.blocked || this.turns.size || this.items.size)
      throw new Error('Unexpected activity while resuming')
  }

  private remember(item: NativeActivityItem, turnId: string): void {
    const items = this.items.get(turnId) ?? new Map<string, NativeActivityItem['type']>()
    this.items.set(turnId, items)
    const previous = items.get(item.id)
    if ((previous && previous !== item.type) || (!previous && items.size >= 4096))
      throw new Error('Activity identity changed or exceeded the bound')
    items.set(item.id, item.type)
  }

  async collectSnapshot(
    read: NativeActivityReader,
    terminal: Pick<Turn, 'id' | 'status'>,
    requireCurrent: () => void
  ): Promise<NativeWorkbenchSnapshot | undefined> {
    if (this.turns.size !== 1) return undefined
    return (await this.collectSnapshots(read, terminal, requireCurrent))?.[0]
  }

  async collectSnapshots(
    read: NativeActivityReader,
    terminal: Pick<Turn, 'id' | 'status'>,
    requireCurrent: () => void
  ): Promise<NativeWorkbenchSnapshot[] | undefined> {
    if (this.blocked || this.turns.size === 0 || !this.turns.has(terminal.id)) {
      console.warn('[workbench-activity] OBSERVATION_FAILED')
      return undefined
    }
    let stage = 'HISTORY'
    const revision = this.revision
    const readCurrent: NativeActivityReader = async (method, params) => {
      requireCurrent()
      const result = await read(method, params)
      requireCurrent()
      if (this.blocked || revision !== this.revision)
        throw new Error('Activity changed during read')
      return result
    }
    try {
      const turns = await readHistory(
        readCurrent,
        this.threadId,
        this.prior.length + this.turns.size,
        this.scope,
        new Set([...goalSnapshotIds(this.prior), ...(this.continuous ? this.turns : [])])
      )
      requirePrior(turns, this.prior)
      stage = 'BACKGROUND'
      const backgroundTerminals: NativeWorkbenchSnapshot['backgroundTerminals'] = []
      let cursor: string | null = null
      const cursors = new Set<string>()
      let pages = 0
      do {
        if (++pages > 64) throw new Error('Background terminal pagination exceeds the bound')
        const page = z
          .object({
            data: z.array(z.object({ itemId: nativeId, processId: nativeId })).max(100),
            nextCursor: z.string().min(1).max(4096).nullable()
          })
          .parse(
            await readCurrent('thread/backgroundTerminals/list', {
              threadId: this.threadId,
              cursor,
              limit: 100
            })
          )
        backgroundTerminals.push(...page.data)
        if (backgroundTerminals.length > 4096 || (page.nextCursor && cursors.has(page.nextCursor)))
          throw new Error('Background terminal metadata exceeds the complete bound')
        cursor = page.nextCursor
        if (cursor) cursors.add(cursor)
      } while (cursor)
      stage = 'SNAPSHOT'
      const currentTurns = turns.slice(this.prior.length)
      if (
        currentTurns.at(-1)?.id !== terminal.id ||
        currentTurns.at(-1)?.status !== terminal.status ||
        currentTurns.some((turn) => !this.turns.has(turn.id))
      )
        return undefined
      return currentTurns.map((turn) => {
        const observed = this.items.get(turn.id) ?? new Map<string, NativeActivityItem['type']>()
        const byId = new Map(turn.items.map((item) => [item.id, item.type]))
        if ([...observed].some(([id, type]) => byId.get(id) !== type))
          throw new Error('Original turn activity changed')
        const snapshot: NativeWorkbenchSnapshot = {
          schemaVersion: 2,
          profile: 'MAIN_NATIVE_WORKBENCH_SNAPSHOT_V2',
          ...(!turn.items.some((item) => item.type === 'userMessage')
            ? { goalContinuation: true as const }
            : {}),
          activity: {
            schemaVersion: 2,
            profile: 'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2',
            nativeThreadId: this.threadId,
            nativeTurnId: turn.id,
            nativeResult: turn.status.toUpperCase() as 'COMPLETED' | 'FAILED' | 'INTERRUPTED',
            itemCount: turn.items.length,
            observedItemCount: observed.size,
            digest: ''
          },
          items: turn.items,
          observedItems: [...observed].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          backgroundTerminals: backgroundTerminals.sort((a, b) =>
            a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0
          )
        }
        snapshot.activity.digest = workbenchActivityDigest(snapshot)
        return nativeWorkbenchSnapshotSchema.parse(snapshot)
      })
    } catch {
      console.warn(`[workbench-activity] ${stage}_FAILED`)
      return undefined
    }
  }
}
