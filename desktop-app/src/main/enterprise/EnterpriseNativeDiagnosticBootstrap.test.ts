import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  nativeDiagnosticBootstrapConfigSchema,
  nativeDiagnosticBootstrapPath,
  type NativeDiagnosticBootstrapConfig
} from './EnterpriseNativeDiagnosticBootstrap'
import {
  EnterpriseExecutionIdentity,
  executionRegistrationBodyHash
} from './EnterpriseExecutionIdentity'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'

const now = Date.parse('2026-10-18T13:00:00Z')
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'OK', data }))

async function fixture(observed?: (value: NativeDiagnosticBootstrapConfig) => unknown): Promise<{
  identity: EnterpriseExecutionIdentity
  operationId: string
  calls: string[]
}> {
  const session: PrivateEnterpriseSession = {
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
    calls: string[] = []
  let challenge: Record<string, unknown>
  const identity = new EnterpriseExecutionIdentity({
    allowLoopback: false,
    now: () => now,
    fetch: async (url, init) => {
      const target = new URL(String(url)),
        path = target.pathname
      calls.push(`${init?.method} ${target.pathname}${target.search}`)
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (path === '/desktop/ai/instances/challenges') {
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
            .update(Buffer.from(body.publicKey, 'base64'))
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
      if (path !== '/desktop/ai/native-diagnostic-bootstrap') throw new Error('Unexpected route')
      expect(init?.method).toBe('GET')
      expect(init?.body).toBeUndefined()
      expect(target.pathname + target.search).toBe(
        nativeDiagnosticBootstrapPath({
          schemaVersion: 1,
          operationId,
          executionInstanceId: String(challenge.executionInstanceId)
        })
      )
      const config: NativeDiagnosticBootstrapConfig = {
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
        operationId,
        checkId: randomUUID(),
        route: 'dw-model-100-r1-p1',
        suiteId: 'main-client-appserver',
        suiteVersion: '1',
        maxCalls: 7,
        enterpriseId: session.enterpriseId,
        subjectId: session.user.id,
        sessionRef: session.sessionRef,
        executionInstanceId: String(challenge.executionInstanceId),
        proofKeyFingerprint: String(challenge.keyFingerprint),
        authenticatedKeyFingerprint: 'b'.repeat(64),
        serviceId: 'service',
        gatewayId: 'gateway',
        inferenceBaseUrl: 'https://gateway.example.test/v1',
        providerId: 'daswork_enterprise',
        wireApi: 'responses',
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        runtimeQualified: false,
        executionAuthorized: false
      }
      return reply(observed?.(config) ?? config)
    }
  })
  identity.updateSession(session)
  for (let attempt = 0; attempt < 20 && !identity.currentProof; attempt++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  expect(identity.currentProof).toBeDefined()
  return { identity, operationId, calls }
}

describe('Main diagnostic bootstrap read', () => {
  it('accepts one exact current non-secret source without granting a Key or send', async () => {
    const f = await fixture()
    try {
      const config = await f.identity.readNativeDiagnosticBootstrap({ operationId: f.operationId })
      expect(Object.isFrozen(config)).toBe(true)
      expect(config.authenticatedKeyFingerprint).toBe('b'.repeat(64))
      expect(config.executionAuthorized).toBe(false)
      expect(config.runtimeQualified).toBe(false)
      expect(config).not.toHaveProperty('key')
      expect(config).not.toHaveProperty('maySend')
      expect(f.calls).toHaveLength(3)
    } finally {
      await f.identity.shutdown()
    }
  })

  it.each(['operationId', 'sessionRef', 'executionInstanceId', 'proofKeyFingerprint'] as const)(
    'rejects a response that changes %s',
    async (field) => {
      const f = await fixture((config) => ({
        ...config,
        [field]: field === 'proofKeyFingerprint' ? 'c'.repeat(64) : randomUUID()
      }))
      try {
        await expect(
          f.identity.readNativeDiagnosticBootstrap({ operationId: f.operationId })
        ).rejects.toThrow()
      } finally {
        await f.identity.shutdown()
      }
    }
  )

  it('rejects extra authority and invalid lifetime fields', () => {
    const valid = {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId: randomUUID(),
      checkId: randomUUID(),
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: randomUUID(),
      subjectId: '42',
      sessionRef: randomUUID(),
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: 'b'.repeat(64),
      serviceId: 'service',
      gatewayId: 'gateway',
      inferenceBaseUrl: 'https://gateway.example.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    }
    expect(nativeDiagnosticBootstrapConfigSchema.parse(valid)).toEqual(valid)
    expect(() => nativeDiagnosticBootstrapConfigSchema.parse({ ...valid, maySend: true })).toThrow()
    expect(() =>
      nativeDiagnosticBootstrapConfigSchema.parse({
        ...valid,
        expiresAt: new Date(now + 61_000).toISOString()
      })
    ).toThrow()
  })
})
