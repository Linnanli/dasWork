import type { BrowserWindow, IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { AccountIpcScope } from './AccountIpcScope'

function fixture(): {
  scope: AccountIpcScope
  handlers: Map<string, (...args: unknown[]) => Promise<unknown>>
  listeners: Map<string, (...args: unknown[]) => void>
  event: IpcMainInvokeEvent
  windows: Map<Electron.WebContents, BrowserWindow>
  revoke(): void
} {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const listeners = new Map<string, (...args: unknown[]) => void>()
  const frame = { url: 'app://-/index.html' }
  const sender = { mainFrame: frame, isDestroyed: () => false }
  const window = { webContents: sender, isDestroyed: () => false }
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent
  let current = true
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: (channel) => handlers.delete(channel),
    on: (channel, handler) => listeners.set(channel, handler),
    removeListener: (channel) => listeners.delete(channel)
  } as unknown as IpcMain
  const windows = new Map([[event.sender, window as unknown as BrowserWindow]])
  const scope = new AccountIpcScope({
    ipcMain,
    windows,
    isCurrent: () => current
  })
  return {
    scope,
    handlers,
    listeners,
    event,
    windows,
    revoke: () => {
      current = false
    }
  }
}

describe('authenticated workbench IPC', () => {
  it('admits only registered top-level windows of this account and revokes them together', () => {
    const f = fixture()
    const frame = { url: 'app://-/index.html' }
    const second = {
      sender: { mainFrame: frame, isDestroyed: () => false },
      senderFrame: frame
    } as unknown as IpcMainInvokeEvent
    expect(() => f.scope.requireSender(second)).toThrow('重新登录')
    f.windows.set(second.sender, {
      webContents: second.sender,
      isDestroyed: () => false
    } as unknown as BrowserWindow)
    f.scope.requireSender(second)
    expect(f.scope.activeWindows()).toHaveLength(2)
    frame.url = 'https://untrusted.invalid/'
    expect(() => f.scope.requireSender(second)).toThrow('重新登录')
    expect(f.scope.activeWindows()).toHaveLength(1)
    frame.url = 'app://-/index.html'
    f.scope.dispose()
    expect(() => f.scope.requireSender(f.event)).toThrow('重新登录')
    expect(() => f.scope.requireSender(second)).toThrow('重新登录')
    expect(f.scope.activeWindows()).toEqual([])
  })

  it('rejects subframes and a revoked account before accessing business services', async () => {
    const f = fixture(),
      service = vi.fn().mockResolvedValue('owned')
    f.scope.ipc.handle('workspace', service)
    await expect(f.handlers.get('workspace')!(f.event)).resolves.toBe('owned')
    expect(() =>
      f.handlers.get('workspace')!({ ...f.event, senderFrame: { url: 'app://-/index.html' } })
    ).toThrow('重新登录')
    f.revoke()
    expect(() => f.handlers.get('workspace')!(f.event)).toThrow('重新登录')
    expect(service).toHaveBeenCalledOnce()
  })

  it('withholds a late result and drains it before another account can replace its stores', async () => {
    const f = fixture()
    let resolve!: (value: string) => void
    f.scope.ipc.handle(
      'history',
      () =>
        new Promise<string>((done) => {
          resolve = done
        })
    )
    const request = f.handlers.get('history')!(f.event)
    await Promise.resolve()
    f.revoke()
    f.scope.dispose()
    const drained = vi.fn()
    const drain = f.scope.drain().then(drained)
    await Promise.resolve()
    expect(drained).not.toHaveBeenCalled()
    expect(f.handlers.size).toBe(0)
    const rejected = expect(request).rejects.toThrow('重新登录')
    resolve('old-account-history')
    await rejected
    await drain
    expect(drained).toHaveBeenCalledOnce()
  })

  it('closes unauthorized stream ports and removes stream listeners on revocation', () => {
    const f = fixture(),
      service = vi.fn(),
      close = vi.fn()
    f.scope.ipc.on('chat:start', service)
    f.revoke()
    f.listeners.get('chat:start')!(
      { ...f.event, ports: [{ close }] } as unknown as IpcMainEvent,
      {}
    )
    expect(close).toHaveBeenCalledOnce()
    expect(service).not.toHaveBeenCalled()
    f.scope.dispose()
    expect(f.listeners.size).toBe(0)
  })
})
