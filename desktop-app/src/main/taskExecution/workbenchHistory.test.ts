import { describe, expect, it, vi } from 'vitest'
import type { CodexHistoryClient } from '@daswork/codex-app-server-client'
import type { HistorySource, TaskService } from './TaskService'
import { workbenchHistory } from './workbenchHistory'

type Hit = { threadId: string; archived: boolean; snippet: string }
function history(
  ids: string[],
  searchThread: (id: string, query: string) => Promise<Hit>,
  list?: (id: string, params: unknown) => Promise<{ id: string }[]>
): ReturnType<typeof workbenchHistory> {
  const sources = new Map<string, HistorySource>()
  for (const id of ids) {
    sources.set(id, (work) =>
      work({
        searchThread,
        listAllThreads: (params: unknown) => list?.(id, params)
      } as unknown as CodexHistoryClient)
    )
  }
  const tasks = {
    withWorkbenchHistoryScan: (scan: (input: typeof sources) => Promise<unknown>) => scan(sources),
    withWorkbenchHistory: (id: string, work: Parameters<HistorySource>[0]) => sources.get(id)!(work)
  }
  return workbenchHistory(tasks as unknown as TaskService)
}

describe('account-owned sidebar history searches', () => {
  it.each([false, true])('isolates a failed source in the archived=%s list', async (archived) => {
    const list = vi.fn(async (id: string) => {
      if (id === 'busy') throw new Error('Original native layout is resuming')
      return [{ id: 'foreign' }, { id }]
    })
    const client = history(['one', 'busy', 'two'], vi.fn(), list)
    const onUnavailable = vi.fn()
    await expect(client.listAllThreads({ archived, onUnavailable })).resolves.toEqual([
      { id: 'one' },
      { id: 'two' }
    ])
    expect(onUnavailable.mock.calls).toEqual([['busy']])
    expect(list).toHaveBeenCalledWith('one', { archived })
    await expect(client.listAllThreads({ archived })).rejects.toThrow('暂时无法加载')
  })

  it('only recovers an unlisted first-turn fork with its verified parent outside the archive', async () => {
    const row = {
      id: 'fork',
      forkedFromId: 'parent',
      ephemeral: false,
      parentThreadId: null,
      historyMode: 'paginated',
      preview: '已知标题'
    }
    const listTurns = vi.fn().mockResolvedValue({ data: [{ id: 'first' }] })
    const readThread = vi.fn().mockResolvedValue(row)
    const listAllThreads = vi.fn().mockResolvedValue([])
    const source: HistorySource = (read) =>
      read({ readThread, listTurns, listAllThreads, searchThread: vi.fn() }, 'parent')
    const tasks = {
      withWorkbenchHistoryScan: (scan: (sources: Map<string, HistorySource>) => Promise<unknown>) =>
        scan(new Map([['fork', source]]))
    }
    const client = workbenchHistory(tasks as unknown as TaskService)
    await expect(client.listAllThreads({})).resolves.toEqual([row])
    expect(readThread).toHaveBeenCalledExactlyOnceWith('fork', { includeTurns: false })
    listAllThreads.mockResolvedValueOnce([row])
    await expect(client.listAllThreads({})).resolves.toEqual([])
    await expect(client.listAllThreads({ archived: true })).resolves.toEqual([])
    expect(readThread).toHaveBeenCalledTimes(1)
    expect(listTurns).not.toHaveBeenCalled()
    const untitled = { ...row, preview: '' }
    listAllThreads.mockResolvedValueOnce([{ id: row.id, forkedFromId: null }])
    readThread.mockResolvedValueOnce(untitled)
    await expect(client.listAllThreads({ archived: true })).resolves.toEqual([
      { ...untitled, turns: [{ id: 'first' }] }
    ])
    expect(listTurns).toHaveBeenCalledExactlyOnceWith('fork', {
      limit: 1,
      sortDirection: 'asc',
      itemsView: 'full'
    })
    listTurns.mockResolvedValueOnce({ data: [], nextCursor: 'previous' }).mockResolvedValueOnce({
      data: [{ items: [{ type: 'agentMessage', text: '继承的旧消息' }] }]
    })
    await expect(client.searchConversations!('旧消息')).resolves.toEqual({
      matches: [{ conversationId: 'fork', snippet: '继承的旧消息' }],
      failedCount: 0
    })
    listAllThreads.mockResolvedValueOnce([row])
    await expect(client.searchConversations!('旧消息')).resolves.toEqual({
      matches: [],
      failedCount: 0
    })
    expect(listTurns).toHaveBeenCalledTimes(3)
    readThread.mockResolvedValueOnce({ ...row, forkedFromId: 'foreign' })
    const onUnavailable = vi.fn()
    await expect(client.listAllThreads({ onUnavailable })).resolves.toEqual([])
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith('fork')
  })

  it('checks cold link archive status only in the requested source', async () => {
    const list = vi.fn(async (id: string) => [{ id }])
    const client = history(['one', 'two'], vi.fn(), list)
    await expect(client.isThreadArchived!('two')).resolves.toBe(true)
    expect(list.mock.calls).toEqual([['two', { archived: true, modelProviders: [] }]])
  })

  it('searches each owned ID once and only returns its own active hit, preserving partial failures', async () => {
    const search = vi.fn(async (id: string) => {
      if (id === 'unavailable') throw new Error('private-path')
      return {
        threadId: id === 'other' ? 'not-owned' : id,
        archived: id === 'hidden',
        snippet: '旧消息'
      }
    })
    const client = history(['current', 'other', 'current', 'hidden', 'unavailable'], search)
    await expect(client.searchConversations!('旧')).resolves.toEqual({
      matches: [{ conversationId: 'current', snippet: '旧消息' }],
      failedCount: 1
    })
    expect(search).toHaveBeenCalledTimes(4)
  })

  it('bounds combined concurrency and stops issuing requests for replaced terms', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let count = 0
    let peak = 0
    const search = vi.fn(async (threadId: string, query: string) => {
      peak = Math.max(++count, peak)
      if (query === 'old') await gate
      count--
      return { threadId, archived: false, snippet: query }
    })
    const client = history(['a', 'b', 'c', 'd', 'e'], search)
    const controller = new AbortController()
    const old = client.searchConversations!('old', controller.signal)
    await vi.waitFor(() => expect(search).toHaveBeenCalledTimes(3))
    controller.abort()
    const latest = client.searchConversations!('new')
    await Promise.resolve()
    release()
    await expect(old).resolves.toEqual({ matches: [], failedCount: 0 })
    expect((await latest).matches).toHaveLength(5)
    expect(peak).toBe(3)
    expect(search).toHaveBeenCalledTimes(8)
  })
})
