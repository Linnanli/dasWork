import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { enterpriseChatChannels, type EnterpriseChatSnapshot } from '../../shared/enterpriseChatApi'
import { registerEnterpriseChatIpc } from './registerEnterpriseChatIpc'
import type { EnterpriseTaskService } from './EnterpriseTaskService'
class Port extends EventEmitter {
  closed = false
  postMessage = vi.fn()
  start = vi.fn()
  close = vi.fn(() => {
    if (this.closed) return
    this.closed = true
    this.emit('close')
  })
}
function setup(): {
  handlers: Map<string, (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>>
  events: Map<string, (event: IpcMainEvent, payload: unknown) => void>
  event: IpcMainEvent
  sender: EventEmitter
  port: Port
  service: {
    selectNativeChatWorkspace: ReturnType<typeof vi.fn>
    listNativeChats: ReturnType<typeof vi.fn>
    launchNativeChatContinuation: ReturnType<typeof vi.fn>
    readNativeChatHistory: ReturnType<typeof vi.fn>
    launchNativeChat: ReturnType<typeof vi.fn>
    readNativeChat: ReturnType<typeof vi.fn>
    recoverNativeChat: ReturnType<typeof vi.fn>
    stopNativeChat: ReturnType<typeof vi.fn>
    attachNativeChat: ReturnType<typeof vi.fn>
  }
  detach: ReturnType<typeof vi.fn<() => void>>
  snapshot: EnterpriseChatSnapshot
  dispose(): void
} {
  const handlers = new Map(),
    events = new Map(),
    frame = { url: 'app://-/index.html' },
    sender = Object.assign(new EventEmitter(), { mainFrame: frame, isDestroyed: () => false }),
    port = new Port(),
    detach = vi.fn<() => void>()
  const snapshot: EnterpriseChatSnapshot = {
    requestId: randomUUID(),
    clientTaskId: randomUUID(),
    phase: 'CREATING',
    nativeTurnId: null,
    runtimeQualified: false,
    stop: null
  }
  const service = {
    selectNativeChatWorkspace: vi.fn().mockResolvedValue(null),
    listNativeChats: vi.fn().mockResolvedValue([]),
    launchNativeChatContinuation: vi.fn().mockResolvedValue(snapshot),
    readNativeChatHistory: vi
      .fn()
      .mockResolvedValue({ clientTaskId: snapshot.clientTaskId, snapshots: [snapshot] }),
    launchNativeChat: vi.fn().mockResolvedValue(snapshot),
    readNativeChat: vi.fn().mockResolvedValue(snapshot),
    recoverNativeChat: vi.fn().mockResolvedValue({
      ok: true,
      snapshot,
      replay: { state: 'AVAILABLE', originalText: 'original prompt' }
    }),
    stopNativeChat: vi.fn().mockResolvedValue(snapshot),
    attachNativeChat: vi.fn().mockImplementation(async (input, subscriber) => {
      subscriber.send({
        type: 'ready',
        requestId: input.requestId,
        lastSequence: 0,
        terminal: false
      })
      return detach
    })
  }
  const registration = registerEnterpriseChatIpc({
    ipcMain: {
      handle: (channel, handler) => {
        handlers.set(channel, handler)
      },
      removeHandler: (channel) => {
        handlers.delete(channel)
      },
      on: (channel, handler) => {
        events.set(channel, handler)
        return undefined as never
      },
      removeListener: (channel) => {
        events.delete(channel)
        return undefined as never
      }
    },
    service: service as unknown as EnterpriseTaskService,
    windowForSender: () =>
      ({ webContents: sender, isDestroyed: () => false }) as unknown as BrowserWindow
  })
  return {
    handlers,
    events,
    event: { sender, senderFrame: frame, ports: [port] } as unknown as IpcMainEvent,
    sender,
    port,
    service,
    detach,
    snapshot,
    dispose: registration.dispose
  }
}
const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
describe('enterprise chat IPC main window and original-run boundary', () => {
  it('exposes business start/read/stop only and acknowledges the original durable reservation', async () => {
    const f = setup(),
      request = { requestId: f.snapshot.requestId, text: 'hello' }
    expect(
      await f.handlers.get(enterpriseChatChannels.start)!(
        f.event as unknown as IpcMainInvokeEvent,
        request
      )
    ).toEqual({ ok: true, snapshot: f.snapshot })
    expect(f.service.launchNativeChat).toHaveBeenCalledWith(request)
    await f.handlers.get(enterpriseChatChannels.read)!(f.event as unknown as IpcMainInvokeEvent, {
      requestId: request.requestId
    })
    const stop = { requestId: randomUUID(), workflowRequestId: request.requestId }
    await f.handlers.get(enterpriseChatChannels.stop)!(
      f.event as unknown as IpcMainInvokeEvent,
      stop
    )
    expect(f.service.readNativeChat).toHaveBeenCalledWith({ requestId: request.requestId })
    expect(f.service.stopNativeChat).toHaveBeenCalledWith(stop)
    expect(
      await f.handlers.get(enterpriseChatChannels.list)!(
        f.event as unknown as IpcMainInvokeEvent,
        {}
      )
    ).toEqual({ ok: true, snapshots: [] })
    expect([...f.handlers.keys()].some((c) => /claim|turn\/|provider/.test(c))).toBe(false)
    f.dispose()
    expect(f.handlers.size + f.events.size).toBe(0)
  })
  it.each(['model', 'apiKey', 'nativeThreadId', 'signature', 'sessionRef'])(
    'rejects injected %s before starting',
    (field) => {
      const f = setup()
      return f.handlers.get(enterpriseChatChannels.start)!(
        f.event as unknown as IpcMainInvokeEvent,
        { requestId: f.snapshot.requestId, text: 'hello', [field]: 'private' }
      ).then((result) => {
        expect(result).toEqual({ ok: false, code: 'INVALID_REQUEST' })
        expect(f.service.launchNativeChat).not.toHaveBeenCalled()
      })
    }
  )
  it('sanitizes unexpected service errors and rejects extra fields in a Main snapshot', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseChatChannels.read)!,
      input = { requestId: f.snapshot.requestId }
    f.service.readNativeChat.mockRejectedValueOnce(new Error('sk-private-provider-config'))
    expect(await invoke(f.event as unknown as IpcMainInvokeEvent, input)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    f.service.readNativeChat.mockResolvedValueOnce({ ...f.snapshot, key: 'private' })
    expect(await invoke(f.event as unknown as IpcMainInvokeEvent, input)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
  })
  it('refuses subframes/external senders and closes their transferred ports before authority calls', async () => {
    for (const changed of [
      { senderFrame: { url: 'https://external.test' } },
      { senderFrame: { url: 'app://-/index.html' } },
      { sender: { isDestroyed: () => false } }
    ]) {
      const f = setup(),
        event = { ...f.event, ...changed } as unknown as IpcMainEvent
      expect(
        await f.handlers.get(enterpriseChatChannels.start)!(
          event as unknown as IpcMainInvokeEvent,
          { requestId: f.snapshot.requestId, text: 'hello' }
        )
      ).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
      f.events.get(enterpriseChatChannels.attach)!(event, {
        requestId: f.snapshot.requestId,
        streamId: randomUUID(),
        afterSequence: 0
      })
      await flush()
      expect(f.service.launchNativeChat).not.toHaveBeenCalled()
      expect(f.service.attachNativeChat).not.toHaveBeenCalled()
      expect(f.port.closed).toBe(true)
    }
  })
  it('attaches and detaches an original subscription without calling business start or stop', async () => {
    const f = setup(),
      input = { requestId: f.snapshot.requestId, streamId: randomUUID(), afterSequence: 0 }
    f.events.get(enterpriseChatChannels.attach)!(f.event, input)
    await flush()
    expect(f.port.postMessage).toHaveBeenCalledWith({
      type: 'ready',
      requestId: input.requestId,
      lastSequence: 0,
      terminal: false
    })
    f.port.close()
    expect(f.detach).toHaveBeenCalledOnce()
    expect(f.service.launchNativeChat).not.toHaveBeenCalled()
    expect(f.service.stopNativeChat).not.toHaveBeenCalled()
    expect(f.sender.listenerCount('did-start-navigation')).toBe(0)
  })
  it('detaches a subscription that finishes authorization after its window navigates', async () => {
    const f = setup()
    let release!: (value: () => void) => void
    f.service.attachNativeChat.mockReturnValue(
      new Promise<() => void>((resolve) => {
        release = resolve
      })
    )
    f.events.get(enterpriseChatChannels.attach)!(f.event, {
      requestId: f.snapshot.requestId,
      streamId: randomUUID(),
      afterSequence: 0
    })
    f.sender.emit('did-start-navigation', {}, 'app://-/index.html', false, true)
    release(f.detach)
    await flush()
    expect(f.port.closed).toBe(true)
    expect(f.detach).toHaveBeenCalledOnce()
    expect(f.service.stopNativeChat).not.toHaveBeenCalled()
  })
  it('closes all active ports and subscriptions on disposal and refuses later requests', async () => {
    const f = setup()
    f.events.get(enterpriseChatChannels.attach)!(f.event, {
      requestId: f.snapshot.requestId,
      streamId: randomUUID(),
      afterSequence: 0
    })
    await flush()
    const invoke = f.handlers.get(enterpriseChatChannels.read)!
    f.dispose()
    expect(f.port.closed).toBe(true)
    expect(f.detach).toHaveBeenCalledOnce()
    expect(
      await invoke(f.event as unknown as IpcMainInvokeEvent, { requestId: f.snapshot.requestId })
    ).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
  })
  it('closes all unexpected ports and rejects raw execution authority before attach', async () => {
    const f = setup(),
      second = new Port()
    f.events.get(enterpriseChatChannels.attach)!(
      { ...f.event, ports: [f.port, second] } as unknown as IpcMainEvent,
      {}
    )
    await flush()
    expect(f.port.closed && second.closed).toBe(true)
    expect(f.service.attachNativeChat).not.toHaveBeenCalled()
  })
  it('routes only a business root to read-only recovery and disposes the additional handler', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseChatChannels.recover)!,
      request = { requestId: f.snapshot.requestId }
    expect(await invoke(f.event as unknown as IpcMainInvokeEvent, request)).toEqual({
      ok: true,
      snapshot: f.snapshot,
      replay: { state: 'AVAILABLE', originalText: 'original prompt' }
    })
    expect(f.service.recoverNativeChat).toHaveBeenCalledWith(request)
    for (const call of [
      f.service.launchNativeChat,
      f.service.stopNativeChat,
      f.service.attachNativeChat
    ])
      expect(call).not.toHaveBeenCalled()
    f.dispose()
    expect(f.handlers.size + f.events.size).toBe(0)
  })
  it('refuses caller body/config injection and an untrusted window before a recovery body is read', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseChatChannels.recover)!,
      request = { requestId: f.snapshot.requestId }
    expect(
      await invoke(f.event as unknown as IpcMainInvokeEvent, {
        ...request,
        originalText: 'injected'
      })
    ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(
      await invoke(
        { ...f.event, senderFrame: { url: 'app://-/index.html' } } as unknown as IpcMainInvokeEvent,
        request
      )
    ).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
    expect(f.service.recoverNativeChat).not.toHaveBeenCalled()
  })
  it('discards a recovered body if its Main window navigates while the owner check is pending', async () => {
    const f = setup()
    let resolve!: (value: unknown) => void
    f.service.recoverNativeChat.mockReturnValue(
      new Promise((r) => {
        resolve = r
      })
    )
    const response = f.handlers.get(enterpriseChatChannels.recover)!(
      f.event as unknown as IpcMainInvokeEvent,
      { requestId: f.snapshot.requestId }
    )
    Object.assign(f.event.senderFrame!, { url: 'https://external.test' })
    resolve({
      ok: true,
      snapshot: f.snapshot,
      replay: { state: 'AVAILABLE', originalText: 'private prompt' }
    })
    expect(await response).toEqual({ ok: false, code: 'AUTH_CHANGED' })
  })
  it('sanitizes recovery errors, rejects a mismatched root and refuses extra secret response fields', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseChatChannels.recover)!,
      request = { requestId: f.snapshot.requestId }
    for (const response of [
      {
        ok: true,
        snapshot: { ...f.snapshot, requestId: randomUUID() },
        replay: { state: 'AVAILABLE', originalText: 'other body' }
      },
      {
        ok: true,
        snapshot: f.snapshot,
        replay: { state: 'AVAILABLE', originalText: 'body', key: 'secret' }
      }
    ]) {
      f.service.recoverNativeChat.mockResolvedValueOnce(response)
      expect(await invoke(f.event as unknown as IpcMainInvokeEvent, request)).toEqual({
        ok: false,
        code: 'NATIVE_UNAVAILABLE'
      })
    }
    f.service.recoverNativeChat.mockRejectedValueOnce(new Error('Bearer private'))
    expect(await invoke(f.event as unknown as IpcMainInvokeEvent, request)).toEqual({
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
  })
})

it.each(['start', 'read', 'stop'] as const)(
  'rejects a foreign original workflow in Main %s replies',
  async (action) => {
    const f = setup(),
      originalId = randomUUID()
    const payload =
      action === 'start'
        ? { requestId: originalId, text: 'prompt' }
        : action === 'stop'
          ? { requestId: randomUUID(), workflowRequestId: originalId }
          : { requestId: originalId }
    const result = await f.handlers.get(enterpriseChatChannels[action])!(
      f.event as unknown as IpcMainInvokeEvent,
      payload
    )
    expect(result).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    f.dispose()
  }
)

it('routes explicit next input to durable continuation admission and history to metadata only', async () => {
  const f = setup(),
    input = { requestId: f.snapshot.requestId, workflowRequestId: randomUUID(), text: 'next' }
  expect(
    await f.handlers.get(enterpriseChatChannels.continue)!(
      f.event as unknown as IpcMainInvokeEvent,
      input
    )
  ).toEqual({ ok: true, snapshot: f.snapshot })
  expect(f.service.launchNativeChatContinuation).toHaveBeenCalledExactlyOnceWith(input)
  expect(
    await f.handlers.get(enterpriseChatChannels.history)!(
      f.event as unknown as IpcMainInvokeEvent,
      { requestId: f.snapshot.requestId }
    )
  ).toEqual({ ok: true, clientTaskId: f.snapshot.clientTaskId, snapshots: [f.snapshot] })
  expect(f.service.readNativeChatHistory).toHaveBeenCalledOnce()
  expect(f.service.launchNativeChat).not.toHaveBeenCalled()
  f.dispose()
  expect(f.handlers.size + f.events.size).toBe(0)
})
it('rejects untrusted continuation frames, reused IDs and execution injection before any admission', async () => {
  const f = setup(),
    invoke = f.handlers.get(enterpriseChatChannels.continue)!,
    input = { requestId: f.snapshot.requestId, workflowRequestId: randomUUID(), text: 'next' }
  expect(
    await invoke(
      { ...f.event, senderFrame: { url: 'app://-/index.html' } } as unknown as IpcMainInvokeEvent,
      input
    )
  ).toEqual({ ok: false, code: 'AUTH_UNAVAILABLE' })
  for (const change of [{ workflowRequestId: input.requestId }, { key: 'private' }, { text: '  ' }])
    expect(await invoke(f.event as unknown as IpcMainInvokeEvent, { ...input, ...change })).toEqual(
      { ok: false, code: 'INVALID_REQUEST' }
    )
  expect(f.service.launchNativeChatContinuation).not.toHaveBeenCalled()
  f.dispose()
})
it('discards history on navigation and refuses a foreign history or successor response', async () => {
  const f = setup(),
    event = f.event as unknown as IpcMainInvokeEvent
  f.service.readNativeChatHistory.mockResolvedValueOnce({
    clientTaskId: f.snapshot.clientTaskId,
    snapshots: [{ ...f.snapshot, requestId: randomUUID() }]
  })
  expect(
    await f.handlers.get(enterpriseChatChannels.history)!(event, {
      requestId: f.snapshot.requestId
    })
  ).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
  expect(
    await f.handlers.get(enterpriseChatChannels.continue)!(event, {
      requestId: randomUUID(),
      workflowRequestId: f.snapshot.requestId,
      text: 'next'
    })
  ).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
  let done!: (value: unknown) => void
  f.service.readNativeChatHistory.mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve
    })
  )
  const reading = f.handlers.get(enterpriseChatChannels.history)!(event, {
    requestId: f.snapshot.requestId
  })
  Object.assign(f.event.senderFrame!, { url: 'https://external.test' })
  done({ clientTaskId: f.snapshot.clientTaskId, snapshots: [f.snapshot] })
  expect(await reading).toEqual({ ok: false, code: 'AUTH_CHANGED' })
  f.dispose()
})

it('workspace IPC accepts only a mode and rejects Renderer-supplied paths', async () => {
  const f = setup(),
    handler = f.handlers.get(enterpriseChatChannels.selectWorkspace)!
  expect(
    await handler(f.event as unknown as IpcMainInvokeEvent, { mode: 'READ_ONLY', root: '/private' })
  ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
  expect(f.service.selectNativeChatWorkspace).not.toHaveBeenCalled()
  expect(await handler(f.event as unknown as IpcMainInvokeEvent, { mode: 'READ_ONLY' })).toEqual({
    ok: true,
    selection: null
  })
  expect(f.service.selectNativeChatWorkspace).toHaveBeenCalledWith({ mode: 'READ_ONLY' })
  f.dispose()
  expect(f.handlers.has(enterpriseChatChannels.selectWorkspace)).toBe(false)
})
