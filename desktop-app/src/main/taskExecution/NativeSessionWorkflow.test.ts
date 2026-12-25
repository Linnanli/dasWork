import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OwnerJournalFiles } from './OwnerJournalFiles'
import { ThreadOwnerStore, type LocalThreadOwner } from './ThreadOwnerStore'
import {
  localSessionThreadOwnerSchema,
  nativeSessionWorkflowSchema,
  type LocalSessionThreadOwner,
  type NativeSessionWorkflow
} from './NativeSessionWorkflow'
import { localNativeSessionThreadBootstrapSchema } from './NativeThreadBootstrap'

// A unit codec, not evidence of OS secure storage or actual inference.
const secrets = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString(),
  getSelectedStorageBackend: () => 'gnome_libsecret'
}
let root: string, store: ThreadOwnerStore
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'native-session-journal-'))
  store = new ThreadOwnerStore(root, secrets)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})
const now = (): string => new Date().toISOString()
function fresh(): LocalSessionThreadOwner {
  const requestId = randomUUID()
  return localSessionThreadOwnerSchema.parse({
    schemaVersion: 3,
    source: 'MAIN_NATIVE_SESSION_THREAD_V2',
    enterpriseId: randomUUID(),
    subjectId: '42',
    operationId: requestId,
    clientTaskId: randomUUID(),
    nativeThreadId: null,
    workflow: {
      schemaVersion: 3,
      profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V2',
      intent: {
        requestId,
        sessionRef: randomUUID(),
        sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        textHash: 'a'.repeat(64),
        executionMode: 'TURN',
        predecessor: null,
        selection: {
          schemaVersion: 2,
          modelId: '1',
          revision: '2',
          configurationCommandId: randomUUID(),
          route: 'dw-model-1',
          policyEpoch: '4',
          catalogVersion: '5',
          capabilityDigest: 'b'.repeat(64)
        }
      }
    }
  })
}
it('retains historical price-bound session records for original lookup without rewriting their identity', async () => {
  const owner = fresh()
  owner.workflow.intent.selection = {
    modelId: '1',
    revision: '2',
    priceRevision: '3',
    policyEpoch: '4',
    catalogVersion: '5',
    capabilityDigest: 'b'.repeat(64)
  }
  await store.addSession(owner)
  expect((await store.readSessionOriginal(owner.operationId))?.workflow.intent.selection).toEqual(
    owner.workflow.intent.selection
  )
})
function legacy(): LocalThreadOwner {
  return {
    schemaVersion: 1,
    source: 'MAIN_NATIVE_THREAD_START_V1',
    enterpriseId: randomUUID(),
    subjectId: '17',
    operationId: randomUUID(),
    clientTaskId: randomUUID(),
    nativeThreadId: null,
    receipt: null
  }
}
async function edit(
  owner: LocalSessionThreadOwner,
  mutate: (value: LocalSessionThreadOwner) => void
): Promise<LocalSessionThreadOwner> {
  const value = structuredClone(owner)
  mutate(value)
  await store.updateSession(value)
  return value
}
function bootstrapFor(
  owner: LocalSessionThreadOwner
): NonNullable<NativeSessionWorkflow['bootstrap']> {
  const intent = {
    schemaVersion: 3 as const,
    profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3' as const,
    creationOperationId: owner.workflow.intent.requestId,
    clientTaskId: owner.clientTaskId,
    enterpriseId: owner.enterpriseId,
    subjectId: owner.subjectId,
    sessionRef: owner.workflow.intent.sessionRef,
    sessionExpiresAt: owner.workflow.intent.sessionExpiresAt
  }
  return localNativeSessionThreadBootstrapSchema.parse({
    intent,
    receipt: {
      ...intent,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
      authVersion: '3',
      credentialContract: 'LITELLM_SESSION_V1',
      requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
      serviceId: 'fixture-service',
      gatewayId: 'fixture-gateway',
      inferenceBaseUrl: 'https://fixture.invalid/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      requiresOpenaiAuth: false,
      supportsWebsockets: false,
      requestMaxRetries: 0,
      streamMaxRetries: 0,
      requiresExplicitModelAtTurnStart: true,
      issuedAt: now(),
      expiresAt: new Date(Date.now() + 59_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    }
  })
}
async function configured(owner: LocalSessionThreadOwner): Promise<LocalSessionThreadOwner> {
  const bootstrap = bootstrapFor(owner)
  owner = await edit(owner, (value) => {
    value.workflow.bootstrap = { intent: bootstrap.intent, receipt: null }
  })
  return edit(owner, (value) => {
    value.workflow.bootstrap = bootstrap
    value.layout ??= bootstrap
  })
}
async function ready(owner: LocalSessionThreadOwner): Promise<LocalSessionThreadOwner> {
  owner = await configured(owner)
  owner = await edit(owner, (value) => {
    value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
  })
  owner = await edit(owner, (value) => {
    value.nativeThreadId ??= randomUUID()
    value.workflow.creation!.nativeThreadId = value.nativeThreadId
  })
  return edit(owner, (value) => {
    value.workflow.credentialInstalledAt = now()
  })
}
async function attempted(owner: LocalSessionThreadOwner): Promise<LocalSessionThreadOwner> {
  return edit(owner, (value) => {
    value.workflow.turn = {
      attemptedAt: now(),
      firstNativeTurnId: null,
      nativeTurnId: null,
      nativeResult: null
    }
  })
}
async function known(owner: LocalSessionThreadOwner): Promise<LocalSessionThreadOwner> {
  return edit(owner, (value) => {
    value.workflow.turn!.nativeTurnId = randomUUID()
    value.workflow.turn!.firstNativeTurnId ??= value.workflow.turn!.nativeTurnId
    value.workflow.turn!.nativeResult = null
  })
}
async function terminal(owner: LocalSessionThreadOwner): Promise<LocalSessionThreadOwner> {
  return edit(owner, (value) => {
    value.workflow.turn!.nativeResult = 'COMPLETED'
  })
}
async function completed(owner = fresh()): Promise<LocalSessionThreadOwner> {
  await store.addSession(owner)
  return terminal(await known(await attempted(await ready(owner))))
}
function successor(owner: LocalSessionThreadOwner): NativeSessionWorkflow {
  return nativeSessionWorkflowSchema.parse({
    ...fresh().workflow,
    intent: {
      ...fresh().workflow.intent,
      predecessor: {
        requestId: owner.workflow.intent.requestId,
        position: {
          nativeThreadId: owner.nativeThreadId!,
          nativeTurnId: owner.workflow.turn!.nativeTurnId!,
          nativeResult: owner.workflow.turn!.nativeResult!
        }
      }
    }
  })
}
const files = (): OwnerJournalFiles =>
  new OwnerJournalFiles(join(root, 'enterprise'), secrets, process.platform)

describe('versioned session owner journal', () => {
  it('only allows an explicit fork from the exact completed source of the same account', async () => {
    const parent = await completed()
    const child = fresh()
    child.enterpriseId = parent.enterpriseId
    child.environment = { cwd: '/project', runtimeWorkspaceRoots: ['/project'] }
    child.fork = {
      threadId: parent.nativeThreadId!,
      turnId: parent.workflow.turn!.nativeTurnId!,
      requestId: parent.workflow.intent.requestId,
      layoutId: parent.layout!.intent.creationOperationId,
      layoutTaskId: parent.layout!.intent.clientTaskId
    }
    await expect(
      store.addSession({ ...child, fork: { ...child.fork, turnId: 'foreign' } })
    ).rejects.toThrow('tail')
    await expect(store.addSession({ ...child, subjectId: '43' })).rejects.toThrow('Fork source')
    await store.addSession(child)
    const pending = { ...child, pendingForkThreadId: randomUUID() }
    await store.updateSession(pending)
    const reopened = new ThreadOwnerStore(root, secrets)
    expect(await reopened.readSessionOriginal(child.operationId)).toEqual(pending)
    await expect(
      reopened.updateSession({ ...pending, pendingForkThreadId: randomUUID() })
    ).rejects.toThrow('cannot be changed')
    await expect(
      reopened.updateSession({ ...child, nativeThreadId: randomUUID(), layout: parent.layout })
    ).rejects.toThrow('cannot be changed')
    const bound = await edit(child, (value) => {
      value.nativeThreadId = pending.pendingForkThreadId
      value.layout = parent.layout
    })
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.readSessionOriginal(child.operationId)).toEqual(bound)
    await expect(
      cold.updateSession({ ...bound, fork: { ...bound.fork!, turnId: 'foreign' } })
    ).rejects.toThrow('cannot be changed')
    await cold.markSessionDeleted(bound.nativeThreadId!, child.workflow.intent.requestId)
    expect(await cold.readSessionOriginal(child.operationId)).toBeUndefined()
    await expect(cold.addSession(child)).rejects.toThrow()
    expect(await cold.readSessionOriginal(parent.operationId)).toEqual(parent)
  })
  it('preserves V1 and session heads through historical updates and a cold reopen', async () => {
    const old = legacy(),
      first = fresh(),
      other = legacy()
    await store.read()
    await files().write('thread-owners.json', { schemaVersion: 1, owners: [old, other] })
    await store.addSession(first)
    const changed = await edit(first, (value) => {
      value.workflow.stop = {
        requestId: randomUUID(),
        requestedAt: now(),
        localCacheState: 'UNCONFIRMED'
      }
    })
    await store.update({ ...old, nativeThreadId: 'legacy-thread' })
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.read()).toEqual([{ ...old, nativeThreadId: 'legacy-thread' }, other])
    expect(await cold.readSessions()).toEqual([changed])
    expect(await cold.readOriginal(first.operationId)).toBeUndefined()
    expect(await cold.readSessionOriginal(old.operationId)).toBeUndefined()
    expect(await cold.readSessionOriginal(first.operationId)).toEqual(changed)
  })
  it('upgrades a monolithic V1 index without dropping or rewriting its original evidence', async () => {
    await store.read()
    const old = legacy()
    await files().write('thread-owners.json', { schemaVersion: 1, owners: [old] })
    const next = fresh()
    await store.addSession(next)
    expect(await store.read()).toEqual([old])
    expect(await store.readOriginal(old.operationId)).toEqual(old)
    expect(await store.readSessions()).toEqual([next])
    const index = (await files().read('thread-owners.json')) as {
      owners: Array<{ format?: string }>
    }
    expect(index.owners.map((entry) => entry.format)).toEqual([undefined, 'SESSION_V3'])
  })
  it('strictly reads a V2 UNKNOWN page without rewriting it and publishes V3 on a normal update', async () => {
    const owner = await completed()
    const io = files()
    const index = (await io.read('thread-owners.json')) as {
      owners: Array<{ operationId: string; revision: string; format: string }>
    }
    const entry = index.owners[0]
    const page = `owner-journal/${entry.operationId}/active/${entry.revision}.json`
    const legacy = {
      ...owner,
      schemaVersion: 2,
      source: 'MAIN_NATIVE_SESSION_THREAD_V1',
      workflow: {
        ...owner.workflow,
        schemaVersion: 2,
        profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V1',
        state: 'UNKNOWN',
        turn: { ...owner.workflow.turn!, nativeResult: null }
      }
    }
    await io.write(page, legacy)
    entry.format = 'SESSION_V2'
    await io.write('thread-owners.json', index)
    const before = await readFile(join(root, 'enterprise', page))
    const cold = new ThreadOwnerStore(root, secrets)
    const normalized = (await cold.readSessionOriginal(owner.operationId))!
    expect(normalized.schemaVersion).toBe(3)
    expect(normalized.workflow).not.toHaveProperty('state')
    expect(normalized.workflow.turn?.nativeTurnId).toBe(owner.workflow.turn?.nativeTurnId)
    expect(await readFile(join(root, 'enterprise', page))).toEqual(before)
    await cold.updateSession({
      ...normalized,
      workflow: {
        ...normalized.workflow,
        turn: { ...normalized.workflow.turn!, nativeResult: 'COMPLETED' }
      }
    })
    expect(((await io.read('thread-owners.json')) as typeof index).owners[0].format).toBe(
      'SESSION_V3'
    )
    expect(
      localSessionThreadOwnerSchema.safeParse({
        ...legacy,
        workflow: { ...legacy.workflow, state: 'CLOSED' }
      }).success
    ).toBe(false)
  })
  it('retains the original attempt across a cold reopen and never treats it as a new workflow', async () => {
    const original = fresh()
    await store.addSession(original)
    const current = await attempted(await ready(original))
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.readSessionOriginal(original.operationId)).toEqual(current)
    await expect(cold.addSession(original)).rejects.toThrow()
    await expect(
      cold.appendSessionWorkflow(
        original.operationId,
        successor({
          ...current,
          workflow: {
            ...current.workflow,
            turn: {
              ...current.workflow.turn!,
              nativeTurnId: 'invented',
              firstNativeTurnId: 'invented',
              nativeResult: 'COMPLETED'
            }
          }
        })
      )
    ).rejects.toThrow()
  })
  it.each(['enterpriseId', 'subjectId', 'clientTaskId', 'nativeThreadId'] as const)(
    'cannot reassign the permanent %s',
    async (field) => {
      const original = await completed()
      const changed = structuredClone(original)
      changed[field] = field === 'subjectId' ? '43' : randomUUID()
      await expect(store.updateSession(changed)).rejects.toThrow()
      expect(await store.readSessions()).toEqual([original])
    }
  )
  it.each(['enterpriseId', 'subjectId', 'clientTaskId', 'sessionRef', 'sessionExpiresAt'] as const)(
    'rejects a changed bootstrap %s before touching the published index',
    async (field) => {
      const start = fresh()
      await store.addSession(start)
      const original = await configured(start),
        changed = structuredClone(original)
      const before = await readFile(join(root, 'enterprise/thread-owners.json'))
      Object.assign(changed.workflow.bootstrap!.intent, {
        [field]: field === 'subjectId' ? '43' : randomUUID()
      })
      await expect(store.updateSession(changed)).rejects.toThrow()
      expect(await readFile(join(root, 'enterprise/thread-owners.json'))).toEqual(before)
    }
  )
  it.each(['text', 'key', 'executionInstanceId', 'generation', 'registration', 'claimOperationId'])(
    'rejects secret/body/legacy field %s instead of persisting it',
    async (field) => {
      const original = fresh()
      await expect(
        store.addSession({
          ...original,
          workflow: { ...original.workflow, [field]: 'forbidden' }
        } as never)
      ).rejects.toThrow()
      expect(await store.readSessions()).toEqual([])
    }
  )
  it('requires persisted intent, receipt, creation attempt and private installation before a turn attempt', async () => {
    let original = fresh()
    await store.addSession(original)
    await expect(
      edit(original, (value) => {
        value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
      })
    ).rejects.toThrow()
    await expect(attempted(original)).rejects.toThrow()
    original = await configured(original)
    await expect(
      edit(original, (value) => {
        value.workflow.creation = { attemptedAt: now(), nativeThreadId: 'invented' }
        value.nativeThreadId = 'invented'
      })
    ).rejects.toThrow()
    await expect(attempted(original)).rejects.toThrow()
    original = await edit(original, (value) => {
      value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
    })
    await expect(
      edit(original, (value) => {
        value.workflow.credentialInstalledAt = now()
      })
    ).rejects.toThrow()
    expect(await store.readSessions()).toEqual([original])
  })
  it('cannot combine first configuration persistence and a native attempt in one replacement', async () => {
    const original = fresh()
    await store.addSession(original)
    const bootstrap = bootstrapFor(original)
    await expect(
      edit(original, (value) => {
        value.workflow.bootstrap = bootstrap
        value.layout = bootstrap
      })
    ).rejects.toThrow()
    const intentOnly = await edit(original, (value) => {
      value.workflow.bootstrap = { intent: bootstrap.intent, receipt: null }
    })
    await expect(
      edit(intentOnly, (value) => {
        value.workflow.bootstrap = bootstrap
        value.layout = bootstrap
        value.workflow.creation = { attemptedAt: now(), nativeThreadId: null }
      })
    ).rejects.toThrow()
    const configuredOwner = await configured(intentOnly)
    // A stale pre-receipt snapshot cannot overwrite the configured owner either.
    await expect(store.updateSession(original)).rejects.toThrow()
    const prior = structuredClone(configuredOwner)
    prior.workflow.bootstrap!.receipt = null
    delete prior.layout
    await expect(store.updateSession(prior)).rejects.toThrow()
    expect(await store.readSessions()).toEqual([configuredOwner])
  })
  it('preserves an uncertain attempt and accepts its exact late result without a business closure', async () => {
    let original = fresh()
    await store.addSession(original)
    original = await attempted(await ready(original))
    const withoutAttempt = structuredClone(original)
    delete withoutAttempt.workflow.turn
    await expect(store.updateSession(withoutAttempt)).rejects.toThrow()
    original = await terminal(await known(original))
    expect(original.workflow).not.toHaveProperty('state')
    expect(original.workflow).not.toHaveProperty('terminal')
    expect(original.workflow).not.toHaveProperty('closedAt')
    const next = successor(original)
    await store.appendSessionWorkflow(original.operationId, next)
    expect((await store.readSessions())[0].workflow.intent.requestId).toBe(next.intent.requestId)
  })
  it('records a Stop before cleanup, accepts late IDs, and never grants a new turn afterward', async () => {
    let original = fresh()
    await store.addSession(original)
    original = await attempted(await ready(original))
    original = await edit(original, (value) => {
      value.workflow.stop = {
        requestId: randomUUID(),
        requestedAt: now(),
        localCacheState: 'UNCONFIRMED'
      }
    })
    original = await known(original)
    original = await edit(original, (value) => {
      value.workflow.stop!.localCacheState = 'CLEARED'
    })
    expect(await store.readSessionOriginal(original.workflow.stop!.requestId)).toEqual(original)
    await expect(
      edit(original, (value) => {
        delete value.workflow.stop
      })
    ).rejects.toThrow()
    await expect(
      edit(original, (value) => {
        value.workflow.stop!.localCacheState = 'UNCONFIRMED'
      })
    ).rejects.toThrow()
    expect(JSON.stringify(original)).not.toContain('credentialCleanupState')
  })
  it('does not install or attempt a turn after a pre-turn Stop', async () => {
    let original = fresh()
    await store.addSession(original)
    original = await ready(original)
    original = await edit(original, (value) => {
      value.workflow.stop = {
        requestId: randomUUID(),
        requestedAt: now(),
        localCacheState: 'UNCONFIRMED'
      }
    })
    await expect(attempted(original)).rejects.toThrow()
  })
  it('retains the first and latest actual Goal IDs without inventing per-turn permits or a task deadline', async () => {
    let original = fresh()
    original.workflow.intent.executionMode = 'GOAL'
    await store.addSession(original)
    original = await terminal(await known(await attempted(await ready(original))))
    const firstTurn = original.workflow.turn!.firstNativeTurnId
    original = await terminal(await known(original))
    const secondTurn = original.workflow.turn!.nativeTurnId
    original = await terminal(await known(original))
    expect(original.workflow.turn!.firstNativeTurnId).toBe(firstTurn)
    expect(original.workflow.turn!.nativeTurnId).not.toBe(firstTurn)
    expect(original.workflow.turn!.nativeTurnId).not.toBe(secondTurn)
    expect(original.workflow.turn!.nativeResult).toBe('COMPLETED')
    expect(original.workflow).not.toHaveProperty('generation')
    expect(original.workflow).not.toHaveProperty('taskDeadline')
    expect((await new ThreadOwnerStore(root, secrets).readSessions())[0]).toEqual(original)
  })
  it('cannot reinterpret a normal turn as another ID or change its original model/input/mode', async () => {
    let original = fresh()
    await store.addSession(original)
    original = await terminal(await known(await attempted(await ready(original))))
    await expect(known(original)).rejects.toThrow()
    await expect(
      edit(original, (value) => {
        value.workflow.intent.executionMode = 'GOAL'
      })
    ).rejects.toThrow()
    await expect(
      edit(original, (value) => {
        value.workflow.intent.textHash = 'c'.repeat(64)
      })
    ).rejects.toThrow()
    await expect(
      edit(original, (value) => {
        value.workflow.intent.selection.modelId = '2'
      })
    ).rejects.toThrow()
    expect(await store.readSessions()).toEqual([original])
  })
  it('discards only the matching unsent attempt while retaining the operation reservation', async () => {
    const first = await completed()
    const next = successor(first)
    await store.appendSessionWorkflow(first.operationId, next)
    const attempt = await attempted(await ready((await store.readSessions())[0]))
    await store.discardUnsentSessionWorkflow(first.workflow.intent.requestId)
    expect(await store.readSessions()).toEqual([attempt])
    await store.discardUnsentSessionWorkflow(next.intent.requestId)
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.readSessions()).toEqual([first])
    await expect(cold.appendSessionWorkflow(first.operationId, next)).rejects.toThrow(
      'already reserved'
    )
    await cold.discardUnsentSessionWorkflow(first.workflow.intent.requestId)
    expect(await cold.readSessions()).toEqual([first])
  })
  it('reserves at most one of two concurrent successors of the same closed thread', async () => {
    const first = await completed(),
      a = successor(first),
      b = successor(first)
    const results = await Promise.allSettled([
      store.appendSessionWorkflow(first.operationId, a),
      store.appendSessionWorkflow(first.operationId, b)
    ])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected'])
    expect((await store.readSessions())[0].workflow).toEqual(a)
    expect(await store.readSessionOriginal(b.intent.requestId)).toBeUndefined()
    expect(await store.readSessionOriginal(first.operationId)).toEqual(first)
  })
  it('requires the latest actual terminal and atomically archives each explicit successor', async () => {
    const first = await completed()
    const next = successor(first)
    await store.appendSessionWorkflow(first.operationId, next)
    const second = (await store.readSessions())[0]
    expect(second.workflow).toEqual(next)
    expect(second.layout).toEqual(first.layout)
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.readSessionOriginal(first.operationId)).toEqual(first)
    expect(await cold.readSessionOriginal(next.intent.requestId)).toEqual(second)
    await expect(store.updateSession(first)).rejects.toThrow()
    await expect(store.appendSessionWorkflow(first.operationId, successor(first))).rejects.toThrow()
  })
  it.each(['request', 'thread', 'turn', 'result'])(
    'rejects a forged predecessor %s',
    async (field) => {
      const first = await completed(),
        next = successor(first)
      if (field === 'request') next.intent.predecessor!.requestId = randomUUID()
      if (field === 'thread') next.intent.predecessor!.position.nativeThreadId = randomUUID()
      if (field === 'turn') next.intent.predecessor!.position.nativeTurnId = randomUUID()
      if (field === 'result') next.intent.predecessor!.position.nativeResult = 'FAILED'
      await expect(store.appendSessionWorkflow(first.operationId, next)).rejects.toThrow()
      expect(await store.readSessions()).toEqual([first])
    }
  )
  it('shares permanent association and operation reservations against historical versions', async () => {
    const old = legacy(),
      current = fresh()
    await store.read()
    await files().write('thread-owners.json', { schemaVersion: 1, owners: [old] })
    await expect(store.addSession({ ...current, clientTaskId: old.clientTaskId })).rejects.toThrow()
    await store.addSession(current)
    await expect(
      edit(current, (value) => {
        value.workflow.stop = {
          requestId: old.operationId,
          requestedAt: now(),
          localCacheState: 'UNCONFIRMED'
        }
      })
    ).rejects.toThrow()
    const stopped = await edit(current, (value) => {
      value.workflow.stop = {
        requestId: randomUUID(),
        requestedAt: now(),
        localCacheState: 'UNCONFIRMED'
      }
    })
    expect(await store.readSessions()).toEqual([stopped])
    expect(await store.read()).toEqual([old])
  })
  it(
    'cannot reuse an archived request ID as a fresh explicit successor',
    { timeout: 15_000 },
    async () => {
      const first = await completed()
      await store.appendSessionWorkflow(first.operationId, successor(first))
      let second = (await store.readSessions())[0]
      second = await terminal(await known(await attempted(await ready(second))))
      const next = successor(second)
      next.intent.requestId = first.operationId
      await expect(store.appendSessionWorkflow(first.operationId, next)).rejects.toThrow(
        'already reserved'
      )
      expect(await store.readSessionOriginal(first.operationId)).toEqual(first)
    }
  )
  it(
    'pages closed workflows without loading or growing the active head, and rejects foreign cursors',
    { timeout: 15_000 },
    async () => {
      const first = await completed()
      await store.appendSessionWorkflow(first.operationId, successor(first))
      let second = (await store.readSessions())[0]
      second = await terminal(await known(await attempted(await ready(second))))
      await store.appendSessionWorkflow(first.operationId, successor(second))
      const third = (await store.readSessions())[0]
      const page = await store.readSessionHistoryPage(first.operationId, undefined, 2)
      expect(page.entries).toEqual([third, second])
      expect(page.nextBeforeRequestId).toBe(second.workflow.intent.requestId)
      expect(
        await store.readSessionHistoryPage(first.operationId, page.nextBeforeRequestId!, 2)
      ).toEqual({ entries: [first], nextBeforeRequestId: null })
      const other = await completed()
      await expect(
        store.readSessionHistoryPage(first.operationId, other.operationId)
      ).rejects.toThrow()
      expect(() => store.readSessionHistoryPage(first.operationId, undefined, 33)).toThrow()
      expect(() => store.readSessionHistoryPage(first.operationId, '')).toThrow()
      expect(third.workflow).not.toHaveProperty('history')
    }
  )
  it('keeps the old committed head on manifest publication failure; an orphan reservation grants no replay', async () => {
    const first = await completed(),
      next = successor(first)
    const originalWrite = OwnerJournalFiles.prototype.write
    const write = vi.spyOn(OwnerJournalFiles.prototype, 'write').mockImplementation(async function (
      this: OwnerJournalFiles,
      path,
      value
    ) {
      if (path === 'thread-owners.json') throw new Error('unit commit failure')
      return originalWrite.call(this, path, value)
    })
    await expect(store.appendSessionWorkflow(first.operationId, next)).rejects.toThrow(
      'unit commit failure'
    )
    write.mockRestore()
    const cold = new ThreadOwnerStore(root, secrets)
    expect(await cold.readSessions()).toEqual([first])
    expect(await cold.readSessionOriginal(next.intent.requestId)).toBeUndefined()
    await expect(cold.appendSessionWorkflow(first.operationId, next)).rejects.toThrow(
      'already reserved'
    )
  })
  it('rejects a missing/foreign archive and does not repair, replace or resend it', async () => {
    const first = await completed()
    await store.appendSessionWorkflow(first.operationId, successor(first))
    const page = `owner-journal/session-workflows/${first.operationId.slice(0, 2)}/${first.operationId}.json`
    await files().write(page, { ...first, subjectId: '43' })
    await expect(store.readSessionOriginal(first.operationId)).rejects.toThrow()
    await expect(store.readSessionHistoryPage(first.operationId)).rejects.toThrow()
    await files().remove(page)
    expect(await store.readSessionOriginal(first.operationId)).toBeUndefined()
    await expect(store.readSessionHistoryPage(first.operationId)).rejects.toThrow()
    const replay = fresh()
    replay.operationId = first.operationId
    replay.workflow.intent.requestId = first.operationId
    await expect(store.addSession(replay)).rejects.toThrow()
  })
  it('fails closed on a corrupt index and preserves the exact corrupt bytes', async () => {
    await store.addSession(fresh())
    const path = join(root, 'enterprise/thread-owners.json')
    await writeFile(path, 'corrupt-original', { mode: 0o600 })
    await expect(store.readSessions()).rejects.toThrow()
    await expect(store.addSession(fresh())).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe('corrupt-original')
    expect(await readdir(join(root, 'enterprise'))).toContain('owner-journal')
  })
})
