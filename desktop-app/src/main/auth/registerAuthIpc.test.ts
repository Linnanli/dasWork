import { randomUUID } from 'node:crypto'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { enterpriseAuthChannels } from '../../shared/enterpriseAuthApi'
import { AuthService } from './AuthService'
import { registerAuthIpc } from './registerAuthIpc'

const state = {
  status: 'signed-out',
  user: null,
  expiresAt: null,
  errorCode: null
}
function setup(
  url = 'app://-/index.html',
  senderId = 1,
  prepareWorkbench?: () => Promise<void>
): {
  event: IpcMainInvokeEvent
  service: {
    execute: ReturnType<typeof vi.fn>
    failure: ReturnType<typeof vi.fn>
    cancel: ReturnType<typeof vi.fn>
    cancelPending: ReturnType<typeof vi.fn>
  }
  handlers: Map<string, (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>>
  registration: ReturnType<typeof registerAuthIpc>
} {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>
  >()
  const frame = { url },
    sender = { id: senderId, isDestroyed: () => false, mainFrame: frame }
  const window = { isDestroyed: () => false, webContents: sender }
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent
  const service = {
    execute: vi.fn().mockResolvedValue({ ok: true, state }),
    failure: vi.fn((code) => ({ ok: false, state, error: { code, message: '固定错误' } })),
    cancel: vi.fn().mockResolvedValue(undefined),
    cancelPending: vi.fn()
  }
  const registration = registerAuthIpc({
    ipcMain: {
      handle: (channel, handler) => {
        handlers.set(channel, handler)
      },
      removeHandler: (channel) => {
        handlers.delete(channel)
      }
    },
    service: service as unknown as AuthService,
    prepareWorkbench,
    windowForSender: (event) =>
      ({ ...window, webContents: event.sender }) as unknown as BrowserWindow
  })
  return { event, service, handlers, registration }
}
describe('enterprise IPC sender and schema boundary', () => {
  it('prepares workbench APIs before returning a normal authenticated session', async () => {
    let ready!: () => void
    const prepare = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          ready = resolve
        })
    )
    const f = setup('app://-/index.html', 1, prepare)
    const normal = {
      ...state,
      status: 'authenticated',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      user: {
        id: '42',
        login: 'employee',
        name: '员工',
        role: 'EMPLOYEE',
        state: 'ACTIVE',
        version: 1
      }
    }
    f.service.execute.mockResolvedValue({ ok: true, state: normal })
    const received = vi.fn()
    const request = f.handlers.get(enterpriseAuthChannels.getState)!(f.event, {
      requestId: randomUUID(),
      input: {}
    }).then(received)
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    expect(received).not.toHaveBeenCalled()
    ready()
    await request
    expect(received).toHaveBeenCalledWith({ ok: true, state: normal })
  })
  it('registers only identity business channels and removes them on disposal', () => {
    const f = setup()
    expect([...f.handlers.keys()]).toEqual(Object.values(enterpriseAuthChannels))
    f.registration.dispose()
    expect(f.handlers.size).toBe(0)
    expect(f.service.cancelPending).toHaveBeenCalledOnce()
  })
  it('rejects external origins, subframes and destroyed senders before service invocation', async () => {
    const external = setup('https://evil.test/')
    await expect(
      external.handlers.get(enterpriseAuthChannels.getState)!(external.event, {})
    ).rejects.toThrow('桌面主窗口')
    const own = setup()
    await expect(
      own.handlers.get(enterpriseAuthChannels.getState)!(
        { ...own.event, senderFrame: { url: 'app://-/index.html' } } as IpcMainInvokeEvent,
        {}
      )
    ).rejects.toThrow('桌面主窗口')
    await expect(
      own.handlers.get(enterpriseAuthChannels.getState)!(
        {
          ...own.event,
          sender: { ...own.event.sender, isDestroyed: () => true }
        } as IpcMainInvokeEvent,
        {}
      )
    ).rejects.toThrow('桌面主窗口')
    expect(external.service.execute).not.toHaveBeenCalled()
    expect(own.service.execute).not.toHaveBeenCalled()
  })
  it('rejects unknown input fields and duplicate request IDs before issuing a second operation', async () => {
    const f = setup(),
      requestId = randomUUID(),
      invoke = f.handlers.get(enterpriseAuthChannels.login)!
    expect(
      await invoke(f.event, {
        requestId,
        input: { login: 'employee', password: 'synthetic', token: 'forged' }
      })
    ).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } })
    const payload = { requestId, input: { login: 'employee', password: 'synthetic' } }
    expect(await invoke(f.event, payload)).toMatchObject({ ok: true })
    expect(await invoke(f.event, payload)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' }
    })
    expect(f.service.execute).toHaveBeenCalledOnce()
  })
  it('accepts cancellation only from the sender that owns the original request', async () => {
    const f = setup(),
      requestId = randomUUID()
    await f.handlers.get(enterpriseAuthChannels.getState)!(f.event, { requestId, input: {} })
    const other = { ...f.event, sender: { ...f.event.sender, id: 2 } } as IpcMainInvokeEvent
    await f.handlers.get(enterpriseAuthChannels.cancel)!(other, { requestId })
    expect(f.service.cancel).not.toHaveBeenCalled()
    await f.handlers.get(enterpriseAuthChannels.cancel)!(f.event, { requestId })
    expect(f.service.cancel).toHaveBeenCalledWith(requestId)
  })
  it('does not publish unexpected private fields from a service response', async () => {
    const f = setup()
    f.service.execute.mockResolvedValueOnce({ ok: true, state: { ...state, token: 'private' } })
    await expect(
      f.handlers.get(enterpriseAuthChannels.getState)!(f.event, {
        requestId: randomUUID(),
        input: {}
      })
    ).rejects.toThrow()
  })
})
