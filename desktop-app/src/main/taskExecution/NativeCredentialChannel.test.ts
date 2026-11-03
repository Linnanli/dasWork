// @vitest-environment node
import { spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createConnection, createServer, type Socket, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  NativeCredentialChannel,
  nativeCredentialHelperSha256,
  nativeCredentialShellEnvironmentPolicy,
  verifyNativeCredentialHelper
} from './NativeCredentialChannel'
import type { NativeThreadBootstrapIntent } from './NativeThreadBootstrap'
import type { CredentialClaimScope } from './TaskService'
import type { CredentialDeliveryMetadata } from './CredentialDelivery'
import type { CredentialReplacementDelivery } from './CredentialReplacementDelivery'
import {
  desktopCredentialReplacementBodyHash,
  desktopReplacementKeyBodyHash
} from './DesktopCredentialReplacementProof'

const helper = join(process.cwd(), 'resources/enterprise-native/credential-helper.mjs')
const profile = 'MAIN_NATIVE_CREDENTIAL_CHANNEL_V1'
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const channels: NativeCredentialChannel[] = []
const peers: Server[] = []
const sockets: Socket[] = []
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(channels.splice(0).map((channel) => channel.close()))
  for (const socket of sockets.splice(0)) socket.destroy()
  await Promise.all(
    peers.splice(0).map((server) => new Promise<void>((done) => server.close(() => done())))
  )
  await Promise.all(dirs.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})
async function fixture(): Promise<{
  channel: NativeCredentialChannel
  env: Record<string, string>
  scope: CredentialClaimScope
  material: Buffer
  metadata: CredentialDeliveryMetadata
  source: AbortController
  delivery: AbortController
  revoke(): void
  advance(ms: number): void
  invalidated(): number
}> {
  let current = true,
    clock = Date.now(),
    invalidations = 0
  const source = new AbortController(),
    delivery = new AbortController()
  const intent: NativeThreadBootstrapIntent = {
    schemaVersion: 1,
    profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
    creationOperationId: randomUUID(),
    clientTaskId: randomUUID(),
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    executionInstanceId: randomUUID(),
    proofKeyFingerprint: 'a'.repeat(64)
  }
  const channel = await NativeCredentialChannel.create({
    intent,
    authorityExpiresAt: new Date(clock + 120_000).toISOString(),
    signal: source.signal,
    now: () => clock,
    requireCurrent: () => {
      if (!current) throw new Error('Synthetic revoked authority')
    },
    onInvalidated: async () => {
      invalidations++
    }
  })
  channels.push(channel)
  const scope: CredentialClaimScope = {
    operationId: randomUUID(),
    enterpriseId: intent.enterpriseId,
    subjectId: intent.subjectId,
    sessionRef: intent.sessionRef,
    executionInstanceId: intent.executionInstanceId,
    taskId: randomUUID(),
    nativeThreadId: `native-${randomUUID()}`,
    generation: '1',
    bindingId: randomUUID(),
    credentialId: randomUUID(),
    deliveryId: randomUUID(),
    leaseId: randomUUID(),
    expiresAt: new Date(clock + 90_000).toISOString()
  }
  const material = Buffer.from(`sk-${randomUUID()}`),
    metadata: CredentialDeliveryMetadata = {
      schemaVersion: 1,
      operationId: scope.operationId,
      fingerprint: sha(material),
      expiresAt: new Date(clock + 60_000).toISOString(),
      executionAuthorized: false
    }
  channel.attachThread(scope.nativeThreadId)
  return {
    channel,
    env: channel.launchEnvironment(),
    scope,
    material,
    metadata,
    source,
    delivery,
    revoke: () => {
      current = false
    },
    advance: (ms) => {
      clock += ms
    },
    invalidated: () => invalidations
  }
}
function runHelper(
  env: Record<string, string>,
  arg = '--get'
): Promise<{ code: number | null; out: Buffer; error: string }> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [helper, arg], {
      env: { PATH: process.env.PATH, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const out: Buffer[] = [],
      errors: Buffer[] = []
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Synthetic helper exceeded deadline'))
    }, 5000)
    child.stdout.on('data', (part: Buffer) => out.push(part))
    child.stderr.on('data', (part: Buffer) => errors.push(part))
    child.once('error', reject)
    child.once('close', (code) => {
      clearTimeout(timer)
      done({ code, out: Buffer.concat(out), error: Buffer.concat(errors).toString() })
    })
  })
}
function clientMac(env: Record<string, string>, ...parts: string[]): string {
  const key = createHmac('sha256', Buffer.from(env.DASWORK_NATIVE_CREDENTIAL_KEY, 'hex'))
    .update('AUTH_V1')
    .digest()
  return createHmac('sha256', key)
    .update([profile, ...parts, ''].join('\n'), 'ascii')
    .digest('hex')
}
function raw(
  env: Record<string, string>,
  request: (hello: { c: string; n: string }) => string
): Promise<{ frames: string[]; sent: string }> {
  const descriptor = JSON.parse(env.DASWORK_NATIVE_CREDENTIAL_CHANNEL)
  return new Promise((done, reject) => {
    const socket = createConnection({ host: descriptor.host, port: descriptor.port })
    sockets.push(socket)
    let buffer = '',
      sent = ''
    const frames: string[] = []
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error('Raw fixture timeout'))
    }, 4000)
    socket.on('error', () => undefined)
    socket.on('data', (part) => {
      buffer += part.toString('ascii')
      while (buffer.includes('\n')) {
        const at = buffer.indexOf('\n'),
          frame = buffer.slice(0, at)
        buffer = buffer.slice(at + 1)
        frames.push(frame)
        if (frames.length === 1) {
          sent = request(JSON.parse(frame))
          socket.write(sent)
        }
      }
    })
    socket.on('close', () => {
      clearTimeout(timer)
      done({ frames, sent })
    })
  })
}
async function ready(f: Awaited<ReturnType<typeof fixture>>): Promise<void> {
  expect((await runHelper(f.env, '--probe')).out.toString()).toBe('READY\n')
  await f.channel.assertReady(f.scope, f.delivery.signal)
}
async function deliver(f: Awaited<ReturnType<typeof fixture>>): Promise<void> {
  await ready(f)
  await f.channel.consume(f.scope, f.metadata, f.material, f.delivery.signal)
}

type ReplacementFixture = {
  material: Buffer
  evidence: CredentialReplacementDelivery & {
    renewal: {
      receipt: Extract<
        NonNullable<CredentialReplacementDelivery['renewal']['receipt']>,
        { state: 'ACCEPTED' }
      >
    }
    claim: {
      receipt: Extract<
        NonNullable<CredentialReplacementDelivery['claim']['receipt']>,
        { state: 'ACCEPTED' }
      >
      delivery: CredentialDeliveryMetadata
    }
  }
}
function replacement(f: Awaited<ReturnType<typeof fixture>>): ReplacementFixture {
  const material = Buffer.from(`sk-${randomUUID()}`)
  const intent = {
    schemaVersion: 1 as const,
    operationId: randomUUID(),
    taskId: f.scope.taskId,
    generation: f.scope.generation,
    preparationOperationId: randomUUID(),
    executionInstanceId: f.scope.executionInstanceId,
    expectedVersion: '3',
    expectedLeaseSequence: '1'
  }
  const keyIntent = {
    schemaVersion: 1 as const,
    operationId: randomUUID(),
    taskId: intent.taskId,
    generation: intent.generation,
    replacementOperationId: intent.operationId,
    executionInstanceId: intent.executionInstanceId,
    expectedVersion: intent.expectedVersion,
    expectedLeaseSequence: '2',
    action: 'CLAIM' as const
  }
  const common = {
    schemaVersion: 1 as const,
    enterpriseId: f.scope.enterpriseId,
    taskId: f.scope.taskId,
    generation: f.scope.generation,
    sessionRef: f.scope.sessionRef,
    executionInstanceId: f.scope.executionInstanceId,
    expectedVersion: '3',
    createdAt: new Date().toISOString(),
    state: 'ACCEPTED' as const,
    errorCode: null,
    httpStatus: 200 as const,
    executionAuthorized: false as const,
    adoptionState: 'UNCONFIRMED' as const,
    oldKeyRevocationState: 'NOT_REQUESTED' as const
  }
  const credentialId = randomUUID(),
    deliveryId = randomUUID()
  const evidence = {
    renewal: {
      intent,
      sessionRef: f.scope.sessionRef,
      receipt: {
        ...common,
        profile: 'DESKTOP_CREDENTIAL_REPLACEMENT_V1' as const,
        operationId: intent.operationId,
        preparationOperationId: intent.preparationOperationId,
        expectedLeaseSequence: '1',
        bodyHash: desktopCredentialReplacementBodyHash(intent),
        credential: {
          id: credentialId,
          deliveryId,
          replacesCredentialId: f.scope.credentialId,
          preparedState: 'ISSUING' as const
        },
        lease: {
          id: f.scope.leaseId,
          sequenceBefore: '1',
          sequenceAfter: '2',
          expiresAt: new Date(Date.parse(f.scope.expiresAt) + 20_000).toISOString()
        }
      }
    },
    claim: {
      intent: keyIntent,
      sessionRef: f.scope.sessionRef,
      receipt: {
        ...common,
        profile: 'DESKTOP_REPLACEMENT_KEY_CLAIM_V1' as const,
        operationId: keyIntent.operationId,
        replacementOperationId: intent.operationId,
        action: 'CLAIM' as const,
        expectedLeaseSequence: '2',
        bodyHash: desktopReplacementKeyBodyHash(keyIntent),
        version: '3',
        credential: {
          id: credentialId,
          deliveryId,
          state: 'ACTIVE' as const,
          version: '3',
          cleanupState: 'NOT_REQUESTED' as const
        }
      },
      materialState: 'CONSUMING' as const,
      delivery: {
        ...f.metadata,
        operationId: keyIntent.operationId,
        fingerprint: sha(material),
        expiresAt: new Date(Date.parse(f.metadata.expiresAt) + 45_000).toISOString()
      }
    }
  } satisfies CredentialReplacementDelivery
  return { evidence, material }
}

describe('Main candidate credential delivery', () => {
  it('atomically replaces RAM material for the same owner and erases the retired private copy', async () => {
    const f = await fixture()
    await deliver(f)
    const candidate = replacement(f),
      retired = Reflect.get(f.channel, 'material') as Buffer
    const before = structuredClone(candidate.evidence)
    const scope = await f.channel.replace(
      f.scope,
      candidate.evidence,
      candidate.material,
      f.delivery.signal
    )
    expect(scope).toEqual({
      ...f.scope,
      operationId: candidate.evidence.claim.intent.operationId,
      credentialId: candidate.evidence.renewal.receipt.credential.id,
      deliveryId: candidate.evidence.renewal.receipt.credential.deliveryId,
      expiresAt: candidate.evidence.claim.delivery.expiresAt
    })
    expect(retired.every((value) => value === 0)).toBe(true)
    const expected = Buffer.from(candidate.material)
    candidate.material.fill(0)
    const reply = await runHelper(f.env)
    expect(reply.code).toBe(0)
    expect(reply.out.equals(expected)).toBe(true)
    expect(reply.out.equals(f.material)).toBe(false)
    await f.channel.assertReady(scope, f.delivery.signal)
    await expect(f.channel.assertReady(f.scope, f.delivery.signal)).rejects.toThrow()
    expect(candidate.evidence).toEqual(before)
    expect(candidate.evidence.renewal.receipt.adoptionState).toBe('UNCONFIRMED')
  })
  it('rejects a second consumption of the original claim without disturbing the installed candidate', async () => {
    const f = await fixture()
    await deliver(f)
    const candidate = replacement(f)
    await f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
    await expect(
      f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
    ).rejects.toThrow()
    expect((await runHelper(f.env)).out.equals(candidate.material)).toBe(true)
  })
  it('lets the original execution owner invalidate the entire channel after replacement', async () => {
    const f = await fixture()
    await deliver(f)
    const candidate = replacement(f)
    await f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
    await expect(f.channel.invalidate({ ...f.scope, taskId: randomUUID() })).rejects.toThrow()
    await f.channel.invalidate(f.scope)
    expect(f.invalidated()).toBe(1)
    expect((await runHelper(f.env)).out.length).toBe(0)
  })
  it('uses the new material deadline but retains the original creation authority ceiling', async () => {
    const f = await fixture()
    await deliver(f)
    const candidate = replacement(f)
    candidate.evidence.renewal.receipt.lease.expiresAt = new Date(
      Date.parse(f.scope.expiresAt) + 180_000
    ).toISOString()
    candidate.evidence.claim.delivery.expiresAt = candidate.evidence.renewal.receipt.lease.expiresAt
    const scope = await f.channel.replace(
      f.scope,
      candidate.evidence,
      candidate.material,
      f.delivery.signal
    )
    expect(Date.parse(scope.expiresAt) - Date.parse(f.scope.expiresAt)).toBe(30_000)
    f.advance(90_001)
    expect((await runHelper(f.env)).out.equals(candidate.material)).toBe(true)
    f.advance(30_000)
    expect((await runHelper(f.env)).out.length).toBe(0)
  })
  it('replaces the prior expiry timer without treating a delivery timeout as cache revocation', async () => {
    const f = await fixture()
    await ready(f)
    await f.channel.consume(
      f.scope,
      {
        ...f.metadata,
        expiresAt: new Date(Date.parse(f.metadata.expiresAt) - 59_000).toISOString()
      },
      f.material,
      f.delivery.signal
    )
    const candidate = replacement(f)
    await f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
    f.delivery.abort()
    await new Promise<void>((resolve) => setTimeout(resolve, 1100))
    expect(f.invalidated()).toBe(0)
    expect((await runHelper(f.env)).out.equals(candidate.material)).toBe(true)
  })
  it.each([
    [
      'different predecessor',
      (c) => {
        c.evidence.renewal.receipt.credential.replacesCredentialId = randomUUID()
      }
    ],
    [
      'different lease',
      (c) => {
        c.evidence.renewal.receipt.lease.id = randomUUID()
      }
    ],
    [
      'different candidate',
      (c) => {
        c.evidence.claim.receipt.credential.id = randomUUID()
      }
    ],
    [
      'different delivery',
      (c) => {
        c.evidence.claim.receipt.credential.deliveryId = randomUUID()
      }
    ],
    [
      'different session',
      (c) => {
        c.evidence.claim.receipt.sessionRef = randomUUID()
      }
    ],
    [
      'different task',
      (c) => {
        c.evidence.claim.receipt.taskId = randomUUID()
      }
    ],
    [
      'different enterprise',
      (c) => {
        c.evidence.claim.receipt.enterpriseId = randomUUID()
      }
    ],
    [
      'different instance',
      (c) => {
        c.evidence.claim.receipt.executionInstanceId = randomUUID()
      }
    ],
    [
      'different generation',
      (c) => {
        c.evidence.claim.receipt.generation = '2'
      }
    ],
    [
      'corrupt renewal digest',
      (c) => {
        c.evidence.renewal.receipt.bodyHash = 'f'.repeat(64)
      }
    ],
    [
      'corrupt claim digest',
      (c) => {
        c.evidence.claim.receipt.bodyHash = 'f'.repeat(64)
      }
    ],
    [
      'different sequence',
      (c) => {
        c.evidence.claim.receipt.expectedLeaseSequence = '3'
      }
    ],
    [
      'different version',
      (c) => {
        c.evidence.claim.receipt.version = '4'
      }
    ],
    [
      'not durably consuming',
      (c) => {
        Object.assign(c.evidence.claim, { materialState: 'UNCONFIRMED' })
      }
    ],
    [
      'already consumed',
      (c) => {
        Object.assign(c.evidence.claim, { materialState: 'CONSUMED' })
      }
    ],
    [
      'cleanup required',
      (c) => {
        Object.assign(c.evidence.claim.receipt.credential, { cleanupState: 'PENDING' })
      }
    ],
    [
      'inactive candidate',
      (c) => {
        Object.assign(c.evidence.claim.receipt.credential, { state: 'REVOKED' })
      }
    ],
    [
      'expired material',
      (c) => {
        c.evidence.claim.delivery.expiresAt = '2000-01-01T00:00:00.000Z'
      }
    ],
    [
      'invalid material',
      (c) => {
        c.material.fill(45)
      }
    ],
    [
      'same material',
      (c, f) => {
        c.material = Buffer.from(f.material)
        c.evidence.claim.delivery.fingerprint = f.metadata.fingerprint
      }
    ]
  ] satisfies Array<
    [
      string,
      (candidate: ReturnType<typeof replacement>, f: Awaited<ReturnType<typeof fixture>>) => void
    ]
  >)('rejects %s and retains the original material', async (_kind, mutate) => {
    const f = await fixture()
    await deliver(f)
    const candidate = replacement(f)
    mutate(candidate, f)
    await expect(
      f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
    ).rejects.toThrow()
    expect((await runHelper(f.env)).out.equals(f.material)).toBe(true)
  })
  it.each(['aborted delivery', 'revoked source', 'expired original', 'unbound original'] as const)(
    'does not publish a candidate after %s',
    async (kind) => {
      const f = await fixture()
      if (kind !== 'unbound original') await deliver(f)
      const candidate = replacement(f)
      if (kind === 'aborted delivery') f.delivery.abort()
      if (kind === 'revoked source') f.revoke()
      if (kind === 'expired original') f.advance(60_001)
      await expect(
        f.channel.replace(f.scope, candidate.evidence, candidate.material, f.delivery.signal)
      ).rejects.toThrow()
      expect((await runHelper(f.env)).out.equals(candidate.material)).toBe(false)
    }
  )
})

describe('Main private native credential recipient', () => {
  it('authenticates the actual helper before permitting a claim; no Key is returned before delivery', async () => {
    const f = await fixture()
    await expect(f.channel.assertReady(f.scope, f.delivery.signal)).rejects.toThrow()
    const empty = await runHelper(f.env)
    expect(empty).toEqual({
      code: 1,
      out: Buffer.alloc(0),
      error: 'Native credential unavailable\n'
    })
    await f.channel.assertReady(f.scope, f.delivery.signal)
  })
  it('delivers exactly the claimed bytes and reuses only the same RAM credential for native cache refresh', async () => {
    const f = await fixture()
    await deliver(f)
    const first = await runHelper(f.env),
      second = await runHelper(f.env)
    expect(first.code).toBe(0)
    expect(first.error).toBe('')
    expect(first.out.equals(f.material)).toBe(true)
    expect(second.out.equals(f.material)).toBe(true)
    await expect(
      f.channel.consume(f.scope, f.metadata, f.material, f.delivery.signal)
    ).rejects.toThrow()
    f.material.fill(0)
    expect((await runHelper(f.env)).out.equals(first.out)).toBe(true)
  })
  it('does not mistake the delivery request timeout for native cache lifetime', async () => {
    const f = await fixture()
    await deliver(f)
    f.delivery.abort()
    expect((await runHelper(f.env)).out.equals(f.material)).toBe(true)
    expect(f.invalidated()).toBe(0)
    await f.channel.invalidate(f.scope)
    expect(f.invalidated()).toBe(1)
    expect((await runHelper(f.env)).code).toBe(1)
  })
  it('closes and invokes its native-cache owner exactly once on original source logout', async () => {
    const f = await fixture()
    await deliver(f)
    f.source.abort()
    await f.channel.close()
    await f.channel.close()
    expect(f.invalidated()).toBe(1)
    expect((await runHelper(f.env)).out.length).toBe(0)
    expect(() => f.channel.launchEnvironment()).toThrow()
  })
  it('closes the cache owner when live business authority is revoked', async () => {
    const f = await fixture()
    await deliver(f)
    f.revoke()
    expect((await runHelper(f.env)).code).toBe(1)
    await f.channel.close()
    expect(f.invalidated()).toBe(1)
  })
  it.each([
    'enterpriseId',
    'subjectId',
    'sessionRef',
    'executionInstanceId',
    'nativeThreadId'
  ] as const)('rejects foreign %s before claim', async (field) => {
    const f = await fixture()
    await ready(f)
    const bad = { ...f.scope, [field]: field === 'subjectId' ? '43' : randomUUID() }
    await expect(f.channel.assertReady(bad, f.delivery.signal)).rejects.toThrow()
    expect((await runHelper(f.env)).code).toBe(1)
  })
  it.each([
    'operationId',
    'taskId',
    'generation',
    'bindingId',
    'credentialId',
    'deliveryId',
    'leaseId',
    'expiresAt'
  ] as const)('cannot retarget an original claim %s', async (field) => {
    const f = await fixture()
    await ready(f)
    const bad = {
      ...f.scope,
      [field]:
        field === 'generation'
          ? '2'
          : field === 'expiresAt'
            ? new Date(Date.now() + 80_000).toISOString()
            : randomUUID()
    }
    await expect(f.channel.assertReady(bad, f.delivery.signal)).rejects.toThrow()
    await expect(f.channel.invalidate(bad)).rejects.toThrow()
    await f.channel.consume(f.scope, f.metadata, f.material, f.delivery.signal)
    expect((await runHelper(f.env)).code).toBe(0)
  })
  it('requires the actual attached native thread and never allows replacement', async () => {
    const f = await fixture()
    f.channel.attachThread(f.scope.nativeThreadId)
    expect(() => f.channel.attachThread(randomUUID())).toThrow()
  })
  it.each([
    'wrong-fingerprint',
    'wrong-operation',
    'expired',
    'too-long',
    'wrong-bytes',
    'secret-field'
  ] as const)('rejects malformed delivery %s without publishing material', async (kind) => {
    const f = await fixture()
    await ready(f)
    const metadata = {
      ...f.metadata,
      ...(kind === 'wrong-fingerprint'
        ? { fingerprint: 'a'.repeat(64) }
        : kind === 'wrong-operation'
          ? { operationId: randomUUID() }
          : kind === 'expired'
            ? { expiresAt: new Date(Date.parse(f.metadata.expiresAt) - 60_001).toISOString() }
            : kind === 'too-long'
              ? { expiresAt: new Date(Date.now() + 301_000).toISOString() }
              : kind === 'secret-field'
                ? { key: 'synthetic-unknown' }
                : {})
    }
    const bytes = kind === 'wrong-bytes' ? Buffer.from('not-valid-material!') : f.material
    await expect(f.channel.consume(f.scope, metadata, bytes, f.delivery.signal)).rejects.toThrow()
    expect((await runHelper(f.env)).out.length).toBe(0)
  })
  it('refuses expiry extension and expired source before a listener can be used', async () => {
    for (const seconds of [-1, 8 * 3600 + 1]) {
      const f = await fixture()
      await expect(
        NativeCredentialChannel.create({
          intent: {
            schemaVersion: 1,
            profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
            creationOperationId: randomUUID(),
            clientTaskId: randomUUID(),
            enterpriseId: f.scope.enterpriseId,
            subjectId: f.scope.subjectId,
            sessionRef: f.scope.sessionRef,
            executionInstanceId: f.scope.executionInstanceId,
            proofKeyFingerprint: 'a'.repeat(64)
          },
          authorityExpiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
          signal: f.source.signal,
          requireCurrent: () => undefined,
          onInvalidated: async () => undefined
        })
      ).rejects.toThrow()
    }
  })
  it('denies material after its original expiry even before a scheduled timer runs', async () => {
    const f = await fixture()
    await deliver(f)
    f.advance(60_001)
    expect((await runHelper(f.env)).code).toBe(1)
  })
  it('invokes the native cache owner when the original Key timer expires without a further request', async () => {
    const f = await fixture()
    await ready(f)
    await f.channel.consume(
      f.scope,
      {
        ...f.metadata,
        // Issue after the real helper handshake; a slow probe must not consume this fixture's TTL.
        expiresAt: new Date(Date.now() + 200).toISOString()
      },
      f.material,
      f.delivery.signal
    )
    await vi.waitFor(() => expect(f.invalidated()).toBe(1), { timeout: 1500 })
    expect((await runHelper(f.env)).code).toBe(1)
  })
  it('prevents cross-creation bearer-cache mixing and rejects the wrong channel secret', async () => {
    const a = await fixture(),
      b = await fixture()
    await deliver(a)
    await deliver(b)
    const bad = await runHelper({
      ...b.env,
      DASWORK_NATIVE_CREDENTIAL_KEY: a.env.DASWORK_NATIVE_CREDENTIAL_KEY
    })
    expect(bad.out.length).toBe(0)
    expect(bad.code).toBe(1)
    expect((await runHelper(a.env)).out.equals(a.material)).toBe(true)
    expect((await runHelper(b.env)).out.equals(b.material)).toBe(true)
  })
  it('rejects replay of an authenticated request on a fresh server challenge', async () => {
    const f = await fixture()
    const first = await raw(f.env, (hello) => {
      const n = randomBytes(32).toString('hex')
      return (
        JSON.stringify({
          v: 1,
          c: hello.c,
          n,
          purpose: 'PROBE',
          m: clientMac(f.env, 'REQUEST', hello.c, hello.n, n, 'PROBE')
        }) + '\n'
      )
    })
    expect(first.frames.length).toBe(2)
    const replay = await raw(f.env, () => first.sent)
    expect(replay.frames.length).toBe(1)
  })
  it.each(['wrong-mac', 'extra-field', 'multiple-frames', 'oversize', 'high-bit-alias'] as const)(
    'rejects malformed wire request %s',
    async (kind) => {
      const f = await fixture()
      const result = await raw(f.env, (hello) => {
        const n = randomBytes(32).toString('hex')
        const value = {
          v: 1,
          c: hello.c,
          n,
          purpose: 'GET',
          m: clientMac(f.env, 'REQUEST', hello.c, hello.n, n, 'GET')
        }
        if (kind === 'wrong-mac') value.m = '0'.repeat(64)
        if (kind === 'oversize') return 'x'.repeat(4097)
        if (kind === 'extra-field') return JSON.stringify({ ...value, extra: true }) + '\n'
        const frame = JSON.stringify(value) + '\n'
        return kind === 'multiple-frames'
          ? frame + frame
          : kind === 'high-bit-alias'
            ? frame.replace('{', String.fromCharCode(251))
            : frame
      })
      expect(result.frames.length).toBe(1)
      await expect(f.channel.assertReady(f.scope, f.delivery.signal)).rejects.toThrow()
    }
  )
  it('rejects forged server authentication and corrupt encrypted replies without stdout material', async () => {
    for (const validHello of [false, true]) {
      const key = randomBytes(32).toString('hex'),
        c = randomUUID(),
        n = randomBytes(32).toString('hex')
      const server = createServer((socket) => {
        sockets.push(socket)
        socket.write(
          JSON.stringify({
            v: 1,
            c,
            n,
            m: validHello ? clientMac(env, 'HELLO', c, n) : '0'.repeat(64)
          }) + '\n'
        )
        socket.on('data', () =>
          socket.end(
            JSON.stringify({
              v: 1,
              iv: '0'.repeat(24),
              data: Buffer.from('synthetic-corrupt-ciphertext').toString('base64'),
              tag: '0'.repeat(32)
            }) + '\n'
          )
        )
      })
      peers.push(server)
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Fixture listen')
      const env: Record<string, string> = {
        DASWORK_NATIVE_CREDENTIAL_CHANNEL: JSON.stringify({
          v: 1,
          host: '127.0.0.1',
          port: address.port,
          c
        }),
        DASWORK_NATIVE_CREDENTIAL_KEY: key
      }
      expect(await runHelper(env)).toEqual({
        code: 1,
        out: Buffer.alloc(0),
        error: 'Native credential unavailable\n'
      })
    }
  })
  it('rejects missing/noncanonical launch data and unexpected command arguments', async () => {
    const f = await fixture()
    for (const env of [
      {},
      {
        ...f.env,
        DASWORK_NATIVE_CREDENTIAL_CHANNEL: ' ' + f.env.DASWORK_NATIVE_CREDENTIAL_CHANNEL
      },
      { ...f.env, DASWORK_NATIVE_CREDENTIAL_KEY: '' }
    ])
      expect((await runHelper(env)).out.length).toBe(0)
    expect((await runHelper(f.env, '--other')).code).toBe(1)
  })
  it('checks the packaged helper hash and refuses substituted files and symlinks', async () => {
    const bytes = await readFile(helper)
    expect(sha(bytes)).toBe(nativeCredentialHelperSha256)
    expect(await verifyNativeCredentialHelper(helper)).toBe(helper)
    const dir = await mkdtemp(join(tmpdir(), 'daswork-helper-unit-'))
    dirs.push(dir)
    const bad = join(dir, 'bad.mjs')
    await writeFile(bad, 'process.stdout.write("synthetic")')
    await expect(verifyNativeCredentialHelper(bad)).rejects.toThrow()
    const link = join(dir, 'link.mjs')
    await symlink(helper, link)
    await expect(verifyNativeCredentialHelper(link)).rejects.toThrow()
    expect(nativeCredentialShellEnvironmentPolicy).toEqual({
      inherit: 'core',
      ignore_default_excludes: false,
      exclude: ['DASWORK_NATIVE_CREDENTIAL_*'],
      set: {},
      include_only: [],
      use_profile: false
    })
    const packaging = await readFile(join(process.cwd(), 'electron-builder.yml'), 'utf8')
    expect(packaging).toContain(
      '- from: resources/enterprise-native\n    to: enterprise-native\n    filter:\n      - credential-helper.mjs'
    )
  })
})
