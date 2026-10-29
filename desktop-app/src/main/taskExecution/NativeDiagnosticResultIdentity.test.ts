// @vitest-environment node
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  ExecutionIdentity,
  executionRegistrationBodyHash,
  type NativeDiagnosticResultPersistence
} from './ExecutionIdentity'
import {
  nativeDiagnosticOutcome,
  nativeDiagnosticOutcomePayload,
  type NativeDiagnosticResultReceipt
} from './NativeDiagnosticOutcomeProof'
import type { NativeDiagnosticSuiteRun } from './NativeDiagnosticSuiteState'
import type { PrivateSession } from '../auth/SessionStore'

const golden = JSON.parse(
  readFileSync(
    new URL(
      '../../../../management/testing/fixtures/native-diagnostic-outcome-v1.json',
      import.meta.url
    ),
    'utf8'
  )
).outcome
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'OK', data }))
async function fixture(
  lost = false,
  changedReceipt = false
): Promise<{
  identity: ExecutionIdentity
  run: NativeDiagnosticSuiteRun
  events: string[]
  persistence: NativeDiagnosticResultPersistence
}> {
  let now = Date.parse(golden.startedAt)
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
      name: 'Admin',
      role: 'ENTERPRISE_ADMIN',
      state: 'ACTIVE',
      version: 1
    }
  }
  let challenge: Record<string, unknown>,
    publicKey: string,
    receipt: NativeDiagnosticResultReceipt | undefined
  const events: string[] = []
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    now: () => now,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname,
        body = init?.body ? JSON.parse(String(init.body)) : undefined
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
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
      if (path === `/desktop/ai/native-diagnostic-results/${golden.operationId}`) {
        if (init?.method === 'POST') {
          expect(events).toEqual(['beforeSign', 'persisted'])
          events.push('POST')
          expect(Object.keys(body).sort()).toEqual(['outcome', 'signature'])
          const payload = nativeDiagnosticOutcomePayload(body.outcome)
          expect(
            verify(
              null,
              payload,
              createPublicKey({
                key: Buffer.from(publicKey, 'base64'),
                format: 'der',
                type: 'spki'
              }),
              Buffer.from(body.signature, 'base64')
            )
          ).toBe(true)
          receipt = {
            schemaVersion: 1,
            profile: golden.profile,
            id: randomUUID(),
            operationId: golden.operationId,
            checkId: golden.checkId,
            executionInstanceId: String(challenge.executionInstanceId),
            payloadSha256: createHash('sha256').update(payload).digest('hex'),
            signatureHash: createHash('sha256').update(body.signature, 'ascii').digest('hex'),
            receivedAt: new Date(now).toISOString()
          }
          if (lost) throw new Error('reply lost')
        } else events.push('GET')
        return reply(changedReceipt ? { ...receipt, checkId: randomUUID() } : receipt)
      }
      throw new Error('Unexpected route')
    }
  })
  identity.updateSession(session)
  for (let attempt = 0; attempt < 20 && !identity.currentProof; attempt++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  const proof = identity.currentProof!
  expect(proof).toBeDefined()
  const run: NativeDiagnosticSuiteRun = {
    schemaVersion: 1,
    config: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId: golden.operationId,
      checkId: golden.checkId,
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      executionInstanceId: proof.executionInstanceId,
      proofKeyFingerprint: proof.keyFingerprint,
      authenticatedKeyFingerprint: golden.authenticatedKeyFingerprint,
      serviceId: 'fixture',
      gatewayId: 'fixture',
      inferenceBaseUrl: 'https://gateway.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: golden.startedAt,
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    expiresAt: new Date(now + 60_000).toISOString(),
    startedAt: golden.startedAt,
    completedAt: golden.completedAt,
    nativeThreadId: golden.nativeThreadId,
    state: 'PASSED',
    failureStage: null,
    runtimeClosed: true,
    upstreamSendCount: null,
    providerStopped: 'UNKNOWN',
    costState: 'NOT_EVALUATED',
    runtimeQualified: false,
    productionQualified: false,
    cases: golden.cases
  }
  now += 120_000 // Report authorization remains the live original Main/session, not the expired diagnostic Key.
  return {
    identity,
    run,
    events,
    persistence: {
      requireCurrent: () => undefined,
      beforeSign: vi.fn(async (outcome) => {
        expect(outcome).toEqual(nativeDiagnosticOutcome(run))
        events.push('beforeSign')
      }),
      beforePost: vi.fn(async (hash) => {
        expect(hash).toMatch(/^[0-9a-f]{64}$/)
        events.push('persisted')
      })
    }
  }
}

describe('original Main diagnostic result signing', () => {
  it('signs the bounded original outcome after durable callbacks, even after diagnostic expiry', async () => {
    const { identity, run, persistence, events } = await fixture()
    try {
      const receipt = await identity.submitNativeDiagnosticResult(run, persistence)
      expect(receipt.operationId).toBe(run.config.operationId)
      expect(events).toEqual(['beforeSign', 'persisted', 'POST'])
      await expect(identity.submitNativeDiagnosticResult(run, persistence)).rejects.toThrow(
        'already attempted'
      )
      expect(await identity.readNativeDiagnosticResult(run.config.operationId)).toEqual(receipt)
      expect(events.at(-1)).toBe('GET')
    } finally {
      await identity.shutdown()
    }
  })
  it('uses only GET after a lost POST response and never re-signs', async () => {
    const { identity, run, persistence, events } = await fixture(true)
    try {
      await identity.submitNativeDiagnosticResult(run, persistence)
      expect(events).toEqual(['beforeSign', 'persisted', 'POST', 'GET'])
      expect(persistence.beforeSign).toHaveBeenCalledTimes(1)
    } finally {
      await identity.shutdown()
    }
  })
  it('rejects a different receipt and account changes before the POST', async () => {
    const changed = await fixture(false, true)
    try {
      await expect(
        changed.identity.submitNativeDiagnosticResult(changed.run, changed.persistence)
      ).rejects.toThrow('receipt differs')
    } finally {
      await changed.identity.shutdown()
    }
    const revoked = await fixture()
    try {
      revoked.persistence.beforePost = async () => {
        revoked.identity.updateSession(null)
      }
      await expect(
        revoked.identity.submitNativeDiagnosticResult(revoked.run, revoked.persistence)
      ).rejects.toThrow()
      expect(revoked.events).not.toContain('POST')
    } finally {
      await revoked.identity.shutdown()
    }
  })
  it('never posts when durable signature persistence fails or the original Main binding changes', async () => {
    const f = await fixture()
    try {
      await expect(
        f.identity.submitNativeDiagnosticResult(
          { ...f.run, config: { ...f.run.config, executionInstanceId: randomUUID() } },
          f.persistence
        )
      ).rejects.toThrow('original Main context')
      f.persistence.beforePost = async () => {
        throw new Error('fsync failed')
      }
      await expect(f.identity.submitNativeDiagnosticResult(f.run, f.persistence)).rejects.toThrow(
        'fsync failed'
      )
      expect(f.events).not.toContain('POST')
      await expect(f.identity.submitNativeDiagnosticResult(f.run, f.persistence)).rejects.toThrow(
        'already attempted'
      )
    } finally {
      await f.identity.shutdown()
    }
  })
})
