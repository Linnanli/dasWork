import { generationClosureBodyHash, generationClosurePayload } from './GenerationClosure'
import {
  generationLifecycleBodyHash,
  generationLifecyclePayload,
  type GenerationLifecycleIntent
} from './GenerationLifecycle'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { ExecutionIdentity, executionRegistrationBodyHash } from './ExecutionIdentity'
import type { PrivateSession } from '../auth/SessionStore'
import {
  desktopGenerationBodyHash,
  desktopGenerationPayload,
  type DesktopGenerationIntent
} from './DesktopGenerationProof'
import {
  desktopCredentialBodyHash,
  desktopCredentialPayload,
  type DesktopCredentialIntent
} from './DesktopCredentialProof'
import {
  desktopCredentialCleanupBodyHash,
  desktopCredentialCleanupPayload,
  type DesktopCredentialCleanupInput,
  type DesktopCredentialCleanupIntent
} from './DesktopCredentialCleanupProof'

const now = Date.parse('2026-10-13T06:00:00Z')
function session(): PrivateSession {
  return {
    baseUrl: 'https://enterprise.test',
    token: randomUUID(),
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(now + 3_600_000).toISOString(),
    user: {
      id: '7',
      login: 'employee',
      name: '员工',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 3
    }
  }
}
function response(data: unknown): Response {
  return new Response(JSON.stringify({ code: 200, msg: 'ok', data }))
}
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
function fixture(
  options: {
    legacyMaintenanceOnly?: true
    deadline?: Record<string, unknown>
    challenge?: Record<string, unknown>
    proof?: Record<string, unknown>
    lostAck?: boolean
    hold?: boolean
    generationChallenge?: Record<string, unknown>
    generationReceipt?: Record<string, unknown>
    credentialChallenge?: Record<string, unknown>
    credentialReceipt?: Record<string, unknown>
    credentialLostAck?: boolean
    holdCredential?: boolean
    claimMaterial?: boolean
    cleanupChallenge?: Record<string, unknown>
    cleanupReceipt?: Record<string, unknown>
    cleanupLostAck?: boolean
    lifecycleChallenge?: Record<string, unknown>
    lifecycleReceipt?: Record<string, unknown>
    lifecycleLostAck?: boolean
    lifecycleHold?: boolean
    closureChallenge?: Record<string, unknown>
    closureReceipt?: Record<string, unknown>
    closureLostAck?: boolean
    closureHold?: boolean
    holdCleanup?: boolean
  } = {}
): {
  current: PrivateSession
  calls: { path: string; method: string; body: Record<string, unknown> }[]
  fetcher: typeof fetch
  identity: ExecutionIdentity
  release(): void
} {
  const current = session(),
    calls: { path: string; method: string; body: Record<string, unknown> }[] = []
  let challenge: Record<string, unknown>, proof: Record<string, unknown>
  let generationChallenge: Record<string, unknown>, generationReceipt: Record<string, unknown>
  let credentialChallenge: Record<string, unknown>, credentialReceipt: Record<string, unknown>
  let cleanupChallenge: Record<string, unknown>, cleanupReceipt: Record<string, unknown>
  let lifecycleChallenge: Record<string, unknown>, lifecycleReceipt: Record<string, unknown>
  let closureChallenge: Record<string, unknown>, closureReceipt: Record<string, unknown>
  let release: (() => void) | undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname,
      body = JSON.parse(String(init?.body ?? '{}'))
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${current.token}`)
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    calls.push({ path, method: init!.method!, body })
    if (path.endsWith('/execution-deadline')) {
      expect(init!.method).toBe('GET')
      expect(init!.body).toBeUndefined()
      return response(options.deadline)
    }
    if (/\/generations\/[1-9][0-9]*\/closure\/challenges$/.test(path)) {
      closureChallenge = {
        schemaVersion: 1,
        profile: 'DESKTOP_GENERATION_CLOSURE_V1',
        method: 'POST',
        path: path.replace('/challenges', ''),
        enterpriseId: current.enterpriseId,
        keyFingerprint: proof.keyFingerprint,
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: body.taskId,
        generation: body.generation,
        sessionRef: current.sessionRef,
        executionInstanceId: body.executionInstanceId,
        bodyHash: generationClosureBodyHash(body),
        nonce: 'b'.repeat(64),
        issuedAt: new Date(now + 1).toISOString(),
        expiresAt: new Date(now + 59_000).toISOString(),
        ...options.closureChallenge
      }
      if (options.closureHold) await held
      return response(closureChallenge)
    }
    if (path.endsWith('/closure')) {
      expect(Object.keys(body).sort()).toEqual(['challengeId', 'intent', 'signature'])
      expect(body.challengeId).toBe(closureChallenge.challengeId)
      const key = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          generationClosurePayload(
            closureChallenge as Parameters<typeof generationClosurePayload>[0]
          ),
          key,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      closureReceipt = {
        ...Object.fromEntries(
          Object.entries(body.intent).filter(([key]) => key !== 'activityEvidence')
        ),
        profile: 'DESKTOP_GENERATION_CLOSURE_V1',
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        bodyHash: closureChallenge.bodyHash,
        state: 'ACCEPTED',
        errorCode: null,
        createdAt: new Date(now + 2).toISOString(),
        nativeResultSource: 'MAIN_REPORT',
        activitySource: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
        generationClosureState: 'CLOSED',
        taskClosureState: 'CLOSED',
        closedAt: new Date(now + 2).toISOString(),
        version: (BigInt(body.intent.expectedVersion) + 1n).toString(),
        upstreamStopState: 'UNKNOWN',
        costSettlementState: 'UNKNOWN',
        runtimeQualified: false,
        executionAuthorized: false,
        ...options.closureReceipt
      }
      if (options.closureLostAck) throw new Error('Committed closure response lost')
      return response(closureReceipt)
    }
    if (path.startsWith('/desktop/ai/generation-closure-operations/'))
      return response(closureReceipt)
    if (/\/generations\/[1-9][0-9]*\/lifecycle\/challenges$/.test(path)) {
      lifecycleChallenge = {
        schemaVersion: 1,
        profile: 'DESKTOP_GENERATION_LIFECYCLE_V1',
        method: 'POST',
        path: path.replace('/challenges', ''),
        enterpriseId: current.enterpriseId,
        keyFingerprint: proof.keyFingerprint,
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: body.taskId,
        generation: body.generation,
        sessionRef: current.sessionRef,
        executionInstanceId: body.executionInstanceId,
        bodyHash: generationLifecycleBodyHash(body),
        nonce: 'b'.repeat(64),
        issuedAt: new Date(now + 1).toISOString(),
        expiresAt: new Date(now + 59_000).toISOString(),
        ...options.lifecycleChallenge
      }
      if (options.lifecycleHold) await held
      return response(lifecycleChallenge)
    }
    if (path.endsWith('/lifecycle')) {
      expect(Object.keys(body).sort()).toEqual(['challengeId', 'intent', 'signature'])
      expect(body.challengeId).toBe(lifecycleChallenge.challengeId)
      const key = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          generationLifecyclePayload(
            lifecycleChallenge as Parameters<typeof generationLifecyclePayload>[0]
          ),
          key,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      lifecycleReceipt = {
        ...body.intent,
        profile: 'DESKTOP_GENERATION_LIFECYCLE_V1',
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        bodyHash: lifecycleChallenge.bodyHash,
        state: 'ACCEPTED',
        errorCode: null,
        createdAt: new Date(now + 2).toISOString(),
        fenceRecorded: true,
        nativeResultSource: body.intent.action === 'STOP' ? null : 'MAIN_REPORT',
        taskClosureState: 'UNCONFIRMED',
        upstreamStopState: 'UNKNOWN',
        costSettlementState: 'UNKNOWN',
        runtimeQualified: false,
        executionAuthorized: false,
        ...options.lifecycleReceipt
      }
      if (options.lifecycleLostAck) throw new Error('Committed lifecycle response lost')
      return response(lifecycleReceipt)
    }
    if (path.startsWith('/desktop/ai/generation-lifecycle-operations/'))
      return response(lifecycleReceipt)
    if (path.endsWith('/credential-cleanup-challenges')) {
      cleanupChallenge = {
        schemaVersion: 1,
        profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
        method: 'POST',
        path: path.replace('/credential-cleanup-challenges', '/credentials:revoke'),
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: body.taskId,
        credentialOperationId: body.credentialOperationId,
        executionInstanceId: proof.executionInstanceId,
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        keyFingerprint: proof.keyFingerprint,
        bodyHash: desktopCredentialCleanupBodyHash(body as DesktopCredentialCleanupIntent),
        nonce: 'd'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        ...options.cleanupChallenge
      }
      return response(cleanupChallenge)
    }
    if (path.endsWith('/credentials:revoke')) {
      const publicKey = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          desktopCredentialCleanupPayload(
            cleanupChallenge as Parameters<typeof desktopCredentialCleanupPayload>[0]
          ),
          publicKey,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      cleanupReceipt = {
        schemaVersion: 1,
        profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
        operationId: body.operationId,
        taskId: body.taskId,
        credentialOperationId: body.credentialOperationId,
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        executionInstanceId: proof.executionInstanceId,
        bodyHash: cleanupChallenge.bodyHash,
        state: 'REJECTED',
        errorCode: 'CREDENTIAL_SOURCE_UNAVAILABLE',
        httpStatus: 410,
        createdAt: new Date(now + 1).toISOString(),
        executionAuthorized: false,
        ...options.cleanupReceipt
      }
      if (options.holdCleanup) await held
      if (options.cleanupLostAck) throw new Error('Original cleanup acknowledgement lost')
      return cleanupReceipt.state === 'ACCEPTED'
        ? response(cleanupReceipt)
        : new Response('{}', { status: 410 })
    }
    if (path.startsWith('/desktop/ai/credential-cleanups/')) return response(cleanupReceipt)
    if (path.endsWith('/credential-challenges')) {
      credentialChallenge = {
        schemaVersion: 1,
        profile: `DESKTOP_CREDENTIAL_${body.action}_V1`,
        method: 'POST',
        path: path.replace(
          '/credential-challenges',
          `/credentials:${String(body.action).toLowerCase()}`
        ),
        action: body.action,
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: body.taskId,
        executionInstanceId: proof.executionInstanceId,
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        keyFingerprint: proof.keyFingerprint,
        bodyHash: desktopCredentialBodyHash(body as DesktopCredentialIntent),
        nonce: 'c'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        ...options.credentialChallenge
      }
      return response(credentialChallenge)
    }
    if (path.endsWith('/credentials:issue') || path.endsWith('/credentials:claim')) {
      const publicKey = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          desktopCredentialPayload(
            credentialChallenge as Parameters<typeof desktopCredentialPayload>[0]
          ),
          publicKey,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      credentialReceipt = {
        schemaVersion: 1,
        profile: `DESKTOP_CREDENTIAL_${body.action}_V1`,
        operationId: body.operationId,
        taskId: body.taskId,
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        executionInstanceId: proof.executionInstanceId,
        version: '2',
        expectedVersion: body.expectedVersion,
        preparationOperationId: body.preparationOperationId,
        action: body.action,
        bodyHash: credentialChallenge.bodyHash,
        state: 'REJECTED',
        errorCode: 'RUNTIME_NOT_QUALIFIED',
        httpStatus: 409,
        createdAt: new Date(now + 1).toISOString(),
        executionAuthorized: false,
        ...options.credentialReceipt
      }
      if (options.holdCredential) await held
      if (options.credentialLostAck) throw new Error('Original credential acknowledgement lost')
      if (path.endsWith('/credentials:claim') && options.claimMaterial) {
        const key = 'sk-synthetic-unit-credential-only'
        const safe = JSON.stringify({
          code: 200,
          msg: 'OK',
          data: {
            expiresAt: new Date(now + 120_000).toISOString(),
            fingerprint: createHash('sha256').update(key).digest('hex'),
            operationId: body.operationId,
            schemaVersion: 1,
            executionAuthorized: false
          }
        }).slice(0, -2)
        return new Response(`${safe},"key":"${key}"}}`, {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
            'X-Content-Type-Options': 'nosniff'
          }
        })
      }
      return credentialReceipt.state === 'ACCEPTED'
        ? response(credentialReceipt)
        : new Response(JSON.stringify({ code: 409, errorCode: 'RUNTIME_NOT_QUALIFIED' }), {
            status: 409
          })
    }
    if (path.startsWith('/desktop/ai/credential-operations/')) return response(credentialReceipt)
    if (path.includes('/generations')) {
      if (path.endsWith('/challenges')) {
        generationChallenge = {
          schemaVersion: 1,
          profile: 'DESKTOP_GENERATION_CREATE_V1',
          method: 'POST',
          path: path.slice(0, -11),
          challengeId: randomUUID(),
          operationId: body.operationId,
          taskId: body.taskId,
          executionInstanceId: proof.executionInstanceId,
          enterpriseId: current.enterpriseId,
          sessionRef: current.sessionRef,
          keyFingerprint: proof.keyFingerprint,
          bodyHash: desktopGenerationBodyHash(body as DesktopGenerationIntent),
          nonce: 'b'.repeat(64),
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 60_000).toISOString(),
          ...options.generationChallenge
        }
        return response(generationChallenge)
      }
      const key = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          desktopGenerationPayload(
            generationChallenge as Parameters<typeof desktopGenerationPayload>[0]
          ),
          key,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      generationReceipt = {
        schemaVersion: 1,
        profile: 'DESKTOP_GENERATION_CREATE_V1',
        operationId: body.operationId,
        taskId: body.taskId,
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        executionInstanceId: proof.executionInstanceId,
        version: '1',
        expectedVersion: body.expectedVersion,
        nativeThreadId: body.nativeThreadId,
        bodyHash: generationChallenge.bodyHash,
        state: 'REJECTED',
        errorCode: 'RUNTIME_NOT_QUALIFIED',
        httpStatus: 409,
        createdAt: new Date(now + 1).toISOString(),
        runtimeQualified: false,
        executionAuthorized: false,
        ...options.generationReceipt
      }
      return new Response(JSON.stringify({ code: 409, errorCode: 'RUNTIME_NOT_QUALIFIED' }), {
        status: 409
      })
    }
    if (path.startsWith('/desktop/ai/operations/')) return response(generationReceipt)
    if (path.endsWith('/challenges')) {
      const publicKey = Buffer.from(body.publicKey, 'base64'),
        challengeId = randomUUID()
      expect(publicKey.length).toBe(44)
      challenge = {
        schemaVersion: 1,
        profile: 'EXECUTION_PROOF_V1',
        method: 'POST',
        path: '/desktop/ai/instances/registrations',
        challengeId,
        requestId: body.requestId,
        executionInstanceId: randomUUID(),
        sessionRef: current.sessionRef,
        enterpriseId: current.enterpriseId,
        keyFingerprint: createHash('sha256').update(publicKey).digest('hex'),
        nonce: 'a'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        bodyHash: createHash('sha256')
          .update(`{"schemaVersion":1,"challengeId":"${challengeId}"}`)
          .digest('hex'),
        ...options.challenge
      }
      if (options.hold) await held
      return response(challenge)
    }
    if (path.endsWith('/registrations')) {
      const keyBody = calls[0].body
      const publicKey = createPublicKey({
        key: Buffer.from(String(keyBody.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      const payload = [
        'EXECUTION_PROOF_V1',
        'POST',
        '/desktop/ai/instances/registrations',
        challenge.bodyHash,
        challenge.nonce,
        challenge.issuedAt,
        challenge.expiresAt,
        current.enterpriseId,
        current.sessionRef,
        challenge.executionInstanceId,
        challenge.keyFingerprint,
        challenge.challengeId,
        keyBody.requestId,
        ''
      ].join('\n')
      expect(Object.keys(body).sort()).toEqual(['challengeId', 'schemaVersion', 'signature'])
      expect(
        verify(
          null,
          Buffer.from(payload, 'ascii'),
          publicKey,
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      proof = {
        schemaVersion: 1,
        executionInstanceId: challenge.executionInstanceId,
        sessionRef: current.sessionRef,
        enterpriseId: current.enterpriseId,
        keyFingerprint: challenge.keyFingerprint,
        registeredAt: new Date(now + 1).toISOString(),
        expiresAt: current.expiresAt,
        proofStatus: 'VERIFIED',
        runtimeQualified: false,
        ...options.proof
      }
      if (options.lostAck) throw new Error('committed but transport lost acknowledgement')
      return response(proof)
    }
    expect(path).toBe(`/desktop/ai/instances/${challenge.executionInstanceId}`)
    return response(proof)
  }) as unknown as typeof fetch
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    fetch: fetcher,
    now: () => now,
    ...(options.legacyMaintenanceOnly ? { legacyMaintenanceOnly: true as const } : {})
  })
  return { current, calls, fetcher, identity, release: () => release!() }
}

describe('Main execution identity possession proof', () => {
  it('keeps ordinary login network-free and establishes proof only for explicit legacy cleanup', async () => {
    const f = fixture({ legacyMaintenanceOnly: true })
    f.identity.updateSession(f.current)
    await settle()
    expect(f.calls).toEqual([])
    expect(f.identity.currentProof).toBeUndefined()
    const persisted = vi.fn(async () => undefined)
    const result = await f.identity.cleanupCredential(cleanupInput(), persisted)
    expect(result.state).toBe('REJECTED')
    expect(persisted).toHaveBeenCalledTimes(1)
    expect(f.calls.map((call) => call.path).slice(0, 2)).toEqual([
      '/desktop/ai/instances/challenges',
      '/desktop/ai/instances/registrations'
    ])
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:revoke'))).toHaveLength(1)
    expect(f.calls.some((call) => /credentials:(issue|claim)/.test(call.path))).toBe(false)
    await f.identity.shutdown()
  })
  const lifecycleIntent = (instance: string): GenerationLifecycleIntent => ({
    schemaVersion: 1,
    operationId: randomUUID(),
    taskId: randomUUID(),
    generation: '1',
    preparationOperationId: randomUUID(),
    executionInstanceId: instance,
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    action: 'NATIVE_TERMINAL',
    nativeResult: 'COMPLETED'
  })
  it('persists lifecycle before its challenge, signs once, and recovers a lost POST by original GET', async () => {
    const f = fixture({ lifecycleLostAck: true })
    f.identity.updateSession(f.current)
    await settle()
    const intent = lifecycleIntent(f.identity.currentProof!.executionInstanceId)
    let persisted = false
    const original = f.fetcher
    const checked = vi.mocked(original).getMockImplementation()!
    vi.mocked(original).mockImplementation(async (...args) => {
      if (String(args[0]).includes('/lifecycle')) expect(persisted).toBe(true)
      return checked(...args)
    })
    const receipt = await f.identity.recordGenerationLifecycle(
      intent,
      f.current.sessionRef,
      async (fixed) => {
        expect(fixed).toEqual(intent)
        persisted = true
      }
    )
    expect(receipt).toMatchObject({
      operationId: intent.operationId,
      fenceRecorded: true,
      taskClosureState: 'UNCONFIRMED'
    })
    expect(f.calls.filter((call) => call.path.endsWith('/lifecycle'))).toHaveLength(1)
    expect(f.calls.at(-1)?.path).toBe(
      `/desktop/ai/generation-lifecycle-operations/${intent.operationId}`
    )
    await f.identity.readGenerationLifecycle(intent, f.current.sessionRef)
    expect(f.calls.filter((call) => call.path.endsWith('/lifecycle'))).toHaveLength(1)
    await f.identity.shutdown()
  })
  it.each([
    { enterpriseId: randomUUID() },
    { sessionRef: randomUUID() },
    { executionInstanceId: randomUUID() },
    { operationId: randomUUID() },
    { taskId: randomUUID() },
    { generation: '2' },
    { bodyHash: '0'.repeat(64) },
    { keyFingerprint: '0'.repeat(64) },
    { expiresAt: new Date(now - 1).toISOString() },
    { expiresAt: new Date(now + 61_002).toISOString() },
    { issuedAt: new Date(now + 6000).toISOString() }
  ])(
    'refuses a changed lifecycle challenge before any signed command: %j',
    async (lifecycleChallenge) => {
      const f = fixture({ lifecycleChallenge })
      f.identity.updateSession(f.current)
      await settle()
      await expect(
        f.identity.recordGenerationLifecycle(
          lifecycleIntent(f.identity.currentProof!.executionInstanceId),
          f.current.sessionRef,
          async () => undefined
        )
      ).rejects.toThrow()
      expect(f.calls.some((call) => call.path.endsWith('/lifecycle'))).toBe(false)
      await f.identity.shutdown()
    }
  )
  it.each([
    { generation: '2' },
    { preparationOperationId: randomUUID() },
    { nativeTurnId: 'other-turn' },
    { nativeResult: 'FAILED' },
    { sessionRef: randomUUID() },
    { bodyHash: '0'.repeat(64) },
    { fenceRecorded: false },
    { taskClosureState: 'CLOSED' },
    { upstreamStopState: 'STOPPED' },
    { runtimeQualified: true },
    { executionAuthorized: true },
    { createdAt: new Date(now).toISOString() }
  ])(
    'refuses false or changed original lifecycle receipts without resending: %j',
    async (lifecycleReceipt) => {
      const f = fixture({ lifecycleReceipt })
      f.identity.updateSession(f.current)
      await settle()
      await expect(
        f.identity.recordGenerationLifecycle(
          lifecycleIntent(f.identity.currentProof!.executionInstanceId),
          f.current.sessionRef,
          async () => undefined
        )
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.path.endsWith('/lifecycle'))).toHaveLength(1)
      await f.identity.shutdown()
    }
  )
  it('does not challenge on a failed journal, changed source instance/session, or after logout', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await settle()
    const intent = lifecycleIntent(f.identity.currentProof!.executionInstanceId)
    await expect(
      f.identity.recordGenerationLifecycle(intent, f.current.sessionRef, async () => {
        throw new Error('Disk unavailable')
      })
    ).rejects.toThrow('Disk unavailable')
    await expect(
      f.identity.recordGenerationLifecycle(
        { ...intent, executionInstanceId: randomUUID() },
        f.current.sessionRef,
        async () => undefined
      )
    ).rejects.toThrow('identity unavailable')
    await expect(
      f.identity.recordGenerationLifecycle(intent, randomUUID(), async () => undefined)
    ).rejects.toThrow('identity unavailable')
    expect(f.calls.some((call) => call.path.includes('/lifecycle'))).toBe(false)
    await f.identity.shutdown()
    const late = fixture({ lifecycleHold: true })
    late.identity.updateSession(late.current)
    await settle()
    const pending = late.identity.recordGenerationLifecycle(
      lifecycleIntent(late.identity.currentProof!.executionInstanceId),
      late.current.sessionRef,
      async () => undefined
    )
    await settle()
    void late.identity.updateSession(null)
    late.release()
    await expect(pending).rejects.toThrow('identity changed')
    expect(late.calls.some((call) => call.path.endsWith('/lifecycle'))).toBe(false)
    await late.identity.shutdown()
  })

  const cleanupInput = (): DesktopCredentialCleanupInput => ({
    operationId: randomUUID(),
    taskId: randomUUID(),
    credentialOperationId: randomUUID()
  })
  it('durably fixes cleanup before signing and recovers original denial without repeating the command', async () => {
    const f = fixture(),
      input = cleanupInput()
    f.identity.updateSession(f.current)
    let saved!: DesktopCredentialCleanupIntent
    const receipt = await f.identity.cleanupCredential(input, async (intent) => {
      expect(f.calls.some((call) => call.path.includes('credential'))).toBe(false)
      saved = intent
    })
    expect(receipt).toMatchObject({
      ...input,
      state: 'REJECTED',
      executionAuthorized: false
    })
    expect(await f.identity.readCredentialCleanup(saved)).toEqual(receipt)
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:revoke'))).toHaveLength(1)
    expect(f.calls.some((call) => /credentials:(issue|claim)/.test(call.path))).toBe(false)
    await f.identity.shutdown()
  })
  it('recovers a lost accepted cleanup as metadata without another command or material rights', async () => {
    const f = fixture({
      cleanupLostAck: true,
      cleanupReceipt: {
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          id: randomUUID(),
          deliveryId: randomUUID(),
          state: 'REVOKED',
          version: '2',
          cleanupState: 'PENDING'
        }
      }
    })
    f.identity.updateSession(f.current)
    const receipt = await f.identity.cleanupCredential(cleanupInput(), async () => undefined)
    expect(receipt).toMatchObject({
      state: 'ACCEPTED',
      credential: { state: 'REVOKED', cleanupState: 'PENDING' },
      executionAuthorized: false
    })
    expect(f.calls.at(-1)?.path).toBe(`/desktop/ai/credential-cleanups/${receipt.operationId}`)
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:revoke'))).toHaveLength(1)
    await f.identity.shutdown()
  })
  it('rejects retargeted, foreign or expired cleanup challenges before sending a signature', async () => {
    for (const changed of [
      { credentialOperationId: randomUUID() },
      { taskId: randomUUID() },
      { operationId: randomUUID() },
      { sessionRef: randomUUID() },
      { enterpriseId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { keyFingerprint: 'a'.repeat(64) },
      { bodyHash: 'a'.repeat(64) },
      { profile: 'DESKTOP_CREDENTIAL_CLAIM_V1' },
      { path: `/desktop/ai/tasks/${randomUUID()}/credentials:revoke` },
      { expiresAt: new Date(now).toISOString() },
      { expiresAt: new Date(now + 61_000).toISOString() }
    ]) {
      const f = fixture({ cleanupChallenge: changed })
      f.identity.updateSession(f.current)
      await expect(
        f.identity.cleanupCredential(cleanupInput(), async () => undefined)
      ).rejects.toThrow()
      expect(f.calls.some((call) => call.path.endsWith('/credentials:revoke'))).toBe(false)
      await f.identity.shutdown()
    }
  })
  it('rejects changed cleanup receipts and false grants after its single signed command', async () => {
    for (const changed of [
      { credentialOperationId: randomUUID() },
      { taskId: randomUUID() },
      { operationId: randomUUID() },
      { enterpriseId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { sessionRef: randomUUID() },
      { bodyHash: 'a'.repeat(64) },
      { executionAuthorized: true },
      { key: 'private' },
      { createdAt: new Date(now - 1).toISOString() }
    ]) {
      const f = fixture({ cleanupReceipt: changed })
      f.identity.updateSession(f.current)
      await expect(
        f.identity.cleanupCredential(cleanupInput(), async () => undefined)
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.path.endsWith('/credentials:revoke'))).toHaveLength(1)
      await f.identity.shutdown()
    }
  })
  it('sends no cleanup after journal failure and ignores a late response after logout', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await expect(
      f.identity.cleanupCredential(cleanupInput(), async () => {
        throw new Error('disk unavailable')
      })
    ).rejects.toThrow()
    expect(f.calls.some((call) => call.path.includes('credential'))).toBe(false)
    await f.identity.shutdown()
    const late = fixture({ holdCleanup: true })
    late.identity.updateSession(late.current)
    const pending = late.identity.cleanupCredential(cleanupInput(), async () => undefined),
      rejected = expect(pending).rejects.toThrow()
    while (!late.calls.some((call) => call.path.endsWith('/credentials:revoke'))) await settle()
    late.identity.updateSession(null)
    late.release()
    await rejected
    expect(late.calls.some((call) => call.path.includes('credential-cleanups'))).toBe(false)
    await late.identity.shutdown()
  })
  it('signs the original server challenge with a real Ed25519 key without granting execution', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await vi.waitFor(() =>
      expect(f.identity.currentProof).toMatchObject({
        sessionRef: f.current.sessionRef,
        runtimeQualified: false
      })
    )
    expect(f.calls.map((call) => call.path)).toEqual([
      '/desktop/ai/instances/challenges',
      '/desktop/ai/instances/registrations'
    ])
    expect(Object.isFrozen(f.identity.currentProof)).toBe(true)
    f.identity.updateSession({ ...f.current, user: { ...f.current.user } })
    await settle()
    expect(f.calls).toHaveLength(2)
    await f.identity.shutdown()
    expect(f.identity.currentProof).toBeUndefined()
  })
  it('recovers a lost acknowledgement through the original instance without replaying the signature', async () => {
    const f = fixture({ lostAck: true })
    f.identity.updateSession(f.current)
    await vi.waitFor(() => expect(f.identity.currentProof).toBeDefined())
    expect(f.calls.filter((call) => call.path.endsWith('/registrations'))).toHaveLength(1)
    expect(f.calls.at(-1)?.method).toBe('GET')
    await f.identity.shutdown()
  })
  it.each([
    { method: 'GET' },
    { path: '/desktop/ai/tasks' },
    { profile: 'OTHER' },
    { bodyHash: 'b'.repeat(64) },
    { keyFingerprint: 'b'.repeat(64) },
    { sessionRef: randomUUID() },
    { enterpriseId: randomUUID() },
    { requestId: randomUUID() },
    { issuedAt: new Date(now + 5001).toISOString() },
    { expiresAt: new Date(now).toISOString() },
    { expiresAt: new Date(now + 60_001).toISOString() },
    { runtimeQualified: true }
  ])('rejects a challenge outside the original authority: %j', async (challenge) => {
    const f = fixture({ challenge })
    f.identity.updateSession(f.current)
    await vi.waitFor(() => expect(f.calls).toHaveLength(1))
    await settle()
    expect(f.identity.currentProof).toBeUndefined()
    await f.identity.shutdown()
    expect(f.calls).toHaveLength(1)
  })
  it.each([
    { runtimeQualified: true },
    { executionInstanceId: randomUUID() },
    { sessionRef: randomUUID() },
    { expiresAt: new Date(now + 3_600_001).toISOString() },
    { registeredAt: new Date(now + 60_000).toISOString() }
  ])('rejects an altered registration: %j', async (proof) => {
    const f = fixture({ proof })
    f.identity.updateSession(f.current)
    await vi.waitFor(() => expect(f.calls).toHaveLength(2))
    await settle()
    expect(f.identity.currentProof).toBeUndefined()
    await f.identity.shutdown()
  })
  it('discards a late challenge after logout without sending a signature', async () => {
    const f = fixture({ hold: true })
    f.identity.updateSession(f.current)
    await vi.waitFor(() => expect(f.calls).toHaveLength(1))
    f.identity.updateSession(null)
    f.release()
    await settle()
    expect(f.calls).toHaveLength(1)
    expect(f.identity.currentProof).toBeUndefined()
    await f.identity.shutdown()
  })
  it('never registers password-change or personal sessions', async () => {
    const f = fixture()
    f.identity.updateSession({ ...f.current, purpose: 'PASSWORD_CHANGE' })
    f.identity.updateSession(null)
    await settle()
    expect(f.fetcher).not.toHaveBeenCalled()
    await f.identity.shutdown()
    f.identity.updateSession(f.current)
    expect(f.fetcher).not.toHaveBeenCalled()
  })
  it('shares the fixed registration digest with the Java verifier', () => {
    expect(executionRegistrationBodyHash('00000000-0000-4000-8000-000000000001')).toBe(
      '24eac7d5b2d23073770972bb1858720ba0be50661f12a1c1958e8db765bd8b6d'
    )
  })
})
