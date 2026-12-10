import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ExecutionIdentity, executionRegistrationBodyHash } from './ExecutionIdentity'
import {
  nativeRequestHoldOwnerHash,
  nativeRequestHoldConfirmationPayload,
  type NativeRequestHold
} from './NativeRequestHoldProof'
import {
  nativeRequestRegistrationSchema,
  nativeRequestRegistrationProofPayload,
  type NativeRequestRegistration,
  type NativeRequestSnapshot
} from './NativeRequestRegistration'
import type { PrivateSession } from '../auth/SessionStore'

const now = Date.parse('2026-10-25T10:00:00Z')
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'ok', data }))

async function fixture(
  options: {
    lost?: boolean
    reject?: boolean
    admitted?: boolean
    discovery?: (original: NativeRequestRegistration) => unknown
    observed?: (snapshot: NativeRequestSnapshot) => unknown
    afterPost?: () => Promise<void>
  } = {}
): Promise<{
  identity: ExecutionIdentity
  session: PrivateSession
  original: NativeRequestRegistration
  calls: { path: string; method: string; search: string }[]
  setClock(value: number): void
}> {
  const session: PrivateSession = {
    baseUrl: 'https://enterprise.test',
    token: randomUUID(),
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(now + 3600000).toISOString(),
    user: {
      id: '42',
      login: 'fixture',
      name: '员工',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    }
  }
  let clock = now,
    publicKey = '',
    challenge: Record<string, unknown>,
    snapshot: NativeRequestSnapshot
  const calls: { path: string; method: string; search: string }[] = []
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    now: () => clock,
    fetch: async (url, init) => {
      const target = new URL(String(url)),
        path = target.pathname,
        method = init?.method ?? 'GET'
      calls.push({ path, method, search: target.search })
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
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
          expiresAt: new Date(now + 60000).toISOString(),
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
      if (path === '/desktop/ai/native-request-registrations')
        return reply(
          options.discovery?.(original) ?? {
            schemaVersion: 2,
            profile: 'NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2',
            registrations: [original]
          }
        )
      if (path === `/desktop/ai/native-request-registrations/${original.id}:prove`) {
        expect(Object.keys(body).sort()).toEqual(['profile', 'schemaVersion', 'signature'])
        expect(body.schemaVersion).toBe(2)
        expect(body.profile).toBe('NATIVE_REQUEST_REGISTRATION_V2')
        const key = createPublicKey({
          key: Buffer.from(publicKey, 'base64'),
          type: 'spki',
          format: 'der'
        })
        expect(
          verify(
            null,
            nativeRequestRegistrationProofPayload(original),
            key,
            Buffer.from(body.signature, 'base64')
          )
        ).toBe(true)
        const common = { ...original }
        delete (common as Partial<NativeRequestRegistration>).route
        const old: NativeRequestHold = {
          ...common,
          schemaVersion: 1,
          profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
          state: 'HELD',
          sendClaimedAt: null
        }
        expect(
          verify(
            null,
            nativeRequestHoldConfirmationPayload(old),
            key,
            Buffer.from(body.signature, 'base64')
          )
        ).toBe(false)
        if (options.reject) return new Response('{}', { status: 409 })
        const registration: NativeRequestRegistration = {
          ...original,
          state: 'PROVED',
          version: '2',
          confirmationHash: createHash('sha256').update(body.signature, 'ascii').digest('hex')
        }
        snapshot = {
          ...snapshot,
          registration,
          execution: options.admitted
            ? {
                schemaVersion: 2,
                profile: 'NATIVE_REQUEST_EXECUTION_V2',
                registrationId: original.id,
                serviceId: original.serviceId,
                gatewayId: original.gatewayId,
                ownerHash: original.ownerHash,
                nativeTurnId: original.nativeTurnId,
                requestDigest: original.requestDigest,
                confirmationHash: registration.confirmationHash!,
                state: 'SEND_CLAIMED',
                version: '3',
                sendClaimedAt: new Date(now + 1).toISOString()
              }
            : null
        }
        await options.afterPost?.()
        if (options.lost) throw new Error('Lost proof acknowledgement')
        return reply(registration)
      }
      if (path === `/desktop/ai/native-request-registrations/${original.id}`)
        return reply(options.observed?.(snapshot) ?? snapshot)
      throw new Error('Unexpected control route')
    }
  })
  identity.updateSession(session)
  for (let i = 0; i < 20 && !identity.currentProof; i++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  const proof = identity.currentProof!
  expect(proof).toBeDefined()
  const owner = {
    enterpriseId: session.enterpriseId,
    credentialId: randomUUID(),
    logicalRequestId: randomUUID(),
    taskId: randomUUID(),
    generation: '1',
    taskVersion: '2',
    authVersion: '1',
    policyEpoch: '1',
    bindingId: randomUUID(),
    leaseId: randomUUID(),
    leaseSequence: '1',
    sessionRef: session.sessionRef,
    executionInstanceId: proof.executionInstanceId,
    processGeneration: null,
    nativeThreadId: 'original-thread',
    nativeKeyFingerprint: 'b'.repeat(64),
    proofKeyFingerprint: proof.keyFingerprint,
    publicKey,
    expiresAt: new Date(now + 240000).toISOString()
  }
  const original = nativeRequestRegistrationSchema.parse({
    schemaVersion: 2,
    profile: 'NATIVE_REQUEST_REGISTRATION_V2',
    id: randomUUID(),
    serviceId: 'service-fixture',
    gatewayId: 'gateway-fixture',
    owner,
    nativeTurnId: 'original-turn',
    route: 'dw-model-1-r1-p1',
    requestDigest: 'd'.repeat(64),
    ownerHash: nativeRequestHoldOwnerHash(owner),
    nonce: 'e'.repeat(64),
    issuedAt: '2026-10-25T10:00:00.000000Z',
    expiresAt: '2026-10-25T10:00:10.000000Z',
    state: 'REGISTERED',
    version: '1',
    confirmationHash: null
  })
  snapshot = {
    schemaVersion: 2,
    profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
    registration: original,
    execution: null
  }
  return {
    identity,
    session,
    original,
    calls,
    setClock: (value) => {
      clock = value
    }
  }
}

describe('Main V2 registration proof over the original HTTP control route', () => {
  it('does not accept legacy or expanded send authority in a V2 snapshot', async () => {
    const f = await fixture({ observed: (s) => ({ ...s, maySend: true }) })
    try {
      await expect(f.identity.readNativeRequestRegistration(f.original.id)).rejects.toThrow()
      expect(f.calls.some((c) => c.path.includes('native-request-holds'))).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
})
