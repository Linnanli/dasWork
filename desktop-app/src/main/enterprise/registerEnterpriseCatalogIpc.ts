import type { IpcMain, IpcMainInvokeEvent, BrowserWindow } from 'electron'
import {
  enterpriseCatalogChannels,
  enterpriseCatalogRefreshSchema,
  enterpriseCatalogSelectSchema,
  enterpriseCatalogResultSchema
} from '../../shared/enterpriseCatalogApi'
import { APP_RENDERER_ORIGIN, frameOriginFromUrl } from '../localMediaProtocol'
import type { EnterpriseCatalogService } from './EnterpriseCatalogService'

export function registerEnterpriseCatalogIpc(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  service: EnterpriseCatalogService
  windowForSender(event: IpcMainInvokeEvent): BrowserWindow | null
  devRendererUrl?: string
}): { dispose(): void } {
  const devOrigin = frameOriginFromUrl(options.devRendererUrl)
  const schemas = { refresh: enterpriseCatalogRefreshSchema, select: enterpriseCatalogSelectSchema }
  for (const action of Object.keys(schemas) as (keyof typeof schemas)[]) {
    options.ipcMain.handle(enterpriseCatalogChannels[action], async (event, payload: unknown) => {
      const window = options.windowForSender(event),
        origin = frameOriginFromUrl(event.senderFrame?.url)
      if (
        !window ||
        window.isDestroyed() ||
        event.sender.isDestroyed() ||
        window.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame ||
        (origin !== APP_RENDERER_ORIGIN && (!devOrigin || origin !== devOrigin))
      )
        throw new Error('企业目录操作仅允许桌面主窗口')
      const input = schemas[action].safeParse(payload)
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      return enterpriseCatalogResultSchema.parse(await options.service.execute(action, input.data))
    })
  }
  return {
    dispose: () => {
      for (const channel of Object.values(enterpriseCatalogChannels))
        options.ipcMain.removeHandler(channel)
    }
  }
}
