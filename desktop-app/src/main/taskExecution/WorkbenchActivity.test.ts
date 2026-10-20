import { describe, expect, it, vi } from 'vitest'
import {
  WorkbenchActivity,
  verifyClosedWorkbenchHistory,
  matchesWorkbenchSandboxPolicy
} from './WorkbenchActivity'
import { nativeActivitySnapshotSchema } from './NativeActivityEvidence'
import type { NativeActivityReader } from './NativeActivity'

function fixture(continuous = false): {
  activity: WorkbenchActivity
  terminal: { id: string; status: 'completed' }
  history: {
    data: Array<{
      id: string
      status: string
      itemsView: string
      items: Array<{ id: string; type: string; content?: unknown }>
    }>
    nextCursor: null
  }
  metadata: {
    thread: {
      id: string
      historyMode: string
      ephemeral: boolean
      parentThreadId: null
      forkedFromId: null
      environments: Array<{ environmentId: string; cwd: string; runtimeWorkspaceRoots: string[] }>
      status: { type: string }
    }
  }
  read: ReturnType<typeof vi.fn<NativeActivityReader>>
} {
  const scope = { cwd: '/work', runtimeWorkspaceRoots: ['/work', '/shared'] }
  const activity = new WorkbenchActivity(
    'thread',
    {
      model: 'dw-model-1-r1-p1',
      modelProvider: 'daswork',
      cwd: '/work',
      approvalPolicy: 'on-request',
      sandboxPolicy: {
        type: 'workspaceWrite',
        writableRoots: ['/work', '/shared'],
        networkAccess: false,
        excludeTmpdirEnvVar: false,
        excludeSlashTmp: false
      }
    },
    scope,
    [],
    continuous
  )
  const terminal = { id: 'turn', status: 'completed' as const }
  const metadata = {
    thread: {
      id: 'thread',
      historyMode: 'paginated',
      ephemeral: false,
      parentThreadId: null,
      forkedFromId: null,
      environments: [{ environmentId: 'local', ...scope }],
      status: { type: 'idle' }
    }
  }
  const history = {
    data: [
      {
        ...terminal,
        itemsView: 'full',
        items: [
          {
            id: 'input',
            type: 'userMessage',
            content: [{ type: 'localImage', path: '/private/image.png' }]
          },
          { id: 'command', type: 'commandExecution' },
          { id: 'patch', type: 'fileChange' },
          { id: 'tool', type: 'dynamicToolCall' },
          { id: 'mcp', type: 'mcpToolCall' },
          { id: 'answer', type: 'agentMessage' }
        ]
      }
    ],
    nextCursor: null
  }
  const read = vi.fn<NativeActivityReader>(async (method) =>
    structuredClone(
      method === 'thread/read'
        ? metadata
        : method === 'thread/turns/list'
          ? history
          : {
              data: [
                {
                  itemId: 'command',
                  processId: 'process-1',
                  command: 'private command',
                  cwd: '/work'
                }
              ],
              nextCursor: null
            }
    )
  )
  activity.observe('turn/started', { threadId: 'thread', turn: { id: 'turn' } })
  for (const item of history.data[0].items)
    activity.observe('item/completed', { threadId: 'thread', turnId: 'turn', item })
  activity.observe('turn/diff/updated', {
    threadId: 'thread',
    turnId: 'turn',
    diff: 'private diff'
  })
  activity.observe('turn/completed', { threadId: 'thread', turn: terminal })
  return { activity, terminal, history, metadata, read }
}

describe('single workbench original native activity', () => {
  it('retains all native turns of one Goal and rejects changed intermediate history', async () => {
    const f = fixture(true)
    const terminal = { id: 'goal-next', status: 'completed' as const }
    const items = [{ id: 'final', type: 'agentMessage' }]
    f.history.data.push({ ...terminal, itemsView: 'full', items })
    f.activity.observe('turn/started', { threadId: 'thread', turn: terminal })
    for (const item of items)
      f.activity.observe('item/completed', { threadId: 'thread', turnId: terminal.id, item })
    f.activity.observe('turn/completed', { threadId: 'thread', turn: terminal })
    const snapshots = await f.activity.collectSnapshots(f.read, terminal, () => undefined)
    expect(snapshots?.map((value) => value.activity.nativeTurnId)).toEqual(['turn', 'goal-next'])
    expect(snapshots?.map((value) => value.activity.observedItemCount)).toEqual([6, 1])
    expect(snapshots?.[1]).toMatchObject({ goalContinuation: true })
    await verifyClosedWorkbenchHistory(f.read, 'thread', snapshots!, () => undefined, {
      cwd: '/work',
      runtimeWorkspaceRoots: ['/work', '/shared']
    })
    f.history.data[0].items.pop()
    expect(await f.activity.collectSnapshots(f.read, terminal, () => undefined)).toBeUndefined()
  })
  it('matches the implicit cwd root but rejects extra writable roots and network access', () => {
    const expected = {
      type: 'workspaceWrite' as const,
      writableRoots: ['/work', '/shared'],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false
    }
    expect(
      matchesWorkbenchSandboxPolicy({ ...expected, writableRoots: ['/shared'] }, expected, '/work')
    ).toBe(true)
    expect(
      matchesWorkbenchSandboxPolicy(
        { ...expected, writableRoots: ['/elsewhere', '/shared'] },
        expected,
        '/work'
      )
    ).toBe(false)
    expect(
      matchesWorkbenchSandboxPolicy({ ...expected, networkAccess: true }, expected, '/work')
    ).toBe(false)
    expect(matchesWorkbenchSandboxPolicy({ type: 'dangerFullAccess' }, expected, '/work')).toBe(
      false
    )
  })
  it('retains attachment/tool identities and background metadata without claiming process stop', async () => {
    const f = fixture()
    const snapshot = await f.activity.collectSnapshot(f.read, f.terminal, () => undefined)
    expect(snapshot?.activity).toMatchObject({
      schemaVersion: 2,
      profile: 'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2',
      itemCount: 6,
      observedItemCount: 6
    })
    expect(snapshot?.backgroundTerminals).toEqual([{ itemId: 'command', processId: 'process-1' }])
    expect(snapshot?.items.map((item) => item.type)).toContain('fileChange')
    expect(JSON.stringify(snapshot)).not.toMatch(
      /private|content|costSettlement|upstreamStop|executionAuthorized/
    )
    expect(nativeActivitySnapshotSchema.parse(snapshot)).toEqual(snapshot)
    await expect(
      verifyClosedWorkbenchHistory(f.read, 'thread', [snapshot!], () => undefined, {
        cwd: '/work',
        runtimeWorkspaceRoots: ['/work', '/shared']
      })
    ).resolves.toBeUndefined()
    f.history.data[0].items.splice(1, 1)
    await expect(
      verifyClosedWorkbenchHistory(f.read, 'thread', [snapshot!], () => undefined, {
        cwd: '/work',
        runtimeWorkspaceRoots: ['/work', '/shared']
      })
    ).rejects.toThrow('accepted activity chain')
  })

  it.each([
    'future-tool',
    'foreign-workspace',
    'missing-observed-item',
    'active-thread',
    'next-page'
  ])('keeps incomplete or mismatched %s evidence unresolved', async (change) => {
    const f = fixture()
    if (change === 'future-tool')
      f.history.data[0].items.push({ id: 'future', type: 'unknownFutureTool' })
    if (change === 'foreign-workspace')
      f.metadata.thread.environments[0].runtimeWorkspaceRoots = ['/elsewhere']
    if (change === 'missing-observed-item') f.history.data[0].items.pop()
    if (change === 'active-thread') f.metadata.thread.status.type = 'active'
    if (change === 'next-page')
      f.read.mockImplementation(async (method) =>
        method === 'thread/turns/list' ? { ...f.history, nextCursor: 'more' } : f.metadata
      )
    expect(await f.activity.collectSnapshot(f.read, f.terminal, () => undefined)).toBeUndefined()
  })

  it('withdraws collection on account changes and rejects altered retained digests', async () => {
    const f = fixture()
    expect(
      await f.activity.collectSnapshot(f.read, f.terminal, () => {
        throw new Error('signed out')
      })
    ).toBeUndefined()
    const snapshot = await f.activity.collectSnapshot(f.read, f.terminal, () => undefined)
    snapshot!.items[1].type = 'agentMessage'
    expect(nativeActivitySnapshotSchema.safeParse(snapshot).success).toBe(false)
  })

  it('keeps child notifications separate from the original parent activity', async () => {
    const f = fixture()
    f.activity.observe('item/completed', {
      threadId: 'child',
      turnId: 'child-turn',
      item: { id: 'child-item', type: 'commandExecution' }
    })
    f.activity.observe('thread/closed', { threadId: 'child' })
    const snapshot = await f.activity.collectSnapshot(f.read, f.terminal, () => undefined)
    expect(snapshot?.activity.itemCount).toBe(6)
    expect(snapshot?.items.some((item) => item.id === 'child-item')).toBe(false)
  })

  it('bounds empty background-terminal pages without accepting an incomplete snapshot', async () => {
    const f = fixture()
    let pages = 0
    f.read.mockImplementation(async (method) =>
      method === 'thread/backgroundTerminals/list'
        ? { data: [], nextCursor: `page-${++pages}` }
        : structuredClone(method === 'thread/read' ? f.metadata : f.history)
    )
    expect(await f.activity.collectSnapshot(f.read, f.terminal, () => undefined)).toBeUndefined()
    expect(pages).toBe(64)
  })
})
