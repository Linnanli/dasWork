import type { IpcMain, IpcMainInvokeEvent, BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  enterpriseAuthChannels,
  enterpriseConnectionSchema,
  enterpriseLoginSchema,
  enterpriseResetLoginSchema,
  enterpriseChangePasswordSchema,
  enterpriseOwnPasswordSchema,
  enterpriseEmptySchema,
  enterpriseCancelSchema,
  enterpriseResultSchema
} from '../../shared/enterpriseAuthApi'
import { APP_RENDERER_ORIGIN, frameOriginFromUrl } from '../localMediaProtocol'
import { AuthService, type AuthAction } from './AuthService'

export function registerAuthIpc(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  service: AuthService
  windowForSender(event: IpcMainInvokeEvent): BrowserWindow | null
  devRendererUrl?: string
  /** Prepare the account's business APIs before returning a usable login to Renderer. */
  prepareWorkbench?(): Promise<void>
}): { dispose(): void } {
  const owner = new Map<string, { senderId: number; active: boolean }>(),
    devOrigin = frameOriginFromUrl(options.devRendererUrl)
  const requireSender = (event: IpcMainInvokeEvent): void => {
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
      throw new Error('企业账户操作仅允许桌面主窗口')
  }
  const schemas = {
    getState: enterpriseEmptySchema,
    connect: enterpriseConnectionSchema,
    login: enterpriseLoginSchema,
    resetLogin: enterpriseResetLoginSchema,
    changePassword: enterpriseChangePasswordSchema,
    ownPassword: enterpriseOwnPasswordSchema,
    logout: enterpriseEmptySchema
  }
  for (const action of Object.keys(schemas) as AuthAction[]) {
    options.ipcMain.handle(enterpriseAuthChannels[action], async (event, payload: unknown) => {
      requireSender(event)
      const request = z
        .object({ requestId: z.string().uuid(), input: schemas[action] })
        .strict()
        .safeParse(payload)
      if (!request.success || owner.has(request.data.requestId))
        return options.service.failure('INVALID_REQUEST')
      if (owner.size >= 1024) {
        const completed = [...owner.entries()].find(([, value]) => !value.active)
        if (!completed) return options.service.failure('INVALID_REQUEST')
        owner.delete(completed[0])
      }
      const ownership = { senderId: event.sender.id, active: true }
      owner.set(request.data.requestId, ownership)
      try {
        const result = enterpriseResultSchema.parse(
          await options.service.execute(action, request.data.input, request.data.requestId)
        )
        if (result.ok && result.state.status === 'authenticated') await options.prepareWorkbench?.()
        requireSender(event)
        return result
      } finally {
        ownership.active = false
      }
    })
  }
  options.ipcMain.handle(enterpriseAuthChannels.cancel, async (event, payload: unknown) => {
    requireSender(event)
    const parsed = enterpriseCancelSchema.safeParse(payload)
    if (parsed.success && owner.get(parsed.data.requestId)?.senderId === event.sender.id)
      await options.service.cancel(parsed.data.requestId)
  })
  return {
    dispose: () => {
      options.service.cancelPending()
      for (const channel of Object.values(enterpriseAuthChannels))
        options.ipcMain.removeHandler(channel)
      owner.clear()
    }
  }
}
