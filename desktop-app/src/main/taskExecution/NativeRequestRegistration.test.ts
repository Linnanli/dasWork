import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  ExecutionIdentity,
  executionRegistrationBodyHash,
  type NativeRegistrationProofPersistence
} from './ExecutionIdentity'
import {
  nativeRequestHoldOwnerHash,
  nativeRequestHoldConfirmationPayload,
  type NativeRequestHold
} from './NativeRequestHoldProof'
import {
  nativeRequestRegistrationSchema,
  nativeRequestRegistrationProofPayload,
  nativeRequestSnapshotSchema,
  requireNativeRequestSnapshotTransition,
  type NativeRequestRegistration,
  type NativeRequestSnapshot
} from './NativeRequestRegistration'
import type { PrivateSession } from '../auth/SessionStore'

const now = Date.parse('2026-10-25T10:00:00Z')
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'ok', data }))
const persistence = (): NativeRegistrationProofPersistence => ({
  requireCurrent: () => undefined,
  beforeSign: async () => undefined,
  beforePost: async () => undefined
})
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
function input(
  r: NativeRequestRegistration
): Parameters<ExecutionIdentity['proveNativeRequestRegistration']>[0] {
  return {
    registrationId: r.id,
    owner: r.owner,
    nativeTurnId: r.nativeTurnId,
    route: r.route,
    requestDigest: r.requestDigest
  }
}
function scope(
  r: NativeRequestRegistration
): Parameters<ExecutionIdentity['findNativeRequestRegistration']>[0] {
  const o = r.owner
  return {
    taskId: o.taskId,
    generation: o.generation,
    credentialId: o.credentialId,
    bindingId: o.bindingId,
    leaseId: o.leaseId,
    executionInstanceId: o.executionInstanceId,
    nativeThreadId: o.nativeThreadId,
    nativeTurnId: r.nativeTurnId
  }
}

describe('Main V2 registration proof over the original HTTP control route', () => {
  it('uses the exact Java V2 transcript with route and microseconds, isolated from V1', async () => {
    const f = await fixture()
    try {
      const r = f.original
      expect(nativeRequestRegistrationProofPayload(r).toString()).toBe(
        `NATIVE_REQUEST_REGISTRATION_V2\nPOST\n/desktop/ai/native-request-registrations/${r.id}:prove\n${r.id}\n${r.serviceId}\n${r.gatewayId}\n${r.ownerHash}\n${r.nativeTurnId}\n${r.route}\n${r.requestDigest}\n${r.nonce}\n${r.issuedAt}\n${r.expiresAt}\n`
      )
      const order: string[] = []
      const result = await f.identity.proveNativeRequestRegistration(input(r), {
        requireCurrent: () => undefined,
        beforeSign: async (original) => {
          expect(Object.isFrozen(original)).toBe(true)
          expect(original).toEqual(r)
          order.push('original')
        },
        beforePost: async (hash) => {
          expect(hash).toMatch(/^[0-9a-f]{64}$/)
          expect(f.calls.filter((c) => c.path.endsWith(':prove'))).toHaveLength(0)
          order.push('hash')
        }
      })
      expect(order).toEqual(['original', 'hash'])
      expect(result.registration.state).toBe('PROVED')
      expect(result.execution).toBeNull() // Proof never means task activation or permission to send.
      expect(result).not.toHaveProperty('maySend')
      expect(f.calls.slice(2).map((c) => c.method + ' ' + c.path)).toEqual([
        `GET /desktop/ai/native-request-registrations/${r.id}`,
        `POST /desktop/ai/native-request-registrations/${r.id}:prove`,
        `GET /desktop/ai/native-request-registrations/${r.id}`
      ])
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each([false, true])(
    'resolves a lost acknowledgement by GET only, admitted=%s',
    async (admitted) => {
      const f = await fixture({ lost: true, admitted })
      try {
        const result = await f.identity.proveNativeRequestRegistration(
          input(f.original),
          persistence()
        )
        expect(result.registration.state).toBe('PROVED')
        expect(result.execution?.state).toBe(admitted ? 'SEND_CLAIMED' : undefined)
        await expect(
          f.identity.proveNativeRequestRegistration(input(f.original), persistence())
        ).rejects.toThrow()
        await f.identity.readNativeRequestRegistration(f.original.id)
        expect(
          f.calls.filter((c) => c.method === 'POST' && c.path.endsWith(':prove'))
        ).toHaveLength(1)
        expect(
          f.calls.some((c) => /:admit|:claim|:confirm|:finish|execution-deadline/.test(c.path))
        ).toBe(false)
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it('cannot sign a rejected proof twice or turn an unchanged snapshot into successful proof', async () => {
    const f = await fixture({ reject: true })
    try {
      await expect(
        f.identity.proveNativeRequestRegistration(input(f.original), persistence())
      ).rejects.toThrow('outcome unknown')
      await expect(
        f.identity.proveNativeRequestRegistration(input(f.original), persistence())
      ).rejects.toThrow('already attempted')
      expect(f.calls.filter((c) => c.path.endsWith(':prove'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each(['beforeSign', 'beforePost'] as const)(
    'sends no proof after %s persistence failure and never retries the attempt',
    async (stage) => {
      const f = await fixture()
      try {
        const hooks = persistence()
        hooks[stage] = async () => {
          throw new Error('Journal write failed')
        }
        await expect(
          f.identity.proveNativeRequestRegistration(input(f.original), hooks)
        ).rejects.toThrow('Journal write failed')
        await expect(
          f.identity.proveNativeRequestRegistration(input(f.original), persistence())
        ).rejects.toThrow('already attempted')
        expect(f.calls.some((c) => c.path.endsWith(':prove'))).toBe(false)
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it('allows one concurrent proof attempt only', async () => {
    const f = await fixture()
    try {
      const results = await Promise.allSettled([
        f.identity.proveNativeRequestRegistration(input(f.original), persistence()),
        f.identity.proveNativeRequestRegistration(input(f.original), persistence())
      ])
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(f.calls.filter((c) => c.path.endsWith(':prove'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each(['route', 'nativeTurnId', 'requestDigest', 'owner'] as const)(
    'rejects mismatched retained %s before signing',
    async (field) => {
      const f = await fixture()
      try {
        const raw = input(f.original)
        if (field === 'owner') raw.owner = { ...raw.owner, credentialId: randomUUID() }
        else raw[field] = field === 'requestDigest' ? 'a'.repeat(64) : 'foreign'
        await expect(f.identity.proveNativeRequestRegistration(raw, persistence())).rejects.toThrow(
          'retained Main context'
        )
        expect(f.calls.some((c) => c.path.endsWith(':prove'))).toBe(false)
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it.each(['abort', 'logout', 'expiry'] as const)(
    'withdraws signing rights after persisted intent on %s',
    async (cause) => {
      const f = await fixture()
      try {
        const controller = new AbortController(),
          hooks = persistence()
        hooks.signal = controller.signal
        hooks.beforeSign = async () => {
          if (cause === 'abort') controller.abort()
          if (cause === 'logout') f.identity.updateSession(null)
          if (cause === 'expiry') f.setClock(now + 10000)
        }
        await expect(
          f.identity.proveNativeRequestRegistration(input(f.original), hooks)
        ).rejects.toThrow()
        expect(f.calls.some((c) => c.path.endsWith(':prove'))).toBe(false)
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it('discovers only the exact current real-turn scope and posts nothing', async () => {
    const f = await fixture()
    try {
      expect(await f.identity.findNativeRequestRegistration(scope(f.original))).toEqual(f.original)
      const call = f.calls.at(-1)!,
        parameters = new URLSearchParams(call.search)
      expect(Object.fromEntries(parameters)).toEqual(scope(f.original))
      expect([...parameters]).toHaveLength(8)
      expect(call.path).toBe('/desktop/ai/native-request-registrations')
      expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(2) // Instance registration only.
    } finally {
      await f.identity.shutdown()
    }
  })
  it('discovers a retained candidate with one GET and rejects credentials outside that batch', async () => {
    const f = await fixture()
    try {
      const current = randomUUID()
      const retained = {
        ...scope(f.original),
        credentialId: current,
        additionalCredentialIds: [f.original.owner.credentialId]
      }
      const before = f.calls.length
      expect(await f.identity.findNativeRequestRegistration(retained)).toEqual(f.original)
      expect(f.calls).toHaveLength(before + 1)
      expect(new URLSearchParams(f.calls.at(-1)!.search).get('additionalCredentialIds')).toBe(
        f.original.owner.credentialId
      )
      await expect(
        f.identity.findNativeRequestRegistration({
          ...retained,
          additionalCredentialIds: [randomUUID()]
        })
      ).rejects.toThrow('retained Main scope')
      for (const ids of [
        [],
        [current],
        [f.original.owner.credentialId, f.original.owner.credentialId],
        Array.from({ length: 16 }, () => randomUUID())
      ]) {
        const sent = f.calls.length
        await expect(
          f.identity.findNativeRequestRegistration({ ...retained, additionalCredentialIds: ids })
        ).rejects.toThrow()
        expect(f.calls).toHaveLength(sent)
      }
      expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(2)
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each(['scope', 'ambiguous', 'state', 'unknown'] as const)(
    'rejects %s discovery rather than choosing a request or legacy protocol',
    async (cause) => {
      const f = await fixture({
        discovery: (r) => ({
          schemaVersion: 2,
          profile: 'NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2',
          registrations:
            cause === 'ambiguous'
              ? [r, r]
              : [
                  {
                    ...r,
                    ...(cause === 'scope' ? { nativeTurnId: 'foreign' } : {}),
                    ...(cause === 'state'
                      ? { state: 'PROVED', version: '2', confirmationHash: 'a'.repeat(64) }
                      : {})
                  }
                ],
          ...(cause === 'unknown' ? { maySend: true } : {})
        })
      })
      try {
        await expect(f.identity.findNativeRequestRegistration(scope(f.original))).rejects.toThrow()
      } finally {
        await f.identity.shutdown()
      }
    }
  )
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

describe('V2 snapshots preserve separate proof and execution facts', () => {
  it('allows only monotonic original execution observations, including UNKNOWN to completed', async () => {
    const f = await fixture({ admitted: true })
    try {
      const sent = await f.identity.proveNativeRequestRegistration(input(f.original), persistence())
      const unknown: NativeRequestSnapshot = {
        ...sent,
        execution: { ...sent.execution!, state: 'UNKNOWN', version: '4' }
      }
      const finished: NativeRequestSnapshot = {
        ...sent,
        execution: { ...sent.execution!, state: 'UPSTREAM_FINISHED', version: '5' }
      }
      requireNativeRequestSnapshotTransition(sent, unknown)
      requireNativeRequestSnapshotTransition(unknown, finished)
      for (const changed of [
        sent,
        { ...unknown, execution: null },
        { ...unknown, execution: { ...unknown.execution!, version: '3' } }
      ])
        expect(() => requireNativeRequestSnapshotTransition(unknown, changed)).toThrow()
      expect(() => requireNativeRequestSnapshotTransition(finished, unknown)).toThrow()
      expect(
        nativeRequestSnapshotSchema.safeParse({
          ...sent,
          execution: { ...sent.execution!, registrationId: randomUUID() }
        }).success
      ).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
})
