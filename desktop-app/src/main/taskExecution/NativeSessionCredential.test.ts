// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import { NativeSessionCredential } from './NativeSessionCredential'

const credentials: NativeSessionCredential[] = []
afterEach(async () => {
  await Promise.all(credentials.splice(0).map((credential) => credential.close()))
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function session(duration = 86_400_000): PrivateSession {
  const now = Date.now()
  return {
    baseUrl: 'https://enterprise.example',
    token: 'synthetic-business-token',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(now + duration).toISOString(),
    user: {
      id: '42',
      login: 'fixture',
      name: 'Fixture',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    },
    modelCredential: {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      key: `sk-${randomUUID()}`,
      expiresAt: new Date(now + duration + 30_000).toISOString()
    }
  }
}

function fixture(value = session()): {
  credential: NativeSessionCredential
  session: PrivateSession
  source: AbortController
  invalidated: Mock<() => Promise<void>>
  request: Mock<(method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>>
  install(raw?: PrivateSession): Promise<void>
  rollBack(ms: number): void
  revoke(): void
} {
  const source = new AbortController(),
    invalidated = vi.fn(async () => undefined),
    request = vi.fn<(method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>>(
      async () => ({ type: 'apiKey' })
    )
  let revoked = false,
    offset = 0
  const credential = new NativeSessionCredential(
    { enterpriseId: value.enterpriseId, subjectId: value.user.id, sessionRef: value.sessionRef },
    {
      authorityExpiresAt: value.expiresAt,
      signal: source.signal,
      now: () => Date.now() + offset,
      requireCurrent: () => {
        if (revoked) throw new Error('Synthetic revoked login')
      },
      onInvalidated: invalidated
    }
  )
  credentials.push(credential)
  return {
    credential,
    session: value,
    source,
    invalidated,
    request,
    install: (raw = value) =>
      credential.install(raw, source.signal, {
        request: async <T>(method: string, params?: unknown, timeoutMs?: number) =>
          (await request(method, params, timeoutMs)) as T
      }),
    rollBack: (ms: number) => {
      offset -= ms
    },
    revoke: () => {
      revoked = true
    }
  }
}

describe('session Key installed in the private native process', () => {
  it('installs the original Key once through its confirmation and keeps it beyond 300 seconds', async () => {
    vi.useFakeTimers()
    const f = fixture()
    let acknowledge!: () => void
    f.request.mockImplementationOnce(
      () =>
        new Promise((done) => {
          acknowledge = () => done({ type: 'apiKey' })
        })
    )

    const installation = f.install()
    const credential = f.session.modelCredential
    if (credential?.state !== 'READY') throw new Error('Fixture not ready')
    expect(f.request).toHaveBeenCalledExactlyOnceWith(
      'account/login/start',
      { type: 'apiKey', apiKey: credential.key },
      5000
    )
    await expect(f.install()).rejects.toThrow()
    acknowledge()
    await installation
    await vi.advanceTimersByTimeAsync(301_000)
    expect(f.invalidated).not.toHaveBeenCalled()
    await expect(f.install()).rejects.toThrow()
    expect(f.request).toHaveBeenCalledOnce()
  })

  it.each([
    'enterprise',
    'user',
    'session',
    'expiry',
    'restricted',
    'disabled',
    'pending',
    'expired',
    'secret-format'
  ] as const)('rejects a foreign or invalid %s without publishing material', async (kind) => {
    const f = fixture()
    const bad = structuredClone(f.session)
    if (kind === 'enterprise') bad.enterpriseId = randomUUID()
    if (kind === 'user') bad.user.id = '43'
    if (kind === 'session') bad.sessionRef = randomUUID()
    if (kind === 'expiry') bad.expiresAt = new Date(Date.now() + 120_000).toISOString()
    if (kind === 'restricted') bad.purpose = 'PASSWORD_CHANGE'
    if (kind === 'disabled') bad.user.state = 'DISABLED'
    if (kind === 'pending')
      bad.modelCredential = { contract: 'LITELLM_SESSION_V1', state: 'PENDING', expiresAt: null }
    if (kind === 'expired') bad.modelCredential!.expiresAt = '2000-01-01T00:00:00.000Z'
    if (kind === 'secret-format' && bad.modelCredential?.state === 'READY')
      bad.modelCredential.key = 'not-a-native-key'
    await expect(f.install(bad)).rejects.toThrow('Native session credential unavailable')
    expect(f.request).not.toHaveBeenCalled()
    await f.install()
    expect(f.request).toHaveBeenCalledOnce()
  })

  it.each(['session-first', 'key-first'] as const)(
    'closes at the earlier independent expiry: %s',
    async (order) => {
      vi.useFakeTimers()
      const value = session(120_000)
      if (order === 'key-first')
        value.modelCredential!.expiresAt = new Date(Date.now() + 60_000).toISOString()
      const f = fixture(value)
      const original = structuredClone(value)
      await f.install()
      await vi.advanceTimersByTimeAsync(order === 'session-first' ? 120_001 : 60_001)
      expect(f.invalidated).toHaveBeenCalledOnce()
      await expect(f.install()).rejects.toThrow()
      expect(value).toEqual(original)
    }
  )

  it('closing one conversation does not revoke or modify the shared Key used by another', async () => {
    const value = session(),
      original = structuredClone(value)
    const first = fixture(value),
      second = fixture(value)
    await first.install()
    await second.install()
    await first.credential.close()
    expect(first.invalidated).toHaveBeenCalledOnce()
    expect(second.invalidated).not.toHaveBeenCalled()
    expect(first.request.mock.calls).toEqual(second.request.mock.calls)
    expect(value).toEqual(original)
  })

  it.each(['logout', 'revoked'] as const)(
    'closes the original cache once after %s',
    async (kind) => {
      const f = fixture()
      await f.install()
      if (kind === 'logout') f.source.abort()
      else f.revoke()
      await expect(f.install()).rejects.toThrow()
      await f.credential.close()
      await f.credential.close()
      expect(f.invalidated).toHaveBeenCalledOnce()
    }
  )

  it('closes the process after an ambiguous installation error without resending the Key', async () => {
    const f = fixture()
    f.request.mockRejectedValueOnce(new Error('Synthetic native acknowledgement lost'))
    await expect(f.install()).rejects.toThrow('Native session credential unavailable')
    expect(f.invalidated).toHaveBeenCalledOnce()
    await expect(f.install()).rejects.toThrow()
    expect(f.request).toHaveBeenCalledOnce()
  })

  it('cannot complete installation if authority is revoked before the native acknowledgement', async () => {
    const f = fixture()
    let acknowledge!: () => void
    f.request.mockImplementationOnce(
      () =>
        new Promise((done) => {
          acknowledge = () => done({ type: 'apiKey' })
        })
    )

    const installation = f.install()
    f.source.abort()
    acknowledge()
    await expect(installation).rejects.toThrow('Native session credential unavailable')
    expect(f.invalidated).toHaveBeenCalledOnce()
  })

  it('supports original sessions beyond the signed 32-bit timer range', async () => {
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const f = fixture(session(35 * 86_400_000))
    await f.install()
    for (const call of timer.mock.calls) expect(call[1]).toBeLessThanOrEqual(2_147_483_647)
    expect(f.invalidated).not.toHaveBeenCalled()
  })

  it('a wall-clock rollback cannot extend the original session without another request', async () => {
    const f = fixture(session(1200))
    await f.install()
    f.rollBack(86_400_000)
    await vi.waitFor(() => expect(f.invalidated).toHaveBeenCalledOnce(), { timeout: 2200 })
  })
})
