// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionIdentity } from './ExecutionIdentity'
import { NativeDiagnosticSuiteRunner } from './NativeDiagnosticSuiteRunner'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import {
  NativeDiagnosticRuntime,
  NativeDiagnosticInputLimitError,
  nativeDiagnosticInputLimitBytes
} from './NativeDiagnosticRuntime'
import type { NativeDiagnosticTurnCallbacks } from './NativeDiagnosticCaseExecutor'
import type { NativeDiagnosticBootstrapConfig } from './NativeDiagnosticBootstrap'
import type { NativeDiagnosticHold } from './NativeDiagnosticHoldProof'
import type { NativeDiagnosticCaseConfirmation } from './NativeDiagnosticCaseProof'
import type { NativeDiagnosticKeyDelivery } from './NativeDiagnosticKeyClaim'
import {
  NativeDiagnosticTools,
  type NativeDiagnosticToolSession
} from '../appTools/NativeDiagnosticTools'
import { DynamicAppToolRegistry } from '../appTools/DynamicAppToolRegistry'

const secrets = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-suite-'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})
type Variant =
  | 'ok'
  | 'wrong-chinese'
  | 'no-stream-deltas'
  | 'interrupted'
  | 'lost-transport'
  | 'unconfirmed-key'
  | 'revoked'

function fixture(variant: Variant = 'ok'): {
  runner: NativeDiagnosticSuiteRunner
  journal: NativeDiagnosticCaseJournal
  config: NativeDiagnosticBootstrapConfig
  controller: AbortController
  close: ReturnType<typeof vi.fn>
  start: ReturnType<typeof vi.spyOn>
  requests: Array<{ hold: NativeDiagnosticHold; receipt: NativeDiagnosticCaseConfirmation | null }>
  turns: string[]
  identity: Pick<ExecutionIdentity, 'readNativeDiagnosticBootstrap' | 'claimNativeDiagnosticKey'>
} {
  const controller = new AbortController(),
    journal = new NativeDiagnosticCaseJournal(root, secrets)
  const now = Date.now(),
    fingerprint = createHash('sha256').update('sk-suite-local-fixture').digest('hex')
  const config: NativeDiagnosticBootstrapConfig = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
    operationId: randomUUID(),
    checkId: randomUUID(),
    route: 'dw-model-100-r1-p1',
    suiteId: 'main-client-appserver',
    suiteVersion: '1',
    maxCalls: 7,
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    executionInstanceId: randomUUID(),
    proofKeyFingerprint: 'b'.repeat(64),
    authenticatedKeyFingerprint: fingerprint,
    serviceId: 'fixture',
    gatewayId: 'fixture-gateway',
    inferenceBaseUrl: 'https://gateway.example.test/v1',
    providerId: 'daswork_enterprise',
    wireApi: 'responses',
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    runtimeQualified: false,
    executionAuthorized: false
  }
  const delivery: NativeDiagnosticKeyDelivery = {
    schemaVersion: 1,
    profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
    operationId: config.operationId,
    checkId: config.checkId,
    fingerprint,
    state: 'AVAILABLE',
    expiresAt: new Date(now + 25_000).toISOString(),
    nativeExpiresAt: new Date(now + 120_000).toISOString()
  }
  const requests: Array<{
      hold: NativeDiagnosticHold
      receipt: NativeDiagnosticCaseConfirmation | null
    }> = [],
    turns: string[] = []
  const committed = new Map<string, { promise: Promise<void>; resolve(): void }>()
  const recordReceipt = journal.recordReceipt.bind(journal)
  vi.spyOn(journal, 'recordReceipt').mockImplementation(async (...args) => {
    const entry = await recordReceipt(...args)
    committed.get(entry.hold!.id)!.resolve()
    return entry
  })
  const makeRequest = (turnId: string): void => {
    // Both bounds describe one observation, even when the clock advances during construction.
    const observedAt = Date.now()
    requests.push({
      hold: {
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1',
        id: randomUUID(),
        operationId: config.operationId,
        serviceId: config.serviceId,
        gatewayId: config.gatewayId,
        logicalRequestId: randomUUID(),
        authenticatedKeyFingerprint: fingerprint,
        nativeThreadId: 'thread-original',
        nativeTurnId: turnId,
        requestDigest: 'c'.repeat(64),
        observedAt: new Date(observedAt).toISOString(),
        expiresAt: new Date(observedAt + 10_000).toISOString()
      },
      receipt: null
    })
    let resolve!: () => void
    const promise = new Promise<void>((finish) => {
      resolve = finish
    })
    committed.set(requests.at(-1)!.hold.id, { promise, resolve })
  }
  const identity: Pick<
    ExecutionIdentity,
    | 'readNativeDiagnosticBootstrap'
    | 'readNativeDiagnosticKeyDelivery'
    | 'claimNativeDiagnosticKey'
    | 'findNativeDiagnosticHold'
    | 'confirmNativeDiagnosticCase'
    | 'readNativeDiagnosticCaseConfirmation'
  > = {
    readNativeDiagnosticBootstrap: vi.fn(async () => config),
    readNativeDiagnosticKeyDelivery: vi.fn(async () => delivery),
    claimNativeDiagnosticKey: vi.fn(async (_config, persistence, consume) => {
      await persistence.beforePost({
        delivery,
        executionInstanceId: config.executionInstanceId,
        sessionRef: config.sessionRef,
        claimNonce: randomUUID()
      })
      const receipt = { ...delivery, state: 'CLAIMED' as const }
      if (variant === 'unconfirmed-key') return { delivery: 'UNCONFIRMED' as const, receipt }
      const bytes = Buffer.from('sk-suite-local-fixture')
      try {
        await consume(
          {
            schemaVersion: 1,
            operationId: config.operationId,
            fingerprint,
            expiresAt: delivery.nativeExpiresAt,
            executionAuthorized: false
          },
          bytes,
          controller.signal
        )
      } finally {
        bytes.fill(0)
      }
      return { delivery: 'CONSUMED' as const, receipt }
    }),
    findNativeDiagnosticHold: vi.fn(
      async (input) =>
        requests.find(
          (item) => item.receipt === null && item.hold.nativeTurnId === input.nativeTurnId
        )?.hold
    ),
    confirmNativeDiagnosticCase: vi.fn(async (hold, caseId, persistence) => {
      const request = requests.find((item) => item.hold.id === hold.id)!
      persistence.requireCurrent()
      await persistence.beforeSign(hold, caseId)
      const signatureHash = createHash('sha256')
        .update(hold.id + caseId)
        .digest('hex')
      await persistence.beforePost(signatureHash)
      persistence.requireCurrent()
      request.receipt = {
        schemaVersion: 1,
        profile: 'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
        id: randomUUID(),
        operationId: config.operationId,
        caseId,
        holdId: hold.id,
        executionInstanceId: config.executionInstanceId,
        signatureHash,
        confirmedAt: new Date().toISOString()
      }
      return request.receipt
    }),
    readNativeDiagnosticCaseConfirmation: vi.fn()
  }
  const close = vi.fn(async () => undefined)
  let tool: NativeDiagnosticToolSession,
    memory = ''
  const awaitConfirmation = async (callbacks: NativeDiagnosticTurnCallbacks): Promise<void> => {
    const confirmation = committed.get(requests.at(-1)!.hold.id)
    if (!confirmation || callbacks.signal.aborted) throw new Error('Original fixture cancelled')
    let abort!: () => void
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new Error('Original fixture cancelled'))
      callbacks.signal.addEventListener('abort', abort, { once: true })
    })
    try {
      // Await the actual commit; the case's original signal still bounds this wait.
      await Promise.race([confirmation.promise, cancelled])
    } finally {
      callbacks.signal.removeEventListener('abort', abort)
    }
  }
  const runtime = {
    id: 'thread-original',
    consume: vi.fn(async () => undefined),
    close,
    turn: vi.fn(async (prompt: string, callbacks: NativeDiagnosticTurnCallbacks) => {
      if (Buffer.byteLength(prompt) > nativeDiagnosticInputLimitBytes)
        throw new NativeDiagnosticInputLimitError()
      const turnId = `turn-${turns.length + 1}`
      turns.push(turnId)
      makeRequest(turnId)
      if (callbacks.onToolResult) tool.armTurn(turnId)
      await callbacks.onKnownTurn('thread-original', turnId)
      if (variant === 'revoked') {
        await new Promise<void>((done) =>
          callbacks.signal.addEventListener('abort', () => done(), { once: true })
        )
        throw new Error('Authority lost')
      }
      await awaitConfirmation(callbacks)
      if (variant === 'lost-transport')
        throw new Error('Untrusted failure containing sk-secret-must-not-be-retained')
      let text = '',
        textDeltaCount = 0
      if (callbacks.onToolResult) {
        await tool.handle(
          {
            threadId: 'thread-original',
            turnId,
            callId: randomUUID(),
            namespace: 'daswork_app',
            tool: 'native_diagnostic_echo',
            arguments: { challenge: tool.challenge }
          },
          callbacks.signal
        )
        await callbacks.onToolResult()
        makeRequest(turnId)
        await awaitConfirmation(callbacks)
        text = tool.expectedResult
      } else if (prompt.includes('DASWORK_CONNECTION_'))
        text = prompt.match(/DASWORK_CONNECTION_[a-f0-9-]+/)![0]
      else if (prompt.includes('中文诊断通过_'))
        text =
          variant === 'wrong-chinese' ? '错误响应' : prompt.match(/中文诊断通过_[a-f0-9-]+/)![0]
      else if (prompt.includes('MEMORY_SAVED')) {
        memory = prompt.match(/[a-f0-9]{8}-[a-f0-9-]{27}/)![0]
        text = 'MEMORY_SAVED'
      } else if (prompt.startsWith('What was')) text = memory
      else if (prompt.includes('DASWORK_STREAM_')) {
        text = prompt.match(/DASWORK_STREAM_[a-f0-9-]+/)![0]
        textDeltaCount = variant === 'no-stream-deltas' ? 0 : 2
      }
      callbacks.onTerminal()
      return {
        id: turnId,
        status: variant === 'interrupted' ? 'interrupted' : 'completed',
        text,
        textDeltaCount
      }
    })
  }
  const start = vi
    .spyOn(NativeDiagnosticRuntime, 'start')
    .mockImplementation(async (_root, _paths, _inherited, input) => {
      tool = input.tool!
      tool.attachThread(runtime.id)
      return runtime as unknown as NativeDiagnosticRuntime
    })
  if (variant === 'revoked')
    vi.mocked(identity.readNativeDiagnosticBootstrap).mockImplementation(async () => {
      if (turns.length > 0) throw new Error('Original authority revoked')
      return config
    })
  const runner = new NativeDiagnosticSuiteRunner({
    root,
    journal,
    identity,
    tools: NativeDiagnosticTools.forRegistry(new DynamicAppToolRegistry()),
    paths: { helperPath: '/fixture/helper.mjs' },
    inherited: {}
  })
  return {
    runner,
    journal,
    config,
    controller,
    close,
    start,
    requests,
    turns,
    identity
  }
}
const context = (
  f: ReturnType<typeof fixture>
): { signal: AbortSignal; requireCurrent(): void } => ({
  signal: f.controller.signal,
  requireCurrent: () => undefined
})

// Seven confirmations persist and fsync the encrypted original journal before each irreversible step.
describe('fixed original Main diagnostic suite', { timeout: 30_000 }, () => {
  it('waits for a slow durable confirmation instead of failing an unrelated polling deadline', async () => {
    const f = fixture()
    let release!: () => void, entered!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const reached = new Promise<void>((resolve) => {
      entered = resolve
    })
    const record = f.journal.recordReceipt.bind(f.journal)
    vi.spyOn(f.journal, 'recordReceipt').mockImplementationOnce(async (...args) => {
      entered()
      await gate
      return record(...args)
    })
    const operation = f.runner.run(f.config.operationId, context(f))
    await reached
    try {
      // Longer than vi.waitFor's default 1s, within the unchanged real hold/case authority.
      await new Promise<void>((resolve) => setTimeout(resolve, 1200))
    } finally {
      release()
    }
    const result = await operation
    expect(result.state, JSON.stringify(result.cases)).toBe('PASSED')
    expect(f.requests).toHaveLength(7)
    expect(result.cases.map((entry) => entry.state)).toEqual(Array(8).fill('PASSED'))
  })
  it('executes six turns / seven distinct requests and saves eight outcomes without production qualification', async () => {
    const f = fixture(),
      result = await f.runner.run(f.config.operationId, context(f))
    expect(result.state, JSON.stringify(result.cases)).toBe('PASSED')
    expect(result.runtimeClosed).toBe(true)
    expect(result.cases.map((item) => item.state)).toEqual(Array(8).fill('PASSED'))
    expect(f.turns).toHaveLength(6)
    expect(f.requests).toHaveLength(7)
    expect(
      new Set(
        result.cases.flatMap((item) => (item.logicalRequestId ? [item.logicalRequestId] : []))
      ).size
    ).toBe(7)
    expect(result.cases[2].nativeTurnId).toBe(result.cases[3].nativeTurnId)
    expect(result.cases.at(-1)).toMatchObject({
      reason: 'LOCAL_INPUT_REJECTED',
      nativeTurnId: null,
      holdId: null
    })
    expect(result.upstreamSendCount).toBeNull()
    expect(result.runtimeQualified).toBe(false)
    expect(result.productionQualified).toBe(false)
    expect(result.costState).toBe('NOT_EVALUATED')
    expect(
      await new NativeDiagnosticCaseJournal(root, secrets).readSuite(f.config.operationId)
    ).toEqual(result)
    expect(f.close).toHaveBeenCalledOnce()
  })
  it.each(['wrong-chinese', 'no-stream-deltas'] as const)(
    'stops after a verified functional failure: %s',
    async (variant) => {
      const f = fixture(variant),
        result = await f.runner.run(f.config.operationId, context(f))
      expect(result.state).toBe('FAILED')
      if (variant === 'wrong-chinese') {
        expect(f.requests).toHaveLength(2)
        expect(result.cases[1]).toMatchObject({ state: 'FAILED', reason: 'RESPONSE_MISMATCH' })
        expect(result.cases.slice(2).every((item) => item.state === 'NOT_RUN')).toBe(true)
      } else {
        expect(f.requests).toHaveLength(7)
        expect(result.cases[6]).toMatchObject({ state: 'FAILED', reason: 'STREAM_DELTAS_MISSING' })
        expect(result.cases[7].state).toBe('NOT_RUN')
      }
      expect(f.close).toHaveBeenCalledOnce()
    }
  )
  it.each(['interrupted', 'lost-transport'] as const)(
    'preserves interruption/unknown without replay: %s',
    async (variant) => {
      const f = fixture(variant),
        result = await f.runner.run(f.config.operationId, context(f))
      expect(result.state).toBe(variant === 'interrupted' ? 'CANCELLED' : 'UNKNOWN')
      expect(f.requests).toHaveLength(1)
      expect(f.close).toHaveBeenCalledOnce()
      expect(JSON.stringify(result)).not.toContain('sk-secret')
      const claims = vi.mocked(f.identity.claimNativeDiagnosticKey).mock.calls.length
      await expect(f.runner.run(f.config.operationId, context(f))).rejects.toThrow(
        'already attempted'
      )
      expect(vi.mocked(f.identity.claimNativeDiagnosticKey).mock.calls).toHaveLength(claims)
      expect(f.start).toHaveBeenCalledOnce()
    }
  )
  it('never starts a turn after an uncertain Key delivery', async () => {
    const f = fixture('unconfirmed-key'),
      result = await f.runner.run(f.config.operationId, context(f))
    expect(result).toMatchObject({
      state: 'UNKNOWN',
      failureStage: 'KEY_DELIVERY',
      runtimeClosed: true
    })
    expect(f.requests).toHaveLength(0)
    expect(f.turns).toHaveLength(0)
    expect(result.cases.every((item) => item.state === 'NOT_RUN')).toBe(true)
  })
  it('stops the original native runtime when the server revokes the source during a turn', async () => {
    const f = fixture('revoked'),
      result = await f.runner.run(f.config.operationId, context(f))
    expect(result.state).toBe('UNKNOWN')
    expect(f.requests).toHaveLength(1)
    expect(f.identity.readNativeDiagnosticBootstrap).toHaveBeenCalledTimes(2)
    expect(f.close).toHaveBeenCalledOnce()
  })
  it('cannot replay a suite after the encrypted journal disappears', async () => {
    const f = fixture()
    await f.runner.run(f.config.operationId, context(f))
    await unlink(join(root, 'enterprise/native-diagnostic-cases.json'))
    await expect(f.runner.run(f.config.operationId, context(f))).rejects.toThrow('journal missing')
    expect(f.start).toHaveBeenCalledOnce()
  })
})
