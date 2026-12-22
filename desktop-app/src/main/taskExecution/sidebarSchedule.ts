import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse } from 'smol-toml'
import type { Thread, Turn } from '@daswork/codex-app-server-client'
import type { SidebarSchedule } from '../../shared/codexIpcApi'
import type { HistoryReader } from './TaskService'

type SidebarScheduleSource = { home: string; database: 'codex.db' | 'codex-dev.db' }

type Run = Extract<SidebarSchedule, { kind: 'run' }>
type Heartbeat = Extract<SidebarSchedule, { kind: 'heartbeat' }>
type Target = { name?: string; failuresOnly: boolean }

function unavailable(stage: string, error: unknown): void {
  const code = (error as NodeJS.ErrnoException)?.code
  if (code !== 'ENOENT')
    console.warn(
      '[sidebar-schedule]',
      stage,
      code && /^[A-Z_]+$/.test(code) ? code : 'INVALID_DATA'
    )
}

function displayName(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim().slice(0, 256) || undefined : undefined
}

// Only the desktop's per-account metadata home is eligible. There is no binding
// between a dasWork login and a third-party account/user/installation tuple.
async function readRuns({
  home,
  database
}: SidebarScheduleSource): Promise<Map<string, Run> | undefined> {
  const dir = join(home, 'sqlite')
  try {
    if (!(await lstat(dir)).isDirectory()) return
    const file = join(dir, database)
    if (!(await lstat(file)).isFile()) return
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      db.exec('PRAGMA trusted_schema = OFF')
      // The visible inbox has a limit, but its unread index covers all runs.
      const rows = db
        .prepare(
          `
        WITH runs AS (
          SELECT r.thread_id AS id, a.name, r.status, r.created_at,
                 r.read_at IS NULL AND r.status IN ('PENDING_REVIEW', 'ACCEPTED') AS unread
          FROM automation_runs r JOIN automations a ON a.id = r.automation_id
          WHERE a.account_id IS NULL AND a.user_id IS NULL AND a.installation_id IS NULL
            AND r.status IN ('IN_PROGRESS', 'PENDING_REVIEW', 'ACCEPTED', 'ARCHIVED')
        ), recent AS (
          SELECT * FROM runs
          ORDER BY status = 'IN_PROGRESS' DESC, status = 'PENDING_REVIEW' DESC, created_at DESC
          LIMIT 200
        )
        SELECT id, NULL AS name, unread FROM runs WHERE unread
        UNION ALL SELECT id, name, unread FROM recent
      `
        )
        .all()
      const runs = new Map<string, Run>()
      for (const row of rows) {
        if (typeof row.id === 'string')
          runs.set(row.id, { kind: 'run', name: displayName(row.name), unread: row.unread === 1 })
      }
      return runs
    } finally {
      db.close()
    }
  } catch (error) {
    unavailable('inbox', error)
    return undefined
  }
}

async function readHeartbeats(home: string): Promise<Map<string, Target>> {
  const dir = join(home, 'automations')
  const targets = new Map<string, Target>()
  try {
    if (!(await lstat(dir)).isDirectory()) return targets
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.includes('\\')) continue
      try {
        const path = join(dir, entry.name, 'automation.toml')
        if (!(await lstat(path)).isFile()) continue
        const handle = await open(
          path,
          constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
        )
        try {
          const stat = await handle.stat()
          if (!stat.isFile() || stat.size > 1024 * 1024) continue
          const task = parse(await handle.readFile('utf8'))
          const id = task.target_thread_id
          if (
            task.id === entry.name &&
            (task.version == null || task.version === 1) &&
            task.kind === 'heartbeat' &&
            task.status === 'ACTIVE' &&
            typeof id === 'string' &&
            id.trim() &&
            !targets.has(id)
          )
            targets.set(id, {
              name: displayName(task.name),
              failuresOnly: task.notification_policy === 'failed_runs_only'
            })
        } finally {
          await handle.close()
        }
      } catch (error) {
        unavailable('heartbeat-config', error)
      }
    }
  } catch (error) {
    unavailable('automations', error)
  }
  return targets
}

// This envelope is meaningful only in the history of a known heartbeat target.
// A mention of a task, or the tool call that created it, is ordinary user activity.
function isWakeup(text: string): boolean {
  const input = text.trim()
  if (!input.startsWith('<heartbeat>') || !input.endsWith('</heartbeat>')) return false
  const body = input.toLowerCase()
  return ['current_time_iso', 'instructions'].every((tag) => {
    const start = body.indexOf('<' + tag + '>')
    return start >= 0 && body.indexOf('</' + tag + '>', start) > start
  })
}

function heartbeatDecision(turn: Turn, target: Target): Heartbeat['latest'] {
  if (turn.status === 'inProgress') return 'pending'
  if (target.failuresOnly) return turn.status === 'completed' ? 'silent' : 'notify'
  if (turn.status !== 'completed') return
  const last = turn.items.findLast((item) => item.type === 'agentMessage')?.text.trim() ?? ''
  const plain = last.match(/^<!\[CDATA\[ ([\s\S]*) \]\]>$/)?.[1].trim() ?? last
  if (!last || plain === 'DONT_NOTIFY') return 'silent'
  const lower = last.toLowerCase()
  const end = lower.lastIndexOf('</heartbeat>')
  const start = lower.lastIndexOf('<heartbeat>', end)
  if (start < 0 || end <= start) return 'pending'
  const block = lower.slice(start, end)
  const decision = block
    .match(/<decision>\s*(NOTIFY|DONT_NOTIFY)\s*<\/decision>/i)?.[1]
    .toUpperCase()
  return decision === 'NOTIFY' ? 'notify' : decision === 'DONT_NOTIFY' ? 'silent' : 'pending'
}

async function heartbeatActivity(
  client: HistoryReader,
  thread: Thread,
  target: Target
): Promise<Heartbeat> {
  const result: Heartbeat = { kind: 'heartbeat', name: target.name }
  const today = new Date().setHours(0, 0, 0, 0)
  if (thread.updatedAt * 1000 < today && thread.status.type !== 'active') return result
  let cursor: string | undefined
  const seen = new Set<string>()
  do {
    const page = await client.listTurns(thread.id, {
      itemsView: 'summary',
      sortDirection: 'desc',
      limit: 16,
      cursor
    })
    for (const turn of page.data) {
      const at = (turn.startedAt ?? 0) * 1000
      const latest = !cursor && turn === page.data[0]
      if (at && at < today && !latest) return result
      const input = turn.items.find((item) => item.type === 'userMessage')
      if (!input) continue
      const text = input.content
        .flatMap((part) => (part.type === 'text' ? [part.text] : []))
        .join('\n')
      if (!isWakeup(text)) {
        if (at >= today) result.lastUserAt = at
        return result
      }
      if (latest) result.latest = heartbeatDecision(turn, target)
      if (at && at < today) return result
    }
    cursor = page.nextCursor ?? undefined
    if (cursor && seen.has(cursor)) throw new Error('Repeated heartbeat cursor')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return result
}

type ScheduleIndex = { runs?: Map<string, Run>; targets: Map<string, Target> }
type Lookup = (client: HistoryReader, thread: Thread) => Promise<SidebarSchedule | null | undefined>
export type SidebarScheduleReader = () => Promise<Lookup>

async function readIndex(source: SidebarScheduleSource): Promise<ScheduleIndex> {
  const [runs, targets] = await Promise.all([readRuns(source), readHeartbeats(source.home)])
  return { runs, targets }
}

/** One lookup per authorized list scan. A task cannot insert a new sidebar row. */
function lookup({ runs, targets }: ScheduleIndex): Lookup {
  return async (client, thread) => {
    const run = runs?.get(thread.id)
    if (run) return run
    const target = targets.get(thread.id)
    if (target) {
      try {
        return await heartbeatActivity(client, thread, target)
      } catch (error) {
        unavailable('heartbeat-history', error)
        return undefined
      }
    }
    return runs && (thread.threadSource ?? thread.source) === 'automation' ? null : undefined
  }
}

// External task metadata has no thread event. Check only this small index every
// minute and use the normal account list/broadcast path only when it changes.
export function createSidebarScheduleReader(
  source: SidebarScheduleSource,
  signal: AbortSignal,
  refresh: () => Promise<void>
): SidebarScheduleReader {
  let last: ScheduleIndex | undefined
  let loading: Promise<ScheduleIndex> | undefined
  function load(): Promise<ScheduleIndex> {
    return (loading ??= readIndex(source).finally(() => {
      loading = undefined
    }))
  }
  async function check(): Promise<void> {
    const before = last
    if (!before || signal.aborted) return
    const next = await load()
    if (signal.aborted || last !== before || isDeepStrictEqual(before, next)) return
    // Share this snapshot with the list scan triggered by the refresh.
    loading = Promise.resolve(next)
    try {
      await refresh()
    } finally {
      loading = undefined
    }
  }
  function schedule(): void {
    if (signal.aborted) return
    timer = setTimeout(() => {
      void check()
        .catch((error: unknown) => unavailable('refresh', error))
        .finally(schedule)
    }, 60_000)
    timer.unref()
  }
  let timer: NodeJS.Timeout
  schedule()
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  return async () => {
    last = await load()
    return lookup(last)
  }
}
