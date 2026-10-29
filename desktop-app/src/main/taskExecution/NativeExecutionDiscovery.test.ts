import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeExecution } from './NativeExecution'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeThreadHost } from './NativeThreadHost'
import type { LocalNativeTurn } from './NativeTurn'
import type { NativeTurnCredential } from './NativeTurnCredentials'
import type { LocalThreadOwner, ThreadOwnerStore } from './ThreadOwnerStore'

const state = vi.hoisted(() => ({
  credentials: [] as NativeTurnCredential[],
  predecessors: new Set<string>(),
  waits: [] as Array<{ milliseconds: number; resume(): void }>
}))

// Exercise the real monitor/journal/abort lifecycle with a controlled idle wait.
// Owner and credential validation have separate contract tests.
vi.mock('./NativeTurn', async (original) => ({
  ...(await original<typeof import('./NativeTurn')>()),
  requireNativeTurnOwner: vi.fn()
}))
vi.mock('./NativeTurnCredentials', () => ({
  nativeTurnCredentials: () => state.credentials
}))
vi.mock('./CredentialRotationJournal', async (original) => ({
  ...(await original<typeof import('./CredentialRotationJournal')>()),
  adoptedCredentialPredecessors: () => state.predecessors
}))
vi.mock('node:timers/promises', () => ({
  setTimeout: (milliseconds: number, _: unknown, { signal }: { signal: AbortSignal }) =>
    new Promise<void>((resolve, reject) => {
      signal.throwIfAborted()
      const abort = (): void => reject(new Error('Idle wait aborted'))
      signal.addEventListener('abort', abort, { once: true })
      state.waits.push({
        milliseconds,
        resume: () => {
          signal.removeEventListener('abort', abort)
          resolve()
        }
      })
    })
}))

function fixture(
  deadlineMilliseconds = 60_000,
  admissionV2 = false
): {
  result: Promise<LocalNativeTurn>
  lookup: ReturnType<typeof vi.fn>
  signal: AbortController
  complete(): void
  turn(): LocalNativeTurn
} {
  const intent = {
    schemaVersion: admissionV2 ? 2 : 1,
    operationId: randomUUID(),
    preparationOperationId: randomUUID(),
    claimOperationId: randomUUID(),
    taskId: randomUUID(),
    nativeThreadId: 'original-thread',
    executionInstanceId: randomUUID(),
    selection: { modelId: '1', revision: '1', priceRevision: '1' },
    expiresAt: new Date(Date.now() + deadlineMilliseconds).toISOString()
  } as LocalNativeTurn['intent']
  let turn: LocalNativeTurn = {
    intent,
    nativeTurnId: null,
    state: 'STARTING',
    confirmations: []
  }
  const owner = {
    operationId: randomUUID(),
    bootstrap: { receipt: {} },
    generationOperations: [
      {
        intent: { operationId: intent.preparationOperationId },
        receipt: {
          state: 'PREPARED',
          preparation: { generation: '1', bindingId: randomUUID(), lease: { id: randomUUID() } }
        }
      }
    ],
    credentialOperations: [
      { intent: { operationId: intent.claimOperationId }, materialState: 'CONSUMED' }
    ]
  } as unknown as LocalThreadOwner
  state.credentials = [
    {
      credentialId: randomUUID(),
      deliveryId: randomUUID(),
      leaseSequence: '1',
      fingerprint: 'a'.repeat(64),
      expiresAt: Date.now() + deadlineMilliseconds
    }
  ]
  const store = {
    read: vi.fn(async () => [{ ...owner, nativeTurns: [turn] }]),
    updateNativeTurn: vi.fn(
      async (
        _owner: string,
        _intent: string,
        mutate: (value: LocalNativeTurn) => LocalNativeTurn
      ) => {
        turn = mutate(turn)
        return turn
      }
    )
  }
  const lookup = vi.fn<ExecutionIdentity['findNativeRequestHold']>(async () => undefined)
  let complete!: () => void
  const native = {
    turn: vi.fn(
      async (
        _thread: string,
        _bootstrap: unknown,
        callbacks: Parameters<NativeThreadHost['turn']>[2]
      ) =>
        new Promise((resolve, reject) => {
          callbacks.signal.addEventListener('abort', () => reject(new Error('Native stopped')), {
            once: true
          })
          complete = () => {
            callbacks.onTerminal?.()
            resolve({ id: 'original-turn', status: 'completed' })
          }
          void Promise.resolve(callbacks.onKnownTurn?.('original-turn')).catch(reject)
        })
    ),
    abortCreation: vi.fn(async () => undefined)
  }
  const signal = new AbortController()
  const execution = new NativeExecution(
    store as unknown as ThreadOwnerStore,
    native as unknown as NativeThreadHost,
    {
      findNativeRequestHold: lookup,
      findNativeRequestRegistration: lookup
    } as unknown as ExecutionIdentity
  )
  const result = execution.run(owner, intent, 'original input', signal.signal, () => undefined)
  return { result, lookup, signal, complete: () => complete(), turn: () => turn }
}

async function nextWait(index: number): Promise<void> {
  await vi.waitFor(() => expect(state.waits).toHaveLength(index + 1))
}

beforeEach(() => {
  state.waits.length = 0
  state.predecessors.clear()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('bounded Main hold discovery during an original native turn', () => {
  it('discovers immediately, backs off empty reads and retains a one-second ceiling', async () => {
    const run = fixture()
    await nextWait(0)
    expect(run.lookup).toHaveBeenCalledTimes(1)
    for (let index = 0; index < 5; index++) {
      state.waits[index].resume()
      await nextWait(index + 1)
    }
    expect(state.waits.map((wait) => wait.milliseconds)).toEqual([100, 200, 400, 800, 1_000, 1_000])
    expect(run.lookup).toHaveBeenCalledTimes(6)
    run.complete()
    expect((await run.result).state).toBe('COMPLETED')
    expect(run.lookup).toHaveBeenCalledTimes(6)
  })

  it('restarts fast discovery when the consumed credential or lease scope changes', async () => {
    const run = fixture()
    for (let index = 0; index < 5; index++) {
      await nextWait(index)
      state.waits[index].resume()
    }
    await nextWait(5)
    state.credentials = [{ ...state.credentials[0], leaseSequence: '2' }]
    state.waits[5].resume()
    await nextWait(6)
    expect(state.waits[6].milliseconds).toBe(100)
    const credentialId = randomUUID()
    state.credentials = [{ ...state.credentials[0], credentialId }]
    state.waits[6].resume()
    await nextWait(7)
    expect(state.waits[7].milliseconds).toBe(100)
    expect(run.lookup.mock.lastCall?.[0]).toMatchObject({ credentialId })
    run.complete()
    await run.result
  })

  it.each([false, true])(
    'stops new discovery for adopted predecessors while retaining unadopted candidates (V2=%s)',
    async (admissionV2) => {
      const run = fixture(60_000, admissionV2)
      try {
        await nextWait(0)
        const root = state.credentials[0]
        const first = {
          ...root,
          credentialId: randomUUID(),
          leaseSequence: '2',
          replacement: { materialState: 'CONSUMED' }
        } as NativeTurnCredential
        state.credentials = [root, { ...root, leaseSequence: '2' }, first]
        state.waits[0].resume()
        await nextWait(1)
        expect(
          run.lookup.mock.calls
            .slice(1)
            .flatMap(([scope]) => [scope.credentialId, ...(scope.additionalCredentialIds ?? [])])
        ).toEqual([root.credentialId, first.credentialId])
        expect(run.lookup.mock.calls.slice(1)).toHaveLength(admissionV2 ? 1 : 2)
        state.predecessors.add(root.credentialId)
        const beforeFirst = run.lookup.mock.calls.length
        state.waits[1].resume()
        await nextWait(2)
        expect(
          run.lookup.mock.calls
            .slice(beforeFirst)
            .flatMap(([scope]) => [scope.credentialId, ...(scope.additionalCredentialIds ?? [])])
        ).toEqual([first.credentialId])
        const second = { ...first, credentialId: randomUUID(), leaseSequence: '3' }
        state.credentials = [...state.credentials, { ...first, leaseSequence: '3' }, second]
        const beforePending = run.lookup.mock.calls.length
        state.waits[2].resume()
        await nextWait(3)
        expect(
          run.lookup.mock.calls
            .slice(beforePending)
            .flatMap(([scope]) => [scope.credentialId, ...(scope.additionalCredentialIds ?? [])])
        ).toEqual([first.credentialId, second.credentialId])
        expect(run.lookup.mock.calls.slice(beforePending)).toHaveLength(admissionV2 ? 1 : 2)
        state.predecessors.add(first.credentialId)
        const beforeSecond = run.lookup.mock.calls.length
        state.waits[3].resume()
        await nextWait(4)
        expect(
          run.lookup.mock.calls
            .slice(beforeSecond)
            .flatMap(([scope]) => [scope.credentialId, ...(scope.additionalCredentialIds ?? [])])
        ).toEqual([second.credentialId])
        expect(state.credentials).toHaveLength(5)
        expect(state.waits[4].milliseconds).toBe(100)
      } finally {
        run.complete()
        await run.result
      }
    }
  )

  it.each([
    { cause: 'cancel', admissionV2: false },
    { cause: 'deadline', admissionV2: false },
    { cause: 'cancel', admissionV2: true },
    { cause: 'deadline', admissionV2: true }
  ])(
    'interrupts an idle wait on $cause (V2=$admissionV2) and preserves UNKNOWN without another lookup',
    async ({ cause, admissionV2 }) => {
      const run = fixture(500, admissionV2)
      const outcome = expect(run.result).rejects.toThrow(
        'inspect the original turn and hold metadata'
      )
      await nextWait(0)
      if (cause === 'cancel') run.signal.abort()
      else await vi.advanceTimersByTimeAsync(500)
      await outcome
      expect(run.turn().state).toBe('UNKNOWN')
      expect(run.lookup).toHaveBeenCalledTimes(1)
    }
  )
})
