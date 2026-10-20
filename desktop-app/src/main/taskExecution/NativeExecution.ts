import { nativeChatBootstrapForPreparation } from './NativeChatWorkflow'
import type { CodexRunEvent } from '@daswork/codex-app-server-client'
import { setTimeout as delay } from 'node:timers/promises'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeThreadHost } from './NativeThreadHost'
import type { ThreadOwnerStore, LocalThreadOwner } from './ThreadOwnerStore'
import { requireNativeTurnOwner, type LocalNativeTurn, type NativeTurnIntent } from './NativeTurn'
import {
  nativeRequestHoldConfirmationPayload,
  type NativeRequestHold
} from './NativeRequestHoldProof'

/** Main business admission only. The original native connection supplies IDs; no independent process attestation is claimed. */
export class NativeExecution {
  constructor(
    private readonly store: ThreadOwnerStore,
    private readonly native: NativeThreadHost,
    private readonly identity: ExecutionIdentity
  ) {}

  async run(
    owner: LocalThreadOwner,
    intent: NativeTurnIntent,
    text: string,
    signal: AbortSignal,
    requireCurrent: () => void,
    onEvent?: (event: CodexRunEvent) => void
  ): Promise<LocalNativeTurn> {
    const bootstrap = nativeChatBootstrapForPreparation(owner, intent.preparationOperationId)
    if (!bootstrap?.receipt) throw new Error('Original generation bootstrap unavailable')
    const stop = new AbortController(),
      monitorStop = new AbortController()
    const combined = AbortSignal.any([signal, stop.signal])
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined
    const expiresAt = Date.parse(intent.expiresAt)
    const startedAt = performance.now()
    const remainingAtStart = expiresAt - Date.now()
    const enforceDeadline = (): void => {
      // Bound both clocks: a wall-clock rollback or a timer's signed-32-bit range cannot extend the turn.
      const remaining = Math.min(
        expiresAt - Date.now(),
        remainingAtStart - (performance.now() - startedAt)
      )
      if (remaining <= 0) {
        stop.abort()
        return
      }
      deadlineTimer = setTimeout(enforceDeadline, Math.min(remaining, 2_147_483_647))
      deadlineTimer.unref?.()
    }
    let terminal = false,
      monitor: Promise<void> | undefined,
      monitorFailure: unknown
    const current = (): void => {
      requireCurrent()
      if (combined.aborted || terminal || Date.parse(intent.expiresAt) <= Date.now())
        throw new Error('Original turn authority unavailable')
    }
    const update = (mutate: (turn: LocalNativeTurn) => LocalNativeTurn): Promise<LocalNativeTurn> =>
      this.store.updateNativeTurn(owner.operationId, intent.operationId, (turn) => {
        if (!turn) throw new Error('Original turn intent unavailable')
        return mutate(turn)
      })
    const watch = async (): Promise<void> => {
      while (!terminal && !monitorStop.signal.aborted) {
        current()
        const latest = (await this.store.read()).find(
          (entry) => entry.operationId === owner.operationId
        )
        const turn = latest?.nativeTurns?.find(
          (entry) => entry.intent.operationId === intent.operationId
        )
        if (!latest || !turn || !turn.nativeTurnId || turn.state !== 'ACTIVE')
          throw new Error('Original active turn journal unavailable')
        const nativeTurnId = turn.nativeTurnId
        if (
          turn.goalTurns?.at(-1)?.status !== undefined &&
          turn.goalTurns.at(-1)!.status !== 'inProgress'
        ) {
          await delay(25, undefined, { signal: AbortSignal.any([combined, monitorStop.signal]) })
          continue
        }
        requireNativeTurnOwner(latest, turn)
        const prepared = latest.generationOperations!.find(
          (entry) => entry.intent.operationId === intent.preparationOperationId
        )!.receipt!
        if (prepared.state !== 'PREPARED') throw new Error('Original preparation unavailable')
        const claim = latest.credentialOperations!.find(
          (entry) => entry.intent.operationId === intent.claimOperationId
        )!
        if (claim.materialState !== 'CONSUMED')
          throw new Error('Original consumed claim unavailable')
        const hold = await this.identity.findNativeRequestHold(
          {
            taskId: intent.taskId,
            generation: prepared.preparation.generation,
            credentialId: prepared.preparation.credentialId,
            bindingId: prepared.preparation.bindingId,
            leaseId: prepared.preparation.lease.id,
            executionInstanceId: intent.executionInstanceId,
            nativeThreadId: intent.nativeThreadId,
            nativeTurnId
          },
          combined
        )
        if (terminal || monitorStop.signal.aborted) return
        current()
        if (hold) {
          // Re-observation can never cause another signature. An unresolved old attempt closes the turn.
          if (turn.confirmations.some((entry) => entry.original.id === hold.id))
            throw new Error('Original hold confirmation already attempted; metadata recovery only')
          requireNativeTurnOwner(latest, {
            ...turn,
            confirmations: [
              ...turn.confirmations,
              { original: hold, confirmationHash: null, outcome: null }
            ]
          })
          const task = await this.identity.readCurrentTask(latest.receipt!, combined)
          current()
          const freshClaim = await this.identity.readCredentialOperation(claim.intent, combined)
          current()
          const activated = turn.confirmations.some(
            (entry) =>
              entry.outcome?.confirmationHash !== null &&
              entry.outcome?.confirmationHash !== undefined
          )
          if (
            task.state !== (activated ? 'RUNNING' : 'READY') ||
            task.version !==
              (activated ? (BigInt(prepared.version) + 1n).toString() : prepared.version) ||
            hold.owner.taskVersion !== task.version ||
            freshClaim.state !== 'ACCEPTED' ||
            freshClaim.credential.state !== 'ACTIVE' ||
            freshClaim.credential.cleanupState !== 'NOT_REQUESTED' ||
            freshClaim.sessionRef !== intent.sessionRef ||
            freshClaim.credential.id !== prepared.preparation.credentialId ||
            freshClaim.credential.deliveryId !== prepared.preparation.credentialDeliveryId
          )
            throw new Error('Current task or credential authority changed')
          const result = await this.identity.confirmNativeRequestHold(
            {
              holdId: hold.id,
              owner: hold.owner,
              nativeTurnId,
              requestDigest: hold.requestDigest
            },
            {
              signal: combined,
              requireCurrent: current,
              beforeSign: async (original) => {
                current()
                // Discovery and the original GET must identify the same immutable transcript.
                if (
                  !nativeRequestHoldConfirmationPayload(hold).equals(
                    nativeRequestHoldConfirmationPayload(original)
                  )
                )
                  throw new Error('Original hold changed before signing')
                await update((value) => ({
                  ...value,
                  confirmations: [
                    ...value.confirmations,
                    { original, confirmationHash: null, outcome: null }
                  ]
                }))
              },
              beforePost: async (confirmationHash) => {
                current()
                await update((value) => ({
                  ...value,
                  confirmations: value.confirmations.map((entry) =>
                    entry.original.id === hold.id ? { ...entry, confirmationHash } : entry
                  )
                }))
              }
            }
          )
          // Retain a known original outcome even if a concurrent completion has withdrawn further authority.
          await update((value) => ({
            ...value,
            confirmations: value.confirmations.map((entry) =>
              entry.original.id === hold.id ? { ...entry, outcome: result } : entry
            )
          }))
          if (!['CONFIRMED', 'SEND_CLAIMED', 'UPSTREAM_FINISHED'].includes(result.state))
            throw new Error('Original confirmation did not authorize admission')
        }
        await delay(100, undefined, {
          signal: AbortSignal.any([combined, monitorStop.signal])
        })
      }
    }
    try {
      current()
      enforceDeadline()
      current()
      const result = await this.native.turn(intent.nativeThreadId, bootstrap, {
        text,
        requireActivityCurrent: () => {
          requireCurrent()
          if (combined.aborted || Date.parse(intent.expiresAt) <= Date.now())
            throw new Error('Original activity owner unavailable')
        },
        model: `dw-model-${intent.selection.modelId}-r${intent.selection.revision}-p${intent.selection.priceRevision}`,
        signal: combined,
        requireCurrent: current,
        onEvent: onEvent
          ? (event) => {
              // A real terminal notification closes hold admission immediately, but its UI projection
              // may still be delivered under the same current business owner.
              try {
                requireCurrent()
                if (combined.aborted || Date.parse(intent.expiresAt) <= Date.now())
                  throw new Error('Original message owner unavailable')
                onEvent(event)
              } catch (error) {
                // Withdraw new confirmation rights synchronously, before waiting for native shutdown.
                stop.abort()
                throw error
              }
            }
          : undefined,
        onKnownTurn: async (nativeTurnId) => {
          await update((turn) => ({
            ...turn,
            nativeTurnId,
            ...(intent.executionMode === 'GOAL'
              ? {
                  goalTurns: [
                    ...(turn.goalTurns ?? []),
                    { id: nativeTurnId, status: 'inProgress' as const }
                  ]
                }
              : {}),
            state: combined.aborted ? 'UNKNOWN' : 'ACTIVE'
          }))
          if (!combined.aborted && !terminal && !monitor) {
            monitor = watch().catch((error) => {
              if (!terminal && !monitorStop.signal.aborted) {
                monitorFailure = error
                stop.abort()
              }
            })
          }
        },
        onTurnTerminal:
          intent.executionMode === 'GOAL'
            ? async ({ id, status }) => {
                await update((turn) => ({
                  ...turn,
                  goalTurns: turn.goalTurns!.map((entry) =>
                    entry.id === id ? { ...entry, status } : entry
                  )
                }))
              }
            : undefined,
        onTerminal: () => {
          terminal = true
          monitorStop.abort()
        }
      })
      terminal = true
      monitorStop.abort()
      await monitor
      const state = {
        completed: 'COMPLETED',
        failed: 'FAILED',
        interrupted: 'INTERRUPTED',
        inProgress: 'UNKNOWN'
      } as const
      const recorded = await update((turn) => ({
        ...turn,
        nativeTurnId: result.id,
        state: state[result.status],
        ...(result.activityEvidence ? { activityEvidence: result.activityEvidence } : {}),
        ...(result.activitySnapshot ? { activitySnapshot: result.activitySnapshot } : {}),
        ...(result.goalSnapshots ? { goalSnapshots: result.goalSnapshots } : {})
      }))
      if (monitorFailure) throw new Error('Original hold confirmation unavailable')
      if (result.status !== 'completed') await this.native.abortCreation(bootstrap)
      return recorded
    } catch {
      stop.abort()
      monitorStop.abort()
      await this.native.abortCreation(bootstrap).catch(() => undefined)
      await monitor
      await update((turn) =>
        ['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state)
          ? turn
          : { ...turn, state: 'UNKNOWN' }
      ).catch(() => undefined)
      throw new Error(
        'Enterprise native turn unavailable; inspect the original turn and hold metadata'
      )
    } finally {
      if (deadlineTimer !== undefined) clearTimeout(deadlineTimer)
      monitorStop.abort()
    }
  }

  /** Read only: never re-sign, recreate a turn or claim another upstream send after uncertainty. */
  async recover(ownerOperationId: string, turnOperationId: string): Promise<LocalNativeTurn> {
    const owner = (await this.store.read()).find((entry) => entry.operationId === ownerOperationId)
    const turn = owner?.nativeTurns?.find((entry) => entry.intent.operationId === turnOperationId)
    if (!owner || !turn) throw new Error('Original turn journal unavailable')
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
