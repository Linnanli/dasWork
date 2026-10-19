import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UIMessageChunk } from 'ai'
import type { CodexChatStreamEvent } from '../../../shared/codexIpcApi'
import type {
  DesktopEnterpriseChatApi,
  EnterpriseChatSnapshot,
  EnterpriseChatRecoveryResult,
  EnterpriseChatResult
} from '../../../shared/enterpriseChatApi'
import { EnterpriseChatConversation } from './EnterpriseChatConversation'

const root = '11111111-1111-4111-8111-111111111111'
const task = '22222222-2222-4222-8222-222222222222'
const other = '33333333-3333-4333-8333-333333333333'
const stopId = '44444444-4444-4444-8444-444444444444'
const prompt = '保留原提问，包括末尾空白。 \n'
const live: EnterpriseChatSnapshot = {
  requestId: root,
  clientTaskId: task,
  phase: 'CREATING',
  nativeTurnId: null,
  runtimeQualified: false,
  rejection: null,
  stop: null
}
const accepted = (snapshot: EnterpriseChatSnapshot = live): EnterpriseChatResult => ({
  ok: true,
  snapshot
})
const recovered = (
  snapshot: EnterpriseChatSnapshot = live,
  text = prompt
): EnterpriseChatRecoveryResult => ({
  ok: true,
  snapshot,
  replay: { state: 'AVAILABLE', originalText: text }
})
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void
  return {
    promise: new Promise<T>((done) => {
      resolve = done
    }),
    resolve: (value) => resolve(value)
  }
}
type Callbacks = Parameters<DesktopEnterpriseChatApi['attach']>[1]
const conversations: EnterpriseChatConversation[] = []
function fixture(mode: 'new' | 'existing' = 'new'): {
  api: DesktopEnterpriseChatApi
  conversation: EnterpriseChatConversation
  detach: ReturnType<typeof vi.fn>
  callbacks(): Callbacks
  emit(event: CodexChatStreamEvent, sequence?: number, runId?: string): void
  text(text: string): void
} {
  let callbacks!: Callbacks
  let sequence = 0
  const detach = vi.fn()
  const api: DesktopEnterpriseChatApi = {
    selectWorkspace: vi.fn().mockResolvedValue({ ok: true, selection: null }),
    list: vi.fn().mockResolvedValue({ ok: true, snapshots: [live] }),
    history: vi.fn().mockResolvedValue({ ok: true, clientTaskId: task, snapshots: [live] }),
    continue: vi.fn().mockResolvedValue(accepted()),
    start: vi.fn().mockResolvedValue(accepted()),
    read: vi.fn().mockResolvedValue(accepted()),
    recover: vi.fn().mockResolvedValue(recovered()),
    stop: vi.fn().mockResolvedValue(
      accepted({
        ...live,
        phase: 'STOP_REQUESTED',
        stop: {
          requestId: stopId,
          credentialCleanupState: 'PENDING',
          upstreamStopState: 'UNKNOWN'
        }
      })
    ),
    attach: vi.fn((_input, receiver) => {
      callbacks = receiver
      sequence = 0
      return detach
    })
  }
  const conversation = new EnterpriseChatConversation(root, api, mode, () => stopId)
  conversations.push(conversation)
  const emit = (event: CodexChatStreamEvent, seq = ++sequence, runId = root): void => {
    callbacks.onEvent({ runId, sequence: seq, event })
  }
  const chunk = (chunk: UIMessageChunk): void => emit({ type: 'chunk', chunk })
  return {
    api,
    conversation,
    detach,
    callbacks: () => callbacks,
    emit,
    text: (text) => {
      chunk({ type: 'start', messageId: 'actual-assistant-message' })
      chunk({ type: 'text-start', id: 'actual-text-item' })
      chunk({ type: 'text-delta', id: 'actual-text-item', delta: text })
      chunk({ type: 'text-end', id: 'actual-text-item' })
    }
  }
}
const messages = (conversation: EnterpriseChatConversation): string[] =>
  conversation
    .getSnapshot()
    .transcript.messages.flatMap((message) =>
      message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : []))
    )
afterEach(() => {
  for (const item of conversations.splice(0)) item.dispose()
})

describe('original enterprise conversation using the native transcript parser', () => {
  it('reserves once and attaches original sequence zero without treating reservation as execution success', async () => {
    const f = fixture()
    const pending = deferred<EnterpriseChatResult>()
    vi.mocked(f.api.start).mockReturnValue(pending.promise)
    const start = f.conversation.start(prompt)
    expect(await f.conversation.start(prompt)).toBe(false)
    expect(await f.conversation.reconnect()).toBe(false)
    pending.resolve(accepted())
    expect(await start).toBe(true)
    expect(f.api.start).toHaveBeenCalledExactlyOnceWith({ requestId: root, text: prompt })
    expect(f.api.attach).toHaveBeenCalledWith(
      { requestId: root, afterSequence: 0 },
      expect.any(Object)
    )
    expect(f.conversation.getSnapshot()).toMatchObject({
      submission: 'RESERVED',
      business: { phase: 'CREATING', nativeTurnId: null, runtimeQualified: false },
      originalText: prompt,
      connection: 'ATTACHED'
    })
    expect(await f.conversation.start('另一次提交')).toBe(false)
    expect(f.api.list).not.toHaveBeenCalled()
  })

  it('validates blank input before consuming the one-shot submission', async () => {
    const f = fixture()
    expect(await f.conversation.start(' \n')).toBe(false)
    expect(f.api.start).not.toHaveBeenCalled()
    expect(await f.conversation.start(prompt)).toBe(true)
  })

  it('keeps the draft after a lost start reply and only reads the original workflow on reconnect', async () => {
    const f = fixture()
    vi.mocked(f.api.start).mockRejectedValue(new Error('Bearer private backend detail'))
    expect(await f.conversation.start(prompt)).toBe(false)
    expect(f.conversation.getSnapshot()).toMatchObject({
      submission: 'UNCERTAIN',
      originalText: prompt
    })
    expect(JSON.stringify(f.conversation.getSnapshot())).not.toContain('private')
    expect(await f.conversation.start(prompt)).toBe(false)
    expect(await f.conversation.reconnect()).toBe(true)
    expect(f.api.start).toHaveBeenCalledOnce()
    expect(f.api.recover).toHaveBeenCalledExactlyOnceWith({ requestId: root })
  })

  it('never starts an existing workflow or manufactures missing cold body history', async () => {
    const f = fixture('existing')
    vi.mocked(f.api.recover).mockResolvedValue({
      ok: true,
      snapshot: { ...live, phase: 'UNKNOWN' },
      replay: { state: 'UNAVAILABLE' }
    })
    expect(await f.conversation.start(prompt)).toBe(false)
    expect(await f.conversation.reconnect()).toBe(false)
    expect(f.conversation.getSnapshot()).toMatchObject({
      submission: 'EXISTING',
      replay: 'UNAVAILABLE',
      originalText: null,
      business: { phase: 'UNKNOWN' }
    })
    expect(f.api.attach).not.toHaveBeenCalled()
    expect(f.api.start).not.toHaveBeenCalled()
  })

  it('replays a completed answer through the existing parser and waits for Main terminal rather than chunk finish', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('原回复')
    f.emit({ type: 'chunk', chunk: { type: 'finish' } })
    await vi.waitFor(() => expect(messages(f.conversation)).toEqual([prompt, '原回复']))
    expect(f.conversation.getSnapshot().transcript.status).toBe('streaming')
    expect(f.conversation.getSnapshot().business?.phase).toBe('CREATING')
    vi.mocked(f.api.read).mockResolvedValue(
      accepted({ ...live, phase: 'COMPLETED', nativeTurnId: 'actual-turn' })
    )
    f.emit({ type: 'finish' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('ready'))
    expect(f.conversation.getSnapshot()).toMatchObject({
      connection: 'CLOSED',
      business: { phase: 'COMPLETED', nativeTurnId: 'actual-turn', runtimeQualified: false }
    })
    expect(f.api.start).not.toHaveBeenCalled()
  })

  it('retains reasoning and native tool input/output instead of reducing replay to plain text', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    const chunks: UIMessageChunk[] = [
      { type: 'start', messageId: 'actual-answer' },
      { type: 'reasoning-start', id: 'reasoning' },
      { type: 'reasoning-delta', id: 'reasoning', delta: '核对中' },
      { type: 'reasoning-end', id: 'reasoning' },
      {
        type: 'tool-input-available',
        toolCallId: 'actual-tool',
        toolName: 'read_file',
        input: { path: 'sample.csv' }
      },
      { type: 'tool-output-available', toolCallId: 'actual-tool', output: { rows: 3 } },
      { type: 'finish' }
    ]
    for (const chunk of chunks) f.emit({ type: 'chunk', chunk })
    f.emit({ type: 'finish' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('ready'))
    const parts = f.conversation
      .getSnapshot()
      .transcript.messages.flatMap((message) => message.parts)
    expect(parts).toContainEqual(expect.objectContaining({ type: 'reasoning', text: '核对中' }))
    expect(parts).toContainEqual(
      expect.objectContaining({
        toolCallId: 'actual-tool',
        input: { path: 'sample.csv' },
        output: { rows: 3 }
      })
    )
  })

  it('preserves queued partial output on a terminal error and exposes only sanitized recovery status', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('已收到的部分')
    f.emit({ type: 'error', error: 'Bearer secret provider traceback' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('error'))
    expect(messages(f.conversation)).toEqual([prompt, '已收到的部分'])
    expect(JSON.stringify(f.conversation.getSnapshot())).not.toMatch(/secret|traceback/)
    expect(f.conversation.getSnapshot().business?.phase).toBe('CREATING')
    expect(f.api.start).not.toHaveBeenCalled()
  })

  it('cannot turn an error chunk into success when Main later closes the journal', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('部分内容')
    f.emit({ type: 'chunk', chunk: { type: 'error', errorText: 'private provider error' } })
    f.emit({ type: 'finish' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('error'))
    expect(messages(f.conversation)).toEqual([prompt, '部分内容'])
    expect(JSON.stringify(f.conversation.getSnapshot())).not.toContain('private')
  })

  it('observes actual interruption separately from business stop and upstream confirmation', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('中断前的内容')
    vi.mocked(f.api.read).mockResolvedValue(
      accepted({ ...live, phase: 'INTERRUPTED', nativeTurnId: 'actual-turn' })
    )
    f.emit({ type: 'aborted' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('ready'))
    expect(f.conversation.getSnapshot().business).toMatchObject({
      phase: 'INTERRUPTED',
      stop: null
    })
    expect(f.api.stop).not.toHaveBeenCalled()
  })

  it('reconstructs one prompt and answer on explicit reconnect and detaches the old subscription', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('原回复')
    await vi.waitFor(() => expect(messages(f.conversation)).toEqual([prompt, '原回复']))
    const old = f.callbacks()
    await f.conversation.reconnect()
    old.onUnavailable('AUTH_CHANGED')
    f.text('原回复')
    await vi.waitFor(() => expect(messages(f.conversation)).toEqual([prompt, '原回复']))
    expect(f.detach).toHaveBeenCalledOnce()
    expect(f.api.attach).toHaveBeenNthCalledWith(
      2,
      { requestId: root, afterSequence: 0 },
      expect.any(Object)
    )
    expect(f.api.start).not.toHaveBeenCalled()
    expect(f.api.stop).not.toHaveBeenCalled()
  })

  it.each(['gap', 'foreign'] as const)(
    'fails closed on a %s envelope without retry or another turn',
    async (kind) => {
      const f = fixture('existing')
      await f.conversation.reconnect()
      f.emit(
        { type: 'chunk', chunk: { type: 'text-start', id: 'unexpected' } },
        kind === 'gap' ? 2 : 1,
        kind === 'foreign' ? other : root
      )
      await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('error'))
      expect(f.conversation.getSnapshot()).toMatchObject({
        connection: 'UNAVAILABLE',
        error: 'STREAM_UNAVAILABLE'
      })
      expect(messages(f.conversation)).toEqual([prompt])
      expect(f.api.start).not.toHaveBeenCalled()
    }
  )

  it('ignores replayed duplicate sequence numbers before parsing another delta', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('一次')
    f.emit(
      { type: 'chunk', chunk: { type: 'text-delta', id: 'actual-text-item', delta: '重复' } },
      3
    )
    await vi.waitFor(() => expect(messages(f.conversation)).toEqual([prompt, '一次']))
  })

  it('purges body and metadata immediately on an ownership/session failure and ignores late events', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('旧会话内容')
    await vi.waitFor(() => expect(messages(f.conversation)).toHaveLength(2))
    f.callbacks().onUnavailable('AUTH_CHANGED')
    f.emit({ type: 'chunk', chunk: { type: 'text-delta', id: 'actual-text-item', delta: '迟到' } })
    expect(f.conversation.getSnapshot()).toMatchObject({
      originalText: null,
      business: null,
      error: 'AUTH_CHANGED',
      replay: 'UNAVAILABLE',
      transcript: { messages: [] }
    })
    expect(f.detach).toHaveBeenCalledOnce()
  })

  it('submits one immutable stop and never interprets credential cleanup as confirmed upstream stop', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    const first = f.conversation.stop(),
      second = f.conversation.stop()
    expect(first).toBe(second)
    expect(await first).toBe(true)
    expect(await f.conversation.stop()).toBe(true)
    expect(f.api.stop).toHaveBeenCalledExactlyOnceWith({
      requestId: stopId,
      workflowRequestId: root
    })
    expect(f.conversation.getSnapshot().business).toMatchObject({
      phase: 'STOP_REQUESTED',
      stop: { credentialCleanupState: 'PENDING', upstreamStopState: 'UNKNOWN' }
    })
    expect(f.detach).not.toHaveBeenCalled()
  })

  it('does not repeat an uncertain stop; status lookup still reads the original business request', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    vi.mocked(f.api.stop).mockRejectedValue(new Error('secret stop details'))
    expect(await f.conversation.stop()).toBe(false)
    expect(await f.conversation.stop()).toBe(false)
    expect(f.api.stop).toHaveBeenCalledOnce()
    expect(await f.conversation.refreshStatus()).toBe(true)
    expect(f.api.read).toHaveBeenCalledExactlyOnceWith({ requestId: root })
    expect(JSON.stringify(f.conversation.getSnapshot())).not.toContain('secret')
  })

  it('observes a stop already held by Main without creating a new stop operation', async () => {
    const f = fixture('existing')
    vi.mocked(f.api.recover).mockResolvedValue(
      recovered({
        ...live,
        phase: 'STOP_REQUESTED',
        stop: {
          requestId: other,
          credentialCleanupState: 'CONFIRMED',
          upstreamStopState: 'UNKNOWN'
        }
      })
    )
    await f.conversation.reconnect()
    expect(await f.conversation.stop()).toBe(true)
    expect(f.api.stop).not.toHaveBeenCalled()
    expect(f.conversation.getSnapshot().business?.stop?.upstreamStopState).toBe('UNKNOWN')
  })

  it('view disposal detaches without stopping and discards late private replay data', async () => {
    const f = fixture('existing')
    await f.conversation.reconnect()
    f.text('旧消息')
    const listener = vi.fn()
    f.conversation.subscribe(listener)
    f.conversation.dispose()
    f.callbacks().onUnavailable('AUTH_CHANGED')
    expect(f.detach).toHaveBeenCalledOnce()
    expect(f.api.stop).not.toHaveBeenCalled()
    expect(f.conversation.getSnapshot().originalText).toBeNull()
    expect(f.conversation.getSnapshot().transcript.messages).toEqual([])
    expect(listener).not.toHaveBeenCalled()
    expect(await f.conversation.reconnect()).toBe(false)
  })

  it('discards recovery that finishes after disposal and never attaches its body', async () => {
    const f = fixture('existing'),
      pending = deferred<EnterpriseChatRecoveryResult>()
    vi.mocked(f.api.recover).mockReturnValue(pending.promise)
    const reconnect = f.conversation.reconnect()
    f.conversation.dispose()
    pending.resolve(recovered())
    expect(await reconnect).toBe(false)
    expect(f.api.attach).not.toHaveBeenCalled()
  })

  it.each(['request', 'task', 'text'] as const)(
    'rejects a changed original %s in a later recovery reply',
    async (kind) => {
      const f = fixture('existing')
      await f.conversation.reconnect()
      vi.mocked(f.api.recover).mockResolvedValue(
        recovered(
          {
            ...live,
            ...(kind === 'request' ? { requestId: other } : {}),
            ...(kind === 'task' ? { clientTaskId: other } : {})
          },
          kind === 'text' ? '被替换的正文' : prompt
        )
      )
      expect(await f.conversation.reconnect()).toBe(false)
      expect(f.conversation.getSnapshot().error).toBe('NATIVE_UNAVAILABLE')
      expect(f.conversation.getSnapshot().originalText).toBe(prompt)
      expect(f.api.attach).toHaveBeenCalledOnce()
    }
  )

  it('retains explicit pre-turn rejection metadata without inventing a native outcome', async () => {
    const f = fixture('existing')
    const rejected: EnterpriseChatSnapshot = {
      ...live,
      phase: 'REJECTED',
      rejection: { stage: 'PREPARATION', reasonCode: 'TASK_NOT_READY' }
    }
    vi.mocked(f.api.recover).mockResolvedValue(recovered(rejected))
    vi.mocked(f.api.read).mockResolvedValue(accepted(rejected))
    await f.conversation.reconnect()
    f.emit({ type: 'error', error: '拒绝' })
    await vi.waitFor(() => expect(f.conversation.getSnapshot().transcript.status).toBe('error'))
    expect(f.conversation.getSnapshot().business).toEqual(rejected)
    expect(f.api.start).not.toHaveBeenCalled()
  })

  it('closes a synchronously failed attach and permits only a later explicit reconnect', async () => {
    const f = fixture('existing')
    vi.mocked(f.api.attach).mockImplementationOnce(() => {
      throw new Error('private attach detail')
    })
    expect(await f.conversation.reconnect()).toBe(false)
    expect(f.conversation.getSnapshot().error).toBe('STREAM_UNAVAILABLE')
    expect(await f.conversation.reconnect()).toBe(true)
    expect(f.api.attach).toHaveBeenCalledTimes(2)
    expect(f.api.start).not.toHaveBeenCalled()
  })
})

it('detaches and fails replay if a syntactically valid delta has no matching text start', async () => {
  const f = fixture('existing')
  await f.conversation.reconnect()
  f.emit({ type: 'chunk', chunk: { type: 'text-delta', id: 'missing-text', delta: 'unattached' } })
  await vi.waitFor(() => expect(f.conversation.getSnapshot().connection).toBe('UNAVAILABLE'))
  expect(f.conversation.getSnapshot().error).toBe('STREAM_UNAVAILABLE')
  expect(f.detach).toHaveBeenCalledOnce()
  expect(f.api.start).not.toHaveBeenCalled()
  expect(f.api.stop).not.toHaveBeenCalled()
})

it('does not allow an older read to overwrite a newly saved stop intent', async () => {
  const f = fixture('existing')
  await f.conversation.reconnect()
  const pending = deferred<EnterpriseChatResult>()
  vi.mocked(f.api.read).mockReturnValue(pending.promise)
  const reading = f.conversation.refreshStatus()
  await f.conversation.stop()
  pending.resolve(accepted())
  expect(await reading).toBe(false)
  expect(f.conversation.getSnapshot().business?.phase).toBe('STOP_REQUESTED')
})

it('does not let a late stop response overwrite a newer observed original native terminal', async () => {
  const f = fixture('existing')
  await f.conversation.reconnect()
  const pending = deferred<EnterpriseChatResult>()
  vi.mocked(f.api.stop).mockReturnValue(pending.promise)
  const stopping = f.conversation.stop()
  await vi.waitFor(() => expect(f.api.stop).toHaveBeenCalledOnce())
  vi.mocked(f.api.read).mockResolvedValue(
    accepted({ ...live, phase: 'COMPLETED', nativeTurnId: 'actual-turn' })
  )
  expect(await f.conversation.refreshStatus()).toBe(true)
  pending.resolve(
    accepted({
      ...live,
      phase: 'STOP_REQUESTED',
      stop: { requestId: stopId, credentialCleanupState: 'PENDING', upstreamStopState: 'UNKNOWN' }
    })
  )
  expect(await stopping).toBe(false)
  expect(f.conversation.getSnapshot().business?.phase).toBe('COMPLETED')
})

it('a stop acknowledgement missing its durable intent is unconfirmed and is not retried', async () => {
  const f = fixture('existing')
  await f.conversation.reconnect()
  vi.mocked(f.api.stop).mockResolvedValue(accepted())
  expect(await f.conversation.stop()).toBe(false)
  expect(await f.conversation.stop()).toBe(false)
  expect(f.conversation.getSnapshot().error).toBe('NATIVE_UNAVAILABLE')
  expect(f.api.stop).toHaveBeenCalledOnce()
})

it('does not turn an old pending start acknowledgement into another automatic attachment after a stop', async () => {
  const f = fixture()
  const pending = deferred<EnterpriseChatResult>()
  vi.mocked(f.api.start).mockReturnValue(pending.promise)
  const starting = f.conversation.start(prompt)
  await f.conversation.stop()
  pending.resolve(accepted())
  expect(await starting).toBe(false)
  expect(f.conversation.getSnapshot()).toMatchObject({
    submission: 'UNCERTAIN',
    business: { phase: 'STOP_REQUESTED' }
  })
  expect(f.api.recover).not.toHaveBeenCalled()
  expect(f.api.attach).not.toHaveBeenCalled()
  expect(f.api.start).toHaveBeenCalledOnce()
})

it('can check a still-pending start by its original root and ignores its late acknowledgement without replaying execution', async () => {
  const f = fixture(),
    pending = deferred<EnterpriseChatResult>()
  vi.mocked(f.api.start).mockReturnValue(pending.promise)
  const starting = f.conversation.start(prompt)
  expect(await f.conversation.refreshStatus()).toBe(true)
  expect(f.conversation.getSnapshot()).toMatchObject({
    submission: 'RESERVED',
    originalText: prompt,
    business: { phase: 'CREATING' }
  })
  pending.resolve(accepted())
  expect(await starting).toBe(false)
  expect(f.api.start).toHaveBeenCalledOnce()
  expect(f.api.recover).not.toHaveBeenCalled()
  expect(f.api.attach).not.toHaveBeenCalled()
  expect(await f.conversation.reconnect()).toBe(true)
  expect(f.api.start).toHaveBeenCalledOnce()
})

describe('explicit successor using an immutable predecessor', () => {
  it('submits the new input once and recovers only its original ID after a lost continuation reply', async () => {
    const f = fixture(),
      next = new EnterpriseChatConversation(other, f.api, 'new', () => stopId, {
        requestId: root,
        clientTaskId: task
      })
    conversations.push(next)
    vi.mocked(f.api.continue).mockRejectedValue(new Error('Bearer private'))
    expect(await next.start('new explicit input')).toBe(false)
    expect(await next.start('new explicit input')).toBe(false)
    vi.mocked(f.api.recover).mockResolvedValue(
      recovered({ ...live, requestId: other }, 'new explicit input')
    )
    expect(await next.reconnect()).toBe(true)
    expect(f.api.continue).toHaveBeenCalledExactlyOnceWith({
      requestId: other,
      workflowRequestId: root,
      text: 'new explicit input'
    })
    expect(f.api.recover).toHaveBeenCalledExactlyOnceWith({ requestId: other })
    expect(f.api.start).not.toHaveBeenCalled()
  })
  it('rejects a successor acknowledgement for a different permanent task', async () => {
    const f = fixture(),
      next = new EnterpriseChatConversation(other, f.api, 'new', () => stopId, {
        requestId: root,
        clientTaskId: task
      })
    conversations.push(next)
    vi.mocked(f.api.continue).mockResolvedValue(
      accepted({ ...live, requestId: other, clientTaskId: stopId })
    )
    expect(await next.start('explicit input')).toBe(false)
    expect(next.getSnapshot().business).toBeNull()
    expect(f.api.attach).not.toHaveBeenCalled()
    expect(f.api.start).not.toHaveBeenCalled()
  })
})

it('binds recovered history bodies to the selected original task and actual turn', async () => {
  const f = fixture('existing'),
    conversation = new EnterpriseChatConversation(
      root,
      f.api,
      'existing',
      undefined,
      undefined,
      live
    )
  conversations.push(conversation)
  vi.mocked(f.api.recover).mockResolvedValue(
    recovered({ ...live, clientTaskId: other }, 'foreign original body')
  )
  expect(await conversation.reconnect()).toBe(false)
  expect(conversation.getSnapshot().originalText).toBeNull()
  expect(f.api.attach).not.toHaveBeenCalled()
})
