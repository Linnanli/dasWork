import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { EnterpriseNativeExecution } from './EnterpriseNativeExecution'
import type { EnterpriseThreadOwnerStore, LocalThreadOwner } from './EnterpriseThreadOwnerStore'
import type { EnterpriseNativeThreadHost } from './EnterpriseNativeThreadHost'
import type { EnterpriseExecutionIdentity } from './EnterpriseExecutionIdentity'

describe('original Main turn recovery boundary', () => {
  it('does not manufacture a missing owner or turn, run native or sign any hold', async () => {
    const store = { read: vi.fn(async () => []), updateNativeTurn: vi.fn() }
    const native = { turn: vi.fn(), start: vi.fn() }
    const identity = { readNativeRequestHold: vi.fn(), confirmNativeRequestHold: vi.fn() }
    const execution = new EnterpriseNativeExecution(
      store as unknown as EnterpriseThreadOwnerStore,
      native as unknown as EnterpriseNativeThreadHost,
      identity as unknown as EnterpriseExecutionIdentity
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
    const execution = new EnterpriseNativeExecution(
      store as unknown as EnterpriseThreadOwnerStore,
      native as unknown as EnterpriseNativeThreadHost,
      identity as unknown as EnterpriseExecutionIdentity
    )
    expect(await execution.recover(operationId, turnId)).toBe(turn)
    expect(native.turn).not.toHaveBeenCalled()
    expect(identity.confirmNativeRequestHold).not.toHaveBeenCalled()
    expect(identity.readNativeRequestHold).not.toHaveBeenCalled()
  })
})
