import { describe, expect, it, vi } from 'vitest'

import type { ThreadItem } from '@daswork/codex-app-server-client'

import { AppServerThreadClient, type AppServerHistoryClientLike } from './AppServerThreadClient'

type HistoryThread = Awaited<ReturnType<AppServerHistoryClientLike['readThread']>>

function createHistoryClient(threads: HistoryThread[] = []): AppServerHistoryClientLike {
  return {
    listAllThreads: vi.fn(async () => threads),
    readThread: vi.fn(async (threadId: string) => {
      const thread = threads.find((candidate) => candidate.id === threadId)
      if (!thread) throw new Error(`unexpected thread ${threadId}`)
      return thread
    }),
    listTurns: vi.fn(async (threadId: string) => {
      const thread = threads.find((candidate) => candidate.id === threadId)
      if (!thread) throw new Error(`unexpected thread ${threadId}`)
      return { data: thread.turns, nextCursor: null, backwardsCursor: null }
    }),
    archiveThread: vi.fn(async () => undefined),
    unarchiveThread: vi.fn(async () => undefined),
    renameThread: vi.fn(async () => undefined)
  }
}

describe('AppServerThreadClient', () => {
  it('identifies desktop-originated sessions without losing automation or other client sources', async () => {
    const historyClient = createHistoryClient([
      historyThread({ id: 'desktop', source: 'vscode', originator: 'daswork_desktop' }),
      historyThread({
        id: 'automation',
        source: 'vscode',
        originator: 'daswork_desktop',
        threadSource: 'automation'
      }),
      historyThread({ id: 'ide', source: 'vscode' })
    ])
    const client = new AppServerThreadClient({ historyClient })
    await expect(client.listThreads({ includeArchived: true })).resolves.toMatchObject([
      { id: 'desktop', source: 'daswork' },
      { id: 'automation', source: 'automation', schedule: { kind: 'run', unread: false } },
      { id: 'ide', source: 'vscode' }
    ])
  })

  it('uses inbox names only for untitled runs and keeps recency distinct from read timestamps', async () => {
    const schedule = { kind: 'run', name: '日报', unread: true } as const
    const historyClient = createHistoryClient([
      historyThread({ id: 'renamed', name: '自定义标题', schedule }),
      historyThread({ id: 'untitled', recencyAt: 100, schedule }),
      historyThread({ id: 'older', threadSource: 'automation', schedule: null })
    ])
    const rows = await new AppServerThreadClient({ historyClient }).listThreads({
      includeArchived: false
    })
    expect(rows[0].title).toBe('自定义标题')
    expect(rows[1]).toMatchObject({
      title: '日报',
      schedule,
      recencyAt: new Date(100000).toISOString()
    })
    expect(rows[1].updatedAt).not.toEqual(rows[1].recencyAt)
    expect(rows[2].schedule).toBeUndefined()
  })

  it('keeps archive status on detail reads until a successful restore', async () => {
    const historyClient = createHistoryClient([
      historyThread({
        id: 'archived',
        gitInfo: { branch: 'feature/branch' },
        source: 'appServer'
      })
    ])
    const client = new AppServerThreadClient({ historyClient })
    await expect(client.listThreads({ includeArchived: true })).resolves.toMatchObject([
      { id: 'archived', archived: true, branch: 'feature/branch', source: 'appServer' }
    ])
    await expect(client.readThread('archived')).resolves.toMatchObject({ archived: true })
    vi.mocked(historyClient.unarchiveThread).mockRejectedValueOnce(new Error('failed'))
    await expect(client.unarchiveThread('archived')).rejects.toThrow()
    await expect(client.readThreadWithFullTurns('archived')).resolves.toMatchObject({
      archived: true
    })
    await client.unarchiveThread('archived')
    await expect(client.readThreadWithFullTurns('archived')).resolves.toMatchObject({
      archived: false
    })
    await client.archiveThread('archived')
    await expect(client.readThreadWithFullTurns('archived')).resolves.toMatchObject({
      archived: true
    })
    expect(historyClient.listAllThreads).toHaveBeenCalledTimes(1)
  })

  it('checks an unknown thread on cold open and never lets a late probe undo a restore', async () => {
    const historyClient = createHistoryClient([historyThread({ id: 'cold' })])
    historyClient.isThreadArchived = vi.fn(async () => true)
    const cold = new AppServerThreadClient({ historyClient })
    await expect(cold.readThreadWithFullTurns('cold')).resolves.toMatchObject({ archived: true })
    await expect(cold.readThread('cold')).resolves.toMatchObject({ archived: true })
    expect(historyClient.isThreadArchived).toHaveBeenCalledTimes(1)
    expect(historyClient.listAllThreads).not.toHaveBeenCalled()

    const racing = new AppServerThreadClient({ historyClient })
    vi.mocked(historyClient.isThreadArchived).mockImplementationOnce(async (id) => {
      await racing.unarchiveThread(id)
      return true
    })
    await expect(racing.readThread('cold')).resolves.toMatchObject({ archived: false })
  })

  it('does not lose archive status when that source is missing from a partial listing', async () => {
    const historyClient = createHistoryClient([historyThread({ id: 'archived' })])
    const client = new AppServerThreadClient({ historyClient })
    await client.archiveThread('archived')
    vi.mocked(historyClient.listAllThreads).mockImplementationOnce(async ({ onUnavailable }) => {
      onUnavailable?.('archived')
      return []
    })
    const failed = vi.fn()
    await client.listThreads({ includeArchived: true, onUnavailable: failed })
    expect(failed).toHaveBeenCalledWith('archived')
    await expect(client.readThread('archived')).resolves.toMatchObject({ archived: true })
  })

  it('lists threads through the injected host-owned history client', async () => {
    const historyClient = createHistoryClient([
      historyThread({
        id: 'thread-1',
        name: 'Connection-owned work',
        preview: 'Inspect the shared connection',
        createdAt: 1782777600,
        updatedAt: 1782777900,
        status: { type: 'idle' },
        cwd: '/repo/app'
      })
    ])
    const client = new AppServerThreadClient({ historyClient })

    await expect(client.listThreads({ includeArchived: false })).resolves.toEqual([
      {
        id: 'thread-1',
        title: 'Connection-owned work',
        preview: 'Inspect the shared connection',
        createdAt: '2026-06-30T00:00:00.000Z',
        updatedAt: '2026-06-30T00:05:00.000Z',
        archived: false,
        running: false,
        cwd: '/repo/app'
      }
    ])

    expect(historyClient.listAllThreads).toHaveBeenCalledWith({
      modelProviders: [],
      sortKey: 'updated_at',
      sortDirection: 'desc'
    })
  })

  it('falls back from empty names to previews and forwards archive filters', async () => {
    const historyClient = createHistoryClient([
      historyThread({
        id: 'thread-1',
        name: null,
        preview: 'First prompt',
        createdAt: 1782777600,
        updatedAt: 1782777800,
        status: { type: 'active' },
        cwd: '/repo/a'
      }),
      historyThread({
        id: 'thread-2',
        name: '',
        preview: '',
        createdAt: 1782777900,
        updatedAt: 1782777900,
        status: { type: 'idle' },
        cwd: null
      })
    ])
    const client = new AppServerThreadClient({ historyClient })

    await expect(
      client.listThreads({ includeArchived: true, sortKey: 'created_at' })
    ).resolves.toEqual([
      {
        id: 'thread-1',
        title: 'First prompt',
        preview: 'First prompt',
        createdAt: '2026-06-30T00:00:00.000Z',
        updatedAt: '2026-06-30T00:03:20.000Z',
        archived: true,
        running: true,
        cwd: '/repo/a'
      },
      {
        id: 'thread-2',
        title: null,
        preview: '',
        createdAt: '2026-06-30T00:05:00.000Z',
        updatedAt: '2026-06-30T00:05:00.000Z',
        archived: true,
        running: false,
        cwd: null
      }
    ])

    expect(historyClient.listAllThreads).toHaveBeenCalledWith({
      modelProviders: [],
      sortKey: 'created_at',
      sortDirection: 'desc',
      archived: true
    })
  })

  it('hydrates read threads from full turn pages for app-server-generated UI messages', async () => {
    const commandItem = {
      id: 'cmd_1',
      type: 'commandExecution',
      pluginId: null,
      scriptPath: null,
      command: 'npm test',
      cwd: '/repo/app',
      processId: null,
      source: 'agent',
      status: 'completed',
      commandActions: [],
      aggregatedOutput: 'ok',
      exitCode: 0,
      durationMs: 1200
    } satisfies Extract<ThreadItem, { type: 'commandExecution' }>
    const fileChangeItem = {
      id: 'file_1',
      type: 'fileChange',
      status: 'completed',
      changes: [
        {
          path: 'src/history.ts',
          kind: { type: 'update', move_path: null },
          diff: '@@ -1 +1 @@\n-before\n+after\n'
        }
      ]
    } satisfies Extract<ThreadItem, { type: 'fileChange' }>
    const historyClient = createHistoryClient([
      historyThread({
        id: 'thread-1',
        name: 'History',
        preview: 'Run tests',
        cwd: '/repo/app',
        turns: [
          {
            id: 'turn_1',
            items: [
              {
                id: 'user_1',
                type: 'userMessage',
                clientId: 'client_1',
                content: [{ type: 'text', text: 'Run tests', text_elements: [] }]
              },
              commandItem,
              fileChangeItem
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
    ])
    const client = new AppServerThreadClient({ historyClient })

    await expect(client.readThreadWithFullTurns('thread-1')).resolves.toMatchObject({
      id: 'thread-1',
      title: 'History',
      turns: expect.any(Array),
      messages: [
        {
          id: 'client_1',
          role: 'user',
          parts: [{ type: 'text', text: 'Run tests', state: 'done' }]
        },
        {
          id: 'assistant:turn_1:cmd_1',
          role: 'assistant',
          parts: [
            {
              type: 'dynamic-tool',
              toolName: 'codex_command_execution',
              toolCallId: 'cmd_1',
              input: { command: 'npm test', cwd: '/repo/app' },
              state: 'output-available',
              providerExecuted: true
            },
            {
              type: 'dynamic-tool',
              toolName: 'codex_file_change',
              toolCallId: 'file_1',
              input: { changes: fileChangeItem.changes, status: 'completed' },
              output: { item: fileChangeItem },
              state: 'output-available',
              providerExecuted: true
            },
            {
              type: 'dynamic-tool',
              toolName: 'codex_turn_diff',
              toolCallId: 'turn-diff:turn_1',
              input: { turnId: 'turn_1' },
              output: {
                item: {
                  type: 'turnDiff',
                  status: 'completed',
                  cwd: '/repo/app',
                  diff: [
                    'diff --git a/src/history.ts b/src/history.ts',
                    '--- a/src/history.ts',
                    '+++ b/src/history.ts',
                    '@@ -1 +1 @@',
                    '-before',
                    '+after',
                    ''
                  ].join('\n'),
                  truncated: false
                }
              },
              state: 'output-available',
              providerExecuted: true
            }
          ]
        }
      ]
    })
    expect(historyClient.readThread).toHaveBeenCalledWith('thread-1', { includeTurns: false })
    expect(historyClient.listTurns).toHaveBeenCalledWith('thread-1', {
      limit: 100,
      sortDirection: 'desc',
      itemsView: 'full'
    })
  })

  it('hydrates historical messages with the persisted final turn diff', async () => {
    const historyClient = createHistoryClient([
      historyThread({
        id: 'thread-1',
        cwd: '/repo',
        turns: [
          {
            id: 'turn-1',
            items: [
              {
                id: 'file-1',
                type: 'fileChange',
                status: 'completed',
                changes: [
                  {
                    path: 'restored.ts',
                    kind: { type: 'update', move_path: null },
                    diff: '@@ -1 +1 @@\n-original\n+temporary\n'
                  }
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
    ])
    const turnDiffStore = {
      readMany: vi.fn(async () => new Map([['turn-1', '']]))
    }
    const client = new AppServerThreadClient({ historyClient, turnDiffStore })

    const result = await client.readThreadWithFullTurns('thread-1')

    expect(turnDiffStore.readMany).toHaveBeenCalledWith('thread-1', ['turn-1'])
    expect(result.messages).toEqual([
      {
        id: 'assistant:turn-1:file-1',
        role: 'assistant',
        metadata: { codexSource: { turnId: 'turn-1' } },
        parts: [expect.objectContaining({ toolName: 'codex_file_change' })]
      }
    ])
  })

  it('rejects turn pages that are not full item views', async () => {
    const historyClient = createHistoryClient([historyThread({ id: 'thread-1' })])
    vi.mocked(historyClient.listTurns).mockResolvedValue({
      data: [
        {
          id: 'turn_1',
          items: [],
          itemsView: 'summary',
          status: 'completed',
          error: null,
          startedAt: null,
          completedAt: null,
          durationMs: null
        }
      ],
      nextCursor: null,
      backwardsCursor: null
    })
    const client = new AppServerThreadClient({ historyClient })

    await expect(client.readThreadWithFullTurns('thread-1')).rejects.toThrow(
      'expected full turn items'
    )
  })

  it('forwards archive, unarchive, rename, and read requests', async () => {
    const historyClient = createHistoryClient([historyThread({ id: 'thread-1', name: 'Renamed' })])
    const client = new AppServerThreadClient({ historyClient })

    await client.archiveThread('thread-1')
    await client.unarchiveThread('thread-1')
    await client.renameThread('thread-1', 'Renamed')
    await client.readThread('thread-1')

    expect(historyClient.archiveThread).toHaveBeenCalledWith('thread-1')
    expect(historyClient.unarchiveThread).toHaveBeenCalledWith('thread-1')
    expect(historyClient.renameThread).toHaveBeenCalledWith('thread-1', 'Renamed')
    expect(historyClient.readThread).toHaveBeenCalledWith('thread-1', { includeTurns: false })
  })
})

function historyThread(overrides: Partial<HistoryThread> = {}): HistoryThread {
  return {
    id: 'thread',
    name: null,
    preview: 'Prompt',
    createdAt: 1782777600,
    updatedAt: 1782777900,
    status: { type: 'idle' },
    cwd: '/repo',
    turns: [],
    ...overrides
  }
}
