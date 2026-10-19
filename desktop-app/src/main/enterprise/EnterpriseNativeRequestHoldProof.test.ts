import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  EnterpriseExecutionIdentity,
  executionRegistrationBodyHash,
  type NativeHoldConfirmationPersistence,
  type NativeDiagnosticCasePersistence
} from './EnterpriseExecutionIdentity'
import {
  nativeRequestHoldOwnerHash,
  nativeRequestHoldConfirmationPayload,
  nativeRequestHoldSchema,
  nativeRequestHoldDiscoveryPath,
  type NativeRequestHoldDiscoveryInput,
  type NativeRequestHold,
  type NativeRequestHoldConfirmationInput
} from './EnterpriseNativeRequestHoldProof'
import {
  nativeDiagnosticHoldDiscoveryPath,
  nativeDiagnosticHoldSchema,
  type NativeDiagnosticHold
} from './EnterpriseNativeDiagnosticHoldProof'
import {
  nativeDiagnosticCaseConfirmationPayload,
  type NativeDiagnosticCaseConfirmation
} from './EnterpriseNativeDiagnosticCaseProof'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'

const persistence = (): NativeHoldConfirmationPersistence => ({
  requireCurrent: () => undefined,
  beforeSign: async () => undefined,
  beforePost: async () => undefined
})
const now = Date.parse('2026-10-16T05:00:00Z')
const response = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'ok', data }))
async function fixture(
  options: {
    lost?: boolean
    rejected?: boolean
    outcome?: (h: NativeRequestHold) => NativeRequestHold
    observed?: (h: NativeRequestHold) => NativeRequestHold
    beforeAck?: (signal?: AbortSignal) => Promise<void>
    discovery?: (h: NativeRequestHold) => unknown
    beforeDiscovery?: (signal?: AbortSignal) => Promise<void>
    beforeObserved?: (signal?: AbortSignal) => Promise<void>
    diagnostic?: (hold: NativeDiagnosticHold) => unknown
    diagnosticLost?: boolean
    diagnosticRejected?: boolean
    diagnosticOutcome?: (confirmation: NativeDiagnosticCaseConfirmation) => unknown
  } = {}
): Promise<{
  identity: EnterpriseExecutionIdentity
  input: NativeRequestHoldConfirmationInput
  calls: { path: string; method: string; search: string }[]
  session: PrivateEnterpriseSession
  original: NativeRequestHold
  diagnostic: NativeDiagnosticHold
  setClock(value: number): void
}> {
  const session: PrivateEnterpriseSession = {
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
      role: 'ENTERPRISE_ADMIN',
      state: 'ACTIVE',
      version: 1
    }
  }
  const calls: { path: string; method: string; search: string }[] = []
  let challenge: Record<string, unknown>,
    publicKey = '',
    original: NativeRequestHold,
    diagnostic: NativeDiagnosticHold,
    diagnosticConfirmation: NativeDiagnosticCaseConfirmation | undefined,
    clock = now
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname,
      method = init?.method ?? 'GET'
    calls.push({ path, method, search: new URL(String(url)).search })
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${session.token}`)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (path.endsWith('/challenges')) {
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
        keyFingerprint: createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex'),
        nonce: 'a'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60000).toISOString(),
        bodyHash: executionRegistrationBodyHash(id)
      }
      return response(challenge)
    }
    if (path.endsWith('/registrations'))
      return response({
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
    if (path === '/desktop/ai/native-request-holds') {
      await options.beforeDiscovery?.(init?.signal ?? undefined)
      return response(
        options.discovery?.(original) ?? {
          schemaVersion: 1,
          profile: 'NATIVE_REQUEST_HOLD_DISCOVERY_V1',
          holds: [original]
        }
      )
    }
    if (path === '/desktop/ai/native-diagnostic-holds')
      return response(
        options.diagnostic?.(diagnostic) ?? {
          schemaVersion: 1,
          profile: 'NATIVE_DIAGNOSTIC_HOLD_DISCOVERY_V1',
          holds: [diagnostic]
        }
      )
    if (path.startsWith('/desktop/ai/native-diagnostic-holds/') && path.endsWith(':confirm')) {
      expect(Object.keys(body).sort()).toEqual([
        'caseId',
        'executionInstanceId',
        'schemaVersion',
        'signature'
      ])
      const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' })
      expect(
        verify(
          null,
          nativeDiagnosticCaseConfirmationPayload(
            diagnostic,
            body.caseId,
            body.executionInstanceId,
            session.sessionRef
          ),
          key,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      if (options.diagnosticRejected) return new Response('{}', { status: 409 })
      diagnosticConfirmation = {
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
        id: randomUUID(),
        operationId: diagnostic.operationId,
        caseId: body.caseId,
        holdId: diagnostic.id,
        executionInstanceId: body.executionInstanceId,
        signatureHash: createHash('sha256').update(body.signature, 'ascii').digest('hex'),
        confirmedAt: new Date(clock).toISOString()
      }
      if (options.diagnosticLost) throw new Error('Lost diagnostic confirmation')
      return response(options.diagnosticOutcome?.(diagnosticConfirmation) ?? diagnosticConfirmation)
    }
    if (path.startsWith('/desktop/ai/native-diagnostic-holds/') && path.endsWith('/confirmation'))
      return diagnosticConfirmation
        ? response(options.diagnosticOutcome?.(diagnosticConfirmation) ?? diagnosticConfirmation)
        : new Response('{}', { status: 404 })
    if (path.endsWith(':confirm')) {
      expect(Object.keys(body).sort()).toEqual(['schemaVersion', 'signature'])
      const key = createPublicKey({
        key: Buffer.from(publicKey, 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          nativeRequestHoldConfirmationPayload(original),
          key,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      if (!options.rejected)
        original = {
          ...original,
          state: 'CONFIRMED',
          version: '2',
          confirmationHash: createHash('sha256').update(body.signature, 'ascii').digest('hex')
        }
      await options.beforeAck?.(init?.signal ?? undefined)
      if (options.lost) throw new Error('Lost acknowledgement')
      if (options.rejected) return new Response('{}', { status: 409 })
      return response(options.outcome?.(original) ?? original)
    }
    if (path.startsWith('/desktop/ai/native-request-holds/')) {
      await options.beforeObserved?.(init?.signal ?? undefined)
      return response(options.observed?.(original) ?? original)
    }
    throw new Error('Unexpected route')
  }
  const identity = new EnterpriseExecutionIdentity({
    allowLoopback: false,
    fetch: fetcher,
    now: () => clock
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
    processGeneration: '1',
    nativeThreadId: 'real-thread-fixture',
    nativeKeyFingerprint: 'd'.repeat(64),
    proofKeyFingerprint: proof.keyFingerprint,
    publicKey,
    expiresAt: session.expiresAt
  }
  original = {
    schemaVersion: 1,
    profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
    id: randomUUID(),
    serviceId: 'gateway-service',
    gatewayId: 'gateway',
    owner,
    nativeTurnId: 'real-turn-fixture',
    requestDigest: 'b'.repeat(64),
    ownerHash: nativeRequestHoldOwnerHash(owner),
    nonce: 'c'.repeat(64),
    issuedAt: '2026-10-16T05:00:00.123456Z',
    expiresAt: '2026-10-16T05:00:10.123456Z',
    state: 'HELD',
    version: '1',
    confirmationHash: null,
    sendClaimedAt: null
  }
  diagnostic = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1',
    id: randomUUID(),
    operationId: randomUUID(),
    serviceId: 'gateway-service',
    gatewayId: 'gateway',
    logicalRequestId: randomUUID(),
    authenticatedKeyFingerprint: 'a'.repeat(64),
    nativeThreadId: 'real-thread-fixture',
    nativeTurnId: 'real-turn-fixture',
    requestDigest: 'b'.repeat(64),
    observedAt: '2026-10-16T05:00:00.123456Z',
    expiresAt: '2026-10-16T05:00:08.123456Z'
  }
  // Retain the PG microsecond transcript verbatim; current Main clock can be later within the original ten seconds.
  clock += 1000
  const input: NativeRequestHoldConfirmationInput = {
    holdId: original.id,
    owner: { ...owner },
    nativeTurnId: original.nativeTurnId,
    requestDigest: original.requestDigest
  }
  return {
    identity,
    input,
    calls,
    session,
    original,
    diagnostic,
    setClock: (value: number) => {
      clock = value
    }
  }
}
describe('Main original native request hold control', () => {
  it.each(['discovery', 'original', 'post'] as const)(
    'cancels the pending %s with the original turn without cancelling the login or replaying a signed POST',
    async (stage) => {
      const stop = new AbortController()
      let entered!: () => void
      const pending = new Promise<void>((resolve) => {
        entered = resolve
      })
      let blockOnce = true
      const block = async (signal?: AbortSignal): Promise<void> => {
        if (!blockOnce) return
        blockOnce = false
        expect(signal).toBeDefined()
        entered()
        await new Promise<void>((_resolve, reject) => {
          const cancelled = (): void => reject(new Error('Original turn withdrawn'))
          if (signal!.aborted) cancelled()
          else signal!.addEventListener('abort', cancelled, { once: true })
        })
      }
      const f = await fixture({
        ...(stage === 'discovery' ? { beforeDiscovery: block } : {}),
        ...(stage === 'original' ? { beforeObserved: block } : {}),
        ...(stage === 'post' ? { beforeAck: block } : {})
      })
      try {
        const operation =
          stage === 'discovery'
            ? f.identity.findNativeRequestHold(discoveryInput(f.original), stop.signal)
            : f.identity.confirmNativeRequestHold(f.input, {
                ...persistence(),
                signal: stop.signal
              })
        const rejection = expect(operation).rejects.toThrow()
        await pending
        stop.abort()
        await rejection
        const atStop = [...f.calls]
        expect(atStop.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(
          stage === 'post' ? 1 : 0
        )
        expect(
          atStop.filter(
            (call) => call.path === `/desktop/ai/native-request-holds/${f.input.holdId}`
          )
        ).toHaveLength(stage === 'discovery' ? 0 : 1)
        const original = await f.identity.readNativeRequestHold(f.input.holdId)
        expect(original.state).toBe(stage === 'post' ? 'CONFIRMED' : 'HELD')
        expect(f.identity.currentProof).toBeDefined()
        if (stage === 'post') {
          await expect(
            f.identity.confirmNativeRequestHold(f.input, persistence())
          ).rejects.toThrow()
          expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
        }
      } finally {
        stop.abort()
        await f.identity.shutdown()
      }
    }
  )

  it('matches the Java canonical JSON and original microsecond transcript vector', () => {
    const owner = JSON.parse(
      '{"enterpriseId":"11111111-1111-4111-8111-111111111111","credentialId":"11111111-1111-4111-8111-111111111111","logicalRequestId":"11111111-1111-4111-8111-111111111111","taskId":"11111111-1111-4111-8111-111111111111","generation":"1","taskVersion":"1","authVersion":"1","policyEpoch":"1","bindingId":"11111111-1111-4111-8111-111111111111","leaseId":"11111111-1111-4111-8111-111111111111","leaseSequence":"1","sessionRef":"11111111-1111-4111-8111-111111111111","executionInstanceId":"11111111-1111-4111-8111-111111111111","processGeneration":"1","nativeThreadId":"thread-vector","nativeKeyFingerprint":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","proofKeyFingerprint":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","publicKey":"MCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=","expiresAt":"2026-10-16T06:00:00Z"}'
    )
    expect(nativeRequestHoldOwnerHash(owner)).toBe(
      'f1f8435540f38dc93c616f68cab4f2a21df160c98b16204700f5a874abf73833'
    )
    const h: NativeRequestHold = {
      schemaVersion: 1,
      profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
      id: '11111111-1111-4111-8111-111111111111',
      serviceId: 'service-vector',
      gatewayId: 'gateway-vector',
      owner,
      nativeTurnId: 'turn-vector',
      requestDigest: 'c'.repeat(64),
      ownerHash: 'f1f8435540f38dc93c616f68cab4f2a21df160c98b16204700f5a874abf73833',
      nonce: 'd'.repeat(64),
      issuedAt: '2026-10-16T05:00:00.123456Z',
      expiresAt: '2026-10-16T05:00:10.123456Z',
      state: 'HELD',
      version: '1',
      confirmationHash: null,
      sendClaimedAt: null
    }
    expect(createHash('sha256').update(nativeRequestHoldConfirmationPayload(h)).digest('hex')).toBe(
      '5193cbdabf03671e5d5a1e58861ceede4b9089eb81d18bdc2f946126fa4c09ea'
    )
  })

  it('signs the exact microsecond transcript once and returns metadata without send capability', async () => {
    const f = await fixture()
    try {
      const result = await f.identity.confirmNativeRequestHold(f.input, persistence())
      expect(result.state).toBe('CONFIRMED')
      expect(result).not.toHaveProperty('maySend')
      expect(f.calls.slice(-2).map((x) => x.method)).toEqual(['GET', 'POST'])
      expect(f.calls.some((x) => x.path.includes(':claim'))).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('recovers a lost committed acknowledgement by original GET without another signature', async () => {
    const f = await fixture({ lost: true })
    try {
      expect((await f.identity.confirmNativeRequestHold(f.input, persistence())).state).toBe(
        'CONFIRMED'
      )
      expect(f.calls.slice(-3).map((x) => x.method)).toEqual(['GET', 'POST', 'GET'])
      expect(f.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('preserves a refused original after GET and never repeats its signed request', async () => {
    const f = await fixture({ rejected: true })
    try {
      await expect(f.identity.confirmNativeRequestHold(f.input, persistence())).rejects.toThrow(
        'outcome unavailable'
      )
      expect((await f.identity.readNativeRequestHold(f.input.holdId)).state).toBe('HELD')
      expect(f.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects changed turn, digest and every frozen owner field before signing', async () => {
    const f = await fixture()
    try {
      const changed = [
        { ...f.input, nativeTurnId: 'different-turn' },
        { ...f.input, requestDigest: 'e'.repeat(64) }
      ]
      for (const [key, value] of Object.entries(f.input.owner)) {
        const replacement =
          key === 'publicKey'
            ? Buffer.alloc(44, 1).toString('base64')
            : key.endsWith('Fingerprint')
              ? 'f'.repeat(64)
              : key === 'expiresAt'
                ? '2026-10-16T07:00:00Z'
                : typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
                  ? '99'
                  : key === 'nativeThreadId'
                    ? 'different-thread'
                    : randomUUID()
        changed.push({ ...f.input, owner: { ...f.input.owner, [key]: replacement } })
      }
      for (const input of changed)
        await expect(f.identity.confirmNativeRequestHold(input, persistence())).rejects.toThrow()
      expect(f.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(0)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects expired originals and forged server owner hashes without a signature', async () => {
    const expired = await fixture()
    try {
      expired.setClock(now + 11000)
      await expect(
        expired.identity.confirmNativeRequestHold(expired.input, persistence())
      ).rejects.toThrow()
      expect(expired.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(0)
    } finally {
      await expired.identity.shutdown()
    }
    const forged = await fixture({ observed: (h) => ({ ...h, ownerHash: 'f'.repeat(64) }) })
    try {
      await expect(
        forged.identity.confirmNativeRequestHold(forged.input, persistence())
      ).rejects.toThrow()
      expect(forged.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(0)
    } finally {
      await forged.identity.shutdown()
    }
  })
  it('rejects retargeted or grant-shaped acknowledgements without retrying confirmation', async () => {
    for (const outcome of [
      (h: NativeRequestHold) => ({ ...h, nativeTurnId: 'other-turn' }),
      (h: NativeRequestHold) => ({ ...h, confirmationHash: 'f'.repeat(64) }),
      (h: NativeRequestHold) => ({ ...h, maySend: true })
    ]) {
      const f = await fixture({ outcome })
      try {
        await expect(f.identity.confirmNativeRequestHold(f.input, persistence())).rejects.toThrow()
        expect(f.calls.filter((x) => x.path.endsWith(':confirm'))).toHaveLength(1)
      } finally {
        await f.identity.shutdown()
      }
    }
  })
  it('discards a late acknowledgement after logout without querying or signing again', async () => {
    let release!: () => void, entered!: () => void
    const held = new Promise<void>((resolve) => {
        release = resolve
      }),
      posted = new Promise<void>((resolve) => {
        entered = resolve
      })
    const f = await fixture({
      beforeAck: async () => {
        entered()
        await held
      }
    })
    const pending = f.identity.confirmNativeRequestHold(f.input, persistence())
    await posted
    f.identity.updateSession(null)
    release()
    await expect(pending).rejects.toThrow('identity changed')
    expect(f.calls.slice(-1)[0].method).toBe('POST')
    await f.identity.shutdown()
  })
  it('validates the terminal metadata shape without turning a stored send into permission', async () => {
    const f = await fixture()
    try {
      const original = f.original
      expect(
        nativeRequestHoldSchema.safeParse({
          ...original,
          state: 'SEND_CLAIMED',
          version: '3',
          confirmationHash: 'a'.repeat(64),
          sendClaimedAt: '2026-10-16T05:00:01Z'
        }).success
      ).toBe(true)
      for (const invalid of [
        { ...original, state: 'SEND_CLAIMED' },
        { ...original, state: 'CONFIRMED' },
        { ...original, maySend: true },
        { ...original, expiresAt: '2026-10-16T05:00:11Z' }
      ])
        expect(nativeRequestHoldSchema.safeParse(invalid).success).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
})

describe('first-phase business provenance', () => {
  it('signs and confirms an explicit null process generation without inventing proof', async () => {
    const f = await fixture()
    try {
      f.input.owner.processGeneration = null
      f.original.owner.processGeneration = null
      f.original.ownerHash = nativeRequestHoldOwnerHash(f.original.owner)
      const result = await f.identity.confirmNativeRequestHold(f.input, persistence())
      expect(result.owner.processGeneration).toBeNull()
      expect(result.confirmationHash).not.toBeNull()
    } finally {
      await f.identity.shutdown()
    }
  })

  it('can read a terminal rejected original without treating it as send permission', async () => {
    const f = await fixture()
    try {
      const rejected = { ...f.original, state: 'REJECTED' as const }
      expect(nativeRequestHoldSchema.parse(rejected).state).toBe('REJECTED')
    } finally {
      await f.identity.shutdown()
    }
  })
})

const discoveryInput = (hold: NativeRequestHold): NativeRequestHoldDiscoveryInput => {
  const {
    taskId,
    generation,
    credentialId,
    bindingId,
    leaseId,
    executionInstanceId,
    nativeThreadId
  } = hold.owner
  return {
    taskId,
    generation,
    credentialId,
    bindingId,
    leaseId,
    executionInstanceId,
    nativeThreadId,
    nativeTurnId: hold.nativeTurnId
  }
}
describe('Main exact-scope request hold discovery', () => {
  it('looks up one real-turn scope using only the Main bearer and returns metadata without signing', async () => {
    const f = await fixture()
    try {
      const input = discoveryInput(f.original)
      expect(await f.identity.findNativeRequestHold(input)).toEqual(f.original)
      const call = f.calls.at(-1)!
      expect(call.path + call.search).toBe(nativeRequestHoldDiscoveryPath(input))
      expect(call.method).toBe('GET')
      expect(f.calls.some((c) => c.path.endsWith(':confirm') || c.path.endsWith(':claim'))).toBe(
        false
      )
    } finally {
      await f.identity.shutdown()
    }
  })
  it('returns no candidate when the first authenticated HTTP request has not arrived', async () => {
    const f = await fixture({
      discovery: () => ({
        schemaVersion: 1,
        profile: 'NATIVE_REQUEST_HOLD_DISCOVERY_V1',
        holds: []
      })
    })
    try {
      expect(await f.identity.findNativeRequestHold(discoveryInput(f.original))).toBeUndefined()
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects malformed or another-instance scopes before doing a lookup', async () => {
    const f = await fixture()
    try {
      const input = discoveryInput(f.original),
        before = f.calls.length
      for (const bad of [
        { ...input, executionInstanceId: randomUUID() },
        { ...input, turn: 'extra' },
        { ...input, generation: '0' },
        { ...input, nativeTurnId: '' }
      ])
        await expect(f.identity.findNativeRequestHold(bad)).rejects.toThrow()
      expect(f.calls).toHaveLength(before)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('checks every supplied scope field and the current Main session and signing identity', async () => {
    for (const field of [
      'taskId',
      'generation',
      'credentialId',
      'bindingId',
      'leaseId',
      'executionInstanceId',
      'nativeThreadId',
      'enterpriseId',
      'sessionRef',
      'proofKeyFingerprint',
      'publicKey',
      'nativeTurnId'
    ]) {
      const f = await fixture({
        discovery: (h) => {
          const value =
            field === 'generation'
              ? '99'
              : field.endsWith('Fingerprint')
                ? 'f'.repeat(64)
                : field === 'publicKey'
                  ? Buffer.alloc(44, 1).toString('base64')
                  : field.includes('Thread') || field.includes('Turn')
                    ? 'foreign-native-id'
                    : randomUUID()
          const owner = field === 'nativeTurnId' ? h.owner : { ...h.owner, [field]: value }
          return {
            schemaVersion: 1,
            profile: 'NATIVE_REQUEST_HOLD_DISCOVERY_V1',
            holds: [
              {
                ...h,
                owner,
                ownerHash: nativeRequestHoldOwnerHash(owner),
                ...(field === 'nativeTurnId' ? { nativeTurnId: value } : {})
              }
            ]
          }
        }
      })
      try {
        await expect(f.identity.findNativeRequestHold(discoveryInput(f.original))).rejects.toThrow()
      } finally {
        await f.identity.shutdown()
      }
    }
  })
  it('refuses ambiguous, expired, already-confirmed and send-grant-shaped discovery replies', async () => {
    const variants = [
      (h: NativeRequestHold) => [h, h],
      (h: NativeRequestHold) => [
        { ...h, issuedAt: '2026-10-16T04:59:00Z', expiresAt: '2026-10-16T04:59:10Z' }
      ],
      (h: NativeRequestHold) => [{ ...h, state: 'CONFIRMED', confirmationHash: 'e'.repeat(64) }],
      (h: NativeRequestHold) => [{ ...h, maySend: true }]
    ]
    for (const variant of variants) {
      const f = await fixture({
        discovery: (h) => ({
          schemaVersion: 1,
          profile: 'NATIVE_REQUEST_HOLD_DISCOVERY_V1',
          holds: variant(h)
        })
      })
      try {
        await expect(f.identity.findNativeRequestHold(discoveryInput(f.original))).rejects.toThrow()
      } finally {
        await f.identity.shutdown()
      }
    }
  })
  it('rejects a reply if the session or proof deadline expires during the lookup', async () => {
    let expire: () => void = () => {}
    const f = await fixture({ beforeDiscovery: async () => expire() })
    expire = () => f.setClock(now + 3_600_001)
    try {
      await expect(f.identity.findNativeRequestHold(discoveryInput(f.original))).rejects.toThrow(
        'identity expired'
      )
    } finally {
      await f.identity.shutdown()
    }
  })
  it('does not accept an in-flight lookup after logout', async () => {
    let logout: () => void = () => {}
    const f = await fixture({ beforeDiscovery: async () => logout() })
    logout = () => f.identity.updateSession(null)
    try {
      await expect(f.identity.findNativeRequestHold(discoveryInput(f.original))).rejects.toThrow()
    } finally {
      await f.identity.shutdown()
    }
  })
})

describe('durable one-use hold signing boundary', () => {
  it('awaits complete original intent and signature hash storage before POST', async () => {
    const f = await fixture(),
      intent = deferredForHold(),
      hash = deferredForHold(),
      entered = deferredForHold()
    let original: NativeRequestHold | undefined, confirmationHash: string | undefined
    const pending = f.identity.confirmNativeRequestHold(f.input, {
      requireCurrent: () => undefined,
      beforeSign: async (value) => {
        original = value
        entered.resolve()
        await intent.promise
      },
      beforePost: async (value) => {
        confirmationHash = value
        await hash.promise
      }
    })
    await entered.promise
    expect(original).toEqual(f.original)
    expect(f.calls.some((call) => call.path.endsWith(':confirm'))).toBe(false)
    intent.resolve()
    for (let i = 0; i < 20 && !confirmationHash; i++)
      await new Promise<void>((resolve) => setImmediate(resolve))
    expect(confirmationHash).toMatch(/^[0-9a-f]{64}$/)
    expect(f.calls.some((call) => call.path.endsWith(':confirm'))).toBe(false)
    hash.resolve()
    expect((await pending).confirmationHash).toBe(confirmationHash)
    await f.identity.shutdown()
  })
  it.each(['intent', 'hash', 'expiry', 'context'] as const)(
    'never POSTs or re-signs after %s fails',
    async (mode) => {
      const f = await fixture()
      let current = true
      const hooks = {
        requireCurrent: () => {
          if (!current) throw new Error('Withdrawn')
        },
        beforeSign: async () => {
          if (mode === 'intent') throw new Error('Disk')
          if (mode === 'expiry') f.setClock(now + 11000)
        },
        beforePost: async () => {
          if (mode === 'hash') throw new Error('Disk')
          if (mode === 'context') current = false
        }
      }
      await expect(f.identity.confirmNativeRequestHold(f.input, hooks)).rejects.toThrow()
      f.setClock(now + 1000)
      current = true
      await expect(f.identity.confirmNativeRequestHold(f.input, persistence())).rejects.toThrow(
        'already attempted'
      )
      expect(f.calls.some((call) => call.path.endsWith(':confirm'))).toBe(false)
      await f.identity.shutdown()
    }
  )
  it('never signs the same original hold twice after an unknown POST result', async () => {
    const f = await fixture({ lost: true, rejected: true })
    await expect(f.identity.confirmNativeRequestHold(f.input, persistence())).rejects.toThrow()
    await expect(f.identity.confirmNativeRequestHold(f.input, persistence())).rejects.toThrow(
      'already attempted'
    )
    expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
    await f.identity.shutdown()
  })
})
describe('Main diagnostic observation discovery', () => {
  it('reads the exact original operation and native turn without confirming or sending', async () => {
    const f = await fixture()
    try {
      const input = {
        operationId: f.diagnostic.operationId,
        nativeThreadId: f.diagnostic.nativeThreadId,
        nativeTurnId: f.diagnostic.nativeTurnId
      }
      expect(await f.identity.findNativeDiagnosticHold(input)).toEqual(f.diagnostic)
      const call = f.calls.at(-1)!
      expect(call.path + call.search).toBe(nativeDiagnosticHoldDiscoveryPath(input))
      expect(call.method).toBe('GET')
      expect(f.calls.some((item) => item.path.endsWith(':confirm') || item.path.endsWith(':claim')))
        .toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('rejects substituted scope and extra fields', async () => {
    const f = await fixture({
      diagnostic: (hold) => ({
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_HOLD_DISCOVERY_V1',
        holds: [{ ...hold, operationId: randomUUID() }]
      })
    })
    const input = {
      operationId: f.diagnostic.operationId,
      nativeThreadId: f.diagnostic.nativeThreadId,
      nativeTurnId: f.diagnostic.nativeTurnId
    }
    try {
      await expect(f.identity.findNativeDiagnosticHold(input)).rejects.toThrow('retained Main scope')
      expect(nativeDiagnosticHoldSchema.safeParse({ ...f.diagnostic, maySend: true }).success).toBe(
        false
      )
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects an expired original observation', async () => {
    const f = await fixture()
    try {
      f.setClock(now + 9_000)
      await expect(
        f.identity.findNativeDiagnosticHold({
          operationId: f.diagnostic.operationId,
          nativeThreadId: f.diagnostic.nativeThreadId,
          nativeTurnId: f.diagnostic.nativeTurnId
        })
      ).rejects.toThrow('retained Main scope')
    } finally {
      await f.identity.shutdown()
    }
  })
})

describe('Main diagnostic case signature', () => {
  const casePersistence = (events: string[]): NativeDiagnosticCasePersistence => ({
    requireCurrent: () => undefined,
    beforeSign: async () => { events.push('original-persisted') },
    beforePost: async (hash) => {
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      events.push('signature-hash-persisted')
    }
  })

  it('signs exact gateway facts after the original case intent is persisted and never creates a call claim', async () => {
    const f = await fixture()
    const events: string[] = []
    try {
      const result = await f.identity.confirmNativeDiagnosticCase(
        f.diagnostic, 'chinese', casePersistence(events)
      )
      expect(result).toMatchObject({
        profile: 'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
        operationId: f.diagnostic.operationId,
        caseId: 'chinese',
        holdId: f.diagnostic.id,
        executionInstanceId: f.identity.currentProof!.executionInstanceId
      })
      expect(events).toEqual(['original-persisted', 'signature-hash-persisted'])
      expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
      expect(f.calls.some((call) => call.path.endsWith(':claim'))).toBe(false)
      await expect(
        f.identity.confirmNativeDiagnosticCase(f.diagnostic, 'chinese', casePersistence(events))
      ).rejects.toThrow('already attempted')
      expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('recovers a lost POST only by reading the original confirmation', async () => {
    const f = await fixture({ diagnosticLost: true })
    try {
      const result = await f.identity.confirmNativeDiagnosticCase(
        f.diagnostic, 'streaming', casePersistence([])
      )
      expect(result.caseId).toBe('streaming')
      expect(await f.identity.readNativeDiagnosticCaseConfirmation(f.diagnostic.id)).toEqual(result)
      expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
      expect(f.calls.filter((call) => call.path.endsWith('/confirmation'))).toHaveLength(2)
    } finally {
      await f.identity.shutdown()
    }
  })

  it('rejects a substituted confirmation and does not re-sign', async () => {
    const f = await fixture({
      diagnosticOutcome: (confirmation) => ({ ...confirmation, operationId: randomUUID() })
    })
    try {
      await expect(
        f.identity.confirmNativeDiagnosticCase(f.diagnostic, 'connection', casePersistence([]))
      ).rejects.toThrow('confirmation unavailable')
      await expect(
        f.identity.confirmNativeDiagnosticCase(f.diagnostic, 'connection', casePersistence([]))
      ).rejects.toThrow('already attempted')
      expect(f.calls.filter((call) => call.path.endsWith(':confirm'))).toHaveLength(1)
    } finally {
      await f.identity.shutdown()
    }
  })
})

function deferredForHold(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void
  return {
    promise: new Promise<void>((done) => {
      resolve = done
    }),
    resolve: () => resolve()
  }
}
