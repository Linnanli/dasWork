import { describe, expect, it, vi } from 'vitest'

import { ConversationApiService, type ConversationThreadClientLike } from './ConversationApiService'
import { ConversationLinks } from './ConversationWindows'
import {
  AppServerThreadClient,
  type AppServerHistoryClientLike,
  type AppServerThreadGoal,
  type AppServerThreadRow
} from './AppServerThreadClient'
import type { ProjectState } from '../../shared/projects/projectTypes'

const baseProjectState: ProjectState = {
  workspaceRootOptions: [],
  localProjects: {
    local: {
      id: 'local',
      kind: 'local',
      name: 'Desktop App',
      hostId: 'local',
      createdAt: '2026-06-30T00:00:00.000Z',
      updatedAt: '2026-06-30T00:00:00.000Z',
      writableRoots: ['/repo/desktop-app'],
      defaultCwd: '/repo/desktop-app'
    }
  },
  remoteProjects: [],
  projectOrder: ['local'],
  pinnedProjectIds: [],
  projectWritableRoots: { local: ['/repo/desktop-app'] },
  threadProjectAssignments: {
    'thread-local': { projectKind: 'local', projectId: 'local', cwd: '/repo/desktop-app' },
    'thread-path': {
      projectKind: 'local',
      projectId: 'path:/repo/cli',
      path: '/repo/cli',
      cwd: '/repo/cli'
    },
    'thread-quick': {
      projectKind: 'projectless',
      cwd: '/tmp/daswork/thread-quick',
      workspaceRoot: '/tmp/daswork/thread-quick',
      outputDirectory: '/tmp/daswork/thread-quick/out'
    }
  },
  threadWritableRoots: {},
  threadWorkspaceRootHints: { 'thread-path': ['/repo/cli'] },
  threadProjectlessOutputDirectories: { 'thread-quick': '/tmp/daswork/thread-quick' },
  projectlessThreadIds: ['thread-quick'],
  projectlessHints: {
    'thread-quick': { workspaceRoot: null, outputDirectory: '/tmp/daswork/thread-quick' }
  }
}

function createClient(): ConversationThreadClientLike {
  return {
    listThreads: vi.fn(async () => [
      {
        id: 'thread-local',
        title: 'Local project thread',
        preview: 'Local project thread',
        createdAt: '2026-06-30T01:00:00.000Z',
        updatedAt: '2026-06-30T01:05:00.000Z',
        archived: false,
        running: false,
        cwd: '/repo/desktop-app'
      },
      {
        id: 'thread-path',
        title: 'Path workspace thread',
        preview: 'Path workspace thread',
        createdAt: '2026-06-30T02:00:00.000Z',
        updatedAt: '2026-06-30T02:05:00.000Z',
        archived: false,
        running: true,
        cwd: '/repo/cli'
      },
      {
        id: 'thread-quick',
        title: null,
        preview: 'Scratch prompt',
        createdAt: '2026-06-30T03:00:00.000Z',
        updatedAt: '2026-06-30T03:05:00.000Z',
        archived: false,
        running: false,
        cwd: '/tmp/daswork/thread-quick'
      }
    ]),
    readThread: vi.fn(),
    readThreadWithFullTurns: vi.fn(),
    archiveThread: vi.fn(async () => undefined),
    unarchiveThread: vi.fn(async () => undefined),
    renameThread: vi.fn(async () => undefined)
  }
}

describe('ConversationApiService', () => {
  it('keeps archives separate and opens them without changing the live recovery state', async () => {
    const threadClient = createClient()
    const archived = {
      id: 'thread-local',
      title: 'Older',
      preview: '',
      archived: true,
      running: false,
      cwd: '/repo/desktop-app',
      branch: 'topic',
      source: 'cli'
    }
    const readExecutionRecovery = vi.fn()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      readExecutionRecovery
    })
    const active = await service.getConversationList()
    expect(threadClient.listThreads).toHaveBeenCalledTimes(1)
    expect(threadClient.listThreads).toHaveBeenCalledWith(
      expect.objectContaining({ includeArchived: false })
    )
    vi.mocked(threadClient.listThreads).mockResolvedValueOnce([archived])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValueOnce(archived)
    await expect(service.getArchivedConversations()).resolves.toMatchObject({
      archivedConversationIds: ['thread-local'],
      conversations: [
        {
          id: 'thread-local',
          archived: true,
          branch: 'topic',
          source: 'cli',
          projectAssignment: { projectId: 'local' }
        }
      ]
    })
    await expect(
      service.openConversation({ conversationId: 'thread-local', readOnly: true })
    ).resolves.toMatchObject({ archived: true })
    expect(threadClient.listThreads).toHaveBeenCalledTimes(2)
    expect(threadClient.listThreads).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeArchived: true })
    )
    expect(service.getConversationSnapshot()).toBe(active)
    expect(readExecutionRecovery).not.toHaveBeenCalled()
    expect(threadClient.unarchiveThread).not.toHaveBeenCalled()
  })

  it('returns one result per archived ID, preserves partial failures, cleans each workspace and refreshes once', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.archiveThread).mockImplementation(async (id) => {
      if (id === 'denied') throw new Error('private-path')
    })
    const cleanup = vi.fn(async (id: string) => {
      if (id === 'cleanup') throw new Error('private-path')
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      isConversationRunning: (id) => id === 'running',
      onConversationArchived: cleanup
    })
    const result = await service.archiveConversations([
      'first',
      'running',
      'denied',
      'first',
      'cleanup'
    ])
    expect(result.results).toEqual([
      { conversationId: 'first', success: true },
      { conversationId: 'running', success: false, error: expect.stringContaining('运行') },
      { conversationId: 'denied', success: false, error: expect.stringContaining('归档') },
      { conversationId: 'cleanup', success: true, error: expect.stringContaining('清理') }
    ])
    expect(result.state).toBe(service.getConversationSnapshot())
    expect(result.state.archivedConversationIds).toEqual(['first', 'cleanup'])
    expect(threadClient.archiveThread).toHaveBeenCalledTimes(3)
    expect(cleanup.mock.calls).toEqual([['first'], ['cleanup']])
    expect(threadClient.listThreads).toHaveBeenCalledTimes(1)
  })

  it('projects healthy rows during partial failures and retries each source', async () => {
    const threadClient = createClient()
    const [one, two] = await threadClient.listThreads({ includeArchived: false })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    vi.mocked(threadClient.listThreads).mockImplementation(
      async ({ includeArchived, onUnavailable }) => {
        onUnavailable?.(two.id)
        return [{ ...one, archived: includeArchived }]
      }
    )
    const partial = await service.getConversationList()
    expect(partial).toMatchObject({
      loaded: true,
      error: expect.stringContaining('1 个会话'),
      conversations: [{ id: one.id }]
    })
    await expect(service.getArchivedConversations()).resolves.toMatchObject({
      conversations: [{ id: one.id, archived: true }],
      error: expect.stringContaining('1 个会话')
    })
    expect(service.getConversationSnapshot()).toBe(partial)
    vi.mocked(threadClient.listThreads).mockResolvedValueOnce([one, two])
    expect((await service.refreshConversationList()).error).toBeUndefined()
    // Preserve only the last known row of the source that actually failed.
    expect((await service.refreshConversationList()).conversations.map(({ id }) => id)).toEqual([
      one.id,
      two.id
    ])
    vi.mocked(threadClient.listThreads).mockResolvedValueOnce([one])
    expect((await service.refreshConversationList()).conversations.map(({ id }) => id)).toEqual([
      one.id
    ])
  })

  it('retains confirmed archive IDs through stale lists, project changes and failed refreshes', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    const conversationId = 'thread-local'
    const initial = await service.getConversationList()
    expect(initial.conversations.some((row) => row.id === conversationId)).toBe(true)
    const state = await service.archiveConversation({ conversationId })
    expect(state.archivedConversationIds).toEqual([conversationId])
    expect(state.conversations.some((row) => row.id === conversationId)).toBe(false)
    vi.mocked(threadClient.listThreads).mockRejectedValueOnce(new Error('offline'))
    const another = await service.archiveConversation({ conversationId: 'thread-quick' })
    expect(another.archivedConversationIds).toEqual([conversationId, 'thread-quick'])
    expect(another.conversations.map((row) => row.id)).toEqual(['thread-path'])
    expect(service.applyProjectState(baseProjectState).archivedConversationIds).toEqual([
      conversationId,
      'thread-quick'
    ])
    service.discardDeletedConversations(['thread-quick'])
    expect(service.getConversationSnapshot().archivedConversationIds).toEqual([conversationId])
    const before = service.getConversationSnapshot().revision!
    service.discardDeletedConversations([conversationId, 'thread-path'])
    expect(service.getConversationSnapshot()).toMatchObject({
      archiveReloadRevision: before + 1,
      archivedConversationIds: [],
      conversations: []
    })
  })

  it('refuses a still-readable archived link on both warm and cold open, then allows restore', async () => {
    const threadClient = createClient()
    const [row] = await threadClient.listThreads({ includeArchived: false })
    const createService = (): ConversationApiService =>
      new ConversationApiService({
        threadClient,
        projectStore: { getState: async () => baseProjectState }
      })
    const service = createService()
    vi.mocked(threadClient.readThread).mockResolvedValue(row)
    const links = new ConversationLinks('account', (id) => service.readLinkTarget(id))
    const url = await links.forTarget({ conversationId: row.id })
    await service.archiveConversation({ conversationId: row.id })
    await expect(links.resolve(url)).resolves.toEqual({ kind: 'unavailable' })
    const cold = createService()
    vi.mocked(threadClient.readThread).mockResolvedValue({ ...row, archived: true })
    const coldLinks = new ConversationLinks('account', (id) => cold.readLinkTarget(id))
    await expect(coldLinks.resolve(url)).resolves.toEqual({ kind: 'unavailable' })
    await expect(coldLinks.forTarget({ conversationId: row.id })).rejects.toThrow('会话已失效')
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({ ...row, archived: true })
    await expect(cold.openConversation({ conversationId: row.id })).rejects.toThrow('已归档')
    await expect(
      cold.openConversation({ conversationId: row.id, readOnly: true })
    ).resolves.toMatchObject({ archived: true })
    await cold.unarchiveConversation({ conversationId: row.id })
    vi.mocked(threadClient.readThread).mockResolvedValue(row)
    await expect(coldLinks.resolve(url)).resolves.toEqual({ kind: 'open', conversationId: row.id })
  })

  it('uses a confirmed read for a restored row if listing lags or another source fails', async () => {
    const threadClient = createClient()
    const [row] = await threadClient.listThreads({ includeArchived: false })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    await service.archiveConversation({ conversationId: row.id })
    vi.mocked(threadClient.listThreads).mockImplementationOnce(async ({ onUnavailable }) => {
      onUnavailable?.('busy')
      return []
    })
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValueOnce(row)
    const restored = await service.unarchiveConversation({ conversationId: row.id })
    expect(restored).toMatchObject({
      conversations: [{ id: row.id, archived: false }],
      archivedConversationIds: [],
      error: expect.stringContaining('1 个会话')
    })
  })

  it('does not undo a sibling restore while an earlier batch is still cleaning up', async () => {
    const threadClient = createClient()
    const cleanup = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      onConversationArchived: async () => {
        started.resolve()
        await cleanup.promise
      }
    })
    const conversationId = 'thread-local'
    const archiving = service.archiveConversation({ conversationId })
    await started.promise
    const restored = await service.unarchiveConversation({ conversationId })
    cleanup.resolve()
    const final = await archiving
    expect(restored.archivedConversationIds).toEqual([])
    expect(final.archivedConversationIds).toEqual([])
    expect(final.conversations.some((row) => row.id === conversationId)).toBe(true)
  })

  it('still returns other active rows if the restored source cannot yet be confirmed', async () => {
    const threadClient = createClient()
    const [one, two] = await threadClient.listThreads({ includeArchived: false })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    vi.mocked(threadClient.listThreads).mockImplementationOnce(async ({ onUnavailable }) => {
      onUnavailable?.(one.id)
      return [two]
    })
    vi.mocked(threadClient.readThreadWithFullTurns).mockRejectedValueOnce(new Error('private path'))
    const state = await service.unarchiveConversation({ conversationId: one.id })
    expect(state.conversations.map(({ id }) => id)).toEqual([two.id])
    expect(state.error).toContain('暂时无法加载')
    expect(state.error).not.toContain('private path')
  })

  it('drops late list results after a newer action has committed', async () => {
    const threadClient = createClient()
    let finish!: (rows: AppServerThreadRow[]) => void
    vi.mocked(threadClient.listThreads).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    const old = service.refreshConversationList()
    const latest = await service.renameConversation({
      conversationId: 'thread-local',
      title: 'new'
    })
    finish([])
    expect(await old).toBe(latest)
    expect(service.getConversationSnapshot()).toBe(latest)
    expect(latest.conversations.length).toBeGreaterThan(0)
  })

  it('cancels stale searches per window and when the account closes', async () => {
    const threadClient = createClient()
    const signals: AbortSignal[] = []
    let finish!: () => void
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    threadClient.searchConversations = async (query, signal) => {
      signals.push(signal!)
      await gate
      return { matches: [{ conversationId: query }], failedCount: 0 }
    }
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    const account = new AbortController()
    const first = service.searchConversations(1, 'first')
    const second = service.searchConversations(2, 'second')
    const latest = service.searchConversations(1, 'latest')
    const closed = service.searchConversations(3, 'closed', account.signal)
    account.abort()
    await service.searchConversations(2, '')
    expect(signals.map((s) => s.aborted)).toEqual([true, true, false, true])
    finish()
    const empty = { matches: [], failedCount: 0 }
    expect(await Promise.all([first, second, latest, closed])).toEqual([
      empty,
      empty,
      { matches: [{ conversationId: 'latest' }], failedCount: 0 },
      empty
    ])
  })

  it('includes Main business recovery with history and performs no native turn or stop', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: 'Original',
      messages: []
    } as unknown as AppServerThreadRow)
    const executionRecovery = {
      phase: 'UNKNOWN' as const,
      observation: 'CURRENT' as const,
      closure: null,
      credentialCleanup: null,
      upstreamStopState: 'UNKNOWN' as const,
      costSettlementState: 'UNKNOWN' as const
    }
    const readExecutionRecovery = vi.fn().mockResolvedValue(executionRecovery)
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      readExecutionRecovery
    })
    expect(await service.openConversation({ conversationId: 'thread-local' })).toMatchObject({
      threadId: 'thread-local',
      executionRecovery
    })
    expect(readExecutionRecovery).toHaveBeenCalledWith('thread-local')
    expect(threadClient.archiveThread).not.toHaveBeenCalled()
  })
  it('deduplicates the initial load and then serves the snapshot without another list request', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    expect(service.getConversationSnapshot().loaded).toBe(false)
    const first = service.ensureConversationListLoaded()
    const second = service.ensureConversationListLoaded()
    const sidebarLoad = service.getConversationList()

    expect(first).toBe(second)
    await Promise.all([first, second, sidebarLoad])
    expect(service.getConversationSnapshot().loaded).toBe(true)
    await service.ensureConversationListLoaded()
    expect(threadClient.listThreads).toHaveBeenCalledTimes(1)
  })

  it('reprojects the loaded snapshot for project-state changes without listing threads again', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })
    await service.refreshConversationList()
    vi.mocked(threadClient.listThreads).mockClear()

    const state = service.applyProjectState({
      ...baseProjectState,
      threadProjectAssignments: {
        ...baseProjectState.threadProjectAssignments,
        'thread-local': {
          projectKind: 'projectless',
          cwd: null,
          workspaceRoot: null,
          outputDirectory: null
        }
      }
    })

    expect(state.conversations.find(({ id }) => id === 'thread-local')?.projectAssignment).toEqual({
      projectKind: 'projectless',
      cwd: null,
      workspaceRoot: null,
      outputDirectory: null
    })
    expect(threadClient.listThreads).not.toHaveBeenCalled()
  })

  it('joins app-server thread rows with project assignments', async () => {
    const service = new ConversationApiService({
      threadClient: createClient(),
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(service.getConversationList()).resolves.toMatchObject({
      loaded: true,
      error: undefined,
      archivedConversationIds: [],
      conversations: [
        {
          id: 'thread-local',
          threadId: 'thread-local',
          title: 'Local project thread',
          projectAssignment: { projectKind: 'local', projectId: 'local' },
          cwd: '/repo/desktop-app'
        },
        {
          id: 'thread-path',
          threadId: 'thread-path',
          title: 'Path workspace thread',
          projectAssignment: {
            projectKind: 'local',
            projectId: 'path:/repo/cli',
            path: '/repo/cli'
          },
          running: true
        },
        {
          id: 'thread-quick',
          threadId: 'thread-quick',
          title: null,
          projectAssignment: { projectKind: 'projectless' },
          cwd: '/tmp/daswork/thread-quick'
        }
      ]
    })
  })

  it('refreshes after archive, unarchive, and rename actions', async () => {
    const threadClient = createClient()
    const onConversationArchived = vi.fn()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      onConversationArchived
    })

    await service.archiveConversation({ conversationId: 'thread-local' })
    await service.unarchiveConversation({ conversationId: 'thread-local' })
    await service.renameConversation({ conversationId: 'thread-local', title: 'New name' })

    expect(threadClient.archiveThread).toHaveBeenCalledWith('thread-local')
    expect(onConversationArchived).toHaveBeenCalledWith('thread-local')
    expect(threadClient.unarchiveThread).toHaveBeenCalledWith('thread-local')
    expect(threadClient.renameThread).toHaveBeenCalledWith('thread-local', 'New name')
    expect(threadClient.listThreads).toHaveBeenCalledTimes(3)
  })

  it('ensures a just-finished app-server thread is visible when thread/list lags', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-fresh',
      title: null,
      preview: '',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      turns: [
        {
          id: 'turn-fresh',
          items: [
            {
              id: 'user-fresh',
              type: 'userMessage',
              clientId: null,
              content: [{ type: 'text', text: 'Fresh sidebar prompt', text_elements: [] }]
            }
          ],
          itemsView: 'full',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(
      service.refreshConversationList({ ensureThreadIds: ['thread-fresh'] })
    ).resolves.toMatchObject({
      loaded: true,
      conversations: [
        {
          id: 'thread-fresh',
          threadId: 'thread-fresh',
          title: 'Fresh sidebar prompt',
          cwd: '/repo/desktop-app'
        }
      ]
    })
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-fresh')
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('publishes an observed started thread without waiting for thread/list', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: {
        getState: async () => ({
          ...baseProjectState,
          threadProjectAssignments: {
            ...baseProjectState.threadProjectAssignments,
            'thread-prestarted': {
              projectKind: 'local',
              projectId: 'local',
              cwd: '/repo/desktop-app'
            }
          }
        })
      }
    })

    await expect(
      service.observeStartedThread({
        threadId: 'thread-prestarted',
        title: '你好,你是什么模型?',
        cwd: '/repo/desktop-app',
        createdAt: '2026-06-30T04:00:00.000Z',
        updatedAt: '2026-06-30T04:00:00.000Z'
      })
    ).resolves.toMatchObject({
      loaded: true,
      error: undefined,
      conversations: [
        {
          id: 'thread-prestarted',
          threadId: 'thread-prestarted',
          title: '你好,你是什么模型?',
          projectAssignment: { projectKind: 'local', projectId: 'local' },
          cwd: '/repo/desktop-app',
          running: true
        }
      ]
    })
    expect(threadClient.listThreads).not.toHaveBeenCalled()
    expect(threadClient.readThreadWithFullTurns).not.toHaveBeenCalled()
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('publishes an immediate observed started snapshot without reading stores', () => {
    const threadClient = createClient()
    const projectStore = { getState: vi.fn(async () => baseProjectState) }
    const service = new ConversationApiService({
      threadClient,
      projectStore
    })

    expect(
      service.observeStartedThreadSnapshot({
        threadId: 'thread-prestarted',
        originConversationId: 'local-chat-1',
        title: '你好,你是什么模型?',
        cwd: '/repo/desktop-app',
        createdAt: '2026-06-30T04:00:00.000Z',
        updatedAt: '2026-06-30T04:00:00.000Z',
        projectAssignment: {
          projectKind: 'local',
          projectId: 'local',
          cwd: '/repo/desktop-app'
        }
      })
    ).toMatchObject({
      loaded: true,
      error: undefined,
      conversations: [
        {
          id: 'thread-prestarted',
          threadId: 'thread-prestarted',
          originConversationId: 'local-chat-1',
          title: '你好,你是什么模型?',
          cwd: '/repo/desktop-app',
          projectAssignment: { projectKind: 'local', projectId: 'local' },
          running: true
        }
      ]
    })
    expect(projectStore.getState).not.toHaveBeenCalled()
    expect(threadClient.listThreads).not.toHaveBeenCalled()
    expect(threadClient.readThreadWithFullTurns).not.toHaveBeenCalled()
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('publishes the origin once when the authoritative list arrives before the started snapshot', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([
      {
        id: 'thread-prestarted',
        title: 'Authoritative title',
        preview: 'Authoritative title',
        createdAt: '2026-06-30T04:00:00.000Z',
        updatedAt: '2026-06-30T04:00:00.000Z',
        archived: false,
        running: true,
        cwd: '/repo/desktop-app'
      }
    ])
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.refreshConversationList()

    expect(
      service.observeStartedThreadSnapshot({
        threadId: 'thread-prestarted',
        originConversationId: 'local-chat-1',
        projectAssignment: {
          projectKind: 'local',
          projectId: 'local',
          cwd: '/repo/desktop-app'
        }
      })
    ).toMatchObject({
      conversations: [
        {
          id: 'thread-prestarted',
          originConversationId: 'local-chat-1',
          projectAssignment: { projectKind: 'local', projectId: 'local' }
        }
      ]
    })

    const refreshedState = await service.refreshConversationList()
    expect(refreshedState.conversations[0]).not.toHaveProperty('originConversationId')
  })

  it('surfaces an observed started thread before thread/read history is available', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockRejectedValue(
      new Error('history not ready')
    )
    const service = new ConversationApiService({
      threadClient,
      projectStore: {
        getState: async () => ({
          ...baseProjectState,
          threadProjectAssignments: {
            ...baseProjectState.threadProjectAssignments,
            'thread-prestarted': {
              projectKind: 'local',
              projectId: 'local',
              cwd: '/repo/desktop-app'
            }
          }
        })
      }
    })

    await service.observeStartedThread({
      threadId: 'thread-prestarted',
      title: '你好,你是什么模型?',
      cwd: '/repo/desktop-app',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:00:00.000Z'
    })

    await expect(
      service.refreshConversationList({ ensureThreadIds: ['thread-prestarted'] })
    ).resolves.toMatchObject({
      loaded: true,
      error: undefined,
      conversations: [
        {
          id: 'thread-prestarted',
          threadId: 'thread-prestarted',
          title: '你好,你是什么模型?',
          projectAssignment: { projectKind: 'local', projectId: 'local' },
          cwd: '/repo/desktop-app',
          running: true
        }
      ]
    })
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-prestarted')
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('reconciles an observed started thread with authoritative thread/read data', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-prestarted',
      title: null,
      preview: '',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      turns: [
        {
          id: 'turn-prestarted',
          items: [
            {
              id: 'user-prestarted',
              type: 'userMessage',
              clientId: null,
              content: [{ type: 'text', text: 'Authoritative prompt', text_elements: [] }]
            }
          ],
          itemsView: 'full',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.observeStartedThread({
      threadId: 'thread-prestarted',
      title: 'Optimistic prompt',
      cwd: '/repo/desktop-app',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:00:00.000Z'
    })

    await expect(
      service.refreshConversationList({ ensureThreadIds: ['thread-prestarted'] })
    ).resolves.toMatchObject({
      loaded: true,
      error: undefined,
      conversations: [
        {
          id: 'thread-prestarted',
          threadId: 'thread-prestarted',
          title: 'Authoritative prompt',
          running: false,
          cwd: '/repo/desktop-app'
        }
      ]
    })
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-prestarted')
  })

  it('keeps the bound request title while an interrupted thread only has the New Chat placeholder', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([
      {
        id: 'thread-prestarted',
        title: 'New Chat',
        preview: '',
        createdAt: '2026-06-30T04:00:00.000Z',
        updatedAt: '2026-06-30T04:05:00.000Z',
        archived: false,
        running: false,
        cwd: '/repo/desktop-app'
      }
    ])
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.observeStartedThread({
      threadId: 'thread-prestarted',
      title: 'Interrupted desktop test request',
      cwd: '/repo/desktop-app'
    })

    await expect(service.refreshConversationList()).resolves.toMatchObject({
      conversations: [
        {
          id: 'thread-prestarted',
          title: 'Interrupted desktop test request',
          running: false
        }
      ]
    })
  })

  it('replaces the bound request title once app-server supplies a real title', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([
      {
        id: 'thread-prestarted',
        title: 'Persisted app-server title',
        preview: 'Persisted app-server title',
        createdAt: '2026-06-30T04:00:00.000Z',
        updatedAt: '2026-06-30T04:05:00.000Z',
        archived: false,
        running: false,
        cwd: '/repo/desktop-app'
      }
    ])
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.observeStartedThread({
      threadId: 'thread-prestarted',
      title: 'Original desktop request',
      cwd: '/repo/desktop-app'
    })

    await expect(service.refreshConversationList()).resolves.toMatchObject({
      conversations: [{ id: 'thread-prestarted', title: 'Persisted app-server title' }]
    })
  })

  it('can discard an unconfirmed observed started thread', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.observeStartedThread({
      threadId: 'thread-prestarted',
      title: 'Optimistic prompt',
      cwd: '/repo/desktop-app',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:00:00.000Z'
    })

    await expect(
      service.discardStartedThreadObservation('thread-prestarted')
    ).resolves.toMatchObject({
      loaded: true,
      error: undefined,
      conversations: []
    })
    expect(threadClient.listThreads).not.toHaveBeenCalled()
    expect(threadClient.readThreadWithFullTurns).not.toHaveBeenCalled()
  })

  it('uses provider user input formatting for skill and mention sidebar titles', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-skill',
      title: null,
      preview: '',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      turns: [
        {
          id: 'turn-skill',
          items: [
            {
              id: 'user-skill',
              type: 'userMessage',
              clientId: null,
              content: [
                { type: 'skill', name: 'review', path: '/repo/.codex/skills/review/SKILL.md' },
                { type: 'mention', name: 'thread-123', path: 'codex://thread/thread-123' }
              ]
            }
          ],
          itemsView: 'full',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(
      service.refreshConversationList({ ensureThreadIds: ['thread-skill'] })
    ).resolves.toMatchObject({
      loaded: true,
      conversations: [
        {
          id: 'thread-skill',
          title: '$review\n@thread-123'
        }
      ]
    })
  })

  it('keeps an app-server-read confirmed thread visible when thread/list continues to lag', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-fresh',
      title: null,
      preview: '',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      turns: [
        {
          id: 'turn-fresh',
          items: [
            {
              id: 'user-fresh',
              type: 'userMessage',
              clientId: null,
              content: [{ type: 'text', text: 'Fresh sidebar prompt', text_elements: [] }]
            }
          ],
          itemsView: 'full',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.refreshConversationList({ ensureThreadIds: ['thread-fresh'] })
    vi.mocked(threadClient.readThreadWithFullTurns).mockClear()

    const state = await service.getConversationList()
    expect(state.conversations).toMatchObject([
      {
        id: 'thread-fresh',
        title: 'Fresh sidebar prompt',
        running: false
      }
    ])
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-fresh')
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('propagates thread/list failures during convergence checks', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockRejectedValueOnce(new Error('thread/list failed'))
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(service.hasThreadInList('thread-local')).rejects.toThrow('thread/list failed')
  })

  it('does not reinsert a stale row after archive when thread/read can still return it', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads)
      .mockResolvedValueOnce([
        {
          id: 'thread-local',
          title: 'Initial sidebar prompt',
          preview: 'Initial sidebar prompt',
          createdAt: '2026-06-30T04:00:00.000Z',
          updatedAt: '2026-06-30T04:05:00.000Z',
          archived: false,
          running: false,
          cwd: '/repo/desktop-app'
        }
      ])
      .mockResolvedValueOnce([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: null,
      preview: '',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: true,
      running: false,
      cwd: '/repo/desktop-app',
      turns: [
        {
          id: 'turn-local',
          items: [
            {
              id: 'user-local',
              type: 'userMessage',
              clientId: null,
              content: [{ type: 'text', text: 'Reloaded sidebar prompt', text_elements: [] }]
            }
          ],
          itemsView: 'full',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await service.refreshConversationList()

    await expect(service.archiveConversation({ conversationId: 'thread-local' })).resolves.toEqual({
      revision: expect.any(Number),
      archiveReloadRevision: expect.any(Number),
      loaded: true,
      conversations: [],
      archivedConversationIds: ['thread-local'],
      error: undefined
    })
    expect(threadClient.archiveThread).toHaveBeenCalledWith('thread-local')
    expect(threadClient.readThreadWithFullTurns).not.toHaveBeenCalled()
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('opens historical conversations with provider-rendered tool parts intact', async () => {
    const threadClient = createClient()
    const messages: NonNullable<AppServerThreadRow['messages']> = [
      {
        id: 'turn-1:assistant',
        role: 'assistant',
        parts: [
          {
            type: 'dynamic-tool',
            toolName: 'codex_sub_agent_activity',
            toolCallId: 'subagent-1',
            state: 'output-available',
            input: {
              kind: 'started',
              agentThreadId: 'agent-thread',
              agentPath: '/repo/desktop-app'
            },
            output: { item: { id: 'subagent-1', type: 'subAgentActivity' } },
            providerExecuted: true
          }
        ]
      }
    ]
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: 'History with tools',
      preview: 'History with tools',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      messages
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(
      service.openConversation({ conversationId: 'thread-local' })
    ).resolves.toMatchObject({
      conversationId: 'thread-local',
      threadId: 'thread-local',
      title: 'History with tools',
      historyRevision: '2026-06-30T04:05:00.000Z',
      messages
    })
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-local')
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('returns local history images as app media URLs without embedding file bytes', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: 'History with image',
      preview: 'History with image',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      messages: [
        {
          id: 'user-image',
          role: 'user',
          parts: [
            {
              type: 'file',
              mediaType: 'image/png',
              url: 'file:///tmp/codex-clipboard.png'
            }
          ]
        }
      ]
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    const opened = await service.openConversation({ conversationId: 'thread-local' })

    expect(opened.messages[0]!.parts[0]).toMatchObject({
      type: 'file',
      mediaType: 'image/png',
      url: 'app://fs/@fs/tmp/codex-clipboard.png'
    })
    expect(JSON.stringify(opened.messages)).not.toContain('file:')
    expect(JSON.stringify(opened.messages)).not.toContain('base64')
  })

  it('reads history immediately while a renderer can reattach to the live turn', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: 'Completed after reconnect',
      preview: 'Completed after reconnect',
      createdAt: '2026-06-30T04:00:00.000Z',
      updatedAt: '2026-06-30T04:05:00.000Z',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      messages: []
    })
    const waitForConversationSettlement = vi.fn(() => Promise.resolve())
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState },
      waitForConversationSettlement
    })

    const opened = await service.openConversation({ conversationId: 'thread-local' })

    expect(waitForConversationSettlement).not.toHaveBeenCalled()
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-local')
    expect(opened.title).toBe('Completed after reconnect')
  })

  it('uses only the full app-server history when opening a settled conversation', async () => {
    const threadClient = createClient()
    const appServerThread: AppServerThreadRow = {
      id: 'thread-local',
      title: 'App-server history',
      preview: 'App-server history',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      messages: [
        {
          id: 'app-server-message',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Returned by app-server.' }]
        }
      ]
    }
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue(appServerThread)
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(
      service.openConversation({ conversationId: 'thread-local' })
    ).resolves.toMatchObject({
      messages: appServerThread.messages
    })
  })

  it('keeps normal conversation hydration available when Goals are disabled', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.readThreadWithFullTurns).mockResolvedValue({
      id: 'thread-local',
      title: 'Goal capability',
      preview: 'Goal capability',
      archived: false,
      running: false,
      cwd: '/repo/desktop-app',
      messages: []
    })
    threadClient.getThreadGoal = vi.fn(async () => {
      throw new Error('goals feature is disabled')
    })
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    await expect(
      service.openConversation({ conversationId: 'thread-local' })
    ).resolves.toMatchObject({
      threadGoalResult: { status: 'unsupported', message: '当前 Codex 服务未启用任务目标' },
      messages: []
    })
    expect(threadClient.getThreadGoal).toHaveBeenCalledWith('thread-local')
  })

  describe('Goal reads through the history adapter', () => {
    const goal: AppServerThreadGoal = {
      threadId: 'thread-local',
      objective: 'Read the saved Goal',
      status: 'active',
      tokenBudget: null,
      tokensUsed: 42,
      timeUsedSeconds: 3,
      createdAt: 1782777600,
      updatedAt: 1782777900
    }

    function createGoalReader(getThreadGoal?: AppServerHistoryClientLike['getThreadGoal']): {
      service: ConversationApiService
      historyClient: AppServerHistoryClientLike
    } {
      const thread = {
        id: 'thread-local',
        name: 'Saved conversation',
        preview: 'Saved conversation',
        createdAt: 1782777600,
        updatedAt: 1782777900,
        status: { type: 'idle' },
        cwd: '/repo/desktop-app',
        turns: []
      }
      const historyClient: AppServerHistoryClientLike = {
        listAllThreads: vi.fn(async () => [thread]),
        readThread: vi.fn(async () => thread),
        listTurns: vi.fn(async () => ({ data: [], nextCursor: null })),
        archiveThread: vi.fn(async () => undefined),
        unarchiveThread: vi.fn(async () => undefined),
        renameThread: vi.fn(async () => undefined),
        ...(getThreadGoal ? { getThreadGoal } : {})
      }
      return {
        historyClient,
        service: new ConversationApiService({
          threadClient: new AppServerThreadClient({ historyClient }),
          projectStore: { getState: async () => baseProjectState }
        })
      }
    }

    it.each([
      { name: 'saved Goal', value: goal },
      { name: 'empty Goal', value: null }
    ])('loads $name without a feature catalog on either read path', async ({ value }) => {
      const getThreadGoal = vi.fn(async () => value)
      const { service, historyClient } = createGoalReader(getThreadGoal)
      expect(historyClient).not.toHaveProperty('listExperimentalFeatures')

      await expect(service.getConversationGoal('thread-local')).resolves.toEqual({
        status: 'loaded',
        goal: value
      })
      await expect(
        service.openConversation({ conversationId: 'thread-local' })
      ).resolves.toMatchObject({
        threadGoalResult: { status: 'loaded', goal: value },
        messages: []
      })
      expect(getThreadGoal.mock.calls).toEqual([['thread-local'], ['thread-local']])
    })

    it.each(['empty', 'disabled', 'error'] as const)(
      'ignores an available %s feature catalog',
      async (state) => {
        const getThreadGoal = vi.fn(async () => goal)
        const { service, historyClient } = createGoalReader(getThreadGoal)
        const listExperimentalFeatures = vi.fn(async () => {
          if (state === 'error') throw new Error('Feature catalog unavailable')
          return state === 'empty' ? [] : [{ name: 'goals', enabled: false }]
        })
        Object.assign(historyClient, { listExperimentalFeatures })

        await expect(service.getConversationGoal('thread-local')).resolves.toEqual({
          status: 'loaded',
          goal
        })
        await expect(
          service.openConversation({ conversationId: 'thread-local' })
        ).resolves.toMatchObject({
          threadGoalResult: { status: 'loaded', goal }
        })
        expect(listExperimentalFeatures).not.toHaveBeenCalled()
        expect(getThreadGoal).toHaveBeenCalledTimes(2)
      }
    )

    it.each([
      {
        error: 'Thread goals are not supported by this app-server',
        status: 'unsupported',
        message: '当前 Codex 服务不支持任务目标'
      },
      {
        error: 'Method not found',
        status: 'unsupported',
        message: '当前 Codex 服务不支持任务目标'
      },
      {
        error: 'goals feature is disabled',
        status: 'unsupported',
        message: '当前 Codex 服务未启用任务目标'
      },
      { error: 'Request timed out', status: 'error', message: '无法读取已保存的任务目标' },
      { error: 'AUTH_CHANGED', status: 'error', message: '无法读取已保存的任务目标' },
      { error: 'NOT_FOUND', status: 'error', message: '无法读取已保存的任务目标' }
    ])(
      'classifies $error without blocking conversation hydration',
      async ({ error, status, message }) => {
        const { service } = createGoalReader(
          vi.fn(async () => {
            throw new Error(error)
          })
        )
        const expected = { status, message }

        await expect(service.getConversationGoal('thread-local')).resolves.toEqual(expected)
        await expect(
          service.openConversation({ conversationId: 'thread-local' })
        ).resolves.toMatchObject({
          title: 'Saved conversation',
          messages: [],
          threadGoalResult: expected
        })
      }
    )

    it('reports a missing native Goal method as unsupported', async () => {
      const { service } = createGoalReader()
      await expect(service.getConversationGoal('thread-local')).resolves.toEqual({
        status: 'unsupported',
        message: '当前 Codex 服务不支持任务目标'
      })
    })

    it('reports a missing outer Goal method as unsupported', async () => {
      const service = new ConversationApiService({
        threadClient: createClient(),
        projectStore: { getState: async () => baseProjectState }
      })
      await expect(service.getConversationGoal('thread-local')).resolves.toEqual({
        status: 'unsupported',
        message: '当前 Codex 服务不支持任务目标'
      })
    })
  })

  it('does not preserve missing known threads without an explicit ensure request', async () => {
    const threadClient = createClient()
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    // First refresh populates lastState with thread-local
    await service.refreshConversationList()

    // Second refresh: thread/list is authoritative unless a caller explicitly awaits a thread.
    vi.mocked(threadClient.listThreads).mockResolvedValueOnce([])

    const state = await service.refreshConversationList()
    expect(state.conversations).toEqual([])
    expect(threadClient.readThreadWithFullTurns).not.toHaveBeenCalled()
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('surfaces read failures for explicitly ensured threads', async () => {
    const threadClient = createClient()
    vi.mocked(threadClient.listThreads).mockResolvedValue([])
    vi.mocked(threadClient.readThreadWithFullTurns).mockRejectedValue(
      new Error('thread read failed')
    )
    const service = new ConversationApiService({
      threadClient,
      projectStore: { getState: async () => baseProjectState }
    })

    const state = await service.refreshConversationList({ ensureThreadIds: ['thread-fresh'] })
    expect(state.conversations).toEqual([])
    expect(state.loaded).toBe(false)
    expect(state.error).toBe('thread read failed')
    expect(threadClient.readThreadWithFullTurns).toHaveBeenCalledWith('thread-fresh')
    expect(threadClient.readThread).not.toHaveBeenCalled()
  })

  it('commits section edits from two windows against the latest account state', async () => {
    const { ProjectStore } = await import('../projects/ProjectStore')
    const projectStore = ProjectStore.inMemory()
    const windows = [1, 2].map(
      () => new ConversationApiService({ threadClient: createClient(), projectStore })
    )
    const [a, b] = windows
    await Promise.all(windows.map((w) => w.getPreferences()))
    const first = { id: 'section:first', title: 'A', keys: ['chat:x'] }
    const second = { id: 'section:second', title: 'B', keys: ['chat:y'] }
    await b.setPreferences({ section: { type: 'create', ...second } })
    await a.setPreferences({ section: { type: 'create', ...first } })
    expect((await b.getPreferences()).sections?.map((s) => s.title)).toEqual(['B', 'A'])
    await Promise.all([
      b.setPreferences({
        section: { type: 'assign', id: first.id, keys: ['chat:y', 'chat:y'], before: 'chat:x' },
        collapse: { sectionId: 'projects', collapsed: true },
        pin: { keys: ['chat:1'], value: true }
      }),
      a.setPreferences({
        section: { type: 'rename', id: first.id, title: 'Renamed' },
        collapse: { sectionId: 'recent', collapsed: true },
        pin: { keys: ['chat:2'], value: true }
      })
    ])
    expect(await a.getPreferences()).toMatchObject({
      sections: [
        { title: 'B', items: [] },
        { title: 'Renamed', items: ['chat:y', 'chat:x'] }
      ],
      collapsedSectionIds: ['projects', 'recent'],
      pinned: ['chat:1', 'chat:2']
    })
    await b.setPreferences({ section: { type: 'remove', id: second.id } })
    await expect(
      a.setPreferences({ section: { type: 'rename', id: second.id, title: 'stale' } })
    ).rejects.toThrow('移除')
    expect((await b.getPreferences()).sections).toHaveLength(1)
  })

  it('keeps manual positions independent of pins, and rejects stale drags once sorting changes', async () => {
    const { ProjectStore } = await import('../projects/ProjectStore')
    const projectStore = ProjectStore.inMemory()
    const a = new ConversationApiService({ threadClient: createClient(), projectStore })
    const b = new ConversationApiService({ threadClient: createClient(), projectStore })
    const ids = ['chat:a', 'chat:b', 'chat:c']
    await a.setPreferences({ sortKey: 'manual', pin: { keys: ['chat:c'], value: true } })
    const reorder = { kind: 'chat' as const, ids, keys: ['chat:b'], before: 'chat:a' }
    await a.setPreferences({ reorder })
    await b.setPreferences({ sortKey: 'updated_at' })
    await expect(a.setPreferences({ reorder })).rejects.toThrow('手动排序')
    expect(await b.getPreferences()).toMatchObject({
      chatOrder: ['chat:b', 'chat:a', 'chat:c'],
      pinned: ['chat:c'],
      sortKey: 'updated_at'
    })
  })

  it('merges sidebar preferences with defaults', async () => {
    const { ProjectStore } = await import('../projects/ProjectStore')
    const service = new ConversationApiService({
      threadClient: createClient(),
      projectStore: ProjectStore.inMemory()
    })

    expect(
      await service.setPreferences({
        organizeMode: 'chronological',
        collapse: { groupId: 'local:local', collapsed: true }
      })
    ).toEqual({
      organizeMode: 'chronological',
      sortKey: 'updated_at',
      collapsedSectionIds: [],
      collapsedGroupIds: ['local:local']
    })
  })
})
