import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { ExecutionIdentity, executionRegistrationBodyHash } from './ExecutionIdentity'
import {
  nativeDiagnosticKeyClaimPayload,
  type NativeDiagnosticKeyClaimIntent
} from './NativeDiagnosticKeyClaim'
import type { NativeDiagnosticBootstrapConfig } from './NativeDiagnosticBootstrap'
import type { PrivateSession } from '../auth/SessionStore'

const now = Date.parse('2026-10-21T08:00:00Z')
const key = 'sk-diagnosticabcdefghijklmnopqrstuvwxyz'
const fingerprint = createHash('sha256').update(key).digest('hex')
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'OK', data }))

async function fixture(
  options: { lost?: boolean; changed?: boolean; changedReadback?: boolean } = {}
): Promise<{
  identity: ExecutionIdentity
  config: NativeDiagnosticBootstrapConfig
  calls: string[]
  events: string[]
  persistence: {
    requireCurrent: () => void
    beforePost: (intent: NativeDiagnosticKeyClaimIntent) => Promise<void>
  }
}> {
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
      version: 9
    }
  }
  const operationId = randomUUID(),
    checkId = randomUUID(),
    calls: string[] = [],
    events: string[] = []
  let challenge: Record<string, unknown>,
    publicKey: string,
    retained: NativeDiagnosticKeyClaimIntent | undefined
  let state: 'AVAILABLE' | 'CLAIMING' | 'CLAIMED' = 'AVAILABLE'
  const delivery = (): Record<string, unknown> => ({
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
    operationId,
    checkId,
    fingerprint: options.changed ? 'a'.repeat(64) : fingerprint,
    expiresAt: new Date(now + 25_000).toISOString(),
    nativeExpiresAt: new Date(
      now + (options.changedReadback && state === 'CLAIMED' ? 180_000 : 120_000)
    ).toISOString(),
    state
  })
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    now: () => now,
    fetch: async (url, init) => {
      const target = new URL(String(url)),
        path = target.pathname
      calls.push(`${init?.method} ${path}`)
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (path === '/desktop/ai/instances/challenges') {
        const id = randomUUID()
        publicKey = body.publicKey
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
      if (path === `/desktop/ai/native-diagnostic-keys/${operationId}`) {
        expect(init?.method).toBe('GET')
        expect([...target.searchParams]).toEqual([
          ['executionInstanceId', challenge.executionInstanceId]
        ])
        return reply(delivery())
      }
      if (path === `/desktop/ai/native-diagnostic-keys/${operationId}:claim`) {
        events.push('post')
        expect(retained).toBeDefined()
        expect(init?.method).toBe('POST')
        expect(body.claimNonce).toBe(retained!.claimNonce)
        expect(
          verify(
            null,
            nativeDiagnosticKeyClaimPayload(retained!),
            createPublicKey({
              key: Buffer.from(publicKey, 'base64'),
              format: 'der',
              type: 'spki'
            }),
            Buffer.from(body.signature, 'base64')
          )
        ).toBe(true)
        state = 'CLAIMED'
        if (options.lost) throw new Error('response lost')
        return new Response(
          JSON.stringify({
            code: 200,
            msg: 'OK',
            data: {
              schemaVersion: 1,
              operationId,
              fingerprint,
              expiresAt: new Date(now + 120_000).toISOString(),
              executionAuthorized: false,
              key
            }
          }),
          {
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              Pragma: 'no-cache',
              'X-Content-Type-Options': 'nosniff'
            }
          }
        )
      }
      throw new Error('Unexpected route')
    }
  })
  identity.updateSession(session)
  for (let attempt = 0; attempt < 20 && !identity.currentProof; attempt++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  expect(identity.currentProof).toBeDefined()
  const proof = identity.currentProof!
  return {
    identity,
    calls,
    events,
    config: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId,
      checkId,
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      executionInstanceId: proof.executionInstanceId,
      proofKeyFingerprint: proof.keyFingerprint,
      authenticatedKeyFingerprint: fingerprint,
      serviceId: 'service',
      gatewayId: 'gateway',
      inferenceBaseUrl: 'https://gateway.example.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    persistence: {
      requireCurrent: () => undefined,
      beforePost: async (intent) => {
        retained = intent
        events.push('persist')
      }
    }
  }
}

describe('Main diagnostic one-use key claim', () => {
  it('persists before its signed POST, passes bytes only to Main callback and clears them', async () => {
    const f = await fixture()
    let observed: Uint8Array | undefined
    try {
      const result = await f.identity.claimNativeDiagnosticKey(
        f.config,
        f.persistence,
        async (metadata, bytes) => {
          f.events.push('consume')
          expect(metadata.fingerprint).toBe(fingerprint)
          expect(Buffer.from(bytes).toString('ascii')).toBe(key)
          observed = bytes
        }
      )
      expect(result.delivery).toBe('CONSUMED')
      expect(result.receipt.state).toBe('CLAIMED')
      expect(JSON.stringify(result)).not.toContain(key)
      expect(f.events).toEqual(['persist', 'post', 'consume'])
      expect(observed?.every((byte) => byte === 0)).toBe(true)
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, vi.fn())
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.endsWith(':claim'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('reads the original state after a lost response and never repeats the POST', async () => {
    const f = await fixture({ lost: true }),
      consume = vi.fn()
    try {
      const result = await f.identity.claimNativeDiagnosticKey(f.config, f.persistence, consume)
      expect(result).toMatchObject({ delivery: 'UNCONFIRMED', receipt: { state: 'CLAIMED' } })
      expect(consume).not.toHaveBeenCalled()
      expect(
        await f.identity.readNativeDiagnosticKeyDelivery({ operationId: f.config.operationId })
      ).toMatchObject({ state: 'CLAIMED' })
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, consume)
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.endsWith(':claim'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('rejects another check fingerprint before persisting or claiming', async () => {
    const f = await fixture({ changed: true })
    try {
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, vi.fn())
      ).rejects.toThrow('differs from original check')
      expect(f.events).toEqual([])
    } finally {
      await f.identity.shutdown()
    }
  })

  it('rejects changed immutable readback before passing material to the consumer', async () => {
    const f = await fixture({ changedReadback: true }),
      consume = vi.fn()
    try {
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, consume)
      ).rejects.toThrow('differs from original check')
      expect(consume).not.toHaveBeenCalled()
      expect(f.calls.filter((call) => call.endsWith(':claim'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('cannot send when durable persistence fails', async () => {
    const f = await fixture()
    try {
      const persistence = {
        ...f.persistence,
        beforePost: vi.fn().mockRejectedValue(new Error('disk lost'))
      }
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, persistence, vi.fn())
      ).rejects.toThrow('disk lost')
      await expect(
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, vi.fn())
      ).rejects.toThrow('already attempted')
      expect(f.calls.some((call) => call.endsWith(':claim'))).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('allows only one concurrent claim and preserves the original attempt', async () => {
    const f = await fixture(),
      consume = vi.fn()
    try {
      const results = await Promise.allSettled([
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, consume),
        f.identity.claimNativeDiagnosticKey(f.config, f.persistence, consume)
      ])
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      expect(consume).toHaveBeenCalledTimes(1)
      expect(f.calls.filter((call) => call.endsWith(':claim'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('session change during persistence prevents secret delivery', async () => {
    const f = await fixture()
    try {
      await expect(
        f.identity.claimNativeDiagnosticKey(
          f.config,
          {
            ...f.persistence,
            beforePost: async () => {
              f.identity.updateSession(null)
            }
          },
          vi.fn()
        )
      ).rejects.toThrow()
      expect(f.calls.some((call) => call.endsWith(':claim'))).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
})
