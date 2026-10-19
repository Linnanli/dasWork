import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { EnterpriseResult } from '../../shared/enterpriseAuthApi'
import { EnterpriseAuthService, normalizeEnterpriseBaseUrl } from './EnterpriseAuthService'
import {
  EnterpriseSessionStore,
  EnterpriseAuthError,
  type EnterpriseSessionDocument
} from './EnterpriseSessionStore'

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
class MemoryStore extends EnterpriseSessionStore {
  persisted: EnterpriseSessionDocument = { active: null, pendingLogout: [] }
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
  override async read(): Promise<EnterpriseSessionDocument> {
    return structuredClone(this.persisted)
  }
  override async write(document: EnterpriseSessionDocument): Promise<void> {
    if (this.failNextWrite) {
      this.failNextWrite = false
      throw new EnterpriseAuthError('SESSION_STORAGE_UNAVAILABLE')
    }
    this.persisted = structuredClone(document)
  }
}
function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(status === 200 ? { code: 200, msg: 'ok', data } : data), {
    status
  })
}
function setup(onSession?: ConstructorParameters<typeof EnterpriseAuthService>[0]['onSession']): {
  store: MemoryStore
  sessions: Map<string, Record<string, unknown>>
  requests: { url: string; body: Record<string, string>; token?: string }[]
  fetcher: typeof fetch
  service: EnterpriseAuthService
  execute(
    action: Parameters<EnterpriseAuthService['execute']>[0],
    input?: Record<string, string>
  ): Promise<EnterpriseResult>
  failLogout(value: boolean): void
  malformedMe(): void
} {
  const store = new MemoryStore()
  const enterpriseId = randomUUID()
  const sessions = new Map<string, Record<string, unknown>>()
  const requests: { url: string; body: Record<string, string>; token?: string }[] = []
  let failLogout = false
  let malformedMe = false
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).split('/desktop/auth')[1]
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>
    const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '')
    requests.push({ url: String(url), body, token })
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
      expiresAt: new Date(now + 28_800_000).toISOString()
    }
    if (token) sessions.delete(token)
    sessions.set(issued.token, issued)
    return response(issued)
  }) as unknown as typeof fetch
  const service = new EnterpriseAuthService({
    baseUrl,
    allowLoopback: false,
    store,
    fetch: fetcher,
    now: () => now,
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
    }
  }
}

describe('Main enterprise authentication lifecycle', () => {
  it('notifies the Main observer only after validated identity and storage, then clears it on logout', async () => {
    const observed: unknown[] = []
    const fixture = setup((session) => {
      if (session) {
        expect(fixture.requests.at(-1)?.url).toBe(`${baseUrl}/desktop/auth/me`)
        expect(fixture.store.persisted.active?.token).toBe(session.token)
        observed.push(structuredClone(session))
        session.user.name = 'observer-local-copy'
      } else observed.push(null)
    })
    expect((await fixture.execute('login', { login: 'employee', password: 'correct' })).ok).toBe(
      true
    )
    expect(observed.at(-1)).toMatchObject({ purpose: 'NORMAL', user: { name: '员工' } })
    expect(fixture.store.persisted.active?.user.name).toBe('员工')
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
  it('does not read credentials or call identity service in personal mode', async () => {
    const fixture = setup()
    const read = vi.spyOn(fixture.store, 'read')
    const service = new EnterpriseAuthService({
      allowLoopback: false,
      store: fixture.store,
      fetch: fixture.fetcher
    })
    expect((await service.execute('getState', {}, randomUUID())).state).toMatchObject({
      mode: 'personal',
      status: 'disabled'
    })
    expect(read).not.toHaveBeenCalled()
    expect(fixture.fetcher).not.toHaveBeenCalled()
  })
  it.each([
    'http://enterprise.test',
    'https://user:password@enterprise.test',
    'https://enterprise.test?q=secret',
    'https://enterprise.test/#secret',
    'https://enterprise.test/%2fpath'
  ])('rejects unsafe identity URL %s', (value) => {
    expect(() => normalizeEnterpriseBaseUrl(value, false)).toThrow(EnterpriseAuthError)
  })
  it('permits development loopback HTTP only with the explicit development switch', () => {
    expect(normalizeEnterpriseBaseUrl('http://127.0.0.1:8080/', true)).toBe('http://127.0.0.1:8080')
    expect(() => normalizeEnterpriseBaseUrl('http://127.0.0.1:8080', false)).toThrow()
  })
  it('invalid enterprise configuration stays closed without personal fallback', async () => {
    const f = setup()
    const service = new EnterpriseAuthService({
      baseUrl: 'invalid',
      allowLoopback: false,
      store: f.store,
      fetch: f.fetcher
    })
    expect(await service.execute('getState', {}, randomUUID())).toMatchObject({
      ok: false,
      state: { mode: 'enterprise', status: 'unavailable' },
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
    const restarted = new EnterpriseAuthService({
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
    const restarted = new EnterpriseAuthService({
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
    const changed = new EnterpriseAuthService({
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
    const service = new EnterpriseAuthService({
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
    const restarted = new EnterpriseAuthService({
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
    const restarted = new EnterpriseAuthService({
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
      const restarted = new EnterpriseAuthService({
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
    const restarted = new EnterpriseAuthService({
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
