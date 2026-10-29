// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import { NativeDiagnosticService } from './NativeDiagnosticService'
import type { NativeDiagnosticSuiteRunner } from './NativeDiagnosticSuiteRunner'
import {
  initialNativeDiagnosticCases,
  type NativeDiagnosticSuiteRun
} from './NativeDiagnosticSuiteState'

type Fixture = {
  service: NativeDiagnosticService
  run: NativeDiagnosticSuiteRun
  runner: { run: ReturnType<typeof vi.fn<NativeDiagnosticSuiteRunner['run']>> }
  readSuite: ReturnType<typeof vi.fn<() => Promise<NativeDiagnosticSuiteRun | null>>>
  verifySession: ReturnType<typeof vi.fn<() => Promise<boolean>>>
  reporter: { submit: ReturnType<typeof vi.fn>; recover: ReturnType<typeof vi.fn> }
  original: PrivateSession
  session(value: PrivateSession | null): void
  stored(value: NativeDiagnosticSuiteRun | null): void
  context(): { signal: AbortSignal; requireCurrent(): void } | undefined
  finish(): void
}
function fixture(): Fixture {
  const now = Date.now()
  let session: PrivateSession | null = {
    baseUrl: 'https://management.example.test',
    token: 'private-session-token',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(now + 60_000).toISOString(),
    user: {
      id: '42',
      login: 'admin',
      name: 'Administrator',
      role: 'ENTERPRISE_ADMIN',
      state: 'ACTIVE',
      version: 1
    }
  }
  const original = structuredClone(session)
  const run: NativeDiagnosticSuiteRun = {
    schemaVersion: 1,
    config: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId: randomUUID(),
      checkId: randomUUID(),
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: 'b'.repeat(64),
      serviceId: 'fixture',
      gatewayId: 'fixture-gateway',
      inferenceBaseUrl: 'https://gateway.example.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    expiresAt: new Date(now + 120_000).toISOString(),
    startedAt: new Date(now).toISOString(),
    completedAt: null,
    nativeThreadId: 'private-native-thread',
    state: 'RUNNING',
    failureStage: null,
    runtimeClosed: false,
    upstreamSendCount: null,
    providerStopped: 'UNKNOWN',
    costState: 'NOT_EVALUATED',
    runtimeQualified: false,
    productionQualified: false,
    cases: initialNativeDiagnosticCases()
  }
  let stored: NativeDiagnosticSuiteRun | null = null
  let context: { signal: AbortSignal; requireCurrent(): void } | undefined
  let finish: () => void = () => undefined
  const readSuite = vi.fn(async () => stored && structuredClone(stored))
  const runner = {
    run: vi.fn(
      async (_operationId: string, next: { signal: AbortSignal; requireCurrent(): void }) => {
        context = next
        stored = structuredClone(run)
        await new Promise<void>((resolve) => {
          finish = resolve
          if (next.signal.aborted) resolve()
          else
            next.signal.addEventListener(
              'abort',
              () => {
                stored = {
                  ...run,
                  state: 'CANCELLED',
                  completedAt: new Date().toISOString(),
                  runtimeClosed: true
                }
                resolve()
              },
              { once: true }
            )
        })
        return stored!
      }
    )
  }
  const verifySession = vi.fn(async () => true)
  const reporter = { submit: vi.fn(), recover: vi.fn().mockResolvedValue(null) }
  const service = new NativeDiagnosticService({
    journal: { readSuite, readSuiteSubmission: vi.fn(async () => null) },
    reporter,
    runner,
    session: () => session,
    verifySession
  })
  return {
    service,
    run,
    runner,
    readSuite,
    verifySession,
    reporter,
    original,
    session: (value: PrivateSession | null) => {
      session = value
    },
    stored: (value: NativeDiagnosticSuiteRun | null) => {
      stored = value
    },
    context: () => context,
    finish: () => finish()
  }
}

describe('account-scoped native diagnostic service', () => {
  it('submits once after suite completion and refresh only reads the original receipt', async () => {
    const f = fixture()
    await f.service.execute('start', { operationId: f.run.config.operationId })
    await vi.waitFor(() => expect(f.runner.run).toHaveBeenCalledTimes(1))
    f.stored({
      ...f.run,
      state: 'FAILED',
      completedAt: new Date().toISOString(),
      runtimeClosed: true
    })
    f.finish()
    await vi.waitFor(() => expect(f.reporter.submit).toHaveBeenCalledTimes(1))
    await f.service.execute('read', { operationId: f.run.config.operationId })
    await f.service.execute('start', { operationId: f.run.config.operationId })
    expect(f.reporter.recover).toHaveBeenCalled()
    expect(f.runner.run).toHaveBeenCalledTimes(1)
    expect(f.reporter.submit).toHaveBeenCalledTimes(1)
    await f.service.shutdown()
  })
  it('projects an unresolved original submission separately from functional success', async () => {
    const f = fixture()
    f.stored({
      ...f.run,
      state: 'FAILED',
      completedAt: new Date().toISOString(),
      runtimeClosed: true
    })
    f.reporter.recover.mockResolvedValue({
      operationId: f.run.config.operationId,
      checkId: f.run.config.checkId,
      executionInstanceId: f.run.config.executionInstanceId,
      sessionRef: f.run.config.sessionRef,
      payloadSha256: 'a'.repeat(64),
      signatureHash: 'b'.repeat(64),
      receipt: null
    })
    const result = await f.service.execute('read', { operationId: f.run.config.operationId })
    expect(result).toMatchObject({
      ok: true,
      view: { state: 'FAILED', resultSubmission: 'UNKNOWN', productionQualified: false }
    })
    expect(f.runner.run).not.toHaveBeenCalled()
    expect(f.reporter.submit).not.toHaveBeenCalled()
    await f.service.shutdown()
  })

  it('starts one original job under concurrent requests and reads without replay', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    const replies = await Promise.all([
      f.service.execute('start', input),
      f.service.execute('start', input)
    ])
    expect(replies.every((result) => result.ok)).toBe(true)
    await vi.waitFor(() => expect(f.runner.run).toHaveBeenCalledOnce())
    expect(await f.service.execute('read', input)).toMatchObject({
      ok: true,
      view: { state: 'RUNNING' }
    })
    expect(f.runner.run).toHaveBeenCalledOnce()
    f.finish()
    await f.service.shutdown()
  })
  it('cancel waits for the owned runtime and exposes only public status', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    await f.service.execute('start', input)
    await vi.waitFor(() => expect(f.context()).toBeDefined())
    const response = await f.service.execute('cancel', input)
    expect(f.context()!.signal.aborted).toBe(true)
    expect(response).toMatchObject({
      ok: true,
      view: {
        state: 'CANCELLED',
        runtimeClosed: true,
        productionQualified: false,
        costState: 'NOT_EVALUATED',
        providerStopped: 'UNKNOWN'
      }
    })
    for (const privateValue of [
      f.original.token,
      f.run.config.inferenceBaseUrl,
      f.run.nativeThreadId!,
      f.run.config.proofKeyFingerprint,
      f.original.sessionRef
    ])
      expect(JSON.stringify(response)).not.toContain(privateValue)
    await f.service.execute('start', input)
    expect(f.runner.run).toHaveBeenCalledOnce()
  })
  it('retained running state requires recovery and never creates a replacement run', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    f.run.cases[0] = { ...f.run.cases[0], state: 'RUNNING', startedAt: f.run.startedAt }
    f.stored(f.run)
    expect(await f.service.execute('start', input)).toMatchObject({
      ok: true,
      view: {
        state: 'UNKNOWN',
        recoveryRequired: true,
        cases: expect.arrayContaining([
          { caseId: 'connection', state: 'UNKNOWN', reason: 'ORIGINAL_OUTCOME_UNKNOWN' }
        ])
      }
    })
    expect(f.runner.run).not.toHaveBeenCalled()
  })
  it('rejects another administrator or enterprise before reading, starting or cancelling a run', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    f.stored({ ...f.run, config: { ...f.run.config, subjectId: '99' } })
    for (const action of ['start', 'read', 'cancel'] as const)
      expect(await f.service.execute(action, input)).toMatchObject({
        ok: false,
        error: { code: 'FORBIDDEN' }
      })
    f.stored({ ...f.run, config: { ...f.run.config, enterpriseId: randomUUID() } })
    expect(await f.service.execute('read', input)).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' }
    })
    expect(f.runner.run).not.toHaveBeenCalled()
  })
  it.each(['EMPLOYEE', 'DEPARTMENT_ADMIN'] as const)(
    'rejects the %s role before contacting identity',
    async (role) => {
      const f = fixture()
      f.session({ ...f.original, user: { ...f.original.user, role } })
      expect(
        await f.service.execute('start', { operationId: f.run.config.operationId })
      ).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
      expect(f.verifySession).not.toHaveBeenCalled()
      expect(f.readSuite).not.toHaveBeenCalled()
    }
  )
  it('withholds a stale response when the account changes during verification', async () => {
    const f = fixture()
    f.verifySession.mockImplementationOnce(async () => {
      f.session({ ...f.original, sessionRef: randomUUID() })
      return true
    })
    expect(
      await f.service.execute('start', { operationId: f.run.config.operationId })
    ).toMatchObject({ ok: false })
    expect(f.readSuite).not.toHaveBeenCalled()
    expect(f.runner.run).not.toHaveBeenCalled()
  })
  it('revokes owned jobs synchronously on disposal and blocks later starts', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    await f.service.execute('start', input)
    await vi.waitFor(() => expect(f.context()).toBeDefined())
    f.service.revoke()
    expect(f.context()!.signal.aborted).toBe(true)
    expect(() => f.context()!.requireCurrent()).toThrow()
    await f.service.shutdown()
    expect(await f.service.execute('start', input)).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN' }
    })
    expect(f.runner.run).toHaveBeenCalledOnce()
  })
  it('rejects renderer configuration and sanitizes failures without starting work', async () => {
    const f = fixture(),
      input = { operationId: f.run.config.operationId }
    expect(await f.service.execute('start', { ...input, apiKey: 'sk-forged' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' }
    })
    expect(f.verifySession).not.toHaveBeenCalled()
    f.readSuite.mockRejectedValueOnce(new Error('private-session-token raw-key-value'))
    const response = await f.service.execute('read', input)
    expect(response).toMatchObject({ ok: false, error: { code: 'UNAVAILABLE' } })
    expect(JSON.stringify(response)).not.toContain('private-session-token')
    expect(f.runner.run).not.toHaveBeenCalled()
  })
})
