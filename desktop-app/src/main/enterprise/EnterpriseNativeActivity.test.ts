// @vitest-environment node
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  EnterpriseNativeActivity,
  nativeTextActivitySnapshotSchema,
  verifyClosedNativeTextHistory,
  type NativeTextActivitySnapshot,
  type NativeActivityReader,
  type NativeTextActivity
} from './EnterpriseNativeActivity'

type Terminal = { id: string; status: 'completed' | 'failed' | 'interrupted' }
type ActivityFixture = {
  activity: EnterpriseNativeActivity
  terminal: Terminal
  metadata: {
    thread: {
      id: string
      historyMode: string
      ephemeral: boolean
      parentThreadId: null
      forkedFromId: null
      environments: never[]
      status: { type: string }
    }
  }
  history: {
    data: Array<
      Terminal & {
        itemsView: string
        items: Array<{
          id: string
          type: string
          content?: Array<{ type: string; text: string }>
          text?: string
        }>
      }
    >
    nextCursor: null
  }
  terminals: { data: unknown[]; nextCursor: string | null }
  read: Mock<NativeActivityReader>
  current: Mock<() => void>
  collect(): Promise<NativeTextActivity | undefined>
}

function fixture(status: 'completed' | 'failed' | 'interrupted' = 'completed'): ActivityFixture {
  const activity = new EnterpriseNativeActivity('thread', {
    model: 'dw-model-1-r1-p1',
    modelProvider: 'daswork',
    cwd: '/private/work'
  })
  const terminal = { id: 'turn', status }
  const metadata = {
    thread: {
      id: 'thread',
      historyMode: 'paginated',
      ephemeral: false,
      parentThreadId: null,
      forkedFromId: null,
      environments: [],
      status: { type: 'idle' }
    }
  }
  const history: ActivityFixture['history'] = {
    data: [
      {
        id: 'turn',
        status,
        itemsView: 'full',
        items: [
          {
            id: 'input',
            type: 'userMessage',
            content: [{ type: 'text', text: 'private prompt' }]
          },
          { id: 'answer', type: 'agentMessage', text: 'private answer' }
        ]
      }
    ],
    nextCursor: null
  }
  const terminals = {
    data: [] as unknown[],
    nextCursor: null as string | null
  }
  const read = vi.fn<NativeActivityReader>(async (method) =>
    structuredClone(
      method === 'thread/read' ? metadata : method === 'thread/turns/list' ? history : terminals
    )
  )
  activity.observe('turn/started', {
    threadId: 'thread',
    turn: { id: 'turn' }
  })
  activity.observe('item/agentMessage/delta', {
    threadId: 'thread',
    turnId: 'turn',
    itemId: 'answer'
  })
  activity.observe('turn/completed', { threadId: 'thread', turn: terminal })
  const current = vi.fn()
  return {
    activity,
    terminal,
    metadata,
    history,
    terminals,
    read,
    current,
    collect: () => activity.collect(read, terminal, current)
  }
}

describe('Main original native text activity precondition', () => {
  it.each(['completed', 'failed', 'interrupted'] as const)(
    'retains %s metadata without copying bodies or claiming Provider outcome',
    async (status) => {
      const f = fixture(status),
        evidence = await f.collect()
      expect(evidence).toEqual({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
        nativeThreadId: 'thread',
        nativeTurnId: 'turn',
        nativeResult: status.toUpperCase(),
        itemCount: 2,
        observedItemCount: 1,
        digest: expect.stringMatching(/^[a-f0-9]{64}$/)
      })
      expect(JSON.stringify(evidence)).not.toMatch(
        /private|content|answer|runtimeQualified|costSettlement/
      )
      expect(f.read.mock.calls.map(([method]) => method)).toEqual([
        'thread/read',
        'thread/turns/list',
        'thread/backgroundTerminals/list',
        'thread/read'
      ])
      expect(f.read.mock.calls[1][1]).toMatchObject({
        threadId: 'thread',
        cursor: null,
        limit: 2,
        sortDirection: 'asc',
        itemsView: 'full'
      })
      expect(f.current).toHaveBeenCalledTimes(8)
      f.history.data[0].items[0].content![0].text = 'different prompt'
      f.history.data[0].items[1].text = 'different answer'
      expect(await f.collect()).toEqual(evidence)
    }
  )

  it.each([
    'expected',
    'model',
    'modelProvider',
    'cwd',
    'approvalPolicy',
    'sandbox',
    'network',
    'thread'
  ])('accepts only the current original settings notification: %s', async (change) => {
    const f = fixture()
    const threadSettings = {
      model: 'dw-model-1-r1-p1',
      modelProvider: 'daswork',
      cwd: '/private/work',
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'readOnly', networkAccess: false }
    }
    if (['model', 'modelProvider', 'cwd', 'approvalPolicy'].includes(change))
      Object.assign(threadSettings, { [change]: 'foreign' })
    if (change === 'sandbox') threadSettings.sandboxPolicy.type = 'dangerFullAccess'
    if (change === 'network') threadSettings.sandboxPolicy.networkAccess = true
    f.activity.observe('thread/settings/updated', {
      threadId: change === 'thread' ? 'foreign' : 'thread',
      threadSettings
    })
    if (change === 'expected') expect(await f.collect()).toBeDefined()
    else {
      expect(await f.collect()).toBeUndefined()
      expect(f.read).not.toHaveBeenCalled()
    }
  })

  it.each([
    'commandExecution',
    'fileChange',
    'mcpToolCall',
    'dynamicToolCall',
    'functionCallOutput',
    'collabAgentToolCall',
    'subAgentActivity',
    'webSearch',
    'sleep',
    'contextCompaction',
    'unknownFutureTool'
  ])('never turns %s history into a text-only closure', async (type) => {
    const f = fixture()
    f.history.data[0].items.push({ id: 'side-effect', type })
    expect(await f.collect()).toBeUndefined()
    expect(f.read).toHaveBeenCalledTimes(2)
  })

  it.each([
    'item/started',
    'item/commandExecution/outputDelta',
    'item/newFutureTool/delta',
    'hook/started',
    'process/outputDelta',
    'thread/compacted',
    'thread/reverted',
    'thread/environment/connected'
  ])(
    'keeps %s observed effects unresolved even when omitted from stored history',
    async (method) => {
      const f = fixture()
      f.activity.observe(method, {
        threadId: 'thread',
        turnId: 'turn',
        item: { id: 'tool', type: 'commandExecution' }
      })
      expect(await f.collect()).toBeUndefined()
      expect(f.read).not.toHaveBeenCalled()
    }
  )

  it.each([
    'partial',
    'empty',
    'duplicate-item',
    'missing-observed-item',
    'wrong-turn',
    'wrong-result',
    'more-turns',
    'next-page',
    'wrong-thread',
    'active-thread',
    'unloaded-thread',
    'environment',
    'parent',
    'fork',
    'background',
    'background-page'
  ])('requires complete original activity: %s', async (change) => {
    const f = fixture(),
      t = f.history.data[0]
    switch (change) {
      case 'partial':
        t.itemsView = 'summary'
        break
      case 'empty':
        t.items = []
        break
      case 'duplicate-item':
        t.items.push(t.items[0])
        break
      case 'missing-observed-item':
        t.items.pop()
        break
      case 'wrong-turn':
        t.id = 'other'
        break
      case 'wrong-result':
        t.status = 'failed'
        break
      case 'more-turns':
        f.history.data.push({ ...t, id: 'other' })
        break
      case 'next-page':
        Object.assign(f.history, { nextCursor: 'more' })
        break
      case 'wrong-thread':
        f.metadata.thread.id = 'other'
        break
      case 'active-thread':
        f.metadata.thread.status.type = 'active'
        break
      case 'unloaded-thread':
        f.metadata.thread.status.type = 'notLoaded'
        break
      case 'environment':
        Object.assign(f.metadata.thread, { environments: [{ id: 'shell' }] })
        break
      case 'parent':
        Object.assign(f.metadata.thread, { parentThreadId: 'parent' })
        break
      case 'fork':
        Object.assign(f.metadata.thread, { forkedFromId: 'parent' })
        break
      case 'background':
        f.terminals.data.push({ processId: 'owned-but-pending' })
        break
      case 'background-page':
        f.terminals.nextCursor = 'more'
        break
    }
    expect(await f.collect()).toBeUndefined()
  })

  it.each(['image', 'localImage', 'file', 'unknownFutureInput'])(
    'does not qualify %s input under the text activity profile',
    async (type) => {
      const f = fixture()
      f.history.data[0].items[0].content = [{ type, text: 'attachment' }]
      expect(await f.collect()).toBeUndefined()
    }
  )

  it('does not infer absence from a completed empty terminal list without actual terminal history', async () => {
    const f = fixture()
    f.read.mockResolvedValue({ data: [], nextCursor: null })
    expect(await f.collect()).toBeUndefined()
  })

  it('cannot qualify an unobserved, additional or foreign turn', async () => {
    const f = fixture()
    expect(
      await new EnterpriseNativeActivity('thread').collect(f.read, f.terminal, f.current)
    ).toBeUndefined()
    for (const threadId of ['thread', 'foreign']) {
      const g = fixture()
      g.activity.observe('turn/started', { threadId, turn: { id: 'extra' } })
      expect(await g.collect()).toBeUndefined()
      expect(g.read).not.toHaveBeenCalled()
    }
  })

  it.each([0, 1, 2, 3])(
    'read failure at request %i preserves unknown activity without another request',
    async (index) => {
      const f = fixture(),
        original = f.read.getMockImplementation()!
      f.read.mockImplementation(async (...args) => {
        if (f.read.mock.calls.length === index + 1) throw new Error('read unavailable')
        return original(...args)
      })
      expect(await f.collect()).toBeUndefined()
      expect(f.read).toHaveBeenCalledTimes(index + 1)
    }
  )

  it.each(['activity', 'logout', 'final-metadata'])(
    'rejects a %s race during the metadata check',
    async (race) => {
      const f = fixture(),
        original = f.read.getMockImplementation()!
      f.read.mockImplementation(async (...args) => {
        if (f.read.mock.calls.length === 3) {
          if (race === 'activity')
            f.activity.observe('item/agentMessage/delta', {
              threadId: 'thread',
              turnId: 'turn',
              itemId: 'late'
            })
          if (race === 'logout')
            f.current.mockImplementation(() => {
              throw new Error('session lost')
            })
          if (race === 'final-metadata') f.metadata.thread.status.type = 'active'
        }
        return original(...args)
      })
      expect(await f.collect()).toBeUndefined()
    }
  )
})

async function snapshotFixture(): Promise<{
  original: ActivityFixture
  snapshot: NativeTextActivitySnapshot
}> {
  const original = fixture()
  const snapshot = await original.activity.collectSnapshot(
    original.read,
    original.terminal,
    original.current
  )
  if (!snapshot) throw new Error('Expected original observed activity snapshot')
  return { original, snapshot }
}

async function continuationFixture(): Promise<{
  original: ActivityFixture
  snapshot: NativeTextActivitySnapshot
  next: ActivityFixture
}> {
  const { original, snapshot } = await snapshotFixture()
  const next = fixture()
  next.terminal.id = 'next-turn'
  next.history.data[0].id = 'next-turn'
  next.history.data[0].items = [
    {
      id: 'next-input',
      type: 'userMessage',
      content: [{ type: 'text', text: 'private follow-up' }]
    },
    {
      id: 'next-answer',
      type: 'agentMessage',
      text: 'private follow-up answer'
    }
  ]
  next.history.data.unshift(structuredClone(original.history.data[0]))
  next.activity = new EnterpriseNativeActivity('thread', undefined, [snapshot])
  next.activity.observe('turn/started', {
    threadId: 'thread',
    turn: { id: 'next-turn' }
  })
  next.activity.observe('item/agentMessage/delta', {
    threadId: 'thread',
    turnId: 'next-turn',
    itemId: 'next-answer'
  })
  next.activity.observe('turn/completed', {
    threadId: 'thread',
    turn: next.terminal
  })
  // The original fixture closure captured its initial collector; use the new collector explicitly.
  next.collect = () => next.activity.collect(next.read, next.terminal, next.current)
  return { original, snapshot, next }
}

describe('Main private closed text history snapshots', () => {
  it('preserves exact V1 digest inputs without prompt, answer or credential bodies', async () => {
    const { original, snapshot } = await snapshotFixture()
    expect(snapshot.activity).toEqual(await original.collect())
    expect(snapshot.items).toEqual([
      { id: 'input', type: 'userMessage' },
      { id: 'answer', type: 'agentMessage' }
    ])
    expect(snapshot.observedItems).toEqual([['answer', 'agentMessage']])
    expect(nativeTextActivitySnapshotSchema.parse(snapshot)).toEqual(snapshot)
    expect(JSON.stringify(snapshot)).not.toMatch(
      /private prompt|private answer|content|text|apiKey|signature/
    )
    await expect(
      verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    ).resolves.toBeUndefined()
  })

  it.each([
    'digest',
    'item-id',
    'item-type',
    'item-order',
    'duplicate-item',
    'missing-input',
    'observed-id',
    'observed-type',
    'duplicate-observation',
    'item-count',
    'observed-count',
    'body',
    'snapshot-extra',
    'activity-extra'
  ])('rejects malformed or substituted snapshot %s', async (change) => {
    const { snapshot } = await snapshotFixture()
    const changed = structuredClone(snapshot)
    switch (change) {
      case 'digest':
        changed.activity.digest = 'b'.repeat(64)
        break
      case 'item-id':
        changed.items[0].id = 'replaced'
        break
      case 'item-type':
        changed.items[1].type = 'reasoning'
        break
      case 'item-order':
        changed.items.reverse()
        break
      case 'duplicate-item':
        changed.items.push(changed.items[0])
        break
      case 'missing-input':
        changed.items.shift()
        break
      case 'observed-id':
        changed.observedItems[0][0] = 'missing'
        break
      case 'observed-type':
        changed.observedItems[0][1] = 'reasoning'
        break
      case 'duplicate-observation':
        changed.observedItems.push(changed.observedItems[0])
        break
      case 'item-count':
        changed.activity.itemCount++
        break
      case 'observed-count':
        changed.activity.observedItemCount++
        break
      case 'body':
        Object.assign(changed.items[0], { content: 'private prompt' })
        break
      case 'snapshot-extra':
        Object.assign(changed, { accepted: true })
        break
      case 'activity-extra':
        Object.assign(changed.activity, { text: 'private answer' })
        break
    }
    expect(nativeTextActivitySnapshotSchema.safeParse(changed).success).toBe(false)
    const read = vi.fn<NativeActivityReader>()
    await expect(
      verifyClosedNativeTextHistory(read, 'thread', [changed], vi.fn())
    ).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })

  it.each(['foreign-thread', 'duplicate-turn', 'empty', 'over-bound'])(
    'rejects %s closed-chain input before native reads',
    async (change) => {
      const { snapshot } = await snapshotFixture()
      const snapshots =
        change === 'empty'
          ? []
          : change === 'over-bound'
            ? Array.from({ length: 65 }, () => snapshot)
            : change === 'duplicate-turn'
              ? [snapshot, snapshot]
              : [snapshot]
      const thread = change === 'foreign-thread' ? 'foreign' : 'thread'
      const read = vi.fn<NativeActivityReader>()
      await expect(
        verifyClosedNativeTextHistory(read, thread, snapshots, vi.fn())
      ).rejects.toThrow()
      expect(read).not.toHaveBeenCalled()
      if (change !== 'empty')
        expect(() => new EnterpriseNativeActivity(thread, undefined, snapshots)).toThrow()
    }
  )

  it('checks current complete history against the exact original item order, IDs and result', async () => {
    const { original, snapshot } = await snapshotFixture()
    original.read.mockClear()
    original.current.mockClear()
    await verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    expect(original.read.mock.calls.map(([method]) => method)).toEqual([
      'thread/read',
      'thread/turns/list',
      'thread/backgroundTerminals/list',
      'thread/read'
    ])
    expect(original.current).toHaveBeenCalledTimes(8)
    // This profile binds activity identities and types, not message-body integrity.
    original.history.data[0].items[0].content![0].text = 'changed body'
    await expect(
      verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    ).resolves.toBeUndefined()
  })

  it.each([
    'id',
    'result',
    'item-id',
    'item-type',
    'order',
    'missing',
    'extra-turn',
    'tool',
    'cursor',
    'background'
  ])('fails original-history reconciliation on %s', async (change) => {
    const { original, snapshot } = await snapshotFixture()
    const turn = original.history.data[0]
    switch (change) {
      case 'id':
        turn.id = 'foreign'
        break
      case 'result':
        turn.status = 'failed'
        break
      case 'item-id':
        turn.items[0].id = 'foreign'
        break
      case 'item-type':
        turn.items[1].type = 'reasoning'
        break
      case 'order':
        turn.items.reverse()
        break
      case 'missing':
        turn.items.pop()
        break
      case 'extra-turn':
        original.history.data.push({ ...turn, id: 'extra' })
        break
      case 'tool':
        turn.items.push({ id: 'tool', type: 'commandExecution' })
        break
      case 'cursor':
        Object.assign(original.history, { nextCursor: 'more' })
        break
      case 'background':
        original.terminals.data.push({ processId: 'pending' })
        break
    }
    await expect(
      verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    ).rejects.toThrow()
  })

  it('collects a later terminal with the exact prior snapshot and only current observations', async () => {
    const { snapshot, next } = await continuationFixture()
    const observed = await next.activity.collectSnapshot(next.read, next.terminal, next.current)
    expect(observed?.activity).toMatchObject({
      nativeTurnId: 'next-turn',
      nativeResult: 'COMPLETED',
      itemCount: 2,
      observedItemCount: 1
    })
    expect(observed?.observedItems).toEqual([['next-answer', 'agentMessage']])
    expect(next.read.mock.calls[1][1]).toMatchObject({
      cursor: null,
      limit: 3,
      sortDirection: 'asc',
      itemsView: 'full'
    })
    if (!observed) throw new Error('Expected current activity')
    await expect(
      verifyClosedNativeTextHistory(next.read, 'thread', [snapshot, observed], next.current)
    ).resolves.toBeUndefined()
    expect(
      () => new EnterpriseNativeActivity('thread', undefined, [observed, snapshot])
    ).not.toThrow()
    await expect(
      verifyClosedNativeTextHistory(next.read, 'thread', [observed, snapshot], next.current)
    ).rejects.toThrow()
  })

  it.each([
    'prior-id',
    'prior-result',
    'prior-item',
    'prior-type',
    'prior-order',
    'prior-tool',
    'missing-prior',
    'prior-event'
  ])('does not close the later turn after %s diverges', async (change) => {
    const { next } = await continuationFixture()
    const prior = next.history.data[0]
    switch (change) {
      case 'prior-id':
        prior.id = 'foreign'
        break
      case 'prior-result':
        prior.status = 'failed'
        break
      case 'prior-item':
        prior.items[0].id = 'foreign'
        break
      case 'prior-type':
        prior.items[1].type = 'reasoning'
        break
      case 'prior-order':
        prior.items.reverse()
        break
      case 'prior-tool':
        prior.items.push({ id: 'tool', type: 'commandExecution' })
        break
      case 'missing-prior':
        next.history.data.shift()
        break
      case 'prior-event':
        next.activity.observe('turn/completed', {
          threadId: 'thread',
          turn: { id: 'turn' }
        })
        break
    }
    expect(await next.collect()).toBeUndefined()
  })

  it('copies accepted snapshot input before asynchronous reads', async () => {
    const { snapshot, next } = await continuationFixture()
    // The collector owns its parsed copy; caller mutation cannot change the expected chain.
    snapshot.items[0].id = 'mutated'
    expect(await next.collect()).toBeDefined()
  })

  it.each([0, 1, 2, 3])('does not retry a failed history RPC at %i', async (index) => {
    const { original, snapshot } = await snapshotFixture()
    original.read.mockClear()
    const read = original.read.getMockImplementation()!
    original.read.mockImplementation(async (...args) => {
      if (original.read.mock.calls.length === index + 1) throw new Error('unavailable')
      return read(...args)
    })
    await expect(
      verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    ).rejects.toThrow()
    expect(original.read).toHaveBeenCalledTimes(index + 1)
  })

  it('stops history reads as soon as current business authority disappears', async () => {
    const { original, snapshot } = await snapshotFixture()
    original.read.mockClear()
    const read = original.read.getMockImplementation()!
    original.read.mockImplementation(async (...args) => {
      if (original.read.mock.calls.length === 2)
        original.current.mockImplementation(() => {
          throw new Error('logout')
        })
      return read(...args)
    })
    await expect(
      verifyClosedNativeTextHistory(original.read, 'thread', [snapshot], original.current)
    ).rejects.toThrow()
    expect(original.read).toHaveBeenCalledTimes(2)
  })
})
