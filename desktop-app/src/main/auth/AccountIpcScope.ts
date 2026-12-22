import type {
  BrowserWindow,
  IpcMain,
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents
} from 'electron'
import { APP_RENDERER_ORIGIN, frameOriginFromUrl } from '../localMediaProtocol'

/** One authenticated Main workbench. Revocation removes its entry points immediately. */
export class AccountIpcScope {
  private disposed = false
  private readonly controller = new AbortController()
  readonly signal = this.controller.signal
  private readonly handles = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly listeners = new Map<
    string,
    Array<(event: IpcMainEvent, ...args: unknown[]) => void>
  >()
  readonly ipc: Pick<IpcMain, 'handle' | 'removeHandler' | 'on' | 'removeListener'>

  constructor(
    private readonly options: {
      ipcMain: IpcMain
      windows: ReadonlyMap<WebContents, BrowserWindow>
      isCurrent(): boolean
      devRendererUrl?: string
    }
  ) {
    this.ipc = {
      handle: (channel, handler) => {
        if (this.disposed) throw new Error('账户工作台已关闭')
        options.ipcMain.handle(channel, (event, ...args) => {
          this.requireSender(event)
          const operation = Promise.resolve()
            .then(() => handler(event, ...args))
            .then((result) => {
              this.requireSender(event)
              return result
            })
          this.pending.add(operation)
          void operation.finally(() => this.pending.delete(operation)).catch(() => undefined)
          return operation
        })
        this.handles.add(channel)
      },
      removeHandler: (channel) => {
        if (this.handles.delete(channel)) options.ipcMain.removeHandler(channel)
      },
      on: (channel, handler) => {
        if (this.disposed) throw new Error('账户工作台已关闭')
        const guarded = (event: IpcMainEvent, ...args: unknown[]): void => {
          try {
            this.requireSender(event)
          } catch {
            for (const port of event.ports ?? []) port.close()
            return
          }
          handler(event, ...args)
        }
        const listeners = this.listeners.get(channel) ?? []
        listeners.push(guarded)
        this.listeners.set(channel, listeners)
        options.ipcMain.on(channel, guarded)
        return this.ipc as IpcMain
      },
      removeListener: (channel, handler) => {
        options.ipcMain.removeListener(channel, handler)
        return this.ipc as IpcMain
      }
    }
  }

  /** Events carry the same account data as replies, so apply the same origin check. */
  activeWindows(): BrowserWindow[] {
    return [...this.options.windows.values()].filter((window) => this.isActive(window))
  }

  windowFor(sender: WebContents): BrowserWindow | undefined {
    const window = this.options.windows.get(sender)
    return this.isActive(window) && window?.webContents === sender ? window : undefined
  }

  private isActive(window?: BrowserWindow): boolean {
    if (
      this.disposed ||
      !this.options.isCurrent() ||
      !window ||
      window.isDestroyed() ||
      window.webContents.isDestroyed()
    )
      return false
    const devOrigin = frameOriginFromUrl(this.options.devRendererUrl)
    const origin = frameOriginFromUrl(window.webContents.mainFrame?.url)
    return origin === APP_RENDERER_ORIGIN || (!!devOrigin && origin === devOrigin)
  }

  requireSender(event: IpcMainEvent | IpcMainInvokeEvent): void {
    if (
      !this.windowFor(event.sender) ||
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame
    )
      throw new Error('请重新登录后使用工作台')
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.controller.abort()
    for (const channel of this.handles) this.options.ipcMain.removeHandler(channel)
    for (const [channel, listeners] of this.listeners)
      for (const listener of listeners) this.options.ipcMain.removeListener(channel, listener)
    this.handles.clear()
    this.listeners.clear()
  }

  async drain(): Promise<void> {
    await Promise.allSettled([...this.pending])
  }
}
