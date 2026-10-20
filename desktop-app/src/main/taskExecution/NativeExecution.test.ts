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
