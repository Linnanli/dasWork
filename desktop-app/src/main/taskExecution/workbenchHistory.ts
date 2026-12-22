import type { AppServerHistoryClientLike } from '../conversations/AppServerThreadClient'
import { userInputText } from '@daswork/codex-app-server-client'
import type { Thread } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/Thread'
import type { HistoryReader, HistorySource, TaskService } from './TaskService'
import type { SidebarScheduleReader } from './sidebarSchedule'

// In 0.162 a fork without an independent turn can have no preview or active
// list/search entry. The archive list identifies archived IDs, but only the
// direct read reliably carries the fork source. Retire this branch when
// unstarted forks are indexed like their first independent turn.
async function initialFork(
  client: HistoryReader,
  id: string,
  parent: string,
  archived: boolean,
  signal?: AbortSignal
): Promise<Thread | undefined> {
  signal?.throwIfAborted()
  const rows = await client.listAllThreads({ modelProviders: [], archived: true })
  if (rows.some((row) => row.id === id) !== archived) return undefined
  signal?.throwIfAborted()
  const thread = await client.readThread(id, { includeTurns: false })
  if (
    thread.id !== id ||
    thread.forkedFromId !== parent ||
    thread.ephemeral ||
    thread.parentThreadId !== null ||
    thread.historyMode !== 'paginated'
  )
    throw new Error('原生分叉与已登记的归属不一致。')
  return thread
}

async function copiedMessageHit(
  client: HistoryReader,
  id: string,
  parent: string,
  query: string,
  signal?: AbortSignal
): Promise<string | undefined> {
  if (!(await initialFork(client, id, parent, false, signal))) return
  const term = query.toLowerCase()
  let cursor: string | undefined
  const seen = new Set<string>()
  do {
    signal?.throwIfAborted()
    const page = await client.listTurns(id, { cursor, limit: 32, itemsView: 'full' })
    for (const turn of page.data) {
      for (const item of turn.items) {
        const text =
          item.type === 'userMessage'
            ? userInputText(item.content)
            : item.type === 'agentMessage'
              ? item.text
              : ''
        const index = text.toLowerCase().indexOf(term)
        if (index >= 0) return text.slice(Math.max(0, index - 40), index + term.length + 60)
      }
    }
    cursor = page.nextCursor ?? undefined
    if (cursor && seen.has(cursor)) throw new Error('分叉历史分页重复。')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return undefined
}

/** Never lists a personal/global CODEX_HOME or trusts a Renderer-supplied owner. */
export function workbenchHistory(
  tasks: TaskService,
  readSchedules?: SidebarScheduleReader
): AppServerHistoryClientLike {
  // Existing RPCs may finish after the user types again. Keep a single budget
  // for all overlapping queries in this account, including other windows.
  const reading = new Set<Promise<void>>()

  async function scan<T>(
    read: (id: string, source: HistorySource) => Promise<T | undefined>,
    onUnavailable?: (id: string) => void,
    signal?: AbortSignal
  ): Promise<T[]> {
    return tasks.withWorkbenchHistoryScan(async (sources) => {
      const rows = new Map<string, T>()
      const pending = new Set<Promise<void>>()
      let failed = false
      async function readOne(id: string, source: HistorySource): Promise<void> {
        try {
          const row = await read(id, source)
          if (row !== undefined && !signal?.aborted) rows.set(id, row)
        } catch {
          if (signal?.aborted) return
          failed = true
          onUnavailable?.(id)
        }
      }
      for (const [id, source] of sources) {
        while (reading.size >= 3 && !signal?.aborted) await Promise.race(reading)
        if (signal?.aborted) break
        const job = readOne(id, source).finally(() => {
          reading.delete(job)
          pending.delete(job)
        })
        reading.add(job)
        pending.add(job)
      }
      await Promise.all(pending)
      if (failed && !onUnavailable) throw new Error('部分会话暂时无法加载')
      return Array.from(sources.keys()).flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []))
    })
  }

  return {
    async searchConversations(query, signal) {
      let failedCount = 0
      const matches = await scan(
        async (id, source) => {
          return source(async (client, parent) => {
            const hit = await client.searchThread(id, query, signal)
            if (hit?.threadId === id && !hit.archived)
              return { conversationId: id, ...(hit.snippet ? { snippet: hit.snippet } : {}) }
            if (!hit && parent) {
              const snippet = await copiedMessageHit(client, id, parent, query, signal)
              if (snippet) return { conversationId: id, snippet }
            }
            return undefined
          })
        },
        () => failedCount++,
        signal
      )
      return { matches, failedCount }
    },
    async listAllThreads({ onUnavailable, ...input }) {
      const schedule = input.archived ? undefined : await readSchedules?.()
      return scan(
        (id, source) =>
          source(async (client, initialForkOf) => {
            const row = initialForkOf
              ? await initialFork(client, id, initialForkOf, !!input.archived)
              : (await client.listAllThreads(input)).find((thread) => thread.id === id)
            if (!row) return
            const activity = await schedule?.(client, row)
            const result = activity === undefined ? row : { ...row, schedule: activity }
            if (!initialForkOf || row.preview?.trim() || row.name?.trim() || row.turns?.length)
              return result
            // Let the regular title resolver use the first copied message. A
            // parent may since have been renamed, archived or deleted.
            const first = await client.listTurns(id, {
              limit: 1,
              sortDirection: 'asc',
              itemsView: 'full'
            })
            return { ...result, turns: first.data }
          }),
        onUnavailable
      )
    },
    isThreadArchived: (id) =>
      tasks.withWorkbenchHistory(id, async (client) =>
        (await client.listAllThreads({ modelProviders: [], archived: true })).some(
          (thread) => thread.id === id
        )
      ),
    readThread: (id, input) =>
      tasks.withWorkbenchHistory(id, (client) => client.readThread(id, input)),
    listTurns: (id, input) =>
      tasks.withWorkbenchHistory(id, (client) => client.listTurns(id, input)),
    archiveThread: (id) => tasks.withWorkbenchHistory(id, (client) => client.archiveThread(id)),
    unarchiveThread: (id) => tasks.restoreWorkbenchThread(id),
    renameThread: (id, name) =>
      tasks.withWorkbenchHistory(id, (client) => client.renameThread(id, name)),
    getThreadGoal: (id) => tasks.withWorkbenchHistory(id, (client) => client.getThreadGoal(id)),
    clearThreadGoal: (id) => tasks.withWorkbenchHistory(id, (client) => client.clearThreadGoal(id))
  }
}
