import { describe, expect, it, vi } from 'vitest'
import {
  WorkbenchActivity,
  verifyNativeTurnPosition,
  matchesWorkbenchSandboxPolicy
} from './WorkbenchActivity'
import { readNativeTurnPosition } from './WorkbenchActivity'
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
  const activity = new WorkbenchActivity('thread', settings, continuous)
  const terminal = { id: 'turn', status: 'completed' as 'completed' | 'failed' | 'interrupted' }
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
  it('accepts only the exact previously verified fork source', async () => {
    const f = fixture()
    Object.assign(f.metadata.thread, { forkedFromId: 'parent' })
    const read = (forkedFromId?: string): Promise<void> =>
      verifyNativeTurnPosition(f.read, 'thread', f.position, () => undefined, {
        ...scope,
        forkedFromId
      })
    await expect(read()).rejects.toThrow()
    await expect(read('other')).rejects.toThrow()
    await expect(read('parent')).resolves.toBeUndefined()
  })
  it('reads only the tail metadata and accepts older pages without item snapshots', async () => {
    const f = fixture()
    f.activity.requireTerminal(f.terminal)
    const terminal = await readNativeTurnPosition(f.read, 'thread', 'turn', () => undefined, scope)
    expect(terminal).toEqual({
      ...f.position
    })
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
    expect(() => f.activity.requireTerminal(terminal)).not.toThrow()
    expect(f.read).not.toHaveBeenCalled()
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
      verifyNativeTurnPosition(f.read, 'thread', f.position, () => undefined, scope)
    ).rejects.toThrow()
    expect(f.position.nativeTurnId).toBe('turn')
  })
  it.each(['settings', 'auth', 'concurrent-turn'])(
    'rejects terminal observation after %s changes',
    (change) => {
      const f = fixture()
      if (change === 'settings')
        f.activity.observe('thread/settings/updated', {
          threadId: 'thread',
          threadSettings: { ...settings, cwd: '/other' }
        })
      if (change === 'auth')
        f.activity.observe('modelProvider/authRecoveryStarted', { threadId: 'thread' })
      if (change === 'concurrent-turn')
        f.activity.observe('turn/started', { threadId: 'thread', turn: { id: 'another' } })
      expect(() => f.activity.requireTerminal(f.terminal)).toThrow()
    }
  )
  it.each(['completed', 'failed', 'interrupted'] as const)(
    'accepts the exact %s turn with systemError metadata',
    async (status) => {
      const f = fixture()
      f.metadata.thread.status.type = 'systemError'
      f.history.data[0].status = status
      const position = await readNativeTurnPosition(
        f.read,
        'thread',
        'turn',
        () => undefined,
        scope
      )
      expect(position.nativeResult).toBe(status.toUpperCase())
    }
  )
  it('reads an unloaded original using persisted cwd, but still requires a live environment at resume', async () => {
    const f = fixture()
    const read: NativeActivityReader = async (method) =>
      method === 'thread/read'
        ? {
            thread: {
              ...f.metadata.thread,
              status: { type: 'notLoaded' },
              environments: null,
              cwd: scope.cwd
            }
          }
        : f.history
    expect(await readNativeTurnPosition(read, 'thread', 'turn', () => undefined, scope)).toEqual(
      f.position
    )
    await expect(
      verifyNativeTurnPosition(read, 'thread', f.position, () => undefined, {
        ...scope,
        requireLocalEnvironment: true
      })
    ).rejects.toThrow('NATIVE_ENVIRONMENT_MISSING')
    await expect(
      readNativeTurnPosition(read, 'thread', 'turn', () => undefined, { ...scope, cwd: '/foreign' })
    ).rejects.toThrow('NATIVE_ENVIRONMENT_CHANGED')
  })
  it('ignores child notifications and old compaction metadata', async () => {
    const f = fixture()
    f.activity.observe('turn/started', { threadId: 'child', turn: { id: 'child-turn' } })
    f.activity.observe('thread/closed', { threadId: 'child' })
    f.activity.observe('thread/compacted', { threadId: 'thread' })
    expect(() => f.activity.requireTerminal(f.terminal)).not.toThrow()
  })
  it('requires the resumed local environment while fresh executions may be unassigned', async () => {
    const f = fixture()
    f.metadata.thread.environments = []
    await expect(
      verifyNativeTurnPosition(f.read, 'thread', f.position, () => undefined, {
        ...scope,
        requireLocalEnvironment: true
      })
    ).rejects.toThrow('NATIVE_ENVIRONMENT_MISSING')
    expect(() => f.activity.requireTerminal(f.terminal)).not.toThrow()
  })
})
