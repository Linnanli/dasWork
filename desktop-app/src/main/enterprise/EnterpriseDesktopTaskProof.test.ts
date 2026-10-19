import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { EnterpriseExecutionIdentity } from './EnterpriseExecutionIdentity'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'

const now = Date.parse('2026-10-13T06:00:00Z')
function fixture(
  options: {
    challenge?: Record<string, unknown>
    receipt?: Record<string, unknown>
    lostAck?: boolean
    hold?: 'challenge' | 'receipt'
  } = {}
): {
  session: PrivateEnterpriseSession
  identity: EnterpriseExecutionIdentity
  paths: string[]
  release(): void
} {
  const session: PrivateEnterpriseSession = {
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
      version: 1
    }
  }
  const instanceId = randomUUID(),
    paths: string[] = []
  let publicKey = '',
    instanceChallenge: Record<string, unknown>,
    taskChallenge: Record<string, unknown>,
    receipt: Record<string, unknown>
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const response = (data: unknown): Response =>
    new Response(JSON.stringify({ code: 200, msg: 'ok', data }))
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname,
      body = JSON.parse(String(init?.body ?? '{}'))
    paths.push(path)
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
    expect(init?.redirect).toBe('error')
    if (path === '/desktop/ai/instances/challenges') {
      publicKey = body.publicKey
      const challengeId = randomUUID()
      instanceChallenge = {
        schemaVersion: 1,
        profile: 'EXECUTION_PROOF_V1',
        method: 'POST',
        path: '/desktop/ai/instances/registrations',
        challengeId,
        requestId: body.requestId,
        executionInstanceId: instanceId,
        sessionRef: session.sessionRef,
        enterpriseId: session.enterpriseId,
        keyFingerprint: createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex'),
        nonce: 'a'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        bodyHash: createHash('sha256')
          .update(JSON.stringify({ schemaVersion: 1, challengeId }))
          .digest('hex')
      }
      return response(instanceChallenge)
    }
    if (path === '/desktop/ai/instances/registrations')
      return response({
        schemaVersion: 1,
        executionInstanceId: instanceId,
        sessionRef: session.sessionRef,
        enterpriseId: session.enterpriseId,
        keyFingerprint: instanceChallenge.keyFingerprint,
        registeredAt: new Date(now + 1).toISOString(),
        expiresAt: session.expiresAt,
        proofStatus: 'VERIFIED',
        runtimeQualified: false
      })
    if (path === '/desktop/ai/tasks/challenges') {
      taskChallenge = {
        schemaVersion: 1,
        profile: 'DESKTOP_TASK_CREATE_V1',
        method: 'POST',
        path: '/desktop/ai/tasks',
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: randomUUID(),
        executionInstanceId: instanceId,
        enterpriseId: session.enterpriseId,
        sessionRef: session.sessionRef,
        keyFingerprint: instanceChallenge.keyFingerprint,
        bodyHash: createHash('sha256')
          .update(
            JSON.stringify({
              schemaVersion: 1,
              operationId: body.operationId,
              executionInstanceId: instanceId,
              clientTaskId: body.clientTaskId,
              nativeThreadId: body.nativeThreadId
            })
          )
          .digest('hex'),
        nonce: 'b'.repeat(64),
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        ...options.challenge
      }
      if (options.hold === 'challenge') await held
      return response(taskChallenge)
    }
    if (path === '/desktop/ai/tasks') {
      const payload = [
        'DESKTOP_TASK_CREATE_V1',
        'POST',
        '/desktop/ai/tasks',
        taskChallenge.bodyHash,
        taskChallenge.nonce,
        taskChallenge.issuedAt,
        taskChallenge.expiresAt,
        session.enterpriseId,
        session.sessionRef,
        instanceId,
        instanceChallenge.keyFingerprint,
        taskChallenge.challengeId,
        body.operationId,
        ''
      ].join('\n')
      expect(
        verify(
          null,
          Buffer.from(payload, 'ascii'),
          createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' }),
          Buffer.from(body.signature, 'base64')
        )
      ).toBe(true)
      receipt = {
        schemaVersion: 1,
        taskId: taskChallenge.taskId,
        operationId: body.operationId,
        clientTaskId: body.clientTaskId,
        nativeThreadId: body.nativeThreadId,
        enterpriseId: session.enterpriseId,
        createdSessionRef: session.sessionRef,
        createdInstanceId: instanceId,
        version: '1',
        state: 'READY',
        runtimeQualified: false,
        ...options.receipt
      }
      if (options.hold === 'receipt') await held
      if (options.lostAck) throw new Error('Committed task acknowledgement lost')
      return response(receipt)
    }
    expect(path).toBe(`/desktop/ai/operations/${receipt.operationId}`)
    expect(init?.method).toBe('GET')
    return response(receipt)
  }) as unknown as typeof fetch
  return {
    session,
    identity: new EnterpriseExecutionIdentity({
      allowLoopback: false,
      now: () => now,
      fetch: fetcher
    }),
    paths,
    release
  }
}
const intent = (): { operationId: string; clientTaskId: string; nativeThreadId: string } => ({
  operationId: randomUUID(),
  clientTaskId: randomUUID(),
  nativeThreadId: 'fixture-thread-1'
})
describe('Main signed task metadata', () => {
  it('uses a separate server nonce and real process signature without producing an execution grant', async () => {
    const f = fixture()
    f.identity.updateSession(f.session)
    const input = intent(),
      receipt = await f.identity.createTask(input)
    expect(receipt).toMatchObject({ ...input, version: '1', runtimeQualified: false })
    expect(Object.isFrozen(receipt)).toBe(true)
    expect(f.paths).toEqual([
      '/desktop/ai/instances/challenges',
      '/desktop/ai/instances/registrations',
      '/desktop/ai/tasks/challenges',
      '/desktop/ai/tasks'
    ])
    await f.identity.shutdown()
  })
  it('queries the original operation after a lost acknowledgement without replaying the signature', async () => {
    const f = fixture({ lostAck: true })
    f.identity.updateSession(f.session)
    const input = intent()
    expect(await f.identity.createTask(input)).toMatchObject(input)
    expect(f.paths.filter((path) => path === '/desktop/ai/tasks')).toHaveLength(1)
    expect(f.paths.at(-1)).toBe(`/desktop/ai/operations/${input.operationId}`)
    await f.identity.shutdown()
  })
  it.each([
    { profile: 'EXECUTION_PROOF_V1' },
    { method: 'GET' },
    { path: '/desktop/ai/instances/registrations' },
    { bodyHash: 'c'.repeat(64) },
    { keyFingerprint: 'c'.repeat(64) },
    { enterpriseId: randomUUID() },
    { sessionRef: randomUUID() },
    { executionInstanceId: randomUUID() },
    { operationId: randomUUID() },
    { expiresAt: new Date(now).toISOString() },
    { expiresAt: new Date(now + 60_001).toISOString() },
    { issuedAt: new Date(now + 5001).toISOString() },
    { runtimeQualified: true }
  ])('does not sign an altered task challenge: %j', async (challenge) => {
    const f = fixture({ challenge })
    f.identity.updateSession(f.session)
    await expect(f.identity.createTask(intent())).rejects.toThrow()
    expect(f.paths).not.toContain('/desktop/ai/tasks')
    await f.identity.shutdown()
  })
  it.each([
    { taskId: randomUUID() },
    { operationId: randomUUID() },
    { clientTaskId: randomUUID() },
    { nativeThreadId: 'another-thread' },
    { enterpriseId: randomUUID() },
    { createdSessionRef: randomUUID() },
    { createdInstanceId: randomUUID() },
    { version: '2' },
    { state: 'RUNNING' },
    { runtimeQualified: true }
  ])('does not deliver a mismatched receipt: %j', async (receipt) => {
    const f = fixture({ receipt })
    f.identity.updateSession(f.session)
    await expect(f.identity.createTask(intent())).rejects.toThrow()
    await f.identity.shutdown()
  })
  it.each(['challenge', 'receipt'] as const)(
    'discards a late %s after account logout',
    async (hold) => {
      const f = fixture({ hold })
      f.identity.updateSession(f.session)
      const pending = f.identity.createTask(intent()),
        rejected = expect(pending).rejects.toThrow()
      await vi.waitFor(() =>
        expect(f.paths).toContain(
          hold === 'challenge' ? '/desktop/ai/tasks/challenges' : '/desktop/ai/tasks'
        )
      )
      f.identity.updateSession(null)
      f.release()
      await rejected
      if (hold === 'challenge') expect(f.paths).not.toContain('/desktop/ai/tasks')
      expect(f.paths.some((path) => path.includes('/operations/'))).toBe(false)
      await f.identity.shutdown()
    }
  )
  it('rejects missing identity and untrusted input before task traffic', async () => {
    const f = fixture()
    await expect(f.identity.createTask(intent())).rejects.toThrow()
    expect(f.paths).toHaveLength(0)
    await expect(f.identity.createTask({ ...intent(), nativeThreadId: '线程' })).rejects.toThrow()
    await expect(f.identity.createTask({ ...intent(), operationId: 'invalid' })).rejects.toThrow()
    expect(f.paths).toHaveLength(0)
    await f.identity.shutdown()
  })
})
