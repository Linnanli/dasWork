import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { EnterpriseResult } from '../../shared/enterpriseAuthApi'
import { AuthService, normalizeBackendBaseUrl } from './AuthService'
import { signSiteConnection } from './desktopSiteConnection.mjs'
import { SessionStore, AuthError, type SessionDocument } from './SessionStore'

const user = {
  id: '7',
  login: 'employee',
  name: '员工',
  role: 'EMPLOYEE',
  state: 'ACTIVE',
  version: 3
} as const
const baseUrl = 'https://enterprise.test'
const now = Date.parse('2026-10-13T03:00:00Z')
class MemoryStore extends SessionStore {
  persisted: SessionDocument = { active: null, pendingLogout: [] }
  failNextWrite = false
  constructor() {
    super('/unused', {
      isEncryptionAvailable: () => true,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => ''
    })
  }
  override requireEncryption(): void {
    return
  }
  override async read(): Promise<SessionDocument> {
    return structuredClone(this.persisted)
  }
  override async write(document: SessionDocument): Promise<void> {
    if (this.failNextWrite) {
      this.failNextWrite = false
      throw new AuthError('SESSION_STORAGE_UNAVAILABLE')
    }
    this.persisted = structuredClone(document)
  }
}
function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(status === 200 ? { code: 200, msg: 'ok', data } : data), {
    status
  })
}
function setup(onSession?: ConstructorParameters<typeof AuthService>[0]['onSession']): {
  store: MemoryStore
  sessions: Map<string, Record<string, unknown>>
  requests: { url: string; body: Record<string, string>; token?: string }[]
  fetcher: typeof fetch
  service: AuthService
  execute(
    action: Parameters<AuthService['execute']>[0],
    input?: Record<string, string>
  ): Promise<EnterpriseResult>
  failLogout(value: boolean): void
  malformedMe(): void
  loginCredential(value: unknown): void
  delivery(value: unknown): void
  advance(milliseconds: number): void
} {
  const store = new MemoryStore()
  const enterpriseId = randomUUID()
  const sessions = new Map<string, Record<string, unknown>>()
  const requests: { url: string; body: Record<string, string>; token?: string }[] = []
  let failLogout = false
  let malformedMe = false
  let clock = now
  let credential: unknown = {
    contract: 'LITELLM_SESSION_V1',
    state: 'READY',
    expiresAt: new Date(now + 86_405_000).toISOString(),
    key: 'sk-' + randomUUID().replaceAll('-', '')
  }
  let delivery: unknown = credential
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).split('/desktop/auth')[1]
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '')
    requests.push({ url: String(url), body, token })
    if (String(url).endsWith('/desktop/ai/session-key:deliver')) {
      expect(new Headers(init?.headers).get('X-Daswork-AI-Contract')).toBe('LITELLM_SESSION_V1')
      expect(body).toEqual({})
      if (!token || !sessions.has(token)) return response({}, 401)
      return response(delivery)
    }
    if (path === '/logout') {
      if (failLogout) return response({ errorCode: 'UNAVAILABLE', msg: 'upstream-secret' }, 503)
      if (!token || !sessions.has(token)) return response({}, 401)
      sessions.delete(token)
      return response({})
    }
    if (path === '/me') {
      const session = token && sessions.get(token)
      if (!session) return response({}, 401)
      return response({
        ...(session.user as object),
        purpose: session.purpose,
        expiresAt: session.expiresAt,
        sessionRef: malformedMe ? randomUUID() : session.sessionRef,
        enterpriseId
      })
    }
    if (body.password === 'wrong')
      return response({ errorCode: 'OLD_PASSWORD_INVALID', msg: 'secret-details' }, 400)
    const issued = {
      token: randomUUID(),
      sessionRef: randomUUID(),
      enterpriseId,
      user: { ...user },
      purpose: path === '/reset-login' ? 'PASSWORD_CHANGE' : 'NORMAL',
      expiresAt: new Date(now + 86_400_000).toISOString(),
      ...(path !== '/reset-login' && credential !== undefined
        ? { modelCredential: credential }
        : {})
    }
    if (token) sessions.delete(token)
    sessions.set(issued.token, issued)
    return response(issued)
  }) as unknown as typeof fetch
  const service = new AuthService({
    baseUrl,
    allowLoopback: false,
    store,
    fetch: fetcher,
    now: () => clock,
    onSession
  })
  const execute = (
    action: Parameters<typeof service.execute>[0],
    input = {}
  ): Promise<EnterpriseResult> => service.execute(action, input, randomUUID())
  return {
    store,
    sessions,
    requests,
    fetcher,
    service,
    execute,
    failLogout: (value: boolean) => {
      failLogout = value
    },
    malformedMe: () => {
      malformedMe = true
    },
    loginCredential: (value) => {
      credential = value
    },
    delivery: (value) => {
      delivery = value
    },
    advance: (milliseconds) => {
      clock += milliseconds
    }
  }
}

describe('Main enterprise authentication lifecycle', () => {
  it('stores the session Key privately and publishes independent readiness without any native material', async () => {
    const f = setup(),
      result = await f.execute('login', { login: 'employee', password: 'correct' })
    const active = f.store.persisted.active!
    expect(result).toMatchObject({
      ok: true,
      state: {
        status: 'authenticated',
        modelCredential: {
          state: 'READY',
          expiresAt: new Date(now + 86_405_000).toISOString(),
          reasonCode: null
        }
      }
    })
    expect(active.expiresAt).toBe(new Date(now + 86_400_000).toISOString())
    expect(active.modelCredential?.state).toBe('READY')
    if (active.modelCredential?.state !== 'READY') throw new Error('Expected a private Key')
    expect(JSON.stringify(result)).not.toContain(active.modelCredential.key)
    expect(JSON.stringify(result)).not.toContain('LITELLM_SESSION_V1')
    expect(f.requests.map((r) => r.url)).toEqual([
      `${baseUrl}/desktop/auth/login`,
      `${baseUrl}/desktop/auth/me`
    ])
    await f.service.shutdown()
    const original = structuredClone(f.store.persisted.active)
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { modelCredential: { state: 'READY' } }
    })
    expect(f.store.persisted.active).toEqual(original)
    expect(f.requests.filter((r) => r.url.endsWith('session-key:deliver'))).toHaveLength(0)
  })
  it('keeps login success when delivery is pending and recovers only through the original authenticated session', async () => {
    const f = setup()
    f.loginCredential({
      contract: 'LITELLM_SESSION_V1',
      state: 'PENDING',
      expiresAt: null,
      reasonCode: 'SESSION_KEY_CREATE_RESULT_UNKNOWN'
    })
    expect(await f.execute('login', { login: 'employee', password: 'correct' })).toMatchObject({
      ok: true,
      state: { status: 'authenticated', modelCredential: { state: 'PENDING' } }
    })
    const identity = structuredClone(f.store.persisted.active!)
    const ready = await f.execute('getState')
    expect(ready).toMatchObject({
      ok: true,
      state: { status: 'authenticated', modelCredential: { state: 'READY' } }
    })
    expect(f.store.persisted.active).toMatchObject({
      token: identity.token,
      sessionRef: identity.sessionRef,
      expiresAt: identity.expiresAt
    })
    expect(f.requests.at(-1)).toMatchObject({
      url: `${baseUrl}/desktop/ai/session-key:deliver`,
      token: identity.token,
      body: {}
    })
    await f.execute('getState')
    expect(f.requests.filter((r) => r.url.endsWith('session-key:deliver'))).toHaveLength(1)
  })
  it.each([
    undefined,
    {
      contract: 'LITELLM_SESSION_V1',
      state: 'UNAVAILABLE',
      expiresAt: null,
      reasonCode: 'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
    },
    {
      contract: 'wrong',
      state: 'READY',
      expiresAt: '2026-10-14T03:00:05Z',
      key: 'sk-secret-invalid-contract'
    },
    {
      contract: 'LITELLM_SESSION_V1',
      state: 'PENDING',
      expiresAt: null,
      key: 'sk-secret-forbidden-in-status'
    }
  ])(
    'does not turn an unavailable or invalid credential into failed account login (%j)',
    async (credential) => {
      const f = setup()
      f.loginCredential(credential)
      const result = await f.execute('login', { login: 'employee', password: 'correct' })
      expect(result).toMatchObject({
        ok: true,
        state: { status: 'authenticated', modelCredential: { state: 'UNAVAILABLE' } }
      })
      expect(f.store.persisted.active).toBeTruthy()
      expect(f.store.persisted.active?.modelCredential).not.toHaveProperty('key')
      expect(JSON.stringify(result)).not.toContain('sk-secret')
    }
  )
  it('drops an expired native Key while retaining the original account session without renewal', async () => {
    const f = setup()
    f.loginCredential({
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      expiresAt: new Date(now + 1_000).toISOString(),
      key: 'sk-' + randomUUID().replaceAll('-', '')
    })
    await f.execute('login', { login: 'employee', password: 'correct' })
    const deadline = f.store.persisted.active!.expiresAt
    f.advance(1_001)
    expect(await f.execute('getState')).toMatchObject({
      ok: true,
      state: { status: 'authenticated', expiresAt: deadline, modelCredential: { state: 'EXPIRED' } }
    })
    expect(f.store.persisted.active!.modelCredential).not.toHaveProperty('key')
    expect(f.requests.filter((r) => r.url.endsWith('session-key:deliver'))).toHaveLength(0)
  })
  it('retires the Java session even when its native Key still has time remaining', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'correct' })
    f.advance(86_400_001)
    expect(await f.execute('getState')).toMatchObject({
      ok: false,
      error: { code: 'AUTH_REVOKED' },
      state: { status: 'signed-out' }
    })
    expect(f.store.persisted.active).toBeNull()
    expect(f.store.persisted.pendingLogout).toHaveLength(1)
    expect(f.store.persisted.pendingLogout[0]).not.toHaveProperty('modelCredential')
    expect(f.requests.filter((r) => r.url.endsWith('session-key:deliver'))).toHaveLength(0)
  })
  it('rejects a changed native deadline during compensation without changing account identity', async () => {
    const f = setup()
    const original = new Date(now + 86_405_000).toISOString()
    f.loginCredential({
      contract: 'LITELLM_SESSION_V1',
      state: 'UNAVAILABLE',
      expiresAt: original,
      reasonCode: 'SESSION_KEY_DELIVERY_UNAVAILABLE'
    })
    f.delivery({
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      expiresAt: new Date(now + 99_000_000).toISOString(),
      key: 'sk-' + randomUUID().replaceAll('-', '')
    })
    await f.execute('login', { login: 'employee', password: 'correct' })
    expect(await f.execute('getState')).toMatchObject({
      ok: true,
      state: {
        status: 'authenticated',
        modelCredential: {
          state: 'UNAVAILABLE',
          expiresAt: original,
          reasonCode: 'SESSION_KEY_INVALID_RESPONSE'
        }
      }
    })
    expect(f.store.persisted.active?.modelCredential).not.toHaveProperty('key')
  })
  it('does not adopt material from a cancelled compensation response', async () => {
    const f = setup()
    f.loginCredential({ contract: 'LITELLM_SESSION_V1', state: 'PENDING', expiresAt: null })
    await f.execute('login', { login: 'employee', password: 'correct' })
    await f.service.shutdown()
    let release!: () => void, arrived!: () => void
    const arrival = new Promise<void>((resolve) => {
      arrived = resolve
    })
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const service = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      now: () => now,
      fetch: async (url, init) => {
        const result = await f.fetcher(url, init)
        if (String(url).endsWith('session-key:deliver')) {
          arrived()
          await hold
        }
        return result
      }
    })
    const id = randomUUID(),
      pending = service.execute('getState', {}, id)
    await arrival
    const cancelled = service.cancel(id)
    release()
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } })
    await cancelled
    expect(f.store.persisted.active?.modelCredential?.state).toBe('PENDING')
    expect(f.store.persisted.active?.modelCredential).not.toHaveProperty('key')
  })
  it('notifies the Main observer only after validated identity and storage, then clears it on logout', async () => {
    const observed: unknown[] = []
    const fixture = setup((session) => {
      if (session) {
        expect(fixture.requests.at(-1)?.url).toBe(`${baseUrl}/desktop/auth/me`)
        expect(fixture.store.persisted.active?.token).toBe(session.token)
        observed.push(structuredClone(session))
        session.user.name = 'observer-local-copy'
        if (session.modelCredential?.state === 'READY')
          session.modelCredential.key = 'observer-local-copy'
      } else observed.push(null)
    })
    expect((await fixture.execute('login', { login: 'employee', password: 'correct' })).ok).toBe(
      true
    )
    expect(observed.at(-1)).toMatchObject({ purpose: 'NORMAL', user: { name: '员工' } })
    expect(fixture.store.persisted.active?.user.name).toBe('员工')
    expect(JSON.stringify(fixture.store.persisted)).not.toContain('observer-local-copy')
    expect((await fixture.execute('logout')).ok).toBe(true)
    expect(observed.at(-1)).toBeNull()
  })
  it('keeps invalid identities out of the observer and tolerates an unavailable execution runtime', async () => {
    const observed: unknown[] = []
    const invalid = setup((session) => observed.push(session))
    invalid.malformedMe()
    expect((await invalid.execute('login', { login: 'employee', password: 'correct' })).ok).toBe(
      false
    )
    expect(observed.every((session) => session === null)).toBe(true)
    const unavailable = setup(() => {
      throw new Error('execution runtime unavailable')
    })
    expect(
      (await unavailable.execute('login', { login: 'employee', password: 'correct' })).ok
    ).toBe(true)
    await unavailable.service.shutdown()
  })
  it('checks for a stored connection and makes no network request when no address is configured', async () => {
    const fixture = setup()
    const service = new AuthService({
      allowLoopback: false,
      store: fixture.store,
      fetch: fixture.fetcher
    })
    expect(await service.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      state: { status: 'unavailable', errorCode: 'NOT_CONFIGURED' },
      error: { code: 'NOT_CONFIGURED' }
    })
    expect(fixture.fetcher).not.toHaveBeenCalled()
  })
  it('installs from a signed IP filename and retains the first binding through logout and reinstall', async () => {
    const fixture = setup()
    const keys = generateKeyPairSync('ed25519')
    const sitePublicKey = keys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64url')
    const site = 'https://10.20.30.40/api'
    const connection = signSiteConnection(site, keys.privateKey)
    expect(connection).toContain('--dw1~10.20.30.40~')
    const options = {
      allowLoopback: false,
      store: fixture.store,
      fetch: fixture.fetcher,
      now: () => now,
      sitePublicKey
    }
    const original = new AuthService({
      ...options,
      installerName: 'daswork-1.0.0-x64' + connection + ' (1).pkg'
    })
    expect(await original.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'signed-out', serverAddress: site }
    })
    expect(
      await original.execute('login', { login: 'employee', password: 'test' }, randomUUID())
    ).toMatchObject({ ok: true, state: { status: 'authenticated' } })
    expect(fixture.requests[0].url).toBe(site + '/desktop/auth/login')
    expect(await original.execute('logout', {}, randomUUID())).toMatchObject({ ok: true })
    await original.shutdown()

    const alternate = signSiteConnection('https://10.20.30.41/api', keys.privateKey)
    const upgraded = new AuthService({
      ...options,
      installerName: 'daswork-1.0.1-x64' + alternate + '.pkg'
    })
    expect(await upgraded.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { serverAddress: site }
    })
    expect(
      await upgraded.execute('connect', { connection: alternate }, randomUUID())
    ).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } })
  })
  it('refuses a changed IP and accepts the authentic connection as a manual fallback', async () => {
    const fixture = setup()
    const keys = generateKeyPairSync('ed25519')
    const sitePublicKey = keys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64url')
    const connection = signSiteConnection('https://10.20.30.40/api', keys.privateKey)
    const tampered = connection.replace('10.20.30.40', '10.20.30.41')
    const service = new AuthService({
      allowLoopback: false,
      store: fixture.store,
      fetch: fixture.fetcher,
      sitePublicKey,
      installerName: 'daswork-1.0.0-x64' + tampered + '.pkg'
    })
    expect(await service.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      error: { code: 'NOT_CONFIGURED' }
    })
    expect(await service.execute('connect', { connection: tampered }, randomUUID())).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SITE_CONNECTION' }
    })
    expect(fixture.store.persisted.siteBaseUrl).toBeUndefined()
    expect(await service.execute('connect', { connection }, randomUUID())).toMatchObject({
      ok: true,
      state: { serverAddress: 'https://10.20.30.40/api' }
    })
    expect(fixture.fetcher).not.toHaveBeenCalled()
  })
  it.each([
    'http://enterprise.test',
    'https://user:password@enterprise.test',
    'https://enterprise.test?q=secret',
    'https://enterprise.test/#secret',
    'https://enterprise.test/%2fpath'
  ])('rejects unsafe identity URL %s', (value) => {
    expect(() => normalizeBackendBaseUrl(value, false)).toThrow(AuthError)
  })
  it('permits development loopback HTTP only with the explicit development switch', () => {
    expect(normalizeBackendBaseUrl('http://127.0.0.1:8080/', true)).toBe('http://127.0.0.1:8080')
    expect(() => normalizeBackendBaseUrl('http://127.0.0.1:8080', false)).toThrow()
  })
  it('invalid enterprise configuration stays closed without personal fallback', async () => {
    const f = setup()
    const service = new AuthService({
      baseUrl: 'invalid',
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher
    })
    expect(await service.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      state: { status: 'unavailable' },
      error: { code: 'NOT_CONFIGURED' }
    })
    expect(f.fetcher).not.toHaveBeenCalled()
  })
  it('privately adopts login only after live me and publishes no bearer, origin reference or URL', async () => {
    const f = setup(),
      result = await f.execute('login', { login: 'employee', password: 'synthetic' })
    expect(result).toMatchObject({ ok: true, state: { status: 'authenticated', user } })
    expect(f.requests.map((r) => r.url)).toEqual([
      `${baseUrl}/desktop/auth/login`,
      `${baseUrl}/desktop/auth/me`
    ])
    const privateSession = f.store.persisted.active!
    for (const secret of [
      privateSession.token,
      privateSession.sessionRef,
      privateSession.enterpriseId,
      baseUrl
    ])
      expect(JSON.stringify(result)).not.toContain(secret)
    expect(f.requests[1].token).toBe(privateSession.token)
  })
  it('rechecks a cleanly closed original session and commits OPEN before restoration', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    expect(f.store.persisted.runState).toBe('OPEN')
    await f.service.shutdown()
    expect(f.store.persisted.runState).toBe('CLEAN')
    const count = f.requests.length
    const checked = vi.spyOn(f.store, 'write')
    const originalFetch = f.fetcher
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: async (url, init) => {
        expect(f.store.persisted.runState).toBe('OPEN')
        expect(checked).toHaveBeenCalled()
        return originalFetch(url, init)
      },
      now: () => now
    })
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'authenticated' }
    })
    expect(f.requests.slice(count).map((r) => r.url)).toEqual([`${baseUrl}/desktop/auth/me`])
  })
  it('retains restricted reset purpose and generates password command identity in Main', async () => {
    const f = setup()
    expect(await f.execute('resetLogin', { login: 'employee', code: 'synthetic' })).toMatchObject({
      state: { status: 'password-change' }
    })
    const old = f.store.persisted.active!
    expect(
      await f.execute('ownPassword', { oldPassword: 'synthetic', password: 'new' })
    ).toMatchObject({ ok: false, error: { code: 'PASSWORD_CHANGE_REQUIRED' } })
    expect(
      await f.execute('changePassword', { password: 'new', confirmPassword: 'new' })
    ).toMatchObject({ ok: true, state: { status: 'authenticated' } })
    expect(f.sessions.has(old.token)).toBe(false)
    expect(f.requests.find((r) => r.url.endsWith('/change-password'))?.body.commandId).toMatch(
      /^[0-9a-f-]{36}$/
    )
  })
  it('uses currently verified version for own password and retains account for a validation denial', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    expect(
      await f.execute('ownPassword', { oldPassword: 'synthetic', password: 'wrong' })
    ).toMatchObject({
      ok: false,
      state: { status: 'authenticated' },
      error: { code: 'OLD_PASSWORD_INVALID' }
    })
    expect(f.requests.find((r) => r.url.endsWith('/own-password'))?.body.expectedVersion).toBe('3')
    expect(f.sessions.size).toBe(1)
  })
  it('revokes a newly issued token when live origin verification disagrees', async () => {
    const f = setup()
    f.malformedMe()
    expect(await f.execute('login', { login: 'employee', password: 'synthetic' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_RESPONSE' }
    })
    expect(f.store.persisted.active).toBeNull()
    expect(f.store.persisted.pendingLogout).toEqual([])
    expect(f.sessions.size).toBe(0)
  })
  it('removes revoked persisted credentials instead of restoring an old account view', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    f.sessions.clear()
    expect(await f.execute('getState')).toMatchObject({
      ok: false,
      state: { status: 'signed-out', user: null },
      error: { code: 'AUTH_REVOKED' }
    })
    expect(f.store.persisted.active).toBeNull()
    expect(await f.execute('getState')).toMatchObject({ ok: true, state: { status: 'signed-out' } })
  })
  it('persists failed logout and blocks fresh login across restart until original logout is acknowledged', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    f.failLogout(true)
    expect(await f.execute('logout')).toMatchObject({
      ok: false,
      state: { user: null },
      error: { code: 'LOGOUT_UNCONFIRMED' }
    })
    expect(f.store.persisted.active).toBeNull()
    expect(f.store.persisted.pendingLogout).toHaveLength(1)
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    const before = f.requests.length
    expect(
      await restarted.execute('login', { login: 'employee', password: 'synthetic' }, randomUUID())
    ).toMatchObject({ ok: false, error: { code: 'LOGOUT_UNCONFIRMED' } })
    expect(f.requests.slice(before).every((r) => r.url.endsWith('/logout'))).toBe(true)
    f.failLogout(false)
    expect(
      await restarted.execute('login', { login: 'employee', password: 'synthetic' }, randomUUID())
    ).toMatchObject({ ok: true })
    expect(f.store.persisted.pendingLogout).toEqual([])
    expect(f.sessions.size).toBe(1)
  })
  it('never transplants saved bearer to a changed service origin; logout uses the original origin', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    await f.service.shutdown()
    const changed = new AuthService({
      baseUrl: 'https://other.test',
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    const before = f.requests.length
    expect(await changed.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      error: { code: 'SERVER_CHANGED' }
    })
    expect(f.requests).toHaveLength(before)
    expect(await changed.execute('logout', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'signed-out' }
    })
    expect(f.requests.at(-1)?.url).toBe(`${baseUrl}/desktop/auth/logout`)
  })
  it('cancellation of a late known response prevents adoption and revokes its token', async () => {
    const f = setup(),
      originalFetch = f.fetcher
    let release!: () => void, arrived!: () => void
    const arrival = new Promise<void>((resolve) => {
      arrived = resolve
    })
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const delayed: typeof fetch = async (url, init) => {
      const result = await originalFetch(url, init)
      if (String(url).endsWith('/login')) {
        arrived()
        await hold
      }
      return result
    }
    const service = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: delayed,
      now: () => now
    })
    const id = randomUUID(),
      login = service.execute('login', { login: 'employee', password: 'synthetic' }, id)
    await arrival
    const cancellation = service.cancel(id)
    release()
    expect(await login).toMatchObject({ ok: false, error: { code: 'CANCELLED' } })
    await cancellation
    expect(f.store.persisted.active).toBeNull()
    expect(f.sessions.size).toBe(0)
  })
  it('cancellation arriving after adoption still removes that adopted session', async () => {
    const f = setup(),
      id = randomUUID()
    expect(
      await f.service.execute('login', { login: 'employee', password: 'synthetic' }, id)
    ).toMatchObject({ ok: true })
    await f.service.cancel(id)
    expect(f.sessions.size).toBe(0)
    expect(f.store.persisted.active).toBeNull()
    expect(await f.execute('getState')).toMatchObject({ state: { status: 'signed-out' } })
  })
  it('disk failure during retirement clears memory and tries remote revoke; restart cannot reuse the revoked source', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    f.store.failNextWrite = true
    expect(await f.execute('logout')).toMatchObject({
      ok: false,
      state: { user: null },
      error: { code: 'SESSION_STORAGE_UNAVAILABLE' }
    })
    expect(f.sessions.size).toBe(0)
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'signed-out', user: null }
    })
    expect(f.store.persisted.active).toBeNull()
  })
  it('does not expose or use a persisted bearer when opening the run cannot be committed', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    await f.service.shutdown()
    const before = f.requests.length
    f.store.failNextWrite = true
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      state: { user: null, status: 'unavailable' },
      error: { code: 'SESSION_STORAGE_UNAVAILABLE' }
    })
    expect(f.requests).toHaveLength(before)
    expect(f.store.persisted.runState).toBe('CLEAN')
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'authenticated' }
    })
    expect(f.store.persisted.runState).toBe('OPEN')
  })
  it.each(['OPEN', undefined] as const)(
    'retires interrupted or legacy state %s without querying me or adopting it',
    async (runState) => {
      const f = setup()
      await f.execute('login', { login: 'employee', password: 'synthetic' })
      const token = f.store.persisted.active!.token
      f.store.persisted.runState = runState
      const before = f.requests.length
      const restarted = new AuthService({
        baseUrl,
        allowLoopback: false,
        store: f.store,
        fetch: f.fetcher,
        now: () => now
      })
      expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
        ok: true,
        state: { status: 'signed-out', user: null }
      })
      expect(f.requests.slice(before).map((request) => request.url)).toEqual([
        `${baseUrl}/desktop/auth/logout`
      ])
      expect(f.sessions.has(token)).toBe(false)
      expect(f.store.persisted.active).toBeNull()
    }
  )
  it('combined disk and remote logout failure followed by crash never revives the persisted active source', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    const token = f.store.persisted.active!.token
    f.store.failNextWrite = true
    f.failLogout(true)
    expect(await f.execute('logout')).toMatchObject({
      ok: false,
      state: { user: null },
      error: { code: 'SESSION_STORAGE_UNAVAILABLE' }
    })
    expect(f.sessions.has(token)).toBe(true)
    expect(f.store.persisted.active!.token).toBe(token)
    expect(f.store.persisted.runState).toBe('OPEN')
    const restarted = new AuthService({
      baseUrl,
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher,
      now: () => now
    })
    const before = f.requests.length
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      state: { user: null },
      error: { code: 'LOGOUT_UNCONFIRMED' }
    })
    expect(
      await restarted.execute('login', { login: 'employee', password: 'synthetic' }, randomUUID())
    ).toMatchObject({ ok: false, error: { code: 'LOGOUT_UNCONFIRMED' } })
    expect(f.requests.slice(before).every((request) => request.url.endsWith('/logout'))).toBe(true)
    expect(f.store.persisted.active).toBeNull()
    expect(f.store.persisted.pendingLogout).toEqual([{ baseUrl, token }])
    f.failLogout(false)
    expect(await restarted.execute('getState', {}, randomUUID())).toMatchObject({
      ok: true,
      state: { status: 'signed-out', user: null }
    })
    expect(f.sessions.has(token)).toBe(false)
    expect(f.store.persisted.pendingLogout).toEqual([])
  })
  it('shutdown with an unresolved storage fault never overwrites OPEN with a clean checkpoint', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    f.store.failNextWrite = true
    f.failLogout(true)
    await f.execute('logout')
    await f.service.shutdown()
    expect(f.store.persisted.runState).toBe('OPEN')
    expect(await f.execute('getState')).toMatchObject({ ok: false, state: { user: null } })
  })
  it('failed clean-exit persistence preserves the open marker and shutdown rejects further work', async () => {
    const f = setup()
    await f.execute('login', { login: 'employee', password: 'synthetic' })
    f.store.failNextWrite = true
    await expect(f.service.shutdown()).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
    expect(f.store.persisted.runState).toBe('OPEN')
    const before = f.requests.length
    expect(await f.execute('login', { login: 'employee', password: 'synthetic' })).toMatchObject({
      ok: false,
      state: { user: null },
      error: { code: 'SERVICE_UNAVAILABLE' }
    })
    expect(f.requests).toHaveLength(before)
  })
})
