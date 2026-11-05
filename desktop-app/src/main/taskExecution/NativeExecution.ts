import type { ExecutionIdentity } from './ExecutionIdentity'
import { type NativeRequestHold } from './NativeRequestHoldProof'
import type { NativeThreadHost } from './NativeThreadHost'
import { type LocalNativeTurn } from './NativeTurn'
import type { ThreadOwnerStore } from './ThreadOwnerStore'

/** Main business admission only. The original native connection supplies IDs; no independent process attestation is claimed. */
export class NativeExecution {
  constructor(
    private readonly store: ThreadOwnerStore,
    _native: NativeThreadHost,
    private readonly identity: ExecutionIdentity
  ) {}

  async recover(ownerOperationId: string, turnOperationId: string): Promise<LocalNativeTurn> {
    const owner = (await this.store.read()).find((entry) => entry.operationId === ownerOperationId)
    const turn = owner?.nativeTurns?.find((entry) => entry.intent.operationId === turnOperationId)
    if (!owner || !turn) throw new Error('Original turn journal unavailable')
    for (const entry of turn.registrations ?? []) {
      const outcome = await this.identity.readNativeRequestRegistration(entry.original.id)
      await this.store.updateNativeTurn(ownerOperationId, turnOperationId, (latest) => {
        if (!latest) throw new Error('Original V2 turn unavailable')
        return {
          ...latest,
          registrations: latest.registrations!.map((item) =>
            item.original.id === entry.original.id ? { ...item, outcome } : item
          )
        }
      })
    }
    for (const entry of turn.confirmations) {
      const outcome: NativeRequestHold = await this.identity.readNativeRequestHold(
        entry.original.id
      )
      await this.store.updateNativeTurn(ownerOperationId, turnOperationId, (latest) => {
        if (!latest) throw new Error('Original turn unavailable')
        return {
          ...latest,
          confirmations: latest.confirmations.map((item) =>
            item.original.id === entry.original.id ? { ...item, outcome } : item
          )
        }
      })
    }
    return (await this.store.read())
      .find((entry) => entry.operationId === ownerOperationId)!
      .nativeTurns!.find((entry) => entry.intent.operationId === turnOperationId)!
  }
}
