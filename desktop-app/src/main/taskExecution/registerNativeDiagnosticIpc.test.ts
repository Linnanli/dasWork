import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { AccountIpcScope } from '../auth/AccountIpcScope'
import { registerNativeDiagnosticIpc } from './registerNativeDiagnosticIpc'
import {
  modelDiagnosticChannels,
  modelDiagnosticFailure,
  modelDiagnosticLaunchChannels
} from '../../shared/modelDiagnosticApi'
import { randomUUID } from 'node:crypto'

describe('diagnostic IPC in the authenticated workbench', () => {
  it('rejects foreign senders and disposes diagnostic and launch entry points on account change', async () => {
    const handlers = new Map<
      string,
      (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>
    >()
    const frame = { url: 'app://-/index.html' },
      sender = { mainFrame: frame, isDestroyed: () => false }
    const window = { webContents: sender, isDestroyed: () => false }
    const ipcMain = {
      handle: (channel, handler) => handlers.set(channel, handler),
      removeHandler: (channel) => handlers.delete(channel)
    } as unknown as IpcMain
    const scope = new AccountIpcScope({
      ipcMain,
      window: () => window as unknown as BrowserWindow,
      isCurrent: () => true
    })
    const service = { execute: vi.fn().mockResolvedValue(modelDiagnosticFailure('UNAVAILABLE')) }
    const takeLaunch = vi.fn().mockReturnValue({ operationId: randomUUID() })
    registerNativeDiagnosticIpc(scope.ipc, service, takeLaunch)
    expect([...handlers.keys()]).toEqual([
      ...Object.values(modelDiagnosticChannels),
      modelDiagnosticLaunchChannels.take
    ])
    expect(handlers.has('model-diagnostics:start')).toBe(false)
    const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent,
      input = { operationId: randomUUID() }
    await handlers.get(modelDiagnosticChannels.read)!(event, input)
    expect(service.execute).toHaveBeenCalledExactlyOnceWith('read', input)
    expect(() =>
      handlers.get(modelDiagnosticChannels.cancel)!(
        { ...event, senderFrame: { url: 'https://foreign.example.test' } as never },
        input
      )
    ).toThrow('重新登录')
    expect(service.execute).toHaveBeenCalledOnce()
    await handlers.get(modelDiagnosticLaunchChannels.take)!(event, { operationId: randomUUID() })
    expect(takeLaunch).not.toHaveBeenCalled()
    expect(await handlers.get(modelDiagnosticLaunchChannels.take)!(event, null)).toEqual(
      takeLaunch.mock.results[0].value
    )
    expect(takeLaunch).toHaveBeenCalledOnce()
    scope.dispose()
    expect(handlers.size).toBe(0)
    await scope.drain()
  })
})
