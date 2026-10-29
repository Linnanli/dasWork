import { describe, expect, it, vi } from 'vitest'
import {
  WorkbenchActivity,
  verifyClosedWorkbenchPosition,
  matchesWorkbenchSandboxPolicy
} from './WorkbenchActivity'
import { nativeExecutionTerminalSchema } from './NativeActivityEvidence'
import type { NativeActivityReader } from './NativeActivity'

const scope = { cwd: '/work', runtimeWorkspaceRoots: ['/work', '/shared'] }
const settings = {
  model: 'dw-model-1-r1-p1',
  modelProvider: 'daswork',
  cwd: '/work',
  approvalPolicy: 'on-request' as const,
  sandboxPolicy: {
    type: 'workspaceWrite' as const,
    writableRoots: ['/work', '/shared'],
    networkAccess: false,
    excludeTmpdirEnvVar: false,
    excludeSlashTmp: false
  }
}
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Infer mutable native-response fixtures for rejection cases.
function fixture(continuous = false) {
  const activity = new WorkbenchActivity('thread', settings, scope, continuous)
  const terminal = { id: 'turn', status: 'completed' as const }
  const position = {
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED' as const
  }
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
    data: [{ ...terminal, itemsView: 'notLoaded' }],
    nextCursor: 'older-pages' as string | null
  }
  const read = vi.fn<NativeActivityReader>(async (method) =>
    structuredClone(method === 'thread/read' ? metadata : history)
  )
  activity.observe('turn/started', {
    threadId: 'thread',
    turn: { id: 'turn', status: 'inProgress' }
  })
  activity.observe('item/completed', {
    threadId: 'thread',
    turnId: 'turn',
    item: { id: 'tool', type: 'dynamicToolCall' }
  })
  activity.observe('turn/completed', { threadId: 'thread', turn: terminal })
  return { activity, terminal, position, metadata, history, read }
}

describe('current execution terminal and accepted native position', () => {
  it('reads only the tail metadata and accepts older pages without item snapshots', async () => {
    const f = fixture()
    const terminal = await f.activity.collectTerminal(f.read, f.terminal, () => undefined)
    expect(terminal).toEqual({
      schemaVersion: 3,
      profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3',
      ...f.position
    })
    expect(nativeExecutionTerminalSchema.parse(terminal)).toEqual(terminal)
    expect(f.read.mock.calls).toEqual([
      ['thread/read', { threadId: 'thread', includeTurns: false }],
      [
        'thread/turns/list',
        {
          threadId: 'thread',
          cursor: null,
          limit: 1,
          sortDirection: 'desc',
          itemsView: 'notLoaded'
        }
      ],
      ['thread/read', { threadId: 'thread', includeTurns: false }]
    ])
    expect(JSON.stringify(terminal)).not.toMatch(/items|digest|costSettlement|upstreamStop/)
  })
  it('observes more than 64 automatic Goal turns and closes on the last actual turn', async () => {
    const f = fixture(true)
    for (let i = 1; i <= 300; i++) {
      const turn = { id: `goal-${i}`, status: 'completed' as const }
      f.activity.observe('turn/started', {
        threadId: 'thread',
        turn: { ...turn, status: 'inProgress' }
      })
      f.activity.observe('turn/completed', { threadId: 'thread', turn })
    }
    const terminal = { id: 'goal-300', status: 'completed' as const }
    f.history.data = [{ ...terminal, itemsView: 'notLoaded' }]
    expect(await f.activity.collectTerminal(f.read, terminal, () => undefined)).toMatchObject({
      nativeTurnId: 'goal-300'
    })
    expect(f.read).toHaveBeenCalledTimes(3)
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

  it.each([
    'appended',
    'reverted',
    'missing',
    'active',
    'foreign-thread',
    'foreign-workspace',
    'wrong-result'
  ])('rejects a changed %s tail without replacing the accepted position', async (change) => {
    const f = fixture()
    if (change === 'appended') f.history.data[0].id = 'unexpected-new'
    if (change === 'reverted') f.history.data[0].id = 'earlier'
    if (change === 'missing') f.history.data = []
    if (change === 'active') f.metadata.thread.status.type = 'active'
    if (change === 'foreign-thread') f.metadata.thread.id = 'other'
    if (change === 'foreign-workspace')
      f.metadata.thread.environments[0].runtimeWorkspaceRoots = ['/other']
    if (change === 'wrong-result') Object.assign(f.history.data[0], { status: 'failed' })
    await expect(
      verifyClosedWorkbenchPosition(f.read, 'thread', f.position, () => undefined, scope)
    ).rejects.toThrow()
    expect(f.position.nativeTurnId).toBe('turn')
  })
  it.each(['account', 'concurrent-turn', 'settings', 'auth', 'read-failure'])(
    'keeps closure unavailable after %s changes',
    async (change) => {
      const f = fixture()
      const current = (): void => {
        if (change === 'account') throw new Error('signed out')
      }
      f.read.mockImplementation(async (method) => {
        if (change === 'read-failure') throw new Error('unavailable')
        if (change === 'concurrent-turn')
          f.activity.observe('turn/started', { threadId: 'thread', turn: { id: 'another' } })
        if (change === 'settings')
          f.activity.observe('thread/settings/updated', {
            threadId: 'thread',
            threadSettings: { ...settings, cwd: '/other' }
          })
        if (change === 'auth')
          f.activity.observe('modelProvider/authRecoveryStarted', { threadId: 'thread' })
        return structuredClone(method === 'thread/read' ? f.metadata : f.history)
      })
      expect(await f.activity.collectTerminal(f.read, f.terminal, current)).toBeUndefined()
    }
  )
  it('ignores child notifications and old compaction metadata', async () => {
    const f = fixture()
    f.activity.observe('turn/started', { threadId: 'child', turn: { id: 'child-turn' } })
    f.activity.observe('thread/closed', { threadId: 'child' })
    f.activity.observe('thread/compacted', { threadId: 'thread' })
    expect(await f.activity.collectTerminal(f.read, f.terminal, () => undefined)).toBeDefined()
  })
  it('requires the resumed local environment while fresh executions may be unassigned', async () => {
    const f = fixture()
    f.metadata.thread.environments = []
    await expect(
      verifyClosedWorkbenchPosition(f.read, 'thread', f.position, () => undefined, {
        ...scope,
        requireLocalEnvironment: true
      })
    ).rejects.toThrow('environment')
    expect(await f.activity.collectTerminal(f.read, f.terminal, () => undefined)).toBeDefined()
  })
})
