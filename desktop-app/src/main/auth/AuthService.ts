import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  enterpriseUserSchema,
  enterpriseModelCredentialStateSchema,
  enterpriseMessages,
  type EnterpriseState,
  type EnterpriseResult,
  type EnterpriseErrorCode
} from '../../shared/enterpriseAuthApi'
import {
  AuthError,
  SessionStore,
  privateSessionSchema,
  privateModelCredentialSchema,
  type SessionDocument,
  type PendingLogout,
  type PrivateSession,
  type PrivateModelCredential
} from './SessionStore'
import { normalizeEnterpriseSiteUrl, verifySiteConnection } from './desktopSiteConnection.mjs'

export type AuthAction =
  | 'getState'
  | 'connect'
  | 'login'
  | 'resetLogin'
  | 'changePassword'
  | 'ownPassword'
  | 'logout'
// Account identity is validated independently: an invalid/unavailable model credential never becomes a failed login.
const loginResultSchema = privateSessionSchema
  .omit({ baseUrl: true })
  .extend({ modelCredential: z.unknown().optional() })
const meSchema = enterpriseUserSchema
  .extend({
    purpose: z.enum(['NORMAL', 'PASSWORD_CHANGE']),
    expiresAt: z.string().datetime({ offset: true }),
    sessionRef: z.string().uuid(),
    enterpriseId: z.string().uuid()
  })
  .strict()
const signedOut = (): EnterpriseState => ({
  status: 'signed-out',
  user: null,
  expiresAt: null,
  errorCode: null
})

export function normalizeBackendBaseUrl(value: string, allowLoopback: boolean): string {
  try {
    return normalizeEnterpriseSiteUrl(value, allowLoopback)
  } catch {
    throw new AuthError('NOT_CONFIGURED')
  }
}

/** Fixed identity endpoints only. The login screen displays the address resolved by Main. */
export class AuthService {
  private readonly managedBaseUrl?: string
  private state: EnterpriseState
  private document?: SessionDocument
  private storageFault = false
  private queue: Promise<void> = Promise.resolve()
  private readonly requests = new Map<string, AbortController>()
  private adoptedRequestId?: string
  private readonly cancelled = new Set<string>()
  private closing = false
  private shutdownPromise?: Promise<void>

  constructor(
    private readonly options: {
      baseUrl?: string
      sitePublicKey?: string
      installerName?: string
      allowLoopback: boolean
      store: SessionStore
      fetch?: typeof fetch
      now?: () => number
      /** Main-only lifecycle observer; private session data is never exposed through IPC. */
      onSession?: (session: PrivateSession | null) => void
    }
  ) {
    this.state = signedOut()
    try {
      this.managedBaseUrl = normalizeBackendBaseUrl(
        options.baseUrl?.trim() ?? '',
        options.allowLoopback
      )
    } catch {
      this.state = { ...signedOut(), status: 'unavailable', errorCode: 'NOT_CONFIGURED' }
    }
  }

  private get baseUrl(): string | undefined {
    return this.managedBaseUrl ?? this.document?.siteBaseUrl
  }

  async execute(
    action: AuthAction,
    input: Record<string, string>,
    requestId: string
  ): Promise<EnterpriseResult> {
    if (this.closing) return this.failure('SERVICE_UNAVAILABLE')
    if (this.requests.has(requestId)) return this.failure('INVALID_REQUEST')
    const controller = new AbortController()
    this.requests.set(requestId, controller)
    const run = this.queue.then(async (): Promise<EnterpriseResult> => {
      try {
        this.options.store.requireEncryption()
        await this.openSession()
        this.checkCancelled(requestId)
        if (this.storageFault) await this.save(this.document!)
        if (action === 'connect') {
          if (this.baseUrl) throw new AuthError('INVALID_REQUEST')
          const siteBaseUrl = verifySiteConnection(input.connection, this.options.sitePublicKey)
          if (!siteBaseUrl) throw new AuthError('INVALID_SITE_CONNECTION')
          const previous = this.document!
          try {
            await this.save({ ...previous, siteBaseUrl })
          } catch (error) {
            this.document = previous
            throw error
          }
          this.state = signedOut()
          this.checkCancelled(requestId)
          return { ok: true, state: this.publicState() }
        }
        if (!this.baseUrl) throw new AuthError('NOT_CONFIGURED')
        if (action === 'logout') {
          await this.retireActive()
          await this.reconcileLogout()
        } else {
          await this.reconcileLogout()
          if (action === 'getState') {
            await this.refresh(controller.signal)
            await this.recoverCredential(controller.signal)
          } else if (action === 'login' || action === 'resetLogin') {
            await this.retireActive()
            await this.reconcileLogout()
            await this.issue(
              action === 'login' ? '/login' : '/reset-login',
              input,
              undefined,
              requestId,
              controller.signal
            )
          } else {
            await this.refresh(controller.signal)
            const current = this.document!.active
            if (!current) throw new AuthError('AUTH_REVOKED')
            if ((action === 'changePassword') !== (current.purpose === 'PASSWORD_CHANGE'))
              throw new AuthError('PASSWORD_CHANGE_REQUIRED')
            const body = {
              ...input,
              commandId: randomUUID(),
              ...(action === 'ownPassword' ? { expectedVersion: String(current.user.version) } : {})
            }
            try {
              await this.issue(
                action === 'changePassword' ? '/change-password' : '/own-password',
                body,
                current,
                requestId,
                controller.signal
              )
            } catch (error) {
              if (
                !(error instanceof AuthError) ||
                [
                  'SERVICE_UNAVAILABLE',
                  'INVALID_RESPONSE',
                  'CANCELLED',
                  'SESSION_STORAGE_UNAVAILABLE'
                ].includes(error.code)
              )
                await this.retireActive()
              throw error
            }
          }
        }
        this.checkCancelled(requestId)
        return { ok: true, state: this.publicState() }
      } catch (error) {
        const code = error instanceof AuthError ? error.code : 'SERVICE_UNAVAILABLE'
        if (
          [
            'SECURE_STORAGE_UNAVAILABLE',
            'SESSION_STORAGE_UNAVAILABLE',
            'SERVICE_UNAVAILABLE',
            'INVALID_RESPONSE',
            'LOGOUT_UNCONFIRMED',
            'SERVER_CHANGED',
            'NOT_CONFIGURED'
          ].includes(code)
        )
          this.state = { ...signedOut(), status: 'unavailable', errorCode: code }
        if (this.closing) this.state = signedOut()
        return this.failure(code)
      } finally {
        this.notifySession()
        this.requests.delete(requestId)
      }
    })
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  /** Also handles cancellation arriving after adoption but before the Renderer sees its response. */
  async cancel(requestId: string): Promise<void> {
    this.cancelled.add(requestId)
    this.requests.get(requestId)?.abort()
    const cleanup = this.queue.then(async () => {
      if (this.adoptedRequestId !== requestId) return
      await this.retireActive()
      await this.reconcileLogout().catch(() => undefined)
    })
    this.queue = cleanup.catch(() => undefined)
    await cleanup
    if (this.cancelled.size > 1024) this.cancelled.delete(this.cancelled.values().next().value!)
  }

  cancelPending(): void {
    for (const requestId of this.requests.keys()) void this.cancel(requestId).catch(() => undefined)
  }
  /** Only an acknowledged graceful shutdown permits automatic session restoration. */
  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise
    this.closing = true
    this.state = signedOut()
    this.notifySession()
    this.cancelPending()
    this.shutdownPromise = (async () => {
      await this.queue
      this.state = signedOut()
      if (!this.document || this.storageFault) return
      const clean = { ...this.document, runState: 'CLEAN' as const }
      await this.options.store.write(clean)
      this.document = clean
    })()
    return this.shutdownPromise
  }
  private checkCancelled(id: string): void {
    if (this.cancelled.has(id) || this.requests.get(id)?.signal.aborted)
      throw new AuthError('CANCELLED')
  }
  private now(): number {
    return this.options.now?.() ?? Date.now()
  }
  private publicState(): EnterpriseState {
    const showAddress = this.state.user === null
    return structuredClone({
      ...this.state,
      ...(showAddress && this.baseUrl ? { serverAddress: this.baseUrl } : {})
    })
  }
  failure(code: EnterpriseErrorCode): EnterpriseResult {
    return {
      ok: false,
      state: this.publicState(),
      error: { code, message: enterpriseMessages[code] }
    }
  }

  private async openSession(): Promise<void> {
    if (this.document) return
    const previous = await this.options.store.read()
    const interrupted = previous.runState !== 'CLEAN' ? previous.active : null
    const siteBaseUrl =
      previous.siteBaseUrl ??
      (this.managedBaseUrl
        ? undefined
        : (previous.active?.baseUrl ??
          previous.pendingLogout.at(-1)?.baseUrl ??
          verifySiteConnection(this.options.installerName, this.options.sitePublicKey)))
    await this.save({
      siteBaseUrl,
      active: interrupted ? null : previous.active,
      pendingLogout: interrupted
        ? [
            ...previous.pendingLogout.filter(
              (p) => p.token !== interrupted.token || p.baseUrl !== interrupted.baseUrl
            ),
            { baseUrl: interrupted.baseUrl, token: interrupted.token }
          ]
        : previous.pendingLogout
    })
  }
  private async save(next: SessionDocument): Promise<void> {
    // Commit the open-run marker before any bearer can be restored, issued or used.
    this.document = { ...this.document, ...next, runState: 'OPEN' }
    try {
      await this.options.store.write(this.document)
      this.storageFault = false
    } catch {
      this.storageFault = true
      this.state = signedOut()
      this.notifySession()
      throw new AuthError('SESSION_STORAGE_UNAVAILABLE')
    }
  }
  private async retireActive(): Promise<void> {
    const current = this.document?.active
    this.state = signedOut()
    this.notifySession()
    this.adoptedRequestId = undefined
    if (current) {
      const pending = { baseUrl: current.baseUrl, token: current.token }
      try {
        await this.save({ active: null, pendingLogout: [...this.document!.pendingLogout, pending] })
      } catch (error) {
        // A disk failure must also trigger best-effort remote revocation, without reactivating memory.
        try {
          await this.request('/logout', {}, pending, undefined)
        } catch {
          /* No acknowledgement; retry the retained intent when storage returns. */
        }
        throw error
      }
    }
  }
  private notifySession(): void {
    const current =
      !this.closing && this.state.status === 'authenticated' ? this.document?.active : null
    try {
      this.options.onSession?.(current ? structuredClone(current) : null)
    } catch {
      /* Runtime/identity degradation cannot break account actions. */
    }
  }
  private async reconcileLogout(): Promise<void> {
    for (const pending of [...this.document!.pendingLogout]) {
      try {
        await this.request('/logout', {}, pending, undefined)
      } catch (error) {
        if (!(error instanceof AuthError) || error.code !== 'AUTH_REVOKED')
          throw new AuthError('LOGOUT_UNCONFIRMED')
      }
      await this.save({
        active: this.document!.active,
        pendingLogout: this.document!.pendingLogout.filter(
          (p) => p.token !== pending.token || p.baseUrl !== pending.baseUrl
        )
      })
    }
  }
  private async refresh(signal: AbortSignal): Promise<void> {
    const current = this.document!.active
    if (!current) {
      this.state = signedOut()
      return
    }
    if (current.baseUrl !== this.baseUrl) throw new AuthError('SERVER_CHANGED')
    if (Date.parse(current.expiresAt) <= this.now()) {
      await this.retireActive()
      throw new AuthError('AUTH_REVOKED')
    }
    try {
      const me = meSchema.parse(await this.request('/me', undefined, current, signal))
      if (
        me.sessionRef !== current.sessionRef ||
        me.enterpriseId !== current.enterpriseId ||
        me.id !== current.user.id ||
        me.purpose !== current.purpose ||
        me.expiresAt !== current.expiresAt
      )
        throw new AuthError('INVALID_RESPONSE')
      const user = {
        id: me.id,
        login: me.login,
        name: me.name,
        role: me.role,
        state: me.state,
        version: me.version
      }
      const modelCredential =
        current.purpose === 'NORMAL' ? this.currentCredential(current.modelCredential) : undefined
      await this.save({
        ...this.document!,
        active: { ...current, user, ...(modelCredential ? { modelCredential } : {}) }
      })
      this.state = {
        status: current.purpose === 'NORMAL' ? 'authenticated' : 'password-change',
        user,
        expiresAt: current.expiresAt,
        errorCode: null,
        ...(modelCredential ? { modelCredential: this.credentialState(modelCredential) } : {})
      }
    } catch (error) {
      if (error instanceof AuthError && error.code === 'AUTH_REVOKED') {
        await this.retireActive()
        throw error
      }
      if (error instanceof AuthError) throw error
      throw new AuthError('INVALID_RESPONSE')
    }
  }

  private async issue(
    path: '/login' | '/reset-login' | '/change-password' | '/own-password',
    input: Record<string, string>,
    current: PrivateSession | undefined,
    requestId: string,
    signal: AbortSignal
  ): Promise<void> {
    let token: string | undefined
    try {
      const raw = await this.request(path, input, current, signal)
      if (typeof raw === 'object' && raw !== null && 'token' in raw) {
        const candidate = privateSessionSchema.shape.token.safeParse(raw.token)
        if (candidate.success) token = candidate.data
      }
      const issued = loginResultSchema.parse(raw)
      if (
        Date.parse(issued.expiresAt) <= this.now() ||
        (issued.purpose === 'PASSWORD_CHANGE' && issued.modelCredential !== undefined) ||
        (path === '/reset-login' && issued.purpose !== 'PASSWORD_CHANGE') ||
        ((path === '/change-password' || path === '/own-password') &&
          issued.purpose !== 'NORMAL') ||
        (current &&
          (issued.enterpriseId !== current.enterpriseId ||
            issued.user.id !== current.user.id ||
            issued.sessionRef === current.sessionRef))
      )
        throw new AuthError('INVALID_RESPONSE')
      this.checkCancelled(requestId)
      const { modelCredential: rawCredential, ...identity } = issued
      const modelCredential =
        issued.purpose === 'NORMAL' ? this.readCredential(rawCredential) : undefined
      await this.save({
        active: {
          ...identity,
          baseUrl: this.baseUrl!,
          ...(modelCredential ? { modelCredential } : {})
        },
        pendingLogout: this.document!.pendingLogout
      })
      this.adoptedRequestId = requestId
      await this.refresh(signal)
      this.checkCancelled(requestId)
    } catch (error) {
      if (token) {
        this.state = signedOut()
        this.adoptedRequestId = undefined
        const pending = { baseUrl: this.baseUrl!, token }
        try {
          await this.save({
            active: null,
            pendingLogout: [
              ...this.document!.pendingLogout.filter((p) => p.token !== token),
              pending
            ]
          })
          await this.reconcileLogout()
        } catch {
          try {
            await this.request('/logout', {}, pending, undefined)
          } catch {
            /* Durable intent remains for the next status/login/logout action. */
          }
        }
      }
      if (error instanceof AuthError) throw error
      throw new AuthError('INVALID_RESPONSE')
    }
  }

  private readCredential(value: unknown): PrivateModelCredential {
    const parsed = privateModelCredentialSchema.safeParse(value)
    return parsed.success
      ? this.currentCredential(parsed.data)
      : {
          contract: 'LITELLM_SESSION_V1',
          state: 'UNAVAILABLE',
          expiresAt: null,
          reasonCode:
            value === undefined ? 'SESSION_KEY_NOT_DELIVERED' : 'SESSION_KEY_INVALID_RESPONSE'
        }
  }
  /** Existing account refresh may retry delivery of the original session Key; it never extends a deadline. */
  private async recoverCredential(signal: AbortSignal): Promise<void> {
    const current = this.document!.active
    if (!current || current.purpose !== 'NORMAL') return
    const original = this.currentCredential(current.modelCredential)
    if (original.state === 'READY' || original.state === 'EXPIRED') return
    let modelCredential: PrivateModelCredential
    try {
      modelCredential = this.readCredential(
        await this.request('/session-key:deliver', {}, current, signal)
      )
      if (original.expiresAt && modelCredential.expiresAt !== original.expiresAt)
        modelCredential = {
          contract: original.contract,
          state: 'UNAVAILABLE',
          expiresAt: original.expiresAt,
          reasonCode: 'SESSION_KEY_INVALID_RESPONSE'
        }
    } catch (error) {
      if (error instanceof AuthError && error.code === 'AUTH_REVOKED') {
        await this.retireActive()
        throw error
      }
      if (signal.aborted) throw new AuthError('CANCELLED')
      modelCredential = {
        contract: original.contract,
        state: 'UNAVAILABLE',
        expiresAt: original.expiresAt,
        reasonCode:
          error instanceof AuthError && error.code === 'INVALID_RESPONSE'
            ? 'SESSION_KEY_INVALID_RESPONSE'
            : 'SESSION_KEY_DELIVERY_UNAVAILABLE'
      }
    }
    if (signal.aborted) throw new AuthError('CANCELLED')
    if (Date.parse(current.expiresAt) <= this.now()) {
      await this.retireActive()
      throw new AuthError('AUTH_REVOKED')
    }
    await this.save({ ...this.document!, active: { ...current, modelCredential } })
    this.state = { ...this.state, modelCredential: this.credentialState(modelCredential) }
  }
  private currentCredential(value: PrivateModelCredential | undefined): PrivateModelCredential {
    if (!value) return this.readCredential(undefined)
    if (value.state === 'READY' && Date.parse(value.expiresAt) <= this.now())
      return {
        contract: value.contract,
        state: 'EXPIRED',
        expiresAt: value.expiresAt,
        reasonCode: 'SESSION_KEY_EXPIRED'
      }
    return value
  }
  private credentialState(value: PrivateModelCredential): EnterpriseState['modelCredential'] {
    const parsed = enterpriseModelCredentialStateSchema.safeParse({
      state: value.state,
      expiresAt: value.expiresAt,
      reasonCode: value.reasonCode ?? null
    })
    return parsed.success
      ? parsed.data
      : {
          state: value.state,
          expiresAt: value.expiresAt,
          reasonCode: 'SESSION_KEY_DELIVERY_UNAVAILABLE'
        }
  }

  async connectorRequest(
    path: '/mcp' | '/mcp/connect' | '/mcp/result' | '/mcp/disconnect',
    body: Record<string, string> | undefined,
    signal: AbortSignal
  ): Promise<unknown> {
    const active = this.document?.active
    if (!active || this.closing || this.state.status !== 'authenticated')
      throw new AuthError('AUTH_REVOKED')
    const data = await this.request(path, body, active, signal)
    if (active.token !== this.document?.active?.token || this.closing)
      throw new AuthError('AUTH_REVOKED')
    return data
  }

  private async request(
    path:
      | '/me'
      | '/logout'
      | '/login'
      | '/reset-login'
      | '/change-password'
      | '/own-password'
      | '/session-key:deliver'
      | '/mcp'
      | '/mcp/connect'
      | '/mcp/result'
      | '/mcp/disconnect',
    body: Record<string, string> | undefined,
    credential: PendingLogout | undefined,
    callerSignal: AbortSignal | undefined
  ): Promise<unknown> {
    const base = normalizeBackendBaseUrl(
      credential?.baseUrl ?? this.baseUrl!,
      this.options.allowLoopback
    )
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 20_000)
    const abort = (): void => controller.abort()
    callerSignal?.addEventListener('abort', abort, { once: true })
    if (callerSignal?.aborted) controller.abort()
    try {
      const sessionKey = path === '/session-key:deliver'
      const connector = path.startsWith('/mcp')
      const response = await (this.options.fetch ?? fetch)(
        `${base}/desktop/${sessionKey || connector ? 'ai' : 'auth'}${path}`,
        {
          method: path === '/me' || path === '/mcp' ? 'GET' : 'POST',
          redirect: 'error',
          credentials: 'omit',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            ...(sessionKey ? { 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' } : {}),
            ...(credential ? { Authorization: `Bearer ${credential.token}` } : {})
          },
          ...(body ? { body: JSON.stringify(body) } : {})
        }
      )
      const reader = response.body?.getReader()
      if (!reader) throw new AuthError('INVALID_RESPONSE')
      const chunks: Uint8Array[] = []
      let length = 0
      try {
        for (;;) {
          const part = await reader.read()
          if (part.done) break
          length += part.value.length
          if (length > (connector ? 512_000 : 16_384)) throw new AuthError('INVALID_RESPONSE')
          chunks.push(part.value)
        }
      } finally {
        await reader.cancel().catch(() => undefined)
      }
      let data: unknown
      try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
      } catch {
        throw new AuthError('INVALID_RESPONSE')
      }
      if (!response.ok) {
        if (response.status === 401)
          throw new AuthError(
            path === '/login' || path === '/reset-login' ? 'INVALID_CREDENTIALS' : 'AUTH_REVOKED'
          )
        if (response.status === 429) throw new AuthError('LOGIN_THROTTLED')
        const code =
          typeof data === 'object' && data !== null && 'errorCode' in data
            ? data.errorCode
            : undefined
        if (
          typeof code === 'string' &&
          [
            'PASSWORD_CHANGE_REQUIRED',
            'PASSWORD_UNCHANGED',
            'OLD_PASSWORD_INVALID',
            'VERSION_CONFLICT',
            'VALIDATION_ERROR'
          ].includes(code)
        )
          throw new AuthError(code as EnterpriseErrorCode)
        throw new AuthError('SERVICE_UNAVAILABLE')
      }
      const envelope = z
        .object({ code: z.literal(200), msg: z.string(), data: z.unknown() })
        .strict()
        .parse(data)
      return envelope.data
    } catch (error) {
      if (error instanceof AuthError) throw error
      throw new AuthError(callerSignal?.aborted ? 'CANCELLED' : 'SERVICE_UNAVAILABLE')
    } finally {
      clearTimeout(timeout)
      callerSignal?.removeEventListener('abort', abort)
    }
  }
}
