// @vitest-environment node
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import { NativeCredentialChannel } from './NativeCredentialChannel'

const helper = join(process.cwd(), 'resources/enterprise-native/credential-helper.mjs')
const channels: NativeCredentialChannel[] = []
afterEach(async () => {
  await Promise.all(channels.splice(0).map((channel) => channel.close()))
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

async function fixture(value = session()): Promise<{
  channel: NativeCredentialChannel
  env: Record<string, string>
  session: PrivateSession
  source: AbortController
  advance(ms: number): void
  revoke(): void
  invalidated: ReturnType<typeof vi.fn>
}> {
  const source = new AbortController(),
    invalidated = vi.fn(async () => undefined)
  let now = Date.now(),
    current = true
  const channel = await NativeCredentialChannel.createSession({
    session: {
      enterpriseId: value.enterpriseId,
      subjectId: value.user.id,
      sessionRef: value.sessionRef
    },
    authorityExpiresAt: value.expiresAt,
    signal: source.signal,
    now: () => now,
    requireCurrent: () => {
      if (!current) throw new Error('Synthetic revoked login')
    },
    onInvalidated: invalidated
  })
  channels.push(channel)
  return {
    channel,
    session: value,
    env: channel.launchEnvironment(),
    source,
    invalidated,
    advance: (ms) => {
      now += ms
    },
    revoke: () => {
      current = false
    }
  }
}

function runHelper(
  env: Record<string, string>,
  arg = '--get'
): Promise<{
  code: number | null
  out: string
  error: string
}> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [helper, arg], {
      env: { PATH: process.env.PATH, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const chunks: Buffer[] = [],
      errors: Buffer[] = []
    const timer = setTimeout(() => {
      child.kill()
      fail(new Error('Synthetic helper timeout'))
    }, 4000)
    child.stdout.on('data', (part: Buffer) => chunks.push(part))
    child.stderr.on('data', (part: Buffer) => errors.push(part))
    child.once('error', (error) => {
      clearTimeout(timer)
      fail(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      done({ code, out: Buffer.concat(chunks).toString(), error: Buffer.concat(errors).toString() })
    })
  })
}

async function deliver(f: Awaited<ReturnType<typeof fixture>>): Promise<void> {
  expect(await runHelper(f.env, '--probe')).toEqual({ code: 0, out: 'READY\n', error: '' })
  f.channel.attachThread(`native-${randomUUID()}`)
  f.channel.consumeSession(f.session, f.source.signal)
}

describe('session Key through the authenticated native helper', () => {
  it('delivers the original 24-hour Key beyond 300 seconds without a task, claim, signature or replacement', async () => {
    const f = await fixture()
    await deliver(f)
    const credential = f.session.modelCredential!
    expect(credential.state).toBe('READY')
    if (credential.state !== 'READY') throw new Error('Fixture not ready')
    expect(await runHelper(f.env)).toEqual({ code: 0, out: credential.key, error: '' })
    f.advance(301_000)
    expect(await runHelper(f.env)).toEqual({ code: 0, out: credential.key, error: '' })
    expect(f.invalidated).not.toHaveBeenCalled()
    expect(() => f.channel.consumeSession(f.session, f.source.signal)).toThrow()
    await expect(
      f.channel.replace({} as never, {} as never, Buffer.alloc(0), f.source.signal)
    ).rejects.toThrow()
    expect((await runHelper(f.env)).out).toBe(credential.key)
  })

  it('requires an authenticated helper and an actual attached thread before any delivery', async () => {
    const f = await fixture()
    expect(() => f.channel.consumeSession(f.session, f.source.signal)).toThrow()
    expect((await runHelper(f.env)).code).toBe(1)
    expect(() => f.channel.consumeSession(f.session, f.source.signal)).toThrow()
    f.channel.attachThread('original-thread')
    f.channel.consumeSession(f.session, f.source.signal)
    expect(() => f.channel.attachThread('another-thread')).toThrow()
    expect((await runHelper(f.env)).code).toBe(0)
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
    const f = await fixture()
    await runHelper(f.env, '--probe')
    f.channel.attachThread('original-thread')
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
    expect(() => f.channel.consumeSession(bad, f.source.signal)).toThrow(
      'Native credential channel unavailable'
    )
    expect((await runHelper(f.env)).out).toBe('')
    f.channel.consumeSession(f.session, f.source.signal)
    expect((await runHelper(f.env)).code).toBe(0)
  })

  it.each(['session-first', 'key-first'] as const)(
    'closes at the earlier independent expiry: %s',
    async (order) => {
      const value = session(120_000)
      if (order === 'key-first')
        value.modelCredential!.expiresAt = new Date(Date.now() + 60_000).toISOString()
      const f = await fixture(value)
      const original = structuredClone(value)
      await deliver(f)
      f.advance(order === 'session-first' ? 120_001 : 60_001)
      expect((await runHelper(f.env)).out).toBe('')
      await f.channel.close()
      expect(f.invalidated).toHaveBeenCalledOnce()
      expect(value).toEqual(original)
    }
  )

  it('closing one conversation does not revoke or modify the shared Key used by another', async () => {
    const value = session(),
      original = structuredClone(value)
    const first = await fixture(value),
      second = await fixture(value)
    await deliver(first)
    await deliver(second)
    await first.channel.close()
    expect((await runHelper(first.env)).code).toBe(1)
    expect((await runHelper(second.env)).out).toBe(
      value.modelCredential?.state === 'READY' ? value.modelCredential.key : ''
    )
    expect(second.invalidated).not.toHaveBeenCalled()
    expect(value).toEqual(original)
  })

  it.each(['logout', 'revoked'] as const)(
    'stops the original cache exactly once after %s',
    async (kind) => {
      const f = await fixture()
      await deliver(f)
      if (kind === 'logout') f.source.abort()
      else f.revoke()
      expect((await runHelper(f.env)).out).toBe('')
      await f.channel.close()
      await f.channel.close()
      expect(f.invalidated).toHaveBeenCalledOnce()
    }
  )

  it('supports configured sessions beyond the signed 32-bit timer range without immediate expiry', async () => {
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const f = await fixture(session(35 * 86_400_000))
    await deliver(f)
    expect((await runHelper(f.env)).code).toBe(0)
    for (const call of timer.mock.calls) expect(call[1]).toBeLessThanOrEqual(2_147_483_647)
    expect(f.invalidated).not.toHaveBeenCalled()
  })

  it('a wall-clock rollback cannot extend the original session even without another helper read', async () => {
    const f = await fixture(session(1200))
    await deliver(f)
    f.advance(-86_400_000)
    await vi.waitFor(() => expect(f.invalidated).toHaveBeenCalledOnce(), { timeout: 2200 })
    expect((await runHelper(f.env)).out).toBe('')
  })
})
