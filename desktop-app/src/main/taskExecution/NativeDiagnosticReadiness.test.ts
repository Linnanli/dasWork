// @vitest-environment node
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExecutionIdentity, executionRegistrationBodyHash } from './ExecutionIdentity'
import {
  NativeDiagnosticReadinessPublisher,
  nativeDiagnosticReadinessPayload,
  nativeDiagnosticReadinessHash,
  nativeDiagnosticReadinessSessionCurrent,
  type NativeDiagnosticReadiness
} from './NativeDiagnosticReadiness'
import type { PrivateSession } from '../auth/SessionStore'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})
describe('current Main diagnostic readiness', () => {
  it('establishes retained administrator diagnostics lazily without restoring ordinary login registration', async () => {
    const f = fixture(false, true)
    try {
      f.identity.updateSession(f.session)
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(f.calls).toEqual([])
      expect(f.identity.currentProof).toBeUndefined()
      await f.identity.publishNativeDiagnosticReadiness(
        'READY',
        new Date(f.now).toISOString(),
        new AbortController().signal
      )
      const instance = f.identity.currentProof!.executionInstanceId
      await f.identity.publishNativeDiagnosticReadiness(
        'READY',
        new Date(f.now).toISOString(),
        new AbortController().signal
      )
      expect(f.identity.currentProof!.executionInstanceId).toBe(instance)
      expect(f.calls.filter((path) => path === '/desktop/ai/instances/registrations')).toHaveLength(
        1
      )
      expect(f.observations.map((value) => value.sequence)).toEqual(['1', '2'])
    } finally {
      await f.identity.shutdown()
    }
  })
  it('preserves a refreshed session object but refuses changed account authority', () => {
    const { session } = fixture()
    const clone = structuredClone(session)
    expect(nativeDiagnosticReadinessSessionCurrent(session, clone)).toBe(true)
    expect(
      nativeDiagnosticReadinessSessionCurrent(session, { ...clone, token: randomUUID() })
    ).toBe(false)
    expect(
      nativeDiagnosticReadinessSessionCurrent(session, { ...clone, sessionRef: randomUUID() })
    ).toBe(false)
    expect(
      nativeDiagnosticReadinessSessionCurrent(session, {
        ...clone,
        user: { ...clone.user, role: 'EMPLOYEE' }
      })
    ).toBe(false)
    expect(nativeDiagnosticReadinessSessionCurrent(session, null)).toBe(false)
  })
  it('matches the Java canonical readiness wire vector', () => {
    expect(
      nativeDiagnosticReadinessHash({
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_READINESS_V1',
        id: '00000000-0000-4000-8000-000000000001',
        executionInstanceId: '00000000-0000-4000-8000-000000000002',
        sessionRef: '00000000-0000-4000-8000-000000000003',
        enterpriseId: '00000000-0000-4000-8000-000000000004',
        sequence: '1',
        suiteId: 'main-client-appserver',
        suiteVersion: '1',
        state: 'READY',
        observedAt: '2026-10-22T00:00:00.000Z',
        expiresAt: '2026-10-22T00:01:00.000Z'
      })
    ).toBe('b574a9bceff552ea2783b0fc888feaa01c5f94afdff5e1981f0d640a3508f331')
  })
  it('publishes real probe outcomes and stops publishing after disposal', async () => {
    vi.useFakeTimers()
    const probe = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error('unavailable'))
    const publish = vi.fn().mockResolvedValue(undefined)
    const publisher = new NativeDiagnosticReadinessPublisher({
      current: () => true,
      probe,
      publish
    })
    publisher.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(publish.mock.calls[0][0]).toBe('READY')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(publish.mock.calls[1][0]).toBe('UNAVAILABLE')
    publisher.dispose()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(publish).toHaveBeenCalledTimes(2)
  })

  it('a timed out probe cannot later publish READY or create overlapping probes', async () => {
    vi.useFakeTimers()
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(), milliseconds)
      return controller.signal
    })
    let finish!: () => void
    const probe = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const publish = vi.fn().mockResolvedValue(undefined)
    const publisher = new NativeDiagnosticReadinessPublisher({
      current: () => true,
      probe,
      publish
    })
    publisher.start()
    await vi.advanceTimersByTimeAsync(8_000)
    expect(publish.mock.calls[0][0]).toBe('UNAVAILABLE')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(probe).toHaveBeenCalledTimes(1)
    expect(publish.mock.calls.every(([state]) => state === 'UNAVAILABLE')).toBe(true)
    publisher.dispose()
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(publish).toHaveBeenCalledTimes(2)
  })

  it('does not probe employee sessions or publish after the account changes', async () => {
    vi.useFakeTimers()
    let current = false,
      finish!: () => void
    const probe = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const publish = vi.fn().mockResolvedValue(undefined)
    const publisher = new NativeDiagnosticReadinessPublisher({
      current: () => current,
      probe,
      publish
    })
    publisher.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(probe).not.toHaveBeenCalled()
    current = true
    await vi.advanceTimersByTimeAsync(20_000)
    current = false
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(publish).not.toHaveBeenCalled()
    publisher.dispose()
  })

  it('signs only the current Main instance and verifies the original receipt', async () => {
    const f = fixture()
    try {
      f.identity.updateSession(f.session)
      await f.identity.publishNativeDiagnosticReadiness(
        'READY',
        new Date(f.now).toISOString(),
        new AbortController().signal
      )
      await f.identity.publishNativeDiagnosticReadiness(
        'UNAVAILABLE',
        new Date(f.now).toISOString(),
        new AbortController().signal
      )
      expect(f.observations.map((value) => value.sequence)).toEqual(['1', '2'])
      expect(f.observations[0].sessionRef).toBe(f.session.sessionRef)
      expect(Date.parse(f.observations[0].expiresAt) - f.now).toBe(60_000)
      expect(JSON.stringify(f.observations)).not.toContain(f.session.token)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('rejects stale observations before POST and rejects a changed receipt', async () => {
    const f = fixture(true)
    try {
      f.identity.updateSession(f.session)
      await expect(
        f.identity.publishNativeDiagnosticReadiness(
          'READY',
          new Date(f.now - 11_000).toISOString(),
          new AbortController().signal
        )
      ).rejects.toThrow()
      expect(f.observations).toHaveLength(0)
      await expect(
        f.identity.publishNativeDiagnosticReadiness(
          'READY',
          new Date(f.now).toISOString(),
          new AbortController().signal
        )
      ).rejects.toThrow('receipt changed')
      f.identity.updateSession(null)
      await expect(
        f.identity.publishNativeDiagnosticReadiness(
          'READY',
          new Date(f.now).toISOString(),
          new AbortController().signal
        )
      ).rejects.toThrow()
      expect(f.observations).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
})

function fixture(
  changedReceipt = false,
  maintenanceOnly = false
): {
  identity: ExecutionIdentity
  session: PrivateSession
  now: number
  observations: NativeDiagnosticReadiness[]
  calls: string[]
} {
  const now = Date.now()
  const session: PrivateSession = {
    baseUrl: 'https://enterprise.test',
    token: randomUUID(),
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    expiresAt: new Date(now + 300_000).toISOString(),
    purpose: 'NORMAL',
    user: {
      id: '42',
      login: 'admin',
      name: '管理员',
      role: 'ENTERPRISE_ADMIN',
      state: 'ACTIVE',
      version: 1
    }
  }
  const observations: NativeDiagnosticReadiness[] = []
  const calls: string[] = []
  let publicKey: string, challenge: Record<string, unknown>
  const reply = (data: unknown): Response =>
    new Response(JSON.stringify({ code: 200, msg: 'OK', data }))
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    ...(maintenanceOnly ? { legacyMaintenanceOnly: true as const } : {}),
    now: () => now,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      calls.push(path)
      const body = JSON.parse(String(init?.body))
      if (path === '/desktop/ai/instances/challenges') {
        publicKey = body.publicKey
        const id = randomUUID()
        challenge = {
          schemaVersion: 1,
          profile: 'EXECUTION_PROOF_V1',
          method: 'POST',
          path: '/desktop/ai/instances/registrations',
          challengeId: id,
          requestId: body.requestId,
          executionInstanceId: randomUUID(),
          sessionRef: session.sessionRef,
          enterpriseId: session.enterpriseId,
          keyFingerprint: createHash('sha256')
            .update(Buffer.from(publicKey, 'base64'))
            .digest('hex'),
          nonce: 'a'.repeat(64),
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 60_000).toISOString(),
          bodyHash: executionRegistrationBodyHash(id)
        }
        return reply(challenge)
      }
      if (path === '/desktop/ai/instances/registrations')
        return reply({
          schemaVersion: 1,
          executionInstanceId: challenge.executionInstanceId,
          sessionRef: session.sessionRef,
          enterpriseId: session.enterpriseId,
          keyFingerprint: challenge.keyFingerprint,
          registeredAt: new Date(now).toISOString(),
          expiresAt: session.expiresAt,
          proofStatus: 'VERIFIED',
          runtimeQualified: false
        })
      expect(path).toBe('/desktop/ai/native-diagnostic-readiness')
      expect(
        verify(
          null,
          nativeDiagnosticReadinessPayload(body.observation),
          createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }),
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      observations.push(body.observation)
      return reply({
        id: body.observation.id,
        executionInstanceId: body.observation.executionInstanceId,
        sequence: body.observation.sequence,
        payloadSha256: changedReceipt
          ? '0'.repeat(64)
          : nativeDiagnosticReadinessHash(body.observation),
        expiresAt: body.observation.expiresAt
      })
    }
  })
  return { identity, session, now, observations, calls }
}
