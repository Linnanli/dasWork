import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { NativeExecution } from './NativeExecution'
import type { ThreadOwnerStore, LocalThreadOwner } from './ThreadOwnerStore'
import type { NativeThreadHost } from './NativeThreadHost'
import type { ExecutionIdentity } from './ExecutionIdentity'

describe('original Main turn recovery boundary', () => {
  it('does not manufacture a missing owner or turn, run native or sign any hold', async () => {
    const store = { read: vi.fn(async () => []), updateNativeTurn: vi.fn() }
    const native = { turn: vi.fn(), start: vi.fn() }
    const identity = { readNativeRequestHold: vi.fn(), confirmNativeRequestHold: vi.fn() }
    const execution = new NativeExecution(
      store as unknown as ThreadOwnerStore,
      native as unknown as NativeThreadHost,
      identity as unknown as ExecutionIdentity
    )
    await expect(execution.recover(randomUUID(), randomUUID())).rejects.toThrow(
      'journal unavailable'
    )
    expect(store.updateNativeTurn).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
    expect(native.start).not.toHaveBeenCalled()
    expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
  })
  it('preserves an unknown start without re-running native even when there are no hold observations', async () => {
    const operationId = randomUUID(),
      turnId = randomUUID()
    const turn = {
      intent: { operationId: turnId },
      state: 'UNKNOWN',
      nativeTurnId: null,
      confirmations: []
    }
    const store = {
      read: vi.fn(
        async () => [{ operationId, nativeTurns: [turn] }] as unknown as LocalThreadOwner[]
      ),
      updateNativeTurn: vi.fn()
    }
    const native = { turn: vi.fn() },
      identity = { readNativeRequestHold: vi.fn(), confirmNativeRequestHold: vi.fn() }
    const execution = new NativeExecution(
      store as unknown as ThreadOwnerStore,
      native as unknown as NativeThreadHost,
      identity as unknown as ExecutionIdentity
    )
    expect(await execution.recover(operationId, turnId)).toBe(turn)
    expect(native.turn).not.toHaveBeenCalled()
    expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
    expect(identity.readNativeRequestHold).not.toHaveBeenCalled()
  })
})

describe('V2 original request recovery never repeats proof or final admission', () => {
  it('uses V2 GET and preserves UNKNOWN without starting native or signing', async () => {
    const operationId = randomUUID(),
      turnId = randomUUID(),
      registrationId = randomUUID()
    let turn = {
      intent: { operationId: turnId, schemaVersion: 2 },
      state: 'UNKNOWN',
      nativeTurnId: 'turn',
      confirmations: [],
      registrations: [
        { original: { id: registrationId }, confirmationHash: 'a'.repeat(64), outcome: null }
      ]
    } as unknown as import('./NativeTurn').LocalNativeTurn
    const outcome = {
      schemaVersion: 2,
      profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
      registration: { id: registrationId },
      execution: { state: 'UNKNOWN' }
    }
    const store = {
      read: vi.fn(async () => [{ operationId, nativeTurns: [turn] }]),
      updateNativeTurn: vi.fn(async (_owner, _turn, mutate) => {
        turn = mutate(turn)
        return turn
      })
    }
    const native = { turn: vi.fn() },
      identity = {
        readNativeRequestRegistration: vi.fn(async () => outcome),
        readNativeRequestHold: vi.fn(),
        proveNativeRequestRegistration: vi.fn(),
        confirmNativeRequestHold: vi.fn()
      }
    const executor = new NativeExecution(
      store as unknown as ThreadOwnerStore,
      native as unknown as NativeThreadHost,
      identity as unknown as ExecutionIdentity
    )
    const result = await executor.recover(operationId, turnId)
    expect(result.state).toBe('UNKNOWN')
    expect(result.registrations![0].outcome).toEqual(outcome)
    expect(identity.readNativeRequestRegistration).toHaveBeenCalledExactlyOnceWith(registrationId)
    expect(identity.readNativeRequestHold).not.toHaveBeenCalled()
    expect(identity.proveNativeRequestRegistration).not.toHaveBeenCalled()
    expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
    expect(native.turn).not.toHaveBeenCalled()
  })
})
