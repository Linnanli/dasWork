import { createHash, createPublicKey, randomUUID, verify, type KeyObject } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import type { PrivateSession } from '../auth/SessionStore'
import { ExecutionIdentity } from './ExecutionIdentity'
import {
  type DesktopCredentialReplacementInput,
  type DesktopCredentialReplacementIntent,
  type DesktopCredentialReplacementReceipt,
  type DesktopReplacementKeyInput,
  type DesktopReplacementKeyIntent
} from './DesktopCredentialReplacementProof'

type Json = Record<string, unknown>
type Kind = 'RENEW' | 'ISSUE' | 'CLAIM'
const epoch = Date.parse('2026-10-23T01:00:00Z')
const iso = (time: number): string => new Date(time).toISOString()
const response = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: 'ok', data }))
const identities: ExecutionIdentity[] = []
afterEach(async () => {
  await Promise.all(identities.splice(0).map((identity) => identity.shutdown()))
})

// Independent server-side canonicalization and payload construction from the Java contracts.
function digest(raw: Json, kind: Kind): string {
  return createHash('sha256')
    .update(
      JSON.stringify(
        kind === 'RENEW'
          ? {
              schemaVersion: 1,
              operationId: raw.operationId,
              taskId: raw.taskId,
              generation: raw.generation,
              preparationOperationId: raw.preparationOperationId,
              executionInstanceId: raw.executionInstanceId,
              expectedVersion: raw.expectedVersion,
              expectedLeaseSequence: raw.expectedLeaseSequence
            }
          : {
              schemaVersion: 1,
              operationId: raw.operationId,
              taskId: raw.taskId,
              generation: raw.generation,
              replacementOperationId: raw.replacementOperationId,
              executionInstanceId: raw.executionInstanceId,
              expectedVersion: raw.expectedVersion,
              expectedLeaseSequence: raw.expectedLeaseSequence,
              action: raw.action
            }
      ),
      'ascii'
    )
    .digest('hex')
}
function payload(raw: Json, requestId: unknown): Buffer {
  return Buffer.from(
    [
      raw.profile,
      'POST',
      raw.path,
      raw.bodyHash,
      raw.nonce,
      raw.issuedAt,
      raw.expiresAt,
      raw.enterpriseId,
      raw.sessionRef,
      raw.executionInstanceId,
      raw.keyFingerprint,
      raw.challengeId,
      requestId,
      ''
    ].join('\n'),
    'ascii'
  )
}
function session(): PrivateSession {
  return {
    baseUrl: 'https://enterprise.test',
    token: randomUUID(),
    sessionRef: randomUUID(),
    enterpriseId: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: iso(epoch + 3_600_000),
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
const renewalInput = (): DesktopCredentialReplacementInput => ({
  operationId: randomUUID(),
  taskId: randomUUID(),
  generation: '1',
  preparationOperationId: randomUUID(),
  expectedVersion: '3',
  expectedLeaseSequence: '1'
})
const keyInput = (
  source: DesktopCredentialReplacementReceipt,
  action: 'ISSUE' | 'CLAIM'
): DesktopReplacementKeyInput => ({
  operationId: randomUUID(),
  taskId: source.taskId,
  generation: source.generation,
  replacementOperationId: source.operationId,
  expectedVersion: source.expectedVersion,
  expectedLeaseSequence: '2',
  action
})

type Call = { path: string; method: string; body: Json }
type Fixture = {
  identity: ExecutionIdentity
  calls: Call[]
  receipts: Map<string, Json>
  advance(milliseconds: number): void
  current(): PrivateSession
  switchSession(): Promise<void>
  renew(): Promise<Readonly<DesktopCredentialReplacementReceipt>>
}
async function fixture(
  options: {
    challenge?: (raw: Json, kind: Kind) => Json
    receipt?: (raw: Json, kind: Kind) => Json
    beforeChallengeResponse?: (kind: Kind) => Promise<void>
    lost?: Kind[]
    materialFailure?: boolean
  } = {}
): Promise<Fixture> {
  let active = session(),
    clock = epoch,
    registration: Json,
    publicKey: KeyObject,
    proof: Json
  const calls: { path: string; method: string; body: Json }[] = []
  const challenges = new Map<string, Json>(),
    receipts = new Map<string, Json>()
  const candidateId = randomUUID(),
    deliveryId = randomUUID()
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname,
      body = JSON.parse(String(init?.body ?? '{}')) as Json
    calls.push({ path, method: init!.method!, body })
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${active.token}`)
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    if (path === '/desktop/ai/instances/challenges') {
      const bytes = Buffer.from(String(body.publicKey), 'base64'),
        challengeId = randomUUID()
      publicKey = createPublicKey({ key: bytes, type: 'spki', format: 'der' })
      registration = {
        schemaVersion: 1,
        profile: 'EXECUTION_PROOF_V1',
        method: 'POST',
        path: '/desktop/ai/instances/registrations',
        challengeId,
        requestId: body.requestId,
        executionInstanceId: randomUUID(),
        sessionRef: active.sessionRef,
        enterpriseId: active.enterpriseId,
        keyFingerprint: createHash('sha256').update(bytes).digest('hex'),
        nonce: 'a'.repeat(64),
        issuedAt: iso(clock),
        expiresAt: iso(clock + 60_000),
        bodyHash: createHash('sha256')
          .update(JSON.stringify({ schemaVersion: 1, challengeId }))
          .digest('hex')
      }
      return response(registration)
    }
    if (path === '/desktop/ai/instances/registrations') {
      expect(
        verify(
          null,
          payload(registration, registration.requestId),
          publicKey,
          Buffer.from(String(body.signature), 'base64')
        )
      ).toBe(true)
      proof = {
        schemaVersion: 1,
        executionInstanceId: registration.executionInstanceId,
        sessionRef: active.sessionRef,
        enterpriseId: active.enterpriseId,
        keyFingerprint: registration.keyFingerprint,
        registeredAt: iso(clock),
        expiresAt: active.expiresAt,
        proofStatus: 'VERIFIED',
        runtimeQualified: false
      }
      return response(proof)
    }
    if (init!.method === 'GET') {
      expect(init?.body).toBeUndefined()
      expect(
        /^\/desktop\/ai\/(credential-replacements|replacement-key-operations)\/[0-9a-f-]{36}$/.test(
          path
        )
      ).toBe(true)
      return response(receipts.get(path.slice(path.lastIndexOf('/') + 1)))
    }
    if (path.endsWith('/challenges')) {
      const kind: Kind = path.endsWith('/credential-replacement/challenges')
        ? 'RENEW'
        : (body.action as Kind)
      const basePath = path.slice(0, -11)
      let challenge: Json = {
        schemaVersion: 1,
        profile:
          kind === 'RENEW'
            ? 'DESKTOP_CREDENTIAL_REPLACEMENT_V1'
            : `DESKTOP_REPLACEMENT_KEY_${kind}_V1`,
        method: 'POST',
        path: kind === 'RENEW' ? basePath : `${basePath}:${kind.toLowerCase()}`,
        challengeId: randomUUID(),
        operationId: body.operationId,
        taskId: body.taskId,
        generation: body.generation,
        enterpriseId: active.enterpriseId,
        sessionRef: active.sessionRef,
        executionInstanceId: proof.executionInstanceId,
        keyFingerprint: proof.keyFingerprint,
        bodyHash: digest(body, kind),
        nonce: 'b'.repeat(64),
        issuedAt: iso(clock),
        expiresAt: iso(clock + 59_000),
        ...(kind === 'RENEW' ? {} : { action: kind })
      }
      challenge = options.challenge?.(challenge, kind) ?? challenge
      challenges.set(String(body.operationId), challenge)
      await options.beforeChallengeResponse?.(kind)
      return response(challenge)
    }
    const kind: Kind = path.endsWith('/credential-replacement')
      ? 'RENEW'
      : path.endsWith(':issue')
        ? 'ISSUE'
        : 'CLAIM'
    expect(Object.keys(body).sort()).toEqual(['challengeId', 'intent', 'signature'])
    const intent = body.intent as Json,
      challenge = challenges.get(String(intent.operationId))!
    expect(body.challengeId).toBe(challenge.challengeId)
    expect(path).toBe(challenge.path)
    expect(digest(intent, kind)).toBe(challenge.bodyHash)
    expect(
      verify(
        null,
        payload(challenge, intent.operationId),
        publicKey,
        Buffer.from(String(body.signature), 'base64')
      )
    ).toBe(true)
    let receipt: Json = {
      ...intent,
      profile: challenge.profile,
      enterpriseId: active.enterpriseId,
      sessionRef: active.sessionRef,
      bodyHash: challenge.bodyHash,
      createdAt: iso(clock),
      executionAuthorized: false,
      adoptionState: 'UNCONFIRMED',
      oldKeyRevocationState: 'NOT_REQUESTED',
      state: 'ACCEPTED',
      errorCode: null,
      httpStatus: 200,
      ...(kind === 'RENEW'
        ? {
            credential: {
              id: candidateId,
              deliveryId,
              replacesCredentialId: randomUUID(),
              preparedState: 'ISSUING'
            },
            lease: {
              id: randomUUID(),
              sequenceBefore: '1',
              sequenceAfter: '2',
              expiresAt: iso(epoch + 120_000)
            }
          }
        : {
            version: '3',
            credential: {
              id: candidateId,
              deliveryId,
              state: 'ACTIVE',
              version: '1',
              cleanupState: 'NOT_REQUESTED'
            }
          })
    }
    receipt = options.receipt?.(receipt, kind) ?? receipt
    receipts.set(String(intent.operationId), receipt)
    if (options.lost?.includes(kind)) throw new Error('Committed response lost')
    if (kind !== 'CLAIM') return response(receipt)
    const material = 'sk-fixture-only-0123456789abcdef',
      fingerprint = createHash('sha256').update(material).digest('hex')
    return new Response(
      JSON.stringify({
        code: 200,
        msg: 'OK',
        data: {
          schemaVersion: 1,
          operationId: intent.operationId,
          fingerprint,
          expiresAt: iso(epoch + 110_000),
          executionAuthorized: false,
          key: material
        }
      }),
      {
        headers: {
          'content-type': 'application/json',
          'cache-control': options.materialFailure ? 'max-age=10' : 'no-store',
          pragma: 'no-cache',
          'x-content-type-options': 'nosniff'
        }
      }
    )
  }) as typeof fetch
  const identity = new ExecutionIdentity({ allowLoopback: false, fetch: fetcher, now: () => clock })
  identities.push(identity)
  identity.updateSession(active)
  await new Promise((resolve) => setImmediate(resolve))
  expect(identity.currentProof).toBeDefined()
  return {
    identity,
    calls,
    receipts,
    advance: (milliseconds: number) => {
      clock += milliseconds
    },
    current: () => active,
    switchSession: async () => {
      active = { ...active, token: randomUUID(), sessionRef: randomUUID() }
      identity.updateSession(active)
      await new Promise((resolve) => setImmediate(resolve))
      expect(identity.currentProof).toBeDefined()
    },
    renew: () => identity.prepareCredentialReplacement(renewalInput(), async () => {})
  }
}
const effects = (f: Fixture): Call[] =>
  f.calls.filter((call) => !call.path.startsWith('/desktop/ai/instances/'))
const posts = (f: Fixture, suffix: string): Call[] =>
  effects(f).filter((call) => call.method === 'POST' && call.path.endsWith(suffix))

describe('ExecutionIdentity Main replacement API', () => {
  it('persists frozen intents before separate renewal and ISSUE signatures, with no adoption claim', async () => {
    const f = await fixture()
    const source = await f.identity.prepareCredentialReplacement(renewalInput(), async (intent) => {
      expect(effects(f)).toHaveLength(0)
      expect(Object.isFrozen(intent)).toBe(true)
      expect(intent.executionInstanceId).toBe(f.identity.currentProof!.executionInstanceId)
    })
    const input = keyInput(source, 'ISSUE')
    const receipt = await f.identity.issueReplacementKey(input, source, async (intent) => {
      expect(posts(f, '/replacement-key/challenges')).toHaveLength(0)
      expect(Object.isFrozen(intent)).toBe(true)
      expect(intent.replacementOperationId).toBe(source.operationId)
    })
    expect(receipt).toMatchObject({
      state: 'ACCEPTED',
      executionAuthorized: false,
      adoptionState: 'UNCONFIRMED',
      oldKeyRevocationState: 'NOT_REQUESTED'
    })
    expect(Object.isFrozen(source)).toBe(true)
    expect(posts(f, ':issue')).toHaveLength(1)
    expect(JSON.stringify(receipt)).not.toContain('sk-')
  })

  it.each(['RENEW', 'ISSUE'] as const)(
    'recovers lost %s response only by reading the original operation',
    async (kind) => {
      const f = await fixture({ lost: [kind] })
      const source = await f.renew()
      const input = keyInput(source, 'ISSUE')
      const receipt =
        kind === 'RENEW'
          ? source
          : await f.identity.issueReplacementKey(input, source, async () => {})
      const suffix = kind === 'RENEW' ? '/credential-replacement' : ':issue'
      expect(receipt.state).toBe('ACCEPTED')
      expect(posts(f, suffix)).toHaveLength(1)
      const last = effects(f).at(-1)!
      expect(last.method).toBe('GET')
      expect(last.path.endsWith(`/${receipt.operationId}`)).toBe(true)
    }
  )

  it.each(['RENEW', 'ISSUE'] as const)(
    'returns original %s refusal without changing the operation or retrying',
    async (kind) => {
      const f = await fixture({
        receipt: (raw, action) => {
          if (action !== kind) return raw
          const rest = Object.fromEntries(
            Object.entries(raw).filter(([name]) => !['credential', 'lease'].includes(name))
          )
          return {
            ...rest,
            state: 'REJECTED',
            errorCode: 'TASK_VERSION_CONFLICT',
            httpStatus: 409,
            ...(action === 'ISSUE' ? { version: '9' } : {})
          }
        }
      })
      const source = await f.renew()
      const receipt =
        kind === 'RENEW'
          ? source
          : await f.identity.issueReplacementKey(keyInput(source, 'ISSUE'), source, async () => {})
      expect(receipt).toMatchObject({ state: 'REJECTED', errorCode: 'TASK_VERSION_CONFLICT' })
      expect(effects(f).filter((call) => call.method === 'GET')).toHaveLength(0)
      expect(posts(f, kind === 'RENEW' ? '/credential-replacement' : ':issue')).toHaveLength(1)
    }
  )

  it.each([
    { operationId: randomUUID() },
    { taskId: randomUUID() },
    { generation: '2' },
    { enterpriseId: randomUUID() },
    { sessionRef: randomUUID() },
    { executionInstanceId: randomUUID() },
    { keyFingerprint: 'c'.repeat(64) },
    { bodyHash: 'd'.repeat(64) },
    { profile: 'DESKTOP_REPLACEMENT_KEY_ISSUE_V1' },
    { path: '/unapproved' },
    { expiresAt: iso(epoch - 1) },
    { issuedAt: iso(epoch + 6_000) },
    { expiresAt: iso(epoch + 61_000) },
    { key: 'material-is-not-challenge-metadata' }
  ])('rejects a changed renewal challenge before any signed effect: %j', async (change) => {
    const f = await fixture({ challenge: (raw) => ({ ...raw, ...change }) })
    await expect(f.renew()).rejects.toThrow()
    expect(effects(f)).toHaveLength(1)
    expect(posts(f, '/credential-replacement')).toHaveLength(0)
  })

  it.each(['action', 'profile', 'path'] as const)(
    'rejects a swapped ISSUE %s before signed effect',
    async (field) => {
      const f = await fixture({
        challenge: (raw, kind) =>
          kind === 'RENEW'
            ? raw
            : {
                ...raw,
                [field]:
                  field === 'action'
                    ? 'CLAIM'
                    : field === 'profile'
                      ? 'DESKTOP_REPLACEMENT_KEY_CLAIM_V1'
                      : String(raw.path).replace(':issue', ':claim')
              }
      })
      const source = await f.renew()
      await expect(
        f.identity.issueReplacementKey(keyInput(source, 'ISSUE'), source, async () => {})
      ).rejects.toThrow()
      expect(posts(f, ':issue')).toHaveLength(0)
    }
  )

  it('sends no challenge or effect when intent persistence fails or the caller is already cancelled', async () => {
    const f = await fixture()
    await expect(
      f.identity.prepareCredentialReplacement(renewalInput(), async () => {
        throw new Error('Disk unavailable')
      })
    ).rejects.toThrow('Disk unavailable')
    await expect(
      f.identity.prepareCredentialReplacement(renewalInput(), async () => {}, AbortSignal.abort())
    ).rejects.toThrow()
    expect(effects(f)).toHaveLength(0)
  })

  it('fails closed if logout or cancellation happens while persisting intent', async () => {
    const f = await fixture(),
      caller = new AbortController()
    await expect(
      f.identity.prepareCredentialReplacement(
        renewalInput(),
        async () => {
          caller.abort()
        },
        caller.signal
      )
    ).rejects.toThrow()
    await expect(
      f.identity.prepareCredentialReplacement(renewalInput(), async () => {
        f.identity.updateSession(null)
      })
    ).rejects.toThrow()
    expect(effects(f)).toHaveLength(0)
  })

  it('does not sign or recover metadata after logout during challenge delivery', async () => {
    let logout = (): void => {}
    const f = await fixture({
      beforeChallengeResponse: async () => {
        logout()
      }
    })
    logout = () => f.identity.updateSession(null)
    await expect(f.renew()).rejects.toThrow()
    expect(effects(f)).toHaveLength(1)
  })

  it('does not allow the journal callback to retarget a signed intent', async () => {
    const f = await fixture()
    await expect(
      f.identity.prepareCredentialReplacement(renewalInput(), async (intent) => {
        intent.taskId = randomUUID()
      })
    ).rejects.toThrow()
    expect(effects(f)).toHaveLength(0)
  })

  it.each([
    'replacementOperationId',
    'taskId',
    'generation',
    'expectedVersion',
    'expectedLeaseSequence'
  ] as const)(
    'rejects mismatched accepted renewal source field %s before any key challenge',
    async (field) => {
      const f = await fixture(),
        source = await f.renew(),
        input = keyInput(source, 'ISSUE')
      const changed = { ...input, [field]: field.endsWith('Id') ? randomUUID() : '9' }
      await expect(
        f.identity.issueReplacementKey(changed, source, async () => {})
      ).rejects.toThrow()
      expect(posts(f, '/replacement-key/challenges')).toHaveLength(0)
    }
  )

  it('rejects a prior session source, expired source, or expiry during persistence before key challenge', async () => {
    const f = await fixture(),
      source = await f.renew()
    await f.switchSession()
    await expect(
      f.identity.issueReplacementKey(keyInput(source, 'ISSUE'), source, async () => {})
    ).rejects.toThrow()
    const g = await fixture(),
      current = await g.renew()
    await expect(
      g.identity.issueReplacementKey(keyInput(current, 'ISSUE'), current, async () => {
        g.advance(120_000)
      })
    ).rejects.toThrow()
    await expect(
      g.identity.claimReplacementKey(
        keyInput(current, 'CLAIM'),
        current,
        async () => {},
        async () => {}
      )
    ).rejects.toThrow()
    expect(posts(f, '/replacement-key/challenges')).toHaveLength(0)
    expect(posts(g, '/replacement-key/challenges')).toHaveLength(0)
  })

  it.each(['id', 'deliveryId'] as const)(
    'rejects a retargeted candidate %s in an ISSUE receipt',
    async (field) => {
      const f = await fixture({
        receipt: (raw, kind) =>
          kind === 'RENEW'
            ? raw
            : { ...raw, credential: { ...(raw.credential as Json), [field]: randomUUID() } }
      })
      const source = await f.renew()
      await expect(
        f.identity.issueReplacementKey(keyInput(source, 'ISSUE'), source, async () => {})
      ).rejects.toThrow('retargeted')
      expect(posts(f, ':issue')).toHaveLength(1)
    }
  )

  it('permits a new owner session to read only the original renewal and ISSUE metadata', async () => {
    const f = await fixture()
    let renewal: DesktopCredentialReplacementIntent | undefined,
      key: DesktopReplacementKeyIntent | undefined
    const source = await f.identity.prepareCredentialReplacement(renewalInput(), async (intent) => {
      renewal = intent
    })
    const issued = await f.identity.issueReplacementKey(
      keyInput(source, 'ISSUE'),
      source,
      async (intent) => {
        key = intent
      }
    )
    await f.switchSession()
    expect(await f.identity.readCredentialReplacement(renewal!)).toEqual(source)
    expect(await f.identity.readReplacementKeyOperation(key!)).toEqual(issued)
    expect(posts(f, '/credential-replacement')).toHaveLength(1)
    expect(posts(f, ':issue')).toHaveLength(1)
    expect(
      effects(f)
        .slice(-2)
        .every((call) => call.method === 'GET')
    ).toBe(true)
  })

  it('delivers CLAIM bytes once, binds the accepted candidate receipt and clears material after use', async () => {
    const f = await fixture(),
      source = await f.renew(),
      input = keyInput(source, 'CLAIM')
    let borrowed: Uint8Array | undefined,
      consumed = 0
    const result = await f.identity.claimReplacementKey(
      input,
      source,
      async (intent) => {
        expect(intent.action).toBe('CLAIM')
        expect(posts(f, '/replacement-key/challenges')).toHaveLength(0)
      },
      async (metadata, material, signal, receipt) => {
        consumed++
        borrowed = material
        expect(signal.aborted).toBe(false)
        expect(createHash('sha256').update(material).digest('hex')).toBe(metadata.fingerprint)
        expect(receipt.state).toBe('ACCEPTED')
        if (receipt.state === 'ACCEPTED' && source.state === 'ACCEPTED')
          expect(receipt.credential.id).toBe(source.credential.id)
        expect(Object.isFrozen(receipt)).toBe(true)
      }
    )
    expect(result.delivery).toBe('CONSUMED')
    expect(consumed).toBe(1)
    expect(borrowed!.every((byte) => byte === 0)).toBe(true)
    expect(posts(f, ':claim')).toHaveLength(1)
    expect(JSON.stringify(result)).not.toContain('sk-')
  })

  it.each(['response-lost', 'callback-failed', 'bad-no-cache', 'expired-in-callback'] as const)(
    'never retries a CLAIM after %s',
    async (failure) => {
      const f = await fixture({
        lost: failure === 'response-lost' ? ['CLAIM'] : [],
        materialFailure: failure === 'bad-no-cache'
      })
      const source = await f.renew()
      let count = 0,
        borrowed: Uint8Array | undefined
      const result = await f.identity.claimReplacementKey(
        keyInput(source, 'CLAIM'),
        source,
        async () => {},
        async (_metadata, material) => {
          count++
          borrowed = material
          if (failure === 'expired-in-callback') f.advance(120_000)
          else throw new Error('Private channel did not acknowledge material')
        }
      )
      expect(result.delivery).toBe('UNCONFIRMED')
      expect(count).toBe(failure === 'callback-failed' || failure === 'expired-in-callback' ? 1 : 0)
      if (borrowed) expect(borrowed.every((byte) => byte === 0)).toBe(true)
      expect(posts(f, ':claim')).toHaveLength(1)
      expect(effects(f).at(-1)!.method).toBe('GET')
    }
  )

  it.each(['retargeted', 'revoked', 'cleanup', 'material-in-receipt'] as const)(
    'does not expose CLAIM bytes when metadata is %s',
    async (failure) => {
      const f = await fixture({
        receipt: (raw, kind) =>
          kind !== 'CLAIM'
            ? raw
            : {
                ...raw,
                ...(failure === 'material-in-receipt'
                  ? { key: 'unexpected' }
                  : {
                      credential: {
                        ...(raw.credential as Json),
                        ...(failure === 'retargeted'
                          ? { deliveryId: randomUUID() }
                          : failure === 'revoked'
                            ? { state: 'REVOKED' }
                            : { cleanupState: 'PENDING' })
                      }
                    })
              }
      })
      const source = await f.renew()
      let count = 0
      const attempt = f.identity.claimReplacementKey(
        keyInput(source, 'CLAIM'),
        source,
        async () => {},
        async () => {
          count++
        }
      )
      if (failure === 'retargeted' || failure === 'material-in-receipt')
        await expect(attempt).rejects.toThrow()
      else expect((await attempt).delivery).toBe('UNCONFIRMED')
      expect(count).toBe(0)
      expect(posts(f, ':claim')).toHaveLength(1)
    }
  )
})
