import { adoptedCredentialPredecessors } from './CredentialRotationJournal'
import { nativeChatBootstrapForPreparation } from './NativeChatWorkflow'
import type { CodexRunEvent } from '@daswork/codex-app-server-client'
import { setTimeout as delay } from 'node:timers/promises'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeThreadHost } from './NativeThreadHost'
import type { ThreadOwnerStore, LocalThreadOwner } from './ThreadOwnerStore'
import { requireNativeTurnOwner, type LocalNativeTurn, type NativeTurnIntent } from './NativeTurn'
import { nativeTurnCredentials } from './NativeTurnCredentials'
import {
  nativeRequestRegistrationProofPayload,
  type NativeRequestRegistration
} from './NativeRequestRegistration'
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
    onEvent?: (event: CodexRunEvent) => void,
    readCredentialDeadline?: () => number
  ): Promise<LocalNativeTurn> {
    const bootstrap = nativeChatBootstrapForPreparation(owner, intent.preparationOperationId)
    if (!bootstrap?.receipt) throw new Error('Original generation bootstrap unavailable')
    const stop = new AbortController(),
      monitorStop = new AbortController()
    const combined = AbortSignal.any([signal, stop.signal])
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined
    let terminal = false
    const clearDeadline = (): void => {
      if (deadlineTimer !== undefined) clearTimeout(deadlineTimer)
      deadlineTimer = undefined
    }
    const authorityExpiresAt = Date.parse(intent.authorityExpiresAt ?? intent.expiresAt)
    const expiresAt = (): number =>
      Math.min(authorityExpiresAt, readCredentialDeadline?.() ?? Date.parse(intent.expiresAt))
    const startedAt = performance.now()
    const wallStartedAt = Date.now()
    const remaining = (): number =>
      Math.min(
        expiresAt() - Date.now(),
        expiresAt() - wallStartedAt - (performance.now() - startedAt)
      )
    const enforceDeadline = (): void => {
      if (terminal) return
      // Bound both clocks: a wall-clock rollback or a timer's signed-32-bit range cannot extend the turn.
      const left = remaining()
      if (left <= 0) {
        stop.abort()
        return
      }
      deadlineTimer = setTimeout(enforceDeadline, Math.min(left, 2_147_483_647))
      deadlineTimer.unref?.()
    }
    let monitor: Promise<void> | undefined, monitorFailure: unknown
    const current = (): void => {
      requireCurrent()
      if (combined.aborted || terminal || remaining() <= 0)
        throw new Error('Original turn authority unavailable')
    }
    const update = (mutate: (turn: LocalNativeTurn) => LocalNativeTurn): Promise<LocalNativeTurn> =>
      this.store.updateNativeTurn(owner.operationId, intent.operationId, (turn) => {
        if (!turn) throw new Error('Original turn intent unavailable')
        return mutate(turn)
      })
    const watch = async (): Promise<void> => {
      let idleDelay = 100
      let discoveryScope = ''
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
        // V2 proof does not commit activation/adoption. Observe only pending original IDs;
        // once an execution exists its lifecycle/deadline belongs to the gateway.
        for (const entry of turn.registrations ?? []) {
          if (entry.outcome?.registration.state !== 'PROVED' || entry.outcome.execution) continue
          const outcome = await this.identity.readNativeRequestRegistration(
            entry.original.id,
            AbortSignal.any([combined, monitorStop.signal])
          )
          await update((value) => ({
            ...value,
            registrations: value.registrations!.map((item) =>
              item.original.id === entry.original.id ? { ...item, outcome } : item
            )
          }))
          if (terminal || monitorStop.signal.aborted) return
          current()
          if (
            outcome.registration.state !== 'PROVED' ||
            outcome.execution?.state === 'UNKNOWN' ||
            (!outcome.execution && Date.parse(entry.original.expiresAt) <= Date.now())
          )
            throw new Error('Original V2 final admission unavailable')
        }
        const prepared = latest.generationOperations!.find(
          (entry) => entry.intent.operationId === intent.preparationOperationId
        )!.receipt!
        if (prepared.state !== 'PREPARED') throw new Error('Original preparation unavailable')
        const claim = latest.credentialOperations!.find(
          (entry) => entry.intent.operationId === intent.claimOperationId
        )!
        const predecessors = adoptedCredentialPredecessors(latest, intent.preparationOperationId)
        const credentials = nativeTurnCredentials(latest, turn).filter(
          (entry) =>
            !predecessors.has(entry.credentialId) &&
            (entry.replacement
              ? entry.replacement.materialState === 'CONSUMED'
              : claim.materialState === 'CONSUMED')
        )
        if (!credentials.length) throw new Error('Consumed turn credential unavailable')
        const scope = JSON.stringify([
          nativeTurnId,
          credentials.map((entry) => [entry.credentialId, entry.leaseSequence])
        ])
        if (scope !== discoveryScope) idleDelay = 100
        discoveryScope = scope
        let hold: NativeRequestHold | NativeRequestRegistration | undefined
        // V2 reads the current credential and all consumed, unadopted candidates together.
        // Retained original IDs and the exact returned owner still have independent checks.
        const credentialIds = [...new Set(credentials.map((entry) => entry.credentialId))]
        for (const credentialId of intent.schemaVersion === 2
          ? credentialIds.slice(0, 1)
          : credentialIds) {
          hold = await (
            intent.schemaVersion === 2
              ? this.identity.findNativeRequestRegistration.bind(this.identity)
              : this.identity.findNativeRequestHold.bind(this.identity)
          )(
            {
              taskId: intent.taskId,
              generation: prepared.preparation.generation,
              credentialId,
              ...(intent.schemaVersion === 2 && credentialIds.length > 1
                ? { additionalCredentialIds: credentialIds.slice(1) }
                : {}),
              bindingId: prepared.preparation.bindingId,
              leaseId: prepared.preparation.lease.id,
              executionInstanceId: intent.executionInstanceId,
              nativeThreadId: intent.nativeThreadId,
              nativeTurnId
            },
            AbortSignal.any([combined, monitorStop.signal])
          )
          if (hold || terminal || monitorStop.signal.aborted) break
          current()
        }
        if (terminal || monitorStop.signal.aborted) return
        current()
        if (hold?.schemaVersion === 2) {
          const registration = hold
          if (turn.registrations?.some((entry) => entry.original.id === registration.id))
            throw new Error('Original V2 proof already attempted; metadata recovery only')
          requireNativeTurnOwner(latest, {
            ...turn,
            registrations: [
              ...(turn.registrations ?? []),
              { original: registration, confirmationHash: null, outcome: null }
            ]
          })
          // V2 proof is ownership only. The final Java transaction owns all current business
          // checks and activation; a proof acknowledgement never implies a RUNNING task.
          const result = await this.identity.proveNativeRequestRegistration(
            {
              registrationId: registration.id,
              owner: registration.owner,
              nativeTurnId,
              route: `dw-model-${intent.selection.modelId}-r${intent.selection.revision}-p${intent.selection.priceRevision}`,
              requestDigest: registration.requestDigest
            },
            {
              signal: combined,
              requireCurrent: current,
              beforeSign: async (original) => {
                current()
                if (
                  !nativeRequestRegistrationProofPayload(registration).equals(
                    nativeRequestRegistrationProofPayload(original)
                  )
                )
                  throw new Error('Original V2 request changed before signing')
                await update((value) => ({
                  ...value,
                  registrations: [
                    ...(value.registrations ?? []),
                    { original, confirmationHash: null, outcome: null }
                  ]
                }))
              },
              beforePost: async (confirmationHash) => {
                current()
                await update((value) => ({
                  ...value,
                  registrations: value.registrations!.map((entry) =>
                    entry.original.id === registration.id ? { ...entry, confirmationHash } : entry
                  )
                }))
              }
            }
          )
          await update((value) => ({
            ...value,
            registrations: value.registrations!.map((entry) =>
              entry.original.id === registration.id ? { ...entry, outcome: result } : entry
            )
          }))
          if (result.registration.state !== 'PROVED' || result.execution?.state === 'UNKNOWN')
            throw new Error('Original V2 proof unavailable')
          idleDelay = 100
        }
        if (hold?.schemaVersion === 1) {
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
          const credential = credentials.find(
            (entry) =>
              entry.credentialId === hold.owner.credentialId &&
              entry.leaseSequence === hold.owner.leaseSequence &&
              entry.fingerprint === hold.owner.nativeKeyFingerprint
          )
          if (!credential) throw new Error('Hold credential lacks consumed delivery')
          const freshClaim = credential.replacement
            ? await this.identity.readReplacementKeyOperation(
                credential.replacement.intent,
                combined
              )
            : await this.identity.readCredentialOperation(claim.intent, combined)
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
            freshClaim.credential.id !== credential.credentialId ||
            freshClaim.credential.deliveryId !== credential.deliveryId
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
          idleDelay = 100
        }
        // Empty discovery during a long SSE must not continuously contend with its deadline checks.
        // Admission and execution deadlines remain authoritative and cancellation interrupts this wait.
        const wait = idleDelay
        if (!hold) idleDelay = Math.min(1_000, idleDelay * 2)
        await delay(wait, undefined, {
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
          if (combined.aborted || remaining() <= 0)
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
                if (combined.aborted || remaining() <= 0)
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
          clearDeadline()
          monitorStop.abort()
        }
      })
      terminal = true
      clearDeadline()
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
      clearDeadline()
      monitorStop.abort()
    }
  }

  /** Read only: never re-sign, recreate a turn or claim another upstream send after uncertainty. */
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
