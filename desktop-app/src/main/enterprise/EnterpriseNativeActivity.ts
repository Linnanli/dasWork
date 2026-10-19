import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { ThreadSettings } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadSettings'
import type { Turn } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Turn'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const result = z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED'])
export const nativeTextActivitySchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_TEXT_ACTIVITY_V1'),
    nativeThreadId: nativeId,
    nativeTurnId: nativeId,
    nativeResult: result,
    itemCount: z.number().int().min(1).max(4096),
    observedItemCount: z.number().int().min(0).max(4096),
    digest: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
export type NativeTextActivity = z.infer<typeof nativeTextActivitySchema>
export type NativeActivityReader = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>
const textItemMetadata = z
  .object({
    id: nativeId,
    type: z.enum(['userMessage', 'agentMessage', 'plan', 'reasoning'])
  })
  .strict()
const textItem = textItemMetadata
  .passthrough()
  .superRefine((item, context) => {
    if (
      item.type === 'userMessage' &&
      !z
        .array(z.object({ type: z.literal('text'), text: z.string() }))
        .min(1)
        .safeParse(item.content).success
    )
      context.addIssue({
        code: 'custom',
        message: 'User activity is not complete text input'
      })
  })
  .transform(({ id, type }) => ({ id, type }))
const deltaTypes: Record<string, z.infer<typeof textItem>['type']> = {
  'item/agentMessage/delta': 'agentMessage',
  'item/plan/delta': 'plan',
  'item/reasoning/summaryTextDelta': 'reasoning',
  'item/reasoning/summaryPartAdded': 'reasoning',
  'item/reasoning/textDelta': 'reasoning'
}
const metadata = z.object({
  thread: z.object({
    id: nativeId,
    historyMode: z.literal('paginated'),
    ephemeral: z.literal(false),
    parentThreadId: z.null(),
    forkedFromId: z.null(),
    environments: z.array(z.unknown()).max(1),
    status: z.object({ type: z.literal('idle') })
  })
})
const history = z.object({
  data: z
    .array(
      z.object({
        id: nativeId,
        status: z.enum(['completed', 'failed', 'interrupted']),
        itemsView: z.literal('full'),
        items: z.array(textItem).min(1).max(4096)
      })
    )
    .min(1)
    .max(64),
  nextCursor: z.null()
})

/** Main-private metadata only; preserves the exact inputs to the existing V1 digest. */
export const nativeTextActivitySnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_TEXT_SNAPSHOT_V1'),
    activity: nativeTextActivitySchema,
    items: z.array(textItemMetadata).min(1).max(4096),
    observedItems: z.array(z.tuple([nativeId, textItemMetadata.shape.type])).max(4096)
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    const { activity, items, observedItems } = snapshot
    const byId = new Map(items.map((item) => [item.id, item.type]))
    if (
      byId.size !== items.length ||
      !items.some((item) => item.type === 'userMessage') ||
      activity.itemCount !== items.length ||
      activity.observedItemCount !== observedItems.length ||
      new Set(observedItems.map(([id]) => id)).size !== observedItems.length ||
      observedItems.some(
        ([id, type], index) =>
          byId.get(id) !== type || (index > 0 && observedItems[index - 1][0] >= id)
      ) ||
      activity.digest !== activityDigest(activity, items, observedItems)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Snapshot differs from original activity digest'
      })
  })
export type NativeTextActivitySnapshot = z.infer<typeof nativeTextActivitySnapshotSchema>

function activityDigest(
  activity: Pick<NativeTextActivity, 'nativeThreadId' | 'nativeTurnId' | 'nativeResult'>,
  items: Array<z.infer<typeof textItemMetadata>>,
  observedItems: Array<[string, z.infer<typeof textItemMetadata>['type']]>
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
        nativeThreadId: activity.nativeThreadId,
        nativeTurnId: activity.nativeTurnId,
        nativeResult: activity.nativeResult,
        items,
        observedItems
      }),
      'utf8'
    )
    .digest('hex')
}

function closedSnapshots(
  threadId: string,
  snapshots: readonly NativeTextActivitySnapshot[],
  minimum: number,
  maximum: number
): NativeTextActivitySnapshot[] {
  nativeId.parse(threadId)
  const parsed = z
    .array(nativeTextActivitySnapshotSchema)
    .min(minimum)
    .max(maximum)
    .parse(snapshots)
  if (
    parsed.some((entry) => entry.activity.nativeThreadId !== threadId) ||
    new Set(parsed.map((entry) => entry.activity.nativeTurnId)).size !== parsed.length
  )
    throw new Error('Closed history has a foreign or repeated turn')
  return parsed
}

async function readCompleteTextHistory(
  read: NativeActivityReader,
  threadId: string,
  count: number,
  resumedWorkspace?: string
): Promise<z.infer<typeof history>['data']> {
  const scope = { threadId }
  const requireMetadata = (raw: unknown): void => {
    const parsed = metadata.parse(raw).thread
    if (parsed.id !== threadId) throw new Error('Unexpected history owner')
    // A fresh native resume selects its original local workspace. An explicit turn clears
    // environments again; other roots/environments never qualify as this text-only history.
    const environments =
      resumedWorkspace === undefined
        ? z.array(z.never()).length(0)
        : z.tuple([
            z
              .object({
                environmentId: z.literal('local'),
                cwd: z.literal(resumedWorkspace),
                runtimeWorkspaceRoots: z.tuple([z.literal(resumedWorkspace)])
              })
              .strict()
          ])
    environments.parse(parsed.environments)
  }
  requireMetadata(await read('thread/read', { ...scope, includeTurns: false }))
  const page = history.parse(
    await read('thread/turns/list', {
      ...scope,
      cursor: null,
      limit: count + 1,
      sortDirection: 'asc',
      itemsView: 'full'
    })
  )
  if (page.data.length !== count || new Set(page.data.map((turn) => turn.id)).size !== count)
    throw new Error('Unexpected complete history length or turn order')
  for (const turn of page.data) {
    if (
      new Set(turn.items.map((item) => item.id)).size !== turn.items.length ||
      !turn.items.some((item) => item.type === 'userMessage')
    )
      throw new Error('Incomplete original text items')
  }
  z.object({ data: z.array(z.never()).length(0), nextCursor: z.null() }).parse(
    await read('thread/backgroundTerminals/list', {
      ...scope,
      cursor: null,
      limit: 1
    })
  )
  requireMetadata(await read('thread/read', { ...scope, includeTurns: false }))
  return page.data
}

function requireMatchingClosedHistory(
  turns: z.infer<typeof history>['data'],
  snapshots: readonly NativeTextActivitySnapshot[]
): void {
  for (const [index, snapshot] of snapshots.entries()) {
    const turn = turns[index]
    if (
      !turn ||
      turn.id !== snapshot.activity.nativeTurnId ||
      turn.status.toUpperCase() !== snapshot.activity.nativeResult ||
      JSON.stringify(turn.items) !== JSON.stringify(snapshot.items)
    )
      throw new Error('Stored history differs from original closed activity')
  }
}

/** Caller must supply the exact accepted closure chain from the permanent Main owner.
 * This checks native metadata only and grants no authority to resume, sign or send. */
export async function verifyClosedNativeTextHistory(
  read: NativeActivityReader,
  threadId: string,
  snapshots: readonly NativeTextActivitySnapshot[],
  requireCurrent: () => void,
  resumedWorkspace?: string
): Promise<void> {
  const expected = closedSnapshots(threadId, snapshots, 1, 64)
  const turns = await readCompleteTextHistory(
    async (method, params) => {
      requireCurrent()
      const response = await read(method, params)
      requireCurrent()
      return response
    },
    threadId,
    expected.length,
    resumedWorkspace
  )
  requireMatchingClosedHistory(turns, expected)
}

/** Original live connection only. This is a narrow business closure precondition, not process attestation. */
export class EnterpriseNativeActivity {
  private blocked = false
  private revision = 0
  private readonly turns = new Set<string>()
  private readonly items = new Map<string, z.infer<typeof textItem>['type']>()

  private readonly prior: NativeTextActivitySnapshot[]

  constructor(
    private readonly threadId: string,
    private readonly expectedSettings?: Pick<ThreadSettings, 'model' | 'modelProvider' | 'cwd'>,
    prior: readonly NativeTextActivitySnapshot[] = []
  ) {
    this.prior = closedSnapshots(threadId, prior, 0, 63)
  }

  observe(method: string, raw: unknown): void {
    if (this.blocked) return
    const scope = raw as {
      threadId?: unknown
      turnId?: unknown
      turn?: { id?: unknown }
    }
    if (method === 'thread/settings/updated') {
      this.revision++
      try {
        if (!this.expectedSettings) throw new Error('Original settings unavailable')
        z.object({
          threadId: z.literal(this.threadId),
          threadSettings: z.object({
            model: z.literal(this.expectedSettings.model),
            modelProvider: z.literal(this.expectedSettings.modelProvider),
            cwd: z.literal(this.expectedSettings.cwd),
            approvalPolicy: z.literal('never'),
            sandboxPolicy: z
              .object({
                type: z.literal('readOnly'),
                networkAccess: z.literal(false)
              })
              .strict()
          })
        }).parse(raw)
      } catch {
        this.blocked = true
      }
      return
    }
    const activity = method.startsWith('item/') || method.startsWith('turn/')
    if (
      /^(hook\/|command\/|process\/|rawResponseItem\/|modelProvider\/authRecovery|thread\/realtime\/)/.test(
        method
      ) ||
      [
        'thread/compacted',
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
    if (!activity) return
    this.revision++
    try {
      if (!scope || scope.threadId !== this.threadId) throw new Error('Unexpected activity owner')
      if (method === 'turn/started' || method === 'turn/completed') {
        this.turns.add(nativeId.parse(scope.turn?.id))
      } else {
        this.turns.add(nativeId.parse(scope.turnId))
        if (method === 'item/started' || method === 'item/completed') {
          this.remember(textItem.parse((raw as { item?: unknown }).item))
        } else if (deltaTypes[method]) {
          this.remember({
            id: nativeId.parse((raw as { itemId?: unknown }).itemId),
            type: deltaTypes[method]
          })
        } else if (method !== 'turn/plan/updated') {
          throw new Error('Activity needs operation reconciliation')
        }
      }
      if (this.turns.size > 1) throw new Error('Unexpected additional turn')
    } catch {
      this.blocked = true
    }
  }

  /** Resume must remain idle while its original closed history is being checked. */
  requireQuiescent(): void {
    if (this.blocked || this.turns.size || this.items.size)
      throw new Error('Unexpected activity during original thread resume')
  }

  private remember(item: z.infer<typeof textItem>): void {
    const previous = this.items.get(item.id)
    if ((previous && previous !== item.type) || (!previous && this.items.size >= 4096))
      throw new Error('Activity identity changed or exceeded the bound')
    this.items.set(item.id, item.type)
  }

  async collect(
    read: NativeActivityReader,
    terminal: Pick<Turn, 'id' | 'status'>,
    requireCurrent: () => void
  ): Promise<NativeTextActivity | undefined> {
    return (await this.collectSnapshot(read, terminal, requireCurrent))?.activity
  }

  async collectSnapshot(
    read: NativeActivityReader,
    terminal: Pick<Turn, 'id' | 'status'>,
    requireCurrent: () => void
  ): Promise<NativeTextActivitySnapshot | undefined> {
    if (this.blocked || this.turns.size !== 1 || !this.turns.has(terminal.id)) return undefined
    const revision = this.revision
    const readCurrent = async (
      method: string,
      params: Record<string, unknown>
    ): Promise<unknown> => {
      requireCurrent()
      const response = await read(method, params)
      requireCurrent()
      if (this.blocked || this.revision !== revision)
        throw new Error('Activity changed during closure read')
      return response
    }
    try {
      const nativeResult = result.parse(terminal.status.toUpperCase())
      const turns = await readCompleteTextHistory(readCurrent, this.threadId, this.prior.length + 1)
      requireMatchingClosedHistory(turns, this.prior)
      const turn = turns[this.prior.length]
      if (turn.id !== terminal.id || turn.status !== terminal.status) return undefined
      const items = new Map(turn.items.map((item) => [item.id, item.type]))
      if ([...this.items].some(([id, type]) => items.get(id) !== type)) return undefined
      const observedItems = [...this.items].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      const digest = activityDigest(
        {
          nativeThreadId: this.threadId,
          nativeTurnId: terminal.id,
          nativeResult
        },
        turn.items,
        observedItems
      )
      const activity = nativeTextActivitySchema.parse({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
        nativeThreadId: this.threadId,
        nativeTurnId: terminal.id,
        nativeResult,
        itemCount: turn.items.length,
        observedItemCount: this.items.size,
        digest
      })
      return nativeTextActivitySnapshotSchema.parse({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_TEXT_SNAPSHOT_V1',
        activity,
        items: turn.items,
        observedItems
      })
    } catch {
      return undefined
    }
  }
}
