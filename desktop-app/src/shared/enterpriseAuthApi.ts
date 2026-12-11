import { z } from 'zod'

export const enterpriseAuthChannels = {
  getState: 'enterprise-auth:get-state',
  connect: 'enterprise-auth:connect',
  login: 'enterprise-auth:login',
  resetLogin: 'enterprise-auth:reset-login',
  changePassword: 'enterprise-auth:change-password',
  ownPassword: 'enterprise-auth:own-password',
  logout: 'enterprise-auth:logout',
  cancel: 'enterprise-auth:cancel'
} as const

const secret = z.string().min(1).max(1024)
export const enterpriseConnectionSchema = z
  .object({ connection: z.string().trim().min(1).max(255) })
  .strict()
export const enterpriseLoginSchema = z
  .object({ login: z.string().trim().min(1).max(64), password: secret })
  .strict()
export const enterpriseResetLoginSchema = z
  .object({ login: z.string().trim().min(1).max(64), code: secret })
  .strict()
export const enterpriseChangePasswordSchema = z
  .object({ password: secret, confirmPassword: secret })
  .strict()
export const enterpriseOwnPasswordSchema = z
  .object({ oldPassword: secret, password: secret })
  .strict()
export const enterpriseEmptySchema = z.object({}).strict()
export const enterpriseCancelSchema = z.object({ requestId: z.string().uuid() }).strict()
export const enterpriseUserSchema = z
  .object({
    id: z.string().regex(/^[1-9][0-9]{0,19}$/),
    login: z.string().max(64),
    name: z.string().max(80),
    role: z.enum(['ENTERPRISE_ADMIN', 'DEPARTMENT_ADMIN', 'EMPLOYEE']),
    state: z.enum(['PENDING', 'ACTIVE', 'DISABLED']),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()

export const enterpriseErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'NOT_CONFIGURED',
  'INVALID_SITE_CONNECTION',
  'SECURE_STORAGE_UNAVAILABLE',
  'SESSION_STORAGE_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'INVALID_RESPONSE',
  'INVALID_CREDENTIALS',
  'AUTH_REVOKED',
  'PASSWORD_CHANGE_REQUIRED',
  'PASSWORD_UNCHANGED',
  'OLD_PASSWORD_INVALID',
  'VERSION_CONFLICT',
  'VALIDATION_ERROR',
  'LOGIN_THROTTLED',
  'LOGOUT_UNCONFIRMED',
  'CANCELLED',
  'SERVER_CHANGED'
])
export type EnterpriseErrorCode = z.infer<typeof enterpriseErrorCodeSchema>
/** Renderer receives readiness only. Native material and the private contract never cross IPC. */
export const enterpriseModelCredentialStateSchema = z
  .object({
    state: z.enum(['READY', 'PENDING', 'UNAVAILABLE', 'EXPIRED']),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    reasonCode: z
      .enum([
        'SESSION_KEY_NOT_DELIVERED',
        'SESSION_KEY_CREATE_RESULT_UNKNOWN',
        'SESSION_KEY_DELIVERY_UNAVAILABLE',
        'SESSION_KEY_INVALID_RESPONSE',
        'SESSION_KEY_EXPIRED',
        'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
      ])
      .nullable()
  })
  .strict()
export type EnterpriseModelCredentialState = z.infer<typeof enterpriseModelCredentialStateSchema>
export const enterpriseStateSchema = z
  .object({
    status: z.enum(['signed-out', 'authenticated', 'password-change', 'unavailable']),
    user: enterpriseUserSchema.nullable(),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    errorCode: enterpriseErrorCodeSchema.nullable(),
    serverAddress: z.string().url().max(2048).optional(),
    modelCredential: enterpriseModelCredentialStateSchema.optional()
  })
  .strict()
export const enterpriseResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), state: enterpriseStateSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      state: enterpriseStateSchema,
      error: z
        .object({
          code: enterpriseErrorCodeSchema,
          message: z.string().max(180)
        })
        .strict()
    })
    .strict()
])
export type EnterpriseState = z.infer<typeof enterpriseStateSchema>
export type EnterpriseResult = z.infer<typeof enterpriseResultSchema>
// A plain correlation ID crosses Electron's context bridge; AbortSignal does not.
export type EnterpriseRequestOptions = { requestId?: string }
export type DesktopEnterpriseAuthApi = {
  getState(options?: EnterpriseRequestOptions): Promise<EnterpriseResult>
  connect(
    input: z.infer<typeof enterpriseConnectionSchema>,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult>
  login(
    input: z.infer<typeof enterpriseLoginSchema>,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult>
  resetLogin(
    input: z.infer<typeof enterpriseResetLoginSchema>,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult>
  changePassword(
    input: z.infer<typeof enterpriseChangePasswordSchema>,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult>
  ownPassword(
    input: z.infer<typeof enterpriseOwnPasswordSchema>,
    options?: EnterpriseRequestOptions
  ): Promise<EnterpriseResult>
  logout(options?: EnterpriseRequestOptions): Promise<EnterpriseResult>
  cancel(requestId: string): Promise<void>
}

export const enterpriseMessages: Record<EnterpriseErrorCode, string> = {
  INVALID_REQUEST: '提交内容格式不正确。',
  NOT_CONFIGURED: '请从企业官网下载页复制连接信息。',
  INVALID_SITE_CONNECTION: '无法验证连接信息，请从企业官网重新复制。',
  SECURE_STORAGE_UNAVAILABLE: '系统安全存储不可用，请检查系统钥匙串后重试。',
  SESSION_STORAGE_UNAVAILABLE: '企业会话存储无法读取或保存，请检查应用数据目录。',
  SERVICE_UNAVAILABLE: '企业服务暂时无法连接，请重试。',
  INVALID_RESPONSE: '企业服务返回的数据无法核对，请重试。',
  INVALID_CREDENTIALS: '账号或凭据无效。',
  AUTH_REVOKED: '会话已失效，请重新登录。',
  PASSWORD_CHANGE_REQUIRED: '请先设置个人密码。',
  PASSWORD_UNCHANGED: '新密码不能与当前凭据相同。',
  OLD_PASSWORD_INVALID: '当前密码不正确。',
  VERSION_CONFLICT: '账号资料已变化，请重新读取后再操作。',
  VALIDATION_ERROR: '请检查密码和提交内容。',
  LOGIN_THROTTLED: '登录尝试过于频繁，请稍后重试。',
  LOGOUT_UNCONFIRMED: '已停止使用此会话，服务器退出尚未确认，请连接企业服务后重试。',
  CANCELLED: '操作已取消。',
  SERVER_CHANGED: '企业服务地址已变化，请退出原账户后重新登录。'
}
