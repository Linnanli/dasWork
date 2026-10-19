import { randomUUID } from 'node:crypto'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { expect, it, vi } from 'vitest'
import { enterpriseCatalogChannels } from '../../shared/enterpriseCatalogApi'
import type { EnterpriseCatalogService } from './EnterpriseCatalogService'
import { registerEnterpriseCatalogIpc } from './registerEnterpriseCatalogIpc'

it('requires the owning main frame and exact catalog schemas before reaching private control state', async () => {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, input: unknown) => Promise<unknown>
  >()
  const frame = { url: 'app://-/index.html' },
    sender = { mainFrame: frame, isDestroyed: () => false }
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent
  const execute = vi.fn().mockResolvedValue({ ok: false, code: 'AUTH_UNAVAILABLE' })
  const registration = registerEnterpriseCatalogIpc({
    ipcMain: {
      handle: (channel, handler) => {
        handlers.set(channel, handler)
      },
      removeHandler: (channel) => {
        handlers.delete(channel)
      }
    },
    service: { execute } as unknown as EnterpriseCatalogService,
    windowForSender: () =>
      ({ webContents: sender, isDestroyed: () => false }) as unknown as BrowserWindow
  })
  expect([...handlers.keys()]).toEqual(Object.values(enterpriseCatalogChannels))
  const invoke = handlers.get(enterpriseCatalogChannels.refresh)!
  for (const foreign of [
    { ...event, senderFrame: { url: 'https://external.test' } },
    { ...event, senderFrame: { ...frame } },
    { ...event, sender: { ...sender } }
  ])
    await expect(
      invoke(foreign as IpcMainInvokeEvent, { requestId: randomUUID() })
    ).rejects.toThrow('主窗口')
  expect(await invoke(event, { requestId: randomUUID(), userId: '8' })).toEqual({
    ok: false,
    code: 'INVALID_REQUEST'
  })
  expect(execute).not.toHaveBeenCalled()
  expect(await invoke(event, { requestId: randomUUID() })).toEqual({
    ok: false,
    code: 'AUTH_UNAVAILABLE'
  })
  execute.mockResolvedValueOnce({ ok: false, code: 'AUTH_UNAVAILABLE', credential: 'private' })
  await expect(invoke(event, { requestId: randomUUID() })).rejects.toThrow()
  registration.dispose()
  expect(handlers.size).toBe(0)
})
