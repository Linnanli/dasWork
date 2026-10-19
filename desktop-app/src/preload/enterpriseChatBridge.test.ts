import type { CodexChatStreamEnvelope } from '../shared/codexIpcApi'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createEnterpriseChatBridge } from './enterpriseChatBridge'
import type { EnterpriseChatError, EnterpriseChatPortMessage } from '../shared/enterpriseChatApi'
function setup(): {
  bridge: ReturnType<typeof createEnterpriseChatBridge>
  invoke: ReturnType<typeof vi.fn>
  post: ReturnType<typeof vi.fn>
  unavailable: ReturnType<typeof vi.fn<(code: EnterpriseChatError) => void>>
  events: ReturnType<typeof vi.fn<(envelope: CodexChatStreamEnvelope) => void>>
  close: ReturnType<typeof vi.fn>
  emit(data: unknown): void
  attach(afterSequence?: number): () => void
  requestId: string
} {
  const requestId = randomUUID(),
    invoke = vi.fn(),
    post = vi.fn(),
    close = vi.fn(),
    unavailable = vi.fn<(code: EnterpriseChatError) => void>(),
    events = vi.fn<(envelope: CodexChatStreamEnvelope) => void>()
  const port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onmessageerror: null as (() => void) | null,
    close,
    start: vi.fn()
  }
  const bridge = createEnterpriseChatBridge({
    invoke,
    postAttach: post,
    createStreamId: randomUUID,
    createMessageChannel: () =>
      ({ port1: port, port2: { close: vi.fn() } }) as unknown as MessageChannel
  })
  return {
    bridge,
    invoke,
    post,
    unavailable,
    events,
    close,
    requestId,
    emit: (data) => port.onmessage?.({ data } as MessageEvent),
    attach: (afterSequence) =>
      bridge.attach({ requestId, afterSequence }, { onEvent: events, onUnavailable: unavailable })
  }
}
describe('enterprise chat preload whitelist and original stream receiver', () => {
  it('sends only fixed business channels and rejects sensitive inputs/results', async () => {
    const f = setup(),
      request = { requestId: f.requestId, text: 'hello' },
      snapshot = {
        requestId: f.requestId,
        clientTaskId: randomUUID(),
        phase: 'CREATING',
        nativeTurnId: null,
        runtimeQualified: false,
        stop: null
      }
    f.invoke.mockResolvedValue({ ok: true, snapshot })
    expect(await f.bridge.start(request)).toEqual({ ok: true, snapshot })
    await f.bridge.read({ requestId: f.requestId })
    await f.bridge.stop({ requestId: randomUUID(), workflowRequestId: f.requestId })
    expect(f.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      'enterprise-chat:start',
      'enterprise-chat:read',
      'enterprise-chat:stop'
    ])
    expect(await f.bridge.start({ ...request, model: 'injected' } as typeof request)).toEqual({
      ok: false,
      code: 'INVALID_REQUEST'
    })
    f.invoke.mockResolvedValue({ ok: true, snapshot: { ...snapshot, key: 'private' } })
    expect(await f.bridge.read({ requestId: f.requestId })).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    f.invoke.mockRejectedValue(new Error('private provider credential'))
    expect(await f.bridge.read({ requestId: f.requestId })).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
  })
  it('uses a generated subscriber ID and never starts or stops execution when attaching/detaching', () => {
    const f = setup(),
      detach = f.attach(2)
    expect(f.post).toHaveBeenCalledWith(
      { requestId: f.requestId, streamId: expect.any(String), afterSequence: 2 },
      expect.anything()
    )
    detach()
    detach()
    expect(f.close).toHaveBeenCalledOnce()
    expect(f.invoke).not.toHaveBeenCalled()
  })
  it('accepts ordered original replay, ignores duplicate sequence, and closes at the real terminal envelope', () => {
    const f = setup()
    f.attach(1)
    f.emit({ type: 'ready', requestId: f.requestId, lastSequence: 3, terminal: true })
    for (const sequence of [1, 2, 2, 3])
      f.emit({
        type: 'event',
        envelope: {
          runId: f.requestId,
          sequence,
          event:
            sequence === 3
              ? { type: 'finish' }
              : { type: 'chunk', chunk: { type: 'text-delta', id: 'a', delta: 'body' } }
        }
      } satisfies EnterpriseChatPortMessage)
    expect(f.events.mock.calls.map(([e]) => e.sequence)).toEqual([2, 3])
    expect(f.close).toHaveBeenCalledOnce()
    expect(f.unavailable).not.toHaveBeenCalled()
    expect(f.invoke).not.toHaveBeenCalled()
  })
  it.each(['gap', 'foreign', 'before-ready', 'malformed', 'second-ready'])(
    'closes %s streams without automatic restart',
    (kind) => {
      const f = setup()
      f.attach()
      if (kind !== 'before-ready')
        f.emit({ type: 'ready', requestId: f.requestId, lastSequence: 0, terminal: false })
      f.emit(
        kind === 'malformed'
          ? { key: 'private' }
          : kind === 'second-ready'
            ? { type: 'ready', requestId: f.requestId, lastSequence: 0, terminal: false }
            : {
                type: 'event',
                envelope: {
                  runId: kind === 'foreign' ? randomUUID() : f.requestId,
                  sequence: kind === 'gap' ? 2 : 1,
                  event: { type: 'chunk', chunk: { type: 'start' } }
                }
              }
      )
      expect(f.unavailable).toHaveBeenCalledWith('STREAM_UNAVAILABLE')
      expect(f.events).not.toHaveBeenCalled()
      expect(f.invoke).not.toHaveBeenCalled()
      expect(f.post).toHaveBeenCalledOnce()
    }
  )
  it('rejects null/untrusted attach inputs before creating any port', () => {
    const f = setup()
    f.bridge.attach(null as unknown as { requestId: string }, {
      onEvent: f.events,
      onUnavailable: f.unavailable
    })
    f.bridge.attach({ requestId: f.requestId, streamId: randomUUID() } as { requestId: string }, {
      onEvent: f.events,
      onUnavailable: f.unavailable
    })
    expect(f.post).not.toHaveBeenCalled()
    expect(f.unavailable).toHaveBeenCalledTimes(2)
  })
  it('reports lost RAM replay explicitly and never reissues the original business start', () => {
    const f = setup()
    f.attach()
    f.emit({ type: 'unavailable', code: 'STREAM_UNAVAILABLE' })
    expect(f.unavailable).toHaveBeenCalledWith('STREAM_UNAVAILABLE')
    expect(f.close).toHaveBeenCalledOnce()
    expect(f.invoke).not.toHaveBeenCalled()
  })
  it('uses the fixed recovery channel and preserves the distinction between available and missing original bodies', async () => {
    const f = setup(),
      request = { requestId: f.requestId },
      snapshot = {
        ...request,
        clientTaskId: randomUUID(),
        phase: 'UNKNOWN',
        nativeTurnId: null,
        runtimeQualified: false,
        stop: null
      }
    for (const replay of [
      { state: 'AVAILABLE', originalText: 'private original prompt' },
      { state: 'UNAVAILABLE' }
    ]) {
      f.invoke.mockResolvedValueOnce({ ok: true, snapshot, replay })
      expect(await f.bridge.recover(request)).toEqual({ ok: true, snapshot, replay })
    }
    expect(f.invoke.mock.calls).toEqual([
      ['enterprise-chat:recover', request],
      ['enterprise-chat:recover', request]
    ])
    expect(f.post).not.toHaveBeenCalled()
  })
  it('rejects malformed recovery input before IPC and foreign/malformed bodies after IPC', async () => {
    const f = setup(),
      request = { requestId: f.requestId },
      snapshot = {
        ...request,
        clientTaskId: randomUUID(),
        phase: 'UNKNOWN',
        nativeTurnId: null,
        runtimeQualified: false,
        stop: null
      }
    expect(
      await f.bridge.recover({ ...request, originalText: 'injected' } as typeof request)
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(f.invoke).not.toHaveBeenCalled()
    for (const response of [
      {
        ok: true,
        snapshot: { ...snapshot, requestId: randomUUID() },
        replay: { state: 'AVAILABLE', originalText: 'foreign body' }
      },
      { ok: true, snapshot, replay: { state: 'UNAVAILABLE', originalText: 'leaked' } },
      { ok: true, snapshot, replay: { state: 'AVAILABLE', originalText: 'body' }, key: 'secret' }
    ]) {
      f.invoke.mockResolvedValueOnce(response)
      expect(await f.bridge.recover(request)).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    }
    f.invoke.mockRejectedValue(new Error('private credential'))
    expect(await f.bridge.recover(request)).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
  })
})

it.each(['start', 'read', 'stop'] as const)(
  'rejects a foreign original workflow in %s replies',
  async (action) => {
    const f = setup()
    f.invoke.mockResolvedValue({
      ok: true,
      snapshot: {
        requestId: randomUUID(),
        clientTaskId: randomUUID(),
        phase: 'CREATING',
        nativeTurnId: null,
        runtimeQualified: false,
        stop: null
      }
    })
    const result =
      action === 'start'
        ? await f.bridge.start({ requestId: f.requestId, text: 'prompt' })
        : action === 'stop'
          ? await f.bridge.stop({ requestId: randomUUID(), workflowRequestId: f.requestId })
          : await f.bridge.read({ requestId: f.requestId })
    expect(result).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    expect(f.invoke).toHaveBeenCalledOnce()
  }
)

it('exposes explicit continuation and ordered metadata history on fixed channels only', async () => {
  const f = setup(),
    clientTaskId = randomUUID(),
    predecessor = randomUUID()
  const snapshot = {
    requestId: f.requestId,
    clientTaskId,
    phase: 'UNKNOWN',
    nativeTurnId: null,
    runtimeQualified: false,
    stop: null
  }
  const input = {
    requestId: f.requestId,
    workflowRequestId: predecessor,
    text: 'explicit next input'
  }
  f.invoke.mockResolvedValueOnce({ ok: true, snapshot })
  expect(await f.bridge.continue(input)).toEqual({ ok: true, snapshot })
  f.invoke.mockResolvedValueOnce({ ok: true, clientTaskId, snapshots: [snapshot] })
  expect(await f.bridge.history({ requestId: f.requestId })).toEqual({
    ok: true,
    clientTaskId,
    snapshots: [snapshot]
  })
  expect(f.invoke.mock.calls.map(([channel]) => channel)).toEqual([
    'enterprise-chat:continue',
    'enterprise-chat:history'
  ])
  expect(await f.bridge.continue({ ...input, workflowRequestId: f.requestId })).toEqual({
    ok: false,
    code: 'INVALID_REQUEST'
  })
  expect(
    await f.bridge.history({ requestId: f.requestId, apiKey: 'private' } as { requestId: string })
  ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
  expect(f.invoke).toHaveBeenCalledTimes(2)
  expect(f.post).not.toHaveBeenCalled()
})
it('rejects foreign or private history and mismatched successor replies without retrying', async () => {
  const f = setup(),
    clientTaskId = randomUUID()
  const snapshot = {
    requestId: f.requestId,
    clientTaskId,
    phase: 'UNKNOWN',
    nativeTurnId: null,
    runtimeQualified: false,
    stop: null
  }
  for (const snapshots of [
    [{ ...snapshot, requestId: randomUUID() }],
    [{ ...snapshot, key: 'private' }]
  ]) {
    f.invoke.mockResolvedValueOnce({ ok: true, clientTaskId, snapshots })
    expect(await f.bridge.history({ requestId: f.requestId })).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
  }
  f.invoke.mockResolvedValueOnce({ ok: true, snapshot: { ...snapshot, requestId: randomUUID() } })
  expect(
    await f.bridge.continue({
      requestId: f.requestId,
      workflowRequestId: randomUUID(),
      text: 'next'
    })
  ).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
  expect(f.invoke).toHaveBeenCalledTimes(3)
})

it('workspace bridge validates mode, hides private binding metadata and rejects mismatched grants', async () => {
  const f = setup(),
    selection = { id: randomUUID(), root: '/chosen', mode: 'READ_ONLY' }
  expect(
    await f.bridge.selectWorkspace({ mode: 'READ_WRITE', root: '/injected' } as never)
  ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
  expect(f.invoke).not.toHaveBeenCalled()
  f.invoke.mockResolvedValue({ ok: true, selection })
  expect(await f.bridge.selectWorkspace({ mode: 'READ_ONLY' })).toEqual({ ok: true, selection })
  expect(await f.bridge.selectWorkspace({ mode: 'READ_WRITE' })).toEqual({
    ok: false,
    code: 'WORKSPACE_UNAVAILABLE'
  })
  f.invoke.mockResolvedValue({ ok: true, selection: { ...selection, inode: 'private' } })
  expect(await f.bridge.selectWorkspace({ mode: 'READ_ONLY' })).toEqual({
    ok: false,
    code: 'WORKSPACE_UNAVAILABLE'
  })
})
