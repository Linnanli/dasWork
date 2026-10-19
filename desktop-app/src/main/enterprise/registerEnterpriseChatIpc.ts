import {
  enterpriseWorkspaceSelectSchema,
  enterpriseWorkspaceSelectResultSchema,
  type EnterpriseWorkspaceSelectResult,
  enterpriseChatRecoveryResultSchema,
  enterpriseChatHistoryResultSchema,
  enterpriseChatContinueSchema,
  type EnterpriseChatHistoryResult,
  type EnterpriseChatRecoveryResult,
  enterpriseChatListSchema,
  enterpriseChatListResultSchema,
  type EnterpriseChatListResult
} from '../../shared/enterpriseChatApi'
import type { BrowserWindow, IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import {
  enterpriseChatChannels,
  enterpriseChatStartSchema,
  enterpriseChatReadSchema,
  enterpriseChatStopSchema,
  enterpriseChatAttachSchema,
  enterpriseChatResultSchema,
  enterpriseChatErrorSchema,
  type EnterpriseChatError,
  type EnterpriseChatResult
} from '../../shared/enterpriseChatApi'
import { APP_RENDERER_ORIGIN, frameOriginFromUrl } from '../localMediaProtocol'
import type { EnterpriseTaskService } from './EnterpriseTaskService'

function codeFor(error: unknown): EnterpriseChatError {
  const parsed = enterpriseChatErrorSchema.safeParse(error instanceof Error ? error.message : '')
  return parsed.success ? parsed.data : 'NATIVE_UNAVAILABLE'
}
export function registerEnterpriseChatIpc(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler' | 'on' | 'removeListener'>
  service: EnterpriseTaskService
  windowForSender(event: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow | null
  devRendererUrl?: string
}): { dispose(): void } {
  const devOrigin = frameOriginFromUrl(options.devRendererUrl),
    streams = new Set<() => void>()
  let disposed = false
  const allowed = (event: IpcMainInvokeEvent | IpcMainEvent): boolean => {
    const window = options.windowForSender(event),
      origin = frameOriginFromUrl(event.senderFrame?.url)
    return (
      !disposed &&
      !!window &&
      !window.isDestroyed() &&
      !event.sender.isDestroyed() &&
      window.webContents === event.sender &&
      event.senderFrame === event.sender.mainFrame &&
      (origin === APP_RENDERER_ORIGIN || (!!devOrigin && origin === devOrigin))
    )
  }
  options.ipcMain.handle(
    enterpriseChatChannels.selectWorkspace,
    async (event, payload: unknown): Promise<EnterpriseWorkspaceSelectResult> => {
      if (!allowed(event)) return { ok: false, code: 'AUTH_UNAVAILABLE' }
      const input = enterpriseWorkspaceSelectSchema.safeParse(payload)
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const selection = await options.service.selectNativeChatWorkspace(input.data)
        if (!allowed(event)) return { ok: false, code: 'AUTH_CHANGED' }
        return enterpriseWorkspaceSelectResultSchema.parse({ ok: true, selection })
      } catch (error) {
        return { ok: false, code: codeFor(error) }
      }
    }
  )
  options.ipcMain.handle(
    enterpriseChatChannels.list,
    async (event, payload: unknown): Promise<EnterpriseChatListResult> => {
      if (!allowed(event)) return { ok: false, code: 'AUTH_UNAVAILABLE' }
      if (!enterpriseChatListSchema.safeParse(payload).success)
        return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const snapshots = await options.service.listNativeChats()
        if (!allowed(event)) return { ok: false, code: 'AUTH_CHANGED' }
        return enterpriseChatListResultSchema.parse({ ok: true, snapshots })
      } catch (error) {
        return { ok: false, code: codeFor(error) }
      }
    }
  )
  options.ipcMain.handle(
    enterpriseChatChannels.recover,
    async (event, payload: unknown): Promise<EnterpriseChatRecoveryResult> => {
      if (!allowed(event)) return { ok: false, code: 'AUTH_UNAVAILABLE' }
      const input = enterpriseChatReadSchema.safeParse(payload)
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const result = await options.service.recoverNativeChat(input.data)
        if (!allowed(event)) return { ok: false, code: 'AUTH_CHANGED' }
        const parsed = enterpriseChatRecoveryResultSchema.parse(result)
        if (parsed.ok && parsed.snapshot.requestId !== input.data.requestId)
          return { ok: false, code: 'NATIVE_UNAVAILABLE' }
        return parsed
      } catch (error) {
        return { ok: false, code: codeFor(error) }
      }
    }
  )
  options.ipcMain.handle(
    enterpriseChatChannels.history,
    async (event, payload: unknown): Promise<EnterpriseChatHistoryResult> => {
      if (!allowed(event)) return { ok: false, code: 'AUTH_UNAVAILABLE' }
      const input = enterpriseChatReadSchema.safeParse(payload)
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const history = await options.service.readNativeChatHistory(input.data)
        if (!allowed(event)) return { ok: false, code: 'AUTH_CHANGED' }
        const result = enterpriseChatHistoryResultSchema.parse({ ok: true, ...history })
        if (
          result.ok &&
          !result.snapshots.some((entry) => entry.requestId === input.data.requestId)
        )
          return { ok: false, code: 'NATIVE_UNAVAILABLE' }
        return result
      } catch (error) {
        return { ok: false, code: codeFor(error) }
      }
    }
  )
  const schemas = {
    start: enterpriseChatStartSchema,
    continue: enterpriseChatContinueSchema,
    read: enterpriseChatReadSchema,
    stop: enterpriseChatStopSchema
  }
  for (const action of Object.keys(schemas) as (keyof typeof schemas)[])
    options.ipcMain.handle(
      enterpriseChatChannels[action],
      async (event, payload: unknown): Promise<EnterpriseChatResult> => {
        if (!allowed(event)) return { ok: false, code: 'AUTH_UNAVAILABLE' }
        const input = schemas[action].safeParse(payload)
        if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
        try {
          const snapshot =
            action === 'start'
              ? await options.service.launchNativeChat(enterpriseChatStartSchema.parse(input.data))
              : action === 'continue'
                ? await options.service.launchNativeChatContinuation(
                    enterpriseChatContinueSchema.parse(input.data)
                  )
                : action === 'stop'
                  ? await options.service.stopNativeChat(enterpriseChatStopSchema.parse(input.data))
                  : await options.service.readNativeChat(enterpriseChatReadSchema.parse(input.data))
          if (!allowed(event)) return { ok: false, code: 'AUTH_CHANGED' }
          const result = enterpriseChatResultSchema.parse({ ok: true, snapshot })
          const workflowRequestId =
            action === 'stop'
              ? enterpriseChatStopSchema.parse(input.data).workflowRequestId
              : input.data.requestId
          if (result.ok && result.snapshot.requestId !== workflowRequestId)
            return { ok: false, code: 'NATIVE_UNAVAILABLE' }
          return result
        } catch (error) {
          return { ok: false, code: codeFor(error) }
        }
      }
    )
  const attach = async (event: IpcMainEvent, payload: unknown): Promise<void> => {
    const ports = event.ports,
      port = ports[0]
    if (!port) return
    if (ports.length !== 1 || !allowed(event) || streams.size >= 64) {
      for (const entry of ports) entry.close()
      return
    }
    const input = enterpriseChatAttachSchema.safeParse(payload)
    if (!input.success) {
      port.postMessage({ type: 'unavailable', code: 'INVALID_REQUEST' })
      port.close()
      return
    }
    let closed = false,
      detach = (): void => undefined
    const close = (): void => {
      if (closed) return
      closed = true
      streams.delete(close)
      detach()
      event.sender.removeListener('destroyed', close)
      event.sender.removeListener('did-start-navigation', navigate)
      port.close()
    }
    const navigate = (
      _event: Electron.Event,
      _url: string,
      _inPlace: boolean,
      isMainFrame: boolean
    ): void => {
      if (isMainFrame) close()
    }
    streams.add(close)
    port.once('close', close)
    event.sender.once('destroyed', close)
    event.sender.on('did-start-navigation', navigate)
    port.start()
    try {
      detach = await options.service.attachNativeChat(input.data, {
        send: (message) => {
          if (closed || !allowed(event)) throw new Error('AUTH_CHANGED')
          port.postMessage(message)
        },
        close
      })
      if (closed || !allowed(event)) close()
      if (closed) detach()
    } catch (error) {
      if (!closed) {
        try {
          port.postMessage({ type: 'unavailable', code: codeFor(error) })
        } finally {
          close()
        }
      }
    }
  }
  const onAttach = (event: IpcMainEvent, payload: unknown): void => {
    void attach(event, payload).catch(() => {
      for (const port of event.ports) port.close()
    })
  }
  options.ipcMain.on(enterpriseChatChannels.attach, onAttach)
  return {
    dispose: () => {
      disposed = true
      for (const close of [...streams]) close()
      for (const action of Object.keys(schemas) as (keyof typeof schemas)[])
        options.ipcMain.removeHandler(enterpriseChatChannels[action])
      options.ipcMain.removeHandler(enterpriseChatChannels.selectWorkspace)
      options.ipcMain.removeHandler(enterpriseChatChannels.list)
      options.ipcMain.removeHandler(enterpriseChatChannels.recover)
      options.ipcMain.removeHandler(enterpriseChatChannels.history)
      options.ipcMain.removeListener(enterpriseChatChannels.attach, onAttach)
    }
  }
}
