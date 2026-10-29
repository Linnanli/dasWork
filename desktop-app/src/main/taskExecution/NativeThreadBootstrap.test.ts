import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ExecutionIdentity, executionRegistrationBodyHash } from './ExecutionIdentity'
import { ThreadOwnerStore, type LocalThreadOwner } from './ThreadOwnerStore'
import {
  nativeThreadBootstrapConfigSchema,
  nativeThreadBootstrapConfigPath,
  type NativeThreadBootstrapIntent,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import type { PrivateSession } from '../auth/SessionStore'

const now = Date.parse('2026-10-16T14:30:00Z')
const reply = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'OK', data }))
async function fixture(
  options: {
    observed?: (config: NativeThreadBootstrapConfig) => unknown
    beforeReply?: () => Promise<void>
    proofExpiresAt?: number
    unavailable?: boolean
  } = {}
): Promise<{
  identity: ExecutionIdentity
  session: PrivateSession
  input: { creationOperationId: string; clientTaskId: string }
  prepare(
    persist?: (intent: NativeThreadBootstrapIntent) => Promise<void>
  ): Promise<Readonly<NativeThreadBootstrapConfig>>
  calls: { path: string; method: string }[]
  intents: NativeThreadBootstrapIntent[]
  setClock(value: number): void
}> {
  const session: PrivateSession = {
    baseUrl: 'https://enterprise.test',
    token: randomUUID(),
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    expiresAt: new Date(options.proofExpiresAt ?? now + 300_000).toISOString(),
    purpose: 'NORMAL',
    user: {
      id: '42',
      login: 'fixture',
      name: '员工',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 9
    }
  }
  const input = { creationOperationId: randomUUID(), clientTaskId: randomUUID() },
    calls: { path: string; method: string }[] = [],
    intents: NativeThreadBootstrapIntent[] = []
  let clock = now,
    challenge: Record<string, unknown>
  const identity = new ExecutionIdentity({
    allowLoopback: false,
    now: () => clock,
    fetch: async (url, init) => {
      const target = new URL(String(url)),
        path = target.pathname
      calls.push({ path, method: init!.method! })
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${session.token}`)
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
          expiresAt: new Date(Math.min(now + 60_000, Date.parse(session.expiresAt))).toISOString(),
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
      if (path !== '/desktop/ai/native-bootstrap-config') throw new Error('Unexpected route')
      expect(init?.body).toBeUndefined()
      expect(intents).toHaveLength(1)
      const intent = intents[0]
      if (intent.schemaVersion !== 2) throw new Error('Expected V2 bootstrap intent')
      expect(target.pathname + target.search).toBe(
        nativeThreadBootstrapConfigPath({
          schemaVersion: 2,
          creationOperationId: input.creationOperationId,
          clientTaskId: input.clientTaskId,
          executionInstanceId: intent.executionInstanceId
        })
      )
      const config: NativeThreadBootstrapConfig = {
        ...intent,
        profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V2',
        requestAdmissionProfile: 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2',
        authVersion: '3',
        serviceId: 'service-fixture',
        gatewayId: 'gateway-fixture',
        inferenceBaseUrl: 'https://inference.test/v1',
        providerId: 'daswork_enterprise',
        wireApi: 'responses',
        requiresOpenaiAuth: false,
        supportsWebsockets: false,
        requestMaxRetries: 0,
        streamMaxRetries: 0,
        requiresExplicitModelAtTurnStart: true,
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 60_000).toISOString(),
        runtimeQualified: false,
        executionAuthorized: false
      }
      await options.beforeReply?.()
      if (options.unavailable) throw new Error('Lost read response')
      return reply(options.observed?.(config) ?? config)
    }
  })
  identity.updateSession(session)
  for (let i = 0; i < 20 && !identity.currentProof; i++)
    await new Promise<void>((resolve) => setImmediate(resolve))
  expect(identity.currentProof).toBeDefined()
  return {
    identity,
    session,
    input,
    calls,
    intents,
    setClock: (value) => {
      clock = value
    },
    prepare: (persist = async () => undefined) =>
      identity.prepareNativeThreadBootstrap(input, async (intent) => {
        intents.push(structuredClone(intent))
        await persist(intent)
      })
  }
}

describe('Main native bootstrap configuration source', () => {
  it('retains its creation intent before a single fixed GET and grants no execution or credential', async () => {
    const f = await fixture()
    try {
      const config = await f.prepare()
      expect(Object.isFrozen(config)).toBe(true)
      expect(config.authVersion).toBe('3') // Actual server authentication version, not the user row's version 9.
      expect(config.executionAuthorized).toBe(false)
      expect(config.runtimeQualified).toBe(false)
      expect(config.inferenceBaseUrl).toBe('https://inference.test/v1')
      expect(f.calls.map((call) => call.method + ' ' + call.path)).toEqual([
        'POST /desktop/ai/instances/challenges',
        'POST /desktop/ai/instances/registrations',
        'GET /desktop/ai/native-bootstrap-config'
      ])
      for (const field of [
        'key',
        'masterKey',
        'adminOrigin',
        'command',
        'signature',
        'nativeThreadId',
        'modelId'
      ])
        expect(config).not.toHaveProperty(field)
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each(['missing', 'unknown', 'legacy-response', 'explicit-v1'] as const)(
    'requires explicit V2 protocol selection: %s',
    async (mode) => {
      const f = await fixture({
        observed: (config) => {
          const value = { ...config } as Record<string, unknown>
          if (mode === 'missing') delete value.requestAdmissionProfile
          if (mode === 'unknown') value.requestAdmissionProfile = 'caller-selected'
          if (mode === 'legacy-response') {
            value.schemaVersion = 1
            value.profile = 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1'
            delete value.requestAdmissionProfile
          }
          if (mode === 'explicit-v1') value.requestAdmissionProfile = 'NATIVE_REQUEST_HOLD_STORE_V1'
          return value
        }
      })
      try {
        if (mode === 'explicit-v1')
          expect(await f.prepare()).toMatchObject({
            schemaVersion: 2,
            requestAdmissionProfile: 'NATIVE_REQUEST_HOLD_STORE_V1'
          })
        else await expect(f.prepare()).rejects.toThrow()
        expect(
          f.calls.filter((call) => call.path === '/desktop/ai/native-bootstrap-config')
        ).toHaveLength(1)
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it('sends no configuration GET when intent persistence fails', async () => {
    const f = await fixture()
    try {
      await expect(
        f.prepare(async () => {
          throw new Error('Disk failure')
        })
      ).rejects.toThrow('Disk failure')
      expect(f.calls).toHaveLength(2)
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each([
    'creationOperationId',
    'clientTaskId',
    'enterpriseId',
    'sessionRef',
    'executionInstanceId',
    'proofKeyFingerprint',
    'subjectId'
  ] as const)('refuses a configuration that retargets %s', async (field) => {
    const f = await fixture({
      observed: (config) => ({
        ...config,
        [field]:
          field === 'subjectId'
            ? '43'
            : field === 'proofKeyFingerprint'
              ? 'b'.repeat(64)
              : randomUUID()
      })
    })
    try {
      await expect(f.prepare()).rejects.toThrow()
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each([
    'http://inference.test/v1',
    'https://user:secret@inference.test/v1',
    'https://inference.test/v1?x=1',
    'https://inference.test/v1#fragment',
    'https://inference.test/v1/',
    'https://inference.test/admin',
    'https://inference.test:443/v1',
    'https://INFERENCE.test/v1',
    'https://inference.test/%76%31'
  ])('refuses noncanonical or non-inference target %s', async (inferenceBaseUrl) => {
    const f = await fixture({ observed: (config) => ({ ...config, inferenceBaseUrl }) })
    try {
      await expect(f.prepare()).rejects.toThrow()
    } finally {
      await f.identity.shutdown()
    }
  })
  it.each([
    { executionAuthorized: true },
    { runtimeQualified: true },
    { wireApi: 'chat' },
    { providerId: 'personal' },
    { requiresExplicitModelAtTurnStart: false },
    { requestMaxRetries: 1 },
    { key: 'sk-forbidden-field' },
    { expiresAt: new Date(now - 1).toISOString() },
    { expiresAt: new Date(now + 60_001).toISOString() },
    {
      issuedAt: new Date(now + 6000).toISOString(),
      expiresAt: new Date(now + 66_000).toISOString()
    }
  ])(
    'rejects expanded authority, secret fields and invalid observation time %#',
    async (changes) => {
      const f = await fixture({ observed: (config) => ({ ...config, ...changes }) })
      try {
        await expect(f.prepare()).rejects.toThrow()
      } finally {
        await f.identity.shutdown()
      }
    }
  )
  it('rechecks current identity after persistence, before sending', async () => {
    const f = await fixture()
    try {
      await expect(f.prepare(async () => f.identity.updateSession(null))).rejects.toThrow()
      expect(f.calls).toHaveLength(2)
    } finally {
      await f.identity.shutdown()
    }
  })
  it('rejects logout or expiry during an in-flight GET and never repeats the read', async () => {
    let during: () => void = () => undefined
    const f = await fixture({ beforeReply: async () => during() })
    during = () => f.identity.updateSession(null)
    try {
      await expect(f.prepare()).rejects.toThrow()
      expect(f.calls).toHaveLength(3)
    } finally {
      await f.identity.shutdown()
    }
    const expired = await fixture({ beforeReply: async () => expired.setClock(now + 300_001) })
    try {
      await expect(expired.prepare()).rejects.toThrow()
      expect(expired.calls).toHaveLength(3)
    } finally {
      await expired.identity.shutdown()
    }
  })
  it('rejects an observation extending beyond the current Main proof', async () => {
    const f = await fixture({ proofExpiresAt: now + 30_000 })
    try {
      await expect(f.prepare()).rejects.toThrow()
    } finally {
      await f.identity.shutdown()
    }
  })
  it('retains only the original intent after an uncertain GET, without retries or native effects', async () => {
    const f = await fixture({ unavailable: true })
    try {
      await expect(f.prepare()).rejects.toThrow('Lost read response')
      expect(f.intents).toHaveLength(1)
      expect(f.calls).toHaveLength(3)
    } finally {
      await f.identity.shutdown()
    }
  })
})

describe('durable bootstrap creation ownership', () => {
  // Explicit unit codec; actual OS safeStorage remains a separate existing integration boundary.
  const secrets = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString()
  }
  async function withOwner(
    run: (
      store: ThreadOwnerStore,
      owner: LocalThreadOwner,
      f: Awaited<ReturnType<typeof fixture>>
    ) => Promise<void>
  ): Promise<void> {
    const root = await mkdtemp(join(tmpdir(), 'daswork-bootstrap-owner-')),
      f = await fixture()
    try {
      const store = new ThreadOwnerStore(root, secrets)
      const owner: LocalThreadOwner = {
        schemaVersion: 1,
        source: 'MAIN_NATIVE_THREAD_START_V1',
        enterpriseId: f.session.enterpriseId,
        subjectId: f.session.user.id,
        operationId: f.input.creationOperationId,
        clientTaskId: f.input.clientTaskId,
        nativeThreadId: null,
        receipt: null
      }
      await store.add(owner)
      await run(store, owner, f)
    } finally {
      await f.identity.shutdown()
      await rm(root, { recursive: true, force: true })
    }
  }
  it('durably retains intent before GET and configuration before associating a native thread', async () =>
    withOwner(async (store, owner, f) => {
      const config = await f.prepare(async (intent) => {
        owner.bootstrap = { intent, receipt: null }
        await store.update(owner)
      })
      expect((await store.read())[0].bootstrap?.receipt).toBeNull()
      owner.bootstrap!.receipt = nativeThreadBootstrapConfigSchema.parse(config)
      const premature = structuredClone(owner)
      premature.nativeThreadId = randomUUID()
      await expect(store.update(premature)).rejects.toThrow('before native thread creation')
      await store.update(owner)
      owner.nativeThreadId = randomUUID()
      await store.update(owner)
      expect((await store.read())[0]).toEqual(owner)
    }))
  it('cannot replace, remove or extend original bootstrap evidence', async () =>
    withOwner(async (store, owner, f) => {
      const config = await f.prepare(async (intent) => {
        owner.bootstrap = { intent, receipt: null }
        await store.update(owner)
      })
      owner.bootstrap!.receipt = nativeThreadBootstrapConfigSchema.parse(config)
      await store.update(owner)
      for (const kind of ['remove', 'intent', 'url', 'expiry'] as const) {
        const changed = structuredClone(owner)
        if (kind === 'remove') delete changed.bootstrap
        else if (kind === 'intent') changed.bootstrap!.intent.executionInstanceId = randomUUID()
        else if (kind === 'url')
          changed.bootstrap!.receipt!.inferenceBaseUrl = 'https://other.test/v1'
        else changed.bootstrap!.receipt!.expiresAt = new Date(now + 59_000).toISOString()
        await expect(store.update(changed)).rejects.toThrow('cannot be changed or removed')
        expect((await store.read())[0]).toEqual(owner)
      }
    }))
  it('cannot attach a new bootstrap to an existing native thread or foreign permanent owner', async () =>
    withOwner(async (store, owner, f) => {
      owner.nativeThreadId = randomUUID()
      await store.update(owner)
      await expect(
        f.prepare(async (intent) => {
          owner.bootstrap = { intent, receipt: null }
          await store.update(owner)
        })
      ).rejects.toThrow('after a native creation effect')
      expect((await store.read())[0].bootstrap).toBeUndefined()
      const fresh: LocalThreadOwner = {
        ...owner,
        nativeThreadId: null,
        operationId: randomUUID(),
        clientTaskId: randomUUID(),
        bootstrap: { intent: f.intents[0], receipt: null }
      }
      await expect(store.add(fresh)).rejects.toThrow()
    }))
})
