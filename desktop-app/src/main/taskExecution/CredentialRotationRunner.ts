import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { ThreadOwnerStore } from './ThreadOwnerStore'
import type { NativeTurnIntent } from './NativeTurn'
import type { CredentialClaimScope, CredentialRecipient } from './TaskService'
import {
  requireNewCredentialRotation,
  credentialRotationSource,
  type LocalCredentialReplacement
} from './CredentialRotationJournal'
import { replacementCredentialDelivery } from './CredentialReplacementDelivery'

export type CredentialRotationTarget = {
  scope: CredentialClaimScope
  recipient: CredentialRecipient
  current(): void
  install(scope: CredentialClaimScope, expiresAt: number): void
  withdraw(): Promise<void>
}

/** One candidate per adopted source. Ambiguous effects retain their original operation and never repeat. */
export class CredentialRotationRunner {
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly identity: ExecutionIdentity
  ) {}

  /** Follow the same native execution; each next cycle still needs exact adoption and the original authority. */
  async follow(
    ownerOperationId: string,
    turn: NativeTurnIntent,
    target: CredentialRotationTarget,
    signal: AbortSignal
  ): Promise<void> {
    if (!target.recipient.replace) return
    try {
      while (!signal.aborted) {
        target.current()
        await this.run(ownerOperationId, turn, target, signal)
        await delay(100, undefined, { signal })
      }
    } catch {
      // The active execution owns withdrawal. UNKNOWN journal entries grant no further effects.
    }
  }

  async run(
    ownerOperationId: string,
    turn: NativeTurnIntent,
    target: CredentialRotationTarget,
    signal: AbortSignal
  ): Promise<void> {
    const ceiling = Date.parse(turn.authorityExpiresAt ?? turn.expiresAt)
    const originalExpiry = Date.parse(target.scope.expiresAt)
    if (!target.recipient.replace || ceiling <= originalExpiry) return
    let claimOperationId: string | undefined
    let materialTouched = false
    const current = (): void => {
      if (signal.aborted) throw new Error('Original rotation stopped')
      target.current()
    }
    try {
      let renewal: LocalCredentialReplacement | undefined
      // Leave time for separate renewal, ISSUE and one-use CLAIM. Do not delay the hold monitor.
      for (let attempts = 0; attempts < 8; ) {
        current()
        const owner = (await this.store.read()).find(
          (value) => value.operationId === ownerOperationId
        )
        if (!owner) return
        let source: ReturnType<typeof credentialRotationSource>
        try {
          source = credentialRotationSource(owner, turn.preparationOperationId)
        } catch {
          return
        }
        if (
          source.credentialId !== target.scope.credentialId ||
          source.deliveryId !== target.scope.deliveryId
        )
          return
        const prepared = owner.generationOperations?.find(
          (entry) => entry.intent.operationId === turn.preparationOperationId
        )?.receipt
        if (prepared?.state !== 'PREPARED') return
        let ready = false
        try {
          requireNewCredentialRotation(owner, turn.preparationOperationId)
          ready = true
        } catch {
          // STARTING or an as-yet unconfirmed native turn grants no rotation rights.
        }
        if (!ready || originalExpiry - Date.now() > 60_000) {
          await delay(100, undefined, { signal })
          continue
        }
        attempts++
        const operationId = randomUUID()
        const receipt = await this.identity.prepareCredentialReplacement(
          {
            operationId,
            taskId: turn.taskId,
            generation: prepared.preparation.generation,
            expectedVersion: (BigInt(prepared.version) + 1n).toString(),
            expectedLeaseSequence: source.leaseSequence,
            preparationOperationId: turn.preparationOperationId
          },
          async (intent) => {
            current()
            const reserved = await this.store.reserveCredentialReplacement(ownerOperationId, {
              intent,
              sessionRef: turn.sessionRef,
              receipt: null
            })
            if (!reserved.fresh) throw new Error('Original renewal already attempted')
            current()
          },
          signal
        )
        // Retain known receipts even if cancellation has since withdrawn new-effect rights.
        await this.store.recordCredentialReplacementReceipt(ownerOperationId, receipt)
        current()
        if (receipt.state === 'REJECTED') {
          if (receipt.errorCode !== 'BINDING_LEASE_REQUEST_PENDING') return
          await delay(1000, undefined, { signal })
          continue
        }
        renewal = (await this.store.read())
          .find((value) => value.operationId === ownerOperationId)
          ?.credentialReplacements?.find((entry) => entry.intent.operationId === operationId)
        break
      }
      if (renewal?.receipt?.state !== 'ACCEPTED') return
      const accepted = renewal.receipt
      current()
      const input = {
        taskId: turn.taskId,
        generation: accepted.generation,
        expectedVersion: accepted.expectedVersion,
        expectedLeaseSequence: accepted.lease.sequenceAfter,
        replacementOperationId: accepted.operationId
      }
      const issueId = randomUUID()
      const issue = await this.identity.issueReplacementKey(
        {
          ...input,
          operationId: issueId,
          action: 'ISSUE'
        },
        accepted,
        async (intent) => {
          current()
          const reserved = await this.store.reserveReplacementKeyOperation(ownerOperationId, {
            intent,
            sessionRef: turn.sessionRef,
            receipt: null
          })
          if (!reserved.fresh) throw new Error('Original ISSUE already attempted')
          current()
        },
        signal
      )
      await this.store.updateReplacementKeyOperation(ownerOperationId, issueId, (entry) => ({
        ...entry,
        receipt: issue
      }))
      current()
      if (
        issue.state !== 'ACCEPTED' ||
        issue.credential.state !== 'ACTIVE' ||
        issue.credential.cleanupState !== 'NOT_REQUESTED'
      )
        return
      claimOperationId = randomUUID()
      let installed: CredentialClaimScope | undefined
      const result = await this.identity.claimReplacementKey(
        {
          ...input,
          operationId: claimOperationId,
          action: 'CLAIM'
        },
        accepted,
        async (intent) => {
          current()
          const reserved = await this.store.reserveReplacementKeyOperation(ownerOperationId, {
            intent,
            sessionRef: turn.sessionRef,
            receipt: null,
            materialState: 'UNCONFIRMED'
          })
          if (!reserved.fresh) throw new Error('Original CLAIM already attempted')
          current()
        },
        async (metadata, material, callbackSignal, receipt) => {
          current()
          if (callbackSignal.aborted) throw new Error('Original material delivery stopped')
          const claim = await this.store.updateReplacementKeyOperation(
            ownerOperationId,
            claimOperationId!,
            (entry) => ({ ...entry, receipt, delivery: metadata, materialState: 'CONSUMING' })
          )
          current()
          const evidence = { renewal: renewal!, claim }
          const expected = replacementCredentialDelivery(
            target.scope,
            evidence,
            Number.MAX_SAFE_INTEGER
          ).scope
          materialTouched = true
          installed = await target.recipient.replace!(
            target.scope,
            evidence,
            material,
            AbortSignal.any([signal, callbackSignal])
          )
          if (
            Object.entries(expected).some(
              ([field, value]) =>
                field !== 'expiresAt' && installed![field as keyof CredentialClaimScope] !== value
            ) ||
            Date.parse(installed.expiresAt) > Date.parse(expected.expiresAt) ||
            !Number.isFinite(Date.parse(installed.expiresAt)) ||
            Date.parse(installed.expiresAt) <= Date.now()
          )
            throw new Error('Installed candidate differs from original delivery')
          current()
        },
        signal
      )
      const recorded = await this.store.updateReplacementKeyOperation(
        ownerOperationId,
        claimOperationId,
        (entry) => ({
          ...entry,
          receipt: entry.receipt ?? result.receipt,
          materialState:
            result.receipt.state === 'REJECTED'
              ? 'NOT_RECEIVED'
              : result.delivery === 'CONSUMED' && installed && entry.materialState === 'CONSUMING'
                ? 'CONSUMED'
                : 'CLEANUP_REQUIRED'
        })
      )
      current()
      if (recorded.materialState !== 'CONSUMED' || !installed)
        throw new Error('Candidate material consumption unconfirmed')
      // Advance the live timer only after durable consumption and the private channel's RAM install.
      target.install(installed, Math.min(ceiling, Date.parse(installed.expiresAt)))
    } catch {
      if (claimOperationId)
        await this.store
          .updateReplacementKeyOperation(ownerOperationId, claimOperationId, (entry) =>
            entry.materialState === 'NOT_RECEIVED'
              ? entry
              : { ...entry, materialState: 'CLEANUP_REQUIRED' }
          )
          .catch(() => undefined)
      if (materialTouched) await target.withdraw().catch(() => undefined)
    }
  }
}
