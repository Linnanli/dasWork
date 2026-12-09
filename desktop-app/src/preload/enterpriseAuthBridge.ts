import { randomUUID } from 'node:crypto'
import type { ZodType } from 'zod'
import {
  enterpriseAuthChannels,
  enterpriseConnectionSchema,
  enterpriseResultSchema,
  enterpriseLoginSchema,
  enterpriseResetLoginSchema,
  enterpriseChangePasswordSchema,
  enterpriseOwnPasswordSchema,
  enterpriseEmptySchema,
  enterpriseCancelSchema,
  enterpriseMessages,
  type DesktopEnterpriseAuthApi,
  type EnterpriseRequestOptions,
  type EnterpriseResult
} from '../shared/enterpriseAuthApi'

export function createEnterpriseAuthBridge(
  invoke: (channel: string, payload: unknown) => Promise<unknown>
): DesktopEnterpriseAuthApi {
  const request = async <T>(
    channel: string,
    schema: ZodType<T>,
    input: T,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult> => {
    const parsed = schema.safeParse(input, { jitless: true })
    if (!parsed.success) throw new Error(enterpriseMessages.INVALID_REQUEST)
    const request = enterpriseCancelSchema.safeParse(
      { requestId: options?.requestId ?? randomUUID() },
      { jitless: true }
    )
    if (!request.success) throw new Error(enterpriseMessages.INVALID_REQUEST)
    let raw: unknown
    try {
      raw = await invoke(channel, { requestId: request.data.requestId, input: parsed.data })
    } catch {
      throw new Error(enterpriseMessages.SERVICE_UNAVAILABLE)
    }
    const result = enterpriseResultSchema.safeParse(raw, { jitless: true })
    if (!result.success) throw new Error(enterpriseMessages.INVALID_RESPONSE)
    return result.data
  }
  return {
    getState: (options) =>
      request(enterpriseAuthChannels.getState, enterpriseEmptySchema, {}, options),
    connect: (input, options) =>
      request(enterpriseAuthChannels.connect, enterpriseConnectionSchema, input, options),
    login: (input, options) =>
      request(enterpriseAuthChannels.login, enterpriseLoginSchema, input, options),
    resetLogin: (input, options) =>
      request(enterpriseAuthChannels.resetLogin, enterpriseResetLoginSchema, input, options),
    changePassword: (input, options) =>
      request(
        enterpriseAuthChannels.changePassword,
        enterpriseChangePasswordSchema,
        input,
        options
      ),
    ownPassword: (input, options) =>
      request(enterpriseAuthChannels.ownPassword, enterpriseOwnPasswordSchema, input, options),
    logout: (options) => request(enterpriseAuthChannels.logout, enterpriseEmptySchema, {}, options),
    cancel: async (requestId) => {
      const parsed = enterpriseCancelSchema.safeParse({ requestId }, { jitless: true })
      if (!parsed.success) throw new Error(enterpriseMessages.INVALID_REQUEST)
      try {
        await invoke(enterpriseAuthChannels.cancel, parsed.data)
      } catch {
        throw new Error(enterpriseMessages.SERVICE_UNAVAILABLE)
      }
    }
  }
}
