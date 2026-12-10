// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import type { NativeSessionThreadBootstrapConfig } from './NativeThreadBootstrap'
import {
  readNativeSessionBootstrap,
  NativeSessionBootstrapError
} from './NativeSessionBootstrapReader'

let session: PrivateSession, config: NativeSessionThreadBootstrapConfig
let input: { creationOperationId: string; clientTaskId: string }, controller: AbortController
const transport = vi.fn<typeof fetch>(),
  persist = vi.fn(),
  current = vi.fn()
const response = (data: unknown = config): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'OK', data }))
const read = (): ReturnType<typeof readNativeSessionBootstrap> =>
  readNativeSessionBootstrap(input, {
    session,
    signal: controller.signal,
    requireCurrent: current,
    persistIntent: persist,
    allowLoopback: false,
    fetch: transport
  })
beforeEach(() => {
  controller = new AbortController()
  input = { creationOperationId: randomUUID(), clientTaskId: randomUUID() }
  session = {
    baseUrl: 'https://enterprise.fixture.invalid',
    token: 'private-desktop-bearer',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    user: {
      id: '42',
      login: 'member',
      name: 'Member',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    },
    modelCredential: {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      key: `sk-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 86_401_000).toISOString()
    }
  }
  config = {
    ...input,
    schemaVersion: 3,
    profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
    credentialContract: 'LITELLM_SESSION_V1',
    requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
    enterpriseId: session.enterpriseId,
    subjectId: session.user.id,
    sessionRef: session.sessionRef,
    sessionExpiresAt: session.expiresAt,
    authVersion: '3',
    serviceId: 'unit',
    gatewayId: 'unit',
    inferenceBaseUrl: 'https://gateway.fixture.invalid/v1',
    providerId: 'daswork_enterprise',
    wireApi: 'responses',
    requiresOpenaiAuth: false,
    supportsWebsockets: false,
    requestMaxRetries: 0,
    streamMaxRetries: 0,
    requiresExplicitModelAtTurnStart: true,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 59_000).toISOString(),
    runtimeQualified: false,
    executionAuthorized: false
  }
  transport.mockReset().mockImplementation(async () => response())
  persist.mockReset().mockResolvedValue(undefined)
  current.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('Main session bootstrap read', () => {
  it('persists the original owner before one fixed V3 GET, without execution proof or Key', async () => {
    const result = await read()
    expect(result).toEqual(config)
    expect(Object.isFrozen(result)).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(persist.mock.invocationCallOrder[0]).toBeLessThan(transport.mock.invocationCallOrder[0])
    const intent = persist.mock.calls[0][0]
    expect(Object.isFrozen(intent)).toBe(true)
    expect(intent).toEqual({
      ...input,
      schemaVersion: 3,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      sessionExpiresAt: session.expiresAt
    })
    const [url, options] = transport.mock.calls[0]
    expect(url).toBe(
      'https://enterprise.fixture.invalid/desktop/ai/native-bootstrap-config?' +
        new URLSearchParams({ schemaVersion: '3', ...input })
    )
    expect(options).toMatchObject({
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${session.token}` }
    })
    expect(options).not.toHaveProperty('body')
    const nonSecret = JSON.stringify({ intent, result, url })
    expect(nonSecret).not.toContain(session.token)
    expect(nonSecret).not.toContain(
      session.modelCredential!.state === 'READY' ? session.modelCredential!.key : 'unreachable'
    )
    expect(nonSecret).not.toMatch(/executionInstanceId|proofKeyFingerprint|generation|maySend/)
  })
  it.each(['restricted', 'disabled', 'expired', 'aborted', 'http-origin', 'caller-authority'])(
    'rejects %s before persisting or reading',
    async (kind) => {
      if (kind === 'restricted') session.purpose = 'PASSWORD_CHANGE'
      if (kind === 'disabled') session.user.state = 'DISABLED'
      if (kind === 'expired') session.expiresAt = new Date(Date.now() - 1).toISOString()
      if (kind === 'aborted') controller.abort()
      if (kind === 'http-origin') session.baseUrl = 'http://enterprise.fixture.invalid'
      if (kind === 'caller-authority') Object.assign(input, { executionInstanceId: randomUUID() })
      await expect(read()).rejects.toBeInstanceOf(NativeSessionBootstrapError)
      expect(persist).not.toHaveBeenCalled()
      expect(transport).not.toHaveBeenCalled()
    }
  )
  it('does not read when durable intent storage fails', async () => {
    persist.mockRejectedValueOnce(new Error('disk failure'))
    await expect(read()).rejects.toMatchObject({ checkpoint: 'INTENT' })
    expect(transport).not.toHaveBeenCalled()
  })
  it('rejects a session changed while retaining the intent', async () => {
    persist.mockImplementationOnce(async () => controller.abort())
    await expect(read()).rejects.toMatchObject({ checkpoint: 'INTENT' })
    expect(transport).not.toHaveBeenCalled()
  })
  it.each([
    'enterpriseId',
    'subjectId',
    'sessionRef',
    'sessionExpiresAt',
    'creationOperationId',
    'clientTaskId'
  ])('rejects a response from another %s', async (field) => {
    Object.assign(config, {
      [field]:
        field === 'subjectId'
          ? '43'
          : field === 'sessionExpiresAt'
            ? new Date(Date.parse(session.expiresAt) + 1_000).toISOString()
            : randomUUID()
    })
    await expect(read()).rejects.toMatchObject({ checkpoint: 'CONFIGURATION_VALIDATION' })
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it.each([
    { schemaVersion: 2 },
    { profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V2' },
    { requestAdmissionProfile: 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2' },
    { executionInstanceId: 'old' },
    { proofKeyFingerprint: 'a'.repeat(64) },
    { key: 'private-response-key' },
    { executionAuthorized: true },
    { requestMaxRetries: 1 },
    { inferenceBaseUrl: 'http://gateway.fixture.invalid/v1' }
  ])('rejects a legacy, secret or sending policy without falling back: %j', async (changed) => {
    transport.mockImplementationOnce(async () => response({ ...config, ...changed }))
    await expect(read()).rejects.toMatchObject({ checkpoint: 'CONFIGURATION_VALIDATION' })
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it.each(['stale', 'future', 'after-session', 'over-60s'])(
    'rejects %s observation time',
    async (kind) => {
      if (kind === 'stale') {
        config.issuedAt = new Date(Date.now() - 60_000).toISOString()
        config.expiresAt = new Date(Date.now() - 1).toISOString()
      }
      if (kind === 'future') {
        config.issuedAt = new Date(Date.now() + 10_000).toISOString()
        config.expiresAt = new Date(Date.now() + 59_000).toISOString()
      }
      if (kind === 'after-session')
        config.expiresAt = new Date(Date.parse(session.expiresAt) + 1).toISOString()
      if (kind === 'over-60s')
        config.expiresAt = new Date(Date.parse(config.issuedAt) + 60_001).toISOString()
      await expect(read()).rejects.toMatchObject({ checkpoint: 'CONFIGURATION_VALIDATION' })
    }
  )
  it('rejects logout during the response body and cancels the original reader', async () => {
    const cancel = vi.fn()
    transport.mockImplementationOnce(
      async () =>
        new Response(
          new ReadableStream({
            pull(stream) {
              stream.enqueue(new TextEncoder().encode('{'))
              controller.abort()
            },
            cancel
          })
        )
    )
    await expect(read()).rejects.toMatchObject({ checkpoint: 'CONFIGURATION_READ' })
    expect(cancel).toHaveBeenCalled()
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it.each(['network', 'status', 'over-size', 'invalid-utf8', 'not-json', 'null-config'])(
    'classifies %s without leaking private data or retrying',
    async (kind) => {
      const secret = `${session.token}-private-server-message`
      if (kind === 'network') transport.mockRejectedValueOnce(new Error(secret))
      if (kind === 'status') transport.mockResolvedValueOnce(new Response(secret, { status: 503 }))
      if (kind === 'over-size') transport.mockResolvedValueOnce(new Response('x'.repeat(16_385)))
      if (kind === 'invalid-utf8')
        transport.mockResolvedValueOnce(new Response(new Uint8Array([0xff])))
      if (kind === 'not-json') transport.mockResolvedValueOnce(new Response(secret))
      if (kind === 'null-config') transport.mockResolvedValueOnce(response(null))
      const error = await read().catch((value) => value)
      expect(error).toBeInstanceOf(NativeSessionBootstrapError)
      expect(JSON.stringify(error)).not.toContain(session.token)
      expect(error.message).not.toContain(secret)
      expect(error).not.toHaveProperty('cause')
      expect(transport).toHaveBeenCalledTimes(1)
    }
  )
  it('allows a read observation while Key delivery is pending, without claiming readiness', async () => {
    session.modelCredential = { contract: 'LITELLM_SESSION_V1', state: 'PENDING', expiresAt: null }
    expect(await read()).toMatchObject({ runtimeQualified: false, executionAuthorized: false })
  })
})
