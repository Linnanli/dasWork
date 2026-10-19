import type { IpcMain, IpcMainInvokeEvent, BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  enterpriseTaskChannels,
  enterpriseTaskRequestSchema,
  enterpriseTaskReadSchema,
  enterpriseTaskPrepareSchema,
  enterpriseTaskCleanupSchema,
  enterpriseTaskResultSchema
} from '../../shared/enterpriseTaskApi'
import { APP_RENDERER_ORIGIN, frameOriginFromUrl } from '../localMediaProtocol'
import type { EnterpriseTaskService } from './EnterpriseTaskService'

export function registerEnterpriseTaskIpc(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  service: EnterpriseTaskService
  windowForSender(event: IpcMainInvokeEvent): BrowserWindow | null
  devRendererUrl?: string
}): { dispose(): void } {
  const devOrigin = frameOriginFromUrl(options.devRendererUrl)
  const schemas = {
    create: enterpriseTaskRequestSchema,
    list: z.object({}).strict(),
    read: enterpriseTaskReadSchema,
    prepare: enterpriseTaskPrepareSchema,
    issueCredential: enterpriseTaskPrepareSchema,
    credentialStatus: enterpriseTaskPrepareSchema,
    cleanupCredential: enterpriseTaskCleanupSchema,
    credentialCleanupStatus: enterpriseTaskPrepareSchema
  }
  for (const action of Object.keys(schemas) as (keyof typeof schemas)[]) {
    options.ipcMain.handle(enterpriseTaskChannels[action], async (event, payload: unknown) => {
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
        throw new Error('企业任务操作仅允许桌面主窗口')
      const input = schemas[action].safeParse(payload)
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      return enterpriseTaskResultSchema.parse(await options.service.execute(action, input.data))
    })
  }
  return {
    dispose: () => {
      for (const channel of Object.values(enterpriseTaskChannels))
        options.ipcMain.removeHandler(channel)
    }
  }
}
