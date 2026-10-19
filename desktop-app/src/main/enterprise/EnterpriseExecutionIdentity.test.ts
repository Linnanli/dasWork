import {
  governanceLoadFeedbackPath,
  governanceLoadFeedbackHash,
  governanceLoadFeedbackPayload,
  type GovernanceLoadFeedback
} from './governance/EnterpriseGovernanceLoadFeedback'
import {
  generationClosureBodyHash,
  generationClosurePayload,
  type GenerationClosureIntent
} from './EnterpriseGenerationClosure'
import {
  generationLifecycleBodyHash,
  generationLifecyclePayload,
  type GenerationLifecycleIntent
} from './EnterpriseGenerationLifecycle'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { desktopTaskReceiptSchema } from './EnterpriseDesktopTaskProof'
import { desktopGenerationReceiptSchema } from './EnterpriseDesktopGenerationProof'
import {
  EnterpriseExecutionIdentity,
  executionRegistrationBodyHash
} from './EnterpriseExecutionIdentity'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'
import {
  desktopGenerationBodyHash,
  desktopGenerationPayload,
  type DesktopGenerationInput,
  type DesktopGenerationIntent
} from './EnterpriseDesktopGenerationProof'
import {
  desktopCredentialBodyHash,
  desktopCredentialPayload,
  type DesktopCredentialInput,
  type DesktopCredentialIntent,
  type DesktopCredentialReceipt
} from './EnterpriseDesktopCredentialProof'
import {
  desktopCredentialCleanupBodyHash,
  desktopCredentialCleanupPayload,
  type DesktopCredentialCleanupInput,
  type DesktopCredentialCleanupIntent
} from './EnterpriseDesktopCredentialCleanupProof'

const now = Date.parse('2026-10-13T06:00:00Z')
function session(): PrivateEnterpriseSession {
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
    holdFeedback?: boolean
    feedbackUnauthorized?: boolean
    feedbackReceipt?: Record<string, unknown>
  } = {}
): {
  current: PrivateEnterpriseSession
  calls: { path: string; method: string; body: Record<string, unknown> }[]
  fetcher: typeof fetch
  identity: EnterpriseExecutionIdentity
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
    if (path === governanceLoadFeedbackPath) {
      const { signature, ...report } = body
      const owner = {
        enterpriseId: current.enterpriseId,
        sessionRef: current.sessionRef,
        subjectId: current.user.id
      }
      const key = createPublicKey({
        key: Buffer.from(String(calls[0].body.publicKey), 'base64'),
        type: 'spki',
        format: 'der'
      })
      expect(
        verify(
          null,
          governanceLoadFeedbackPayload(
            report as GovernanceLoadFeedback,
            owner,
            String(proof.keyFingerprint)
          ),
          key,
          Buffer.from(signature, 'base64')
        )
      ).toBe(true)
      if (options.holdFeedback) await held
      if (options.feedbackUnauthorized) return new Response('{}', { status: 401 })
      return response({
        schemaVersion: 1,
        executionInstanceId: proof.executionInstanceId,
        sequence: report.sequence,
        reportHash: governanceLoadFeedbackHash(report as GovernanceLoadFeedback),
        receivedAt: new Date(now + 2).toISOString(),
        source: 'TRUSTED_MAIN_V1',
        currentLoadedAtReceipt: false,
        ...options.feedbackReceipt
      })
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
  const identity = new EnterpriseExecutionIdentity({
    allowLoopback: false,
    fetch: fetcher,
    now: () => now
  })
  return { current, calls, fetcher, identity, release: () => release!() }
}

describe('Main execution identity possession proof', () => {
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

  const closureIntent = (instance: string): GenerationClosureIntent => ({
    schemaVersion: 1,
    operationId: randomUUID(),
    taskId: randomUUID(),
    generation: '1',
    expectedVersion: '3',
    lifecycleOperationId: randomUUID(),
    preparationOperationId: randomUUID(),
    executionInstanceId: instance,
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED',
    activityEvidence: {
      schemaVersion: 1,
      profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
      nativeThreadId: 'thread',
      nativeTurnId: 'turn',
      nativeResult: 'COMPLETED',
      itemCount: 2,
      observedItemCount: 1,
      digest: 'a'.repeat(64)
    }
  })
  it('persists closure before its challenge, signs once, and recovers a lost POST by original GET', async () => {
    const f = fixture({ closureLostAck: true })
    f.identity.updateSession(f.current)
    await settle()
    const intent = closureIntent(f.identity.currentProof!.executionInstanceId)
    let persisted = false
    const original = f.fetcher
    const checked = vi.mocked(original).getMockImplementation()!
    vi.mocked(original).mockImplementation(async (...args) => {
      if (String(args[0]).includes('/closure')) expect(persisted).toBe(true)
      return checked(...args)
    })
    const receipt = await f.identity.recordGenerationClosure(
      intent,
      f.current.sessionRef,
      async (fixed) => {
        expect(fixed).toEqual(intent)
        persisted = true
      }
    )
    expect(receipt).toMatchObject({
      operationId: intent.operationId,
      taskClosureState: 'CLOSED',
      version: '4'
    })
    expect(f.calls.filter((call) => call.path.endsWith('/closure'))).toHaveLength(1)
    expect(f.calls.at(-1)?.path).toBe(
      `/desktop/ai/generation-closure-operations/${intent.operationId}`
    )
    await f.identity.readGenerationClosure(intent, f.current.sessionRef)
    expect(f.calls.filter((call) => call.path.endsWith('/closure'))).toHaveLength(1)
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
    'refuses a changed closure challenge before any signed command: %j',
    async (closureChallenge) => {
      const f = fixture({ closureChallenge })
      f.identity.updateSession(f.current)
      await settle()
      await expect(
        f.identity.recordGenerationClosure(
          closureIntent(f.identity.currentProof!.executionInstanceId),
          f.current.sessionRef,
          async () => undefined
        )
      ).rejects.toThrow()
      expect(f.calls.some((call) => call.path.endsWith('/closure'))).toBe(false)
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
    { expectedVersion: '4' },
    { lifecycleOperationId: randomUUID() },
    { generationClosureState: 'UNCONFIRMED' },
    { taskClosureState: 'UNCONFIRMED' },
    { closedAt: null },
    { closedAt: new Date(now + 3).toISOString() },
    { version: '3' },
    { activitySource: 'OTHER' },
    { costSettlementState: 'SETTLED' },
    { upstreamStopState: 'STOPPED' },
    { runtimeQualified: true },
    { executionAuthorized: true },
    {
      createdAt: new Date(now).toISOString(),
      closedAt: new Date(now).toISOString()
    }
  ])(
    'refuses false or changed original closure receipts without resending: %j',
    async (closureReceipt) => {
      const f = fixture({ closureReceipt })
      f.identity.updateSession(f.current)
      await settle()
      await expect(
        f.identity.recordGenerationClosure(
          closureIntent(f.identity.currentProof!.executionInstanceId),
          f.current.sessionRef,
          async () => undefined
        )
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.path.endsWith('/closure'))).toHaveLength(1)
      await f.identity.shutdown()
    }
  )
  it('does not challenge on a failed journal, changed source instance/session, or after logout', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await settle()
    const intent = closureIntent(f.identity.currentProof!.executionInstanceId)
    await expect(
      f.identity.recordGenerationClosure(intent, f.current.sessionRef, async () => {
        throw new Error('Disk unavailable')
      })
    ).rejects.toThrow('Disk unavailable')
    await expect(
      f.identity.recordGenerationClosure(
        { ...intent, executionInstanceId: randomUUID() },
        f.current.sessionRef,
        async () => undefined
      )
    ).rejects.toThrow('identity unavailable')
    await expect(
      f.identity.recordGenerationClosure(intent, randomUUID(), async () => undefined)
    ).rejects.toThrow('identity unavailable')
    expect(f.calls.some((call) => call.path.includes('/closure'))).toBe(false)
    await f.identity.shutdown()
    const late = fixture({ closureHold: true })
    late.identity.updateSession(late.current)
    await settle()
    const pending = late.identity.recordGenerationClosure(
      closureIntent(late.identity.currentProof!.executionInstanceId),
      late.current.sessionRef,
      async () => undefined
    )
    await settle()
    void late.identity.updateSession(null)
    late.release()
    await expect(pending).rejects.toThrow('identity changed')
    expect(late.calls.some((call) => call.path.endsWith('/closure'))).toBe(false)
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
  const credentialInput = (): DesktopCredentialInput => ({
    operationId: randomUUID(),
    taskId: randomUUID(),
    expectedVersion: '2',
    preparationOperationId: randomUUID(),
    action: 'ISSUE'
  })
  const acceptedCredential = (): Pick<
    Extract<DesktopCredentialReceipt, { state: 'ACCEPTED' }>,
    'state' | 'errorCode' | 'httpStatus' | 'credential'
  > => ({
    state: 'ACCEPTED',
    errorCode: null,
    httpStatus: 200,
    credential: {
      id: randomUUID(),
      deliveryId: randomUUID(),
      state: 'ACTIVE',
      version: '2',
      cleanupState: 'NOT_REQUESTED'
    }
  })
  const sourceExpiresAt = new Date(now + 90_000).toISOString()
  it('signs one original CLAIM and recovers default qualification refusal with metadata GET only', async () => {
    const f = fixture(),
      consume = vi.fn()
    f.identity.updateSession(f.current)
    const input: DesktopCredentialInput = {
      ...credentialInput(),
      action: 'CLAIM'
    }
    const result = await f.identity.claimCredential(
      input,
      sourceExpiresAt,
      async (intent) => {
        expect(intent.action).toBe('CLAIM')
        expect(f.calls.filter((call) => call.path.includes('credential'))).toHaveLength(0)
      },
      consume
    )
    expect(result).toMatchObject({
      delivery: 'UNCONFIRMED',
      receipt: {
        operationId: input.operationId,
        state: 'REJECTED',
        action: 'CLAIM',
        errorCode: 'RUNTIME_NOT_QUALIFIED'
      }
    })
    expect(consume).not.toHaveBeenCalled()
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:claim'))).toHaveLength(1)
    expect(f.calls.at(-1)?.path).toBe(`/desktop/ai/credential-operations/${input.operationId}`)
    await f.identity.shutdown()
  })
  it('checks original accepted metadata before the one-use callback and wipes material afterwards', async () => {
    const f = fixture({
      claimMaterial: true,
      credentialReceipt: acceptedCredential()
    })
    f.identity.updateSession(f.current)
    let retained: Uint8Array | undefined
    const input: DesktopCredentialInput = {
      ...credentialInput(),
      action: 'CLAIM'
    }
    const result = await f.identity.claimCredential(
      input,
      sourceExpiresAt,
      async () => undefined,
      async (metadata, bytes, signal, receipt) => {
        expect(f.calls.at(-1)?.path).toBe(`/desktop/ai/credential-operations/${input.operationId}`)
        expect(metadata.operationId).toBe(input.operationId)
        expect(receipt).toMatchObject({
          operationId: input.operationId,
          action: 'CLAIM',
          state: 'ACCEPTED',
          executionAuthorized: false
        })
        expect(Object.isFrozen(receipt)).toBe(true)
        expect(JSON.stringify(receipt)).not.toContain('sk-')
        expect(signal.aborted).toBe(false)
        expect(Buffer.from(bytes).equals(Buffer.from('sk-synthetic-unit-credential-only'))).toBe(
          true
        )
        retained = bytes
      }
    )
    expect(result.delivery).toBe('CONSUMED')
    expect(result.receipt.executionAuthorized).toBe(false)
    expect(retained?.every((value) => value === 0)).toBe(true)
    expect(JSON.stringify(result)).not.toContain('sk-')
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:claim'))).toHaveLength(1)
    await f.identity.shutdown()
  })
  it('does not repeat CLAIM or the recipient after lost acknowledgement or callback failure', async () => {
    for (const lost of [false, true]) {
      const f = fixture({
        claimMaterial: true,
        credentialReceipt: acceptedCredential(),
        credentialLostAck: lost
      })
      f.identity.updateSession(f.current)
      let retained: Uint8Array | undefined
      const consume = vi.fn(async (_metadata, bytes: Uint8Array) => {
        retained = bytes
        throw new Error('Local adoption unavailable')
      })
      const input: DesktopCredentialInput = {
        ...credentialInput(),
        action: 'CLAIM'
      }
      const result = await f.identity.claimCredential(
        input,
        sourceExpiresAt,
        async () => undefined,
        consume
      )
      expect(result.delivery).toBe('UNCONFIRMED')
      expect(result.receipt.state).toBe('ACCEPTED')
      expect(consume).toHaveBeenCalledTimes(lost ? 0 : 1)
      if (retained) expect(retained.every((value) => value === 0)).toBe(true)
      expect(f.calls.filter((call) => call.path.endsWith('/credentials:claim'))).toHaveLength(1)
      await f.identity.shutdown()
    }
  })
  it('does not adopt foreign claim metadata or a switched ISSUE challenge', async () => {
    for (const changed of ['receipt', 'challenge']) {
      const f = fixture({
        claimMaterial: true,
        credentialReceipt: {
          ...acceptedCredential(),
          ...(changed === 'receipt' ? { sessionRef: randomUUID() } : {})
        },
        ...(changed === 'challenge'
          ? {
              credentialChallenge: {
                profile: 'DESKTOP_CREDENTIAL_ISSUE_V1',
                action: 'ISSUE'
              }
            }
          : {})
      })
      f.identity.updateSession(f.current)
      const consume = vi.fn()
      await expect(
        f.identity.claimCredential(
          { ...credentialInput(), action: 'CLAIM' },
          sourceExpiresAt,
          async () => undefined,
          consume
        )
      ).rejects.toThrow()
      expect(consume).not.toHaveBeenCalled()
      expect(f.calls.filter((call) => call.path.endsWith('/credentials:claim'))).toHaveLength(
        changed === 'receipt' ? 1 : 0
      )
      await f.identity.shutdown()
    }
  })
  it('rejects expired source and failed storage before requesting any claim challenge', async () => {
    const f = fixture(),
      consume = vi.fn()
    f.identity.updateSession(f.current)
    await expect(
      f.identity.claimCredential(
        { ...credentialInput(), action: 'CLAIM' },
        new Date(now).toISOString(),
        async () => undefined,
        consume
      )
    ).rejects.toThrow('expired')
    await expect(
      f.identity.claimCredential(
        { ...credentialInput(), action: 'CLAIM' },
        sourceExpiresAt,
        async () => {
          throw new Error('Storage unavailable')
        },
        consume
      )
    ).rejects.toThrow('Storage unavailable')
    await expect(
      f.identity.claimCredential(credentialInput(), sourceExpiresAt, async () => undefined, consume)
    ).rejects.toThrow('claim action')
    expect(f.calls.some((call) => call.path.includes('credential'))).toBe(false)
    expect(consume).not.toHaveBeenCalled()
    await f.identity.shutdown()
  })
  it('discards a late response after logout without a material callback or metadata recovery', async () => {
    const f = fixture({
        claimMaterial: true,
        credentialReceipt: acceptedCredential(),
        holdCredential: true
      }),
      consume = vi.fn()
    f.identity.updateSession(f.current)
    const result = f.identity.claimCredential(
      { ...credentialInput(), action: 'CLAIM' },
      sourceExpiresAt,
      async () => undefined,
      consume
    )
    const rejected = expect(result).rejects.toThrow()
    while (!f.calls.some((call) => call.path.endsWith('/credentials:claim'))) await settle()
    f.identity.updateSession(null)
    f.release()
    await rejected
    expect(consume).not.toHaveBeenCalled()
    expect(f.calls.some((call) => call.path.includes('credential-operations'))).toBe(false)
    await f.identity.shutdown()
  })
  it('persists credential intent before signing, verifies the signature and recovers a fixed denial with GET only', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    let saved!: DesktopCredentialIntent
    const input = credentialInput(),
      result = await f.identity.issueCredential(input, async (intent) => {
        expect(f.calls.filter((call) => call.path.includes('credential'))).toHaveLength(0)
        saved = intent
      })
    expect(result).toMatchObject({
      operationId: input.operationId,
      state: 'REJECTED',
      errorCode: 'RUNTIME_NOT_QUALIFIED',
      executionAuthorized: false
    })
    expect(f.calls.at(-1)?.path).toBe(`/desktop/ai/credential-operations/${input.operationId}`)
    expect(await f.identity.readCredentialOperation(saved)).toEqual(result)
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:issue'))).toHaveLength(1)
    expect(f.calls.some((call) => call.path.endsWith('/credentials:claim'))).toBe(false)
    await f.identity.shutdown()
  })
  it('recovers an accepted lost issue acknowledgement as metadata without another signed send', async () => {
    const f = fixture({
      credentialLostAck: true,
      credentialReceipt: {
        state: 'ACCEPTED',
        errorCode: null,
        httpStatus: 200,
        credential: {
          id: randomUUID(),
          deliveryId: randomUUID(),
          state: 'ISSUE_UNKNOWN',
          version: '2',
          cleanupState: 'PENDING'
        }
      }
    })
    f.identity.updateSession(f.current)
    const result = await f.identity.issueCredential(credentialInput(), async () => undefined)
    expect(result).toMatchObject({
      state: 'ACCEPTED',
      executionAuthorized: false,
      credential: { state: 'ISSUE_UNKNOWN' }
    })
    expect(f.calls.filter((call) => call.path.endsWith('/credentials:issue'))).toHaveLength(1)
    await f.identity.shutdown()
  })
  it('rejects changed credential challenges before any signed send and never permits a claim action', async () => {
    for (const changed of [
      { taskId: randomUUID() },
      { operationId: randomUUID() },
      { sessionRef: randomUUID() },
      { executionInstanceId: randomUUID() },
      { enterpriseId: randomUUID() },
      { bodyHash: 'd'.repeat(64) },
      { keyFingerprint: 'd'.repeat(64) },
      { path: `/desktop/ai/tasks/${randomUUID()}/credentials:issue` },
      { profile: 'DESKTOP_CREDENTIAL_CLAIM_V1', action: 'CLAIM' },
      { expiresAt: new Date(now + 61_000).toISOString() },
      { expiresAt: new Date(now).toISOString() }
    ]) {
      const f = fixture({ credentialChallenge: changed })
      f.identity.updateSession(f.current)
      await expect(
        f.identity.issueCredential(credentialInput(), async () => undefined)
      ).rejects.toThrow()
      expect(f.calls.some((call) => call.path.endsWith('/credentials:issue'))).toBe(false)
      await f.identity.shutdown()
    }
    const f = fixture()
    await expect(
      f.identity.issueCredential({ ...credentialInput(), action: 'CLAIM' }, async () => undefined)
    ).rejects.toThrow('issue action')
    expect(f.calls).toHaveLength(0)
    await f.identity.shutdown()
  })
  it('rejects foreign, privileged or malformed credential receipts after its one original send', async () => {
    for (const changed of [
      { preparationOperationId: randomUUID() },
      { bodyHash: 'd'.repeat(64) },
      { sessionRef: randomUUID() },
      { expectedVersion: '3' },
      { executionAuthorized: true },
      { key: 'must-not-be-material' },
      { errorCode: 'UNKNOWN' },
      { httpStatus: 503 }
    ]) {
      const f = fixture({ credentialReceipt: changed })
      f.identity.updateSession(f.current)
      await expect(
        f.identity.issueCredential(credentialInput(), async () => undefined)
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.path.endsWith('/credentials:issue'))).toHaveLength(1)
      await f.identity.shutdown()
    }
  })
  it('does not sign after failed durable intent storage and discards late credential acknowledgement after logout', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await expect(
      f.identity.issueCredential(credentialInput(), async () => {
        throw new Error('Storage unavailable')
      })
    ).rejects.toThrow('Storage unavailable')
    expect(f.calls.filter((call) => call.path.includes('credential'))).toHaveLength(0)
    await f.identity.shutdown()
    const late = fixture({ holdCredential: true })
    late.identity.updateSession(late.current)
    const operation = late.identity.issueCredential(credentialInput(), async () => undefined)
    const rejected = expect(operation).rejects.toThrow('Execution identity changed')
    while (!late.calls.some((call) => call.path.endsWith('/credentials:issue'))) await settle()
    late.identity.updateSession(null)
    late.release()
    await rejected
    expect(late.calls.filter((call) => call.path.includes('credential-operations'))).toHaveLength(0)
    await late.identity.shutdown()
  })
  const generationInput = (): DesktopGenerationInput => ({
    operationId: randomUUID(),
    taskId: randomUUID(),
    expectedVersion: '1',
    nativeThreadId: randomUUID(),
    contextMode: 'REUSE',
    resumeFromGeneration: null,
    selection: null
  })
  it('persists the fixed generation intent before a real signature and reads the original refusal after its HTTP rejection', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    let saved: DesktopGenerationIntent | undefined
    const input = generationInput(),
      result = await f.identity.prepareGeneration(input, async (intent) => {
        expect(f.calls.filter((call) => call.path.includes('/generations'))).toHaveLength(0)
        saved = intent
      })
    expect(result).toMatchObject({
      operationId: input.operationId,
      executionAuthorized: false,
      errorCode: 'RUNTIME_NOT_QUALIFIED'
    })
    expect(
      f.calls.filter((call) => call.path === `/desktop/ai/tasks/${input.taskId}/generations`)
    ).toHaveLength(1)
    expect(f.calls.at(-1)?.path).toBe(`/desktop/ai/operations/${input.operationId}`)
    expect(await f.identity.readGenerationOperation(saved!)).toEqual(result)
    expect(
      f.calls.filter((call) => call.path === `/desktop/ai/tasks/${input.taskId}/generations`)
    ).toHaveLength(1)
    await f.identity.shutdown()
  })
  it('binds a later prepared generation to the signed previous generation and recovers only its original receipt', async () => {
    const preparation = {
      generation: '2',
      predecessorClosureOperationId: randomUUID(),
      bindingId: randomUUID(),
      credentialId: randomUUID(),
      credentialDeliveryId: randomUUID(),
      credentialState: 'ISSUING',
      lease: {
        id: randomUUID(),
        sequence: '1',
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 300_000).toISOString()
      }
    }
    for (const changed of [
      null,
      {
        ...preparation,
        generation: '1',
        predecessorClosureOperationId: undefined
      },
      { ...preparation, generation: '3' },
      { ...preparation, predecessorClosureOperationId: undefined }
    ]) {
      const f = fixture({
        generationReceipt: {
          state: 'PREPARED',
          errorCode: null,
          httpStatus: 200,
          version: '5',
          preparation: changed ?? preparation
        }
      })
      f.identity.updateSession(f.current)
      const input: DesktopGenerationInput = {
        ...generationInput(),
        expectedVersion: '4',
        resumeFromGeneration: '1',
        selection: {
          modelId: '2',
          revision: '3',
          priceRevision: '4',
          policyEpoch: '5',
          catalogVersion: '6',
          capabilityDigest: 'a'.repeat(64)
        }
      }
      let saved: DesktopGenerationIntent | undefined
      const result = f.identity.prepareGeneration(input, async (intent) => {
        saved = intent
        expect(f.calls.filter((call) => call.path.includes('/generations'))).toHaveLength(0)
      })
      if (changed) await expect(result).rejects.toThrow()
      else {
        expect(await result).toMatchObject({
          state: 'PREPARED',
          preparation,
          runtimeQualified: false,
          executionAuthorized: false
        })
        expect(await f.identity.readGenerationOperation(saved!)).toMatchObject({
          state: 'PREPARED',
          preparation
        })
      }
      expect(
        f.calls.filter((call) => call.path === `/desktop/ai/tasks/${input.taskId}/generations`)
      ).toHaveLength(1)
      await f.identity.shutdown()
    }
  })
  it('rejects a generation challenge from another intent, identity, path or deadline without submitting a signed request', async () => {
    for (const changed of [
      { enterpriseId: randomUUID() },
      { sessionRef: randomUUID() },
      { operationId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { bodyHash: 'c'.repeat(64) },
      { keyFingerprint: 'c'.repeat(64) },
      { path: `/desktop/ai/tasks/${randomUUID()}/generations` },
      { expiresAt: new Date(now + 61_000).toISOString() }
    ]) {
      const f = fixture({ generationChallenge: changed })
      f.identity.updateSession(f.current)
      await expect(
        f.identity.prepareGeneration(generationInput(), async () => undefined)
      ).rejects.toThrow()
      expect(
        f.calls.filter(
          (call) => call.path.includes('/generations') && !call.path.endsWith('/challenges')
        )
      ).toHaveLength(0)
      await f.identity.shutdown()
    }
  })
  it('session change during durable intent storage prevents signing or requesting another control challenge', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    await expect(
      f.identity.prepareGeneration(generationInput(), async () => {
        f.identity.updateSession(null)
      })
    ).rejects.toThrow('identity changed')
    expect(f.calls.filter((call) => call.path.includes('/generations'))).toHaveLength(0)
    await f.identity.shutdown()
  })
  it('rejects foreign or privileged generation receipts without repeating the signed submission', async () => {
    for (const changed of [
      { executionAuthorized: true },
      { runtimeQualified: true },
      { sessionRef: randomUUID() },
      { bodyHash: 'c'.repeat(64) },
      { credential: 'private' }
    ]) {
      const f = fixture({ generationReceipt: changed })
      f.identity.updateSession(f.current)
      const input = generationInput()
      await expect(f.identity.prepareGeneration(input, async () => undefined)).rejects.toThrow()
      expect(
        f.calls.filter((call) => call.path === `/desktop/ai/tasks/${input.taskId}/generations`)
      ).toHaveLength(1)
      await f.identity.shutdown()
    }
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

describe('Main governance load feedback', () => {
  const status = {
    state: 'FAILED',
    authority: null,
    targets: [],
    blockedReasons: ['POLICY_LOAD_FAILED']
  }
  const owner = (
    f: ReturnType<typeof fixture>
  ): { enterpriseId: string; sessionRef: string; subjectId: string } => ({
    enterpriseId: f.current.enterpriseId,
    sessionRef: f.current.sessionRef,
    subjectId: f.current.user.id
  })
  it('waits for actual registration and signs only the closed owner-bound metadata with monotonic sequences', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    try {
      const first = await f.identity.reportGovernanceLoad(status, owner(f))
      const second = await f.identity.reportGovernanceLoad(status, owner(f))
      expect(first.sequence).toBe('1')
      expect(second.sequence).toBe('2')
      expect(f.calls.map((call) => call.path)).toEqual([
        '/desktop/ai/instances/challenges',
        '/desktop/ai/instances/registrations',
        governanceLoadFeedbackPath,
        governanceLoadFeedbackPath
      ])
      const report = f.calls.at(-1)!.body
      expect(JSON.stringify(report)).not.toContain(f.current.token)
      expect(Object.keys(report).sort()).toEqual([
        'executionInstanceId',
        'schemaVersion',
        'sequence',
        'signature',
        'status'
      ])
      expect(f.identity.currentProof?.runtimeQualified).toBe(false)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects injected fields, malformed loaded states and a different session before sending', async () => {
    const f = fixture()
    f.identity.updateSession(f.current)
    try {
      await expect(
        f.identity.reportGovernanceLoad({ ...status, body: 'private' }, owner(f))
      ).rejects.toThrow()
      await expect(
        f.identity.reportGovernanceLoad(
          { ...status, state: 'LOADED', blockedReasons: [] },
          owner(f)
        )
      ).rejects.toThrow()
      await expect(
        f.identity.reportGovernanceLoad(status, {
          ...owner(f),
          sessionRef: randomUUID()
        })
      ).rejects.toThrow()
      expect(f.calls.filter((call) => call.path === governanceLoadFeedbackPath)).toHaveLength(0)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('does not retry an authentication anomaly or accept a receipt for another body', async () => {
    for (const options of [
      { feedbackUnauthorized: true },
      { feedbackReceipt: { reportHash: 'a'.repeat(64) } },
      { feedbackReceipt: { currentLoadedAtReceipt: true } }
    ]) {
      const f = fixture(options)
      f.identity.updateSession(f.current)
      try {
        await expect(f.identity.reportGovernanceLoad(status, owner(f))).rejects.toThrow()
        expect(f.calls.filter((call) => call.path === governanceLoadFeedbackPath)).toHaveLength(1)
      } finally {
        await f.identity.shutdown()
      }
    }
  })
  it('supersedes a held old status without accepting its late receipt', async () => {
    const f = fixture({ holdFeedback: true })
    f.identity.updateSession(f.current)
    const first = f.identity.reportGovernanceLoad(status, owner(f))
    const rejected = expect(first).rejects.toThrow()
    await vi.waitFor(() =>
      expect(f.calls.filter((call) => call.path === governanceLoadFeedbackPath)).toHaveLength(1)
    )
    const second = f.identity.reportGovernanceLoad(
      { state: 'LOADING', authority: null, targets: [], blockedReasons: [] },
      owner(f)
    )
    await vi.waitFor(() =>
      expect(f.calls.filter((call) => call.path === governanceLoadFeedbackPath)).toHaveLength(2)
    )
    f.release()
    await rejected
    expect((await second).sequence).toBe('2')
    await f.identity.shutdown()
  })
  it('logout rejects a late receipt and cancels feedback waiting on registration', async () => {
    for (const options of [{ holdFeedback: true }, { hold: true }]) {
      const f = fixture(options)
      f.identity.updateSession(f.current)
      const promise = f.identity.reportGovernanceLoad(status, owner(f))
      const rejected = expect(promise).rejects.toThrow()
      await vi.waitFor(() => expect(f.calls.length).toBe(options.hold ? 1 : 3))
      f.identity.updateSession(null)
      f.release()
      await rejected
      expect(f.identity.currentProof).toBeUndefined()
      await f.identity.shutdown()
    }
  })
})

it('bounds feedback waiting on registration without cancelling account identity establishment', async () => {
  vi.useFakeTimers()
  const f = fixture({ hold: true })
  f.identity.updateSession(f.current)
  const owner = {
    enterpriseId: f.current.enterpriseId,
    sessionRef: f.current.sessionRef,
    subjectId: f.current.user.id
  }
  const operation = f.identity.reportGovernanceLoad(
    { state: 'LOADING', authority: null, targets: [], blockedReasons: [] },
    owner
  )
  const rejected = expect(operation).rejects.toThrow('Governance feedback interrupted')
  try {
    await vi.advanceTimersByTimeAsync(5001)
    await rejected
    expect(f.calls).toHaveLength(1)
    f.release()
    await vi.waitFor(() => expect(f.identity.currentProof).toBeDefined())
    expect(f.calls.filter((call) => call.path === governanceLoadFeedbackPath)).toHaveLength(0)
  } finally {
    f.release()
    await f.identity.shutdown()
    vi.useRealTimers()
  }
})

describe('Main original task deadline observation', () => {
  async function ready(
    change: Record<string, unknown> = {},
    serverAhead = 0
  ): Promise<{
    f: ReturnType<typeof fixture>
    task: ReturnType<typeof desktopTaskReceiptSchema.parse>
    prepared: ReturnType<typeof desktopGenerationReceiptSchema.parse>
    data: Record<string, unknown>
  }> {
    const data: Record<string, unknown> = {}
    const f = fixture({ deadline: data })
    f.identity.updateSession(f.current)
    await settle()
    const proof = f.identity.currentProof!
    const task = desktopTaskReceiptSchema.parse({
      schemaVersion: 1,
      taskId: randomUUID(),
      operationId: randomUUID(),
      clientTaskId: randomUUID(),
      nativeThreadId: 'original-thread',
      enterpriseId: f.current.enterpriseId,
      createdSessionRef: f.current.sessionRef,
      createdInstanceId: proof.executionInstanceId,
      version: '1',
      state: 'READY',
      runtimeQualified: false
    })
    const prepared = desktopGenerationReceiptSchema.parse({
      schemaVersion: 1,
      profile: 'DESKTOP_GENERATION_CREATE_V1',
      operationId: randomUUID(),
      taskId: task.taskId,
      enterpriseId: task.enterpriseId,
      sessionRef: f.current.sessionRef,
      executionInstanceId: proof.executionInstanceId,
      version: '2',
      expectedVersion: '1',
      nativeThreadId: task.nativeThreadId,
      bodyHash: 'b'.repeat(64),
      createdAt: new Date(now).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false,
      state: 'PREPARED',
      errorCode: null,
      httpStatus: 200,
      preparation: {
        generation: '1',
        bindingId: randomUUID(),
        credentialId: randomUUID(),
        credentialDeliveryId: randomUUID(),
        credentialState: 'ISSUING',
        lease: {
          id: randomUUID(),
          sequence: '1',
          issuedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 300_000).toISOString()
        }
      }
    })
    Object.assign(data, {
      schemaVersion: 1,
      profile: 'DESKTOP_TASK_EXECUTION_DEADLINE_V1',
      taskId: task.taskId,
      taskVersion: prepared.version,
      generation: '1',
      preparationOperationId: prepared.operationId,
      nativeThreadId: task.nativeThreadId,
      enterpriseId: task.enterpriseId,
      sessionRef: f.current.sessionRef,
      executionInstanceId: proof.executionInstanceId,
      observedAt: new Date(now + serverAhead).toISOString(),
      expiresAt: new Date(now + serverAhead + 5000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false,
      ...change
    })
    return { f, task, prepared, data }
  }
  it('retains original clock evidence and conservatively caps a slow local wall clock', async () => {
    const { f, task, prepared, data } = await ready({}, 3_600_000)
    try {
      expect(await f.identity.readTaskExecutionDeadline(task, prepared)).toEqual({
        original: data,
        localExpiresAt: new Date(now + 5000).toISOString()
      })
      expect(f.calls.filter((call) => call.path.endsWith('/execution-deadline'))).toEqual([
        {
          path: `/desktop/ai/tasks/${task.taskId}/execution-deadline`,
          method: 'GET',
          body: {}
        }
      ])
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each([
    { taskId: randomUUID() },
    { taskVersion: '3' },
    { generation: '2' },
    { preparationOperationId: randomUUID() },
    { nativeThreadId: 'other-thread' },
    { sessionRef: randomUUID() },
    { enterpriseId: randomUUID() },
    { executionInstanceId: randomUUID() },
    { runtimeQualified: true },
    { executionAuthorized: true },
    { extra: true },
    { expiresAt: new Date(now - 1).toISOString() },
    { taskVersion: '9223372036854775808' }
  ])('rejects stale, foreign, malformed or permission-bearing deadline %j', async (change) => {
    const { f, task, prepared } = await ready(change)
    try {
      await expect(f.identity.readTaskExecutionDeadline(task, prepared)).rejects.toThrow()
    } finally {
      await f.identity.shutdown()
    }
  })
  it('cannot read or adopt the old generation after logout', async () => {
    const { f, task, prepared } = await ready()
    f.identity.updateSession(null)
    await expect(f.identity.readTaskExecutionDeadline(task, prepared)).rejects.toThrow()
    expect(f.calls.filter((call) => call.path.endsWith('/execution-deadline'))).toEqual([])
    await f.identity.shutdown()
  })
})
