import { z } from 'zod'
import {
  desktopCredentialReplacementIntentSchema,
  desktopCredentialReplacementReceiptSchema,
  desktopReplacementKeyIntentSchema,
  desktopReplacementKeyReceiptSchema,
  requireDesktopCredentialReplacementReceipt,
  requireDesktopReplacementKeyReceipt
} from './DesktopCredentialReplacementProof'
import { enterpriseCredentialDeliveryMetadataSchema } from './CredentialDelivery'
import { nativeChatStepIds, nativeChatStopIds, nativeChatWorkflows } from './NativeChatWorkflow'
import type { LocalThreadOwner } from './ThreadOwnerStore'
import type { LocalNativeTurn } from './NativeTurn'
import {
  requireNativeRequestSnapshotTransition,
  type NativeRequestRegistration,
  type NativeRequestSnapshot
} from './NativeRequestRegistration'

export const localCredentialReplacementSchema = z
  .object({
    intent: desktopCredentialReplacementIntentSchema,
    sessionRef: z.string().uuid(),
    receipt: desktopCredentialReplacementReceiptSchema.nullable()
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (!entry.receipt) return
    try {
      requireDesktopCredentialReplacementReceipt(
        entry.receipt,
        entry.intent,
        entry.receipt.enterpriseId
      )
      if (entry.receipt.sessionRef !== entry.sessionRef) throw new Error('Session changed')
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Renewal receipt differs from original intent' })
    }
  })

const materialState = z.enum([
  'UNCONFIRMED',
  'NOT_RECEIVED',
  'CONSUMING',
  'CONSUMED',
  'CLEANUP_REQUIRED'
])
export const localReplacementKeyOperationSchema = z
  .object({
    intent: desktopReplacementKeyIntentSchema,
    sessionRef: z.string().uuid(),
    receipt: desktopReplacementKeyReceiptSchema.nullable(),
    delivery: enterpriseCredentialDeliveryMetadataSchema.optional(),
    materialState: materialState.optional()
  })
  .strict()
  .superRefine((entry, ctx) => {
    const { intent, receipt, delivery } = entry
    try {
      if (receipt) {
        requireDesktopReplacementKeyReceipt(receipt, intent, receipt.enterpriseId)
        if (receipt.sessionRef !== entry.sessionRef) throw new Error('Session changed')
      }
      if (intent.action === 'ISSUE') {
        if (entry.materialState !== undefined || delivery)
          throw new Error('ISSUE cannot deliver material')
      } else {
        if (
          !entry.materialState ||
          (receipt?.state === 'REJECTED' && entry.materialState !== 'NOT_RECEIVED') ||
          (entry.materialState === 'NOT_RECEIVED' && receipt?.state !== 'REJECTED') ||
          (['CONSUMING', 'CONSUMED'].includes(entry.materialState) &&
            (receipt?.state !== 'ACCEPTED' || receipt.credential.state !== 'ACTIVE' || !delivery))
        )
          throw new Error('Claim material state lacks original evidence')
        if (
          delivery &&
          (delivery.operationId !== intent.operationId ||
            receipt?.state !== 'ACCEPTED' ||
            receipt.credential.state !== 'ACTIVE' ||
            !['CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'].includes(entry.materialState))
        )
          throw new Error('Delivery lacks original accepted claim')
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'Replacement Key differs from original action or delivery'
      })
    }
  })
export type LocalCredentialReplacement = z.infer<typeof localCredentialReplacementSchema>
export type LocalReplacementKeyOperation = z.infer<typeof localReplacementKeyOperationSchema>

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Only the final V2 transaction commits adoption; a signed proof or delivered Key does not. */
function admittedV2Requests(turn: LocalNativeTurn): Array<{
  owner: NativeRequestRegistration['owner']
  state: NonNullable<NativeRequestSnapshot['execution']>['state']
}> {
  if (turn.intent.schemaVersion !== 2) return []
  return (turn.registrations ?? []).flatMap(({ original, confirmationHash, outcome }) => {
    if (
      !confirmationHash ||
      !outcome?.execution ||
      outcome.registration.confirmationHash !== confirmationHash
    )
      return []
    requireNativeRequestSnapshotTransition(
      {
        schemaVersion: 2,
        profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
        registration: original,
        execution: null
      },
      outcome
    )
    return [{ owner: original.owner, state: outcome.execution.state }]
  })
}

/** V1 confirmation or V2 execution must match the exact consumed candidate. */
function adoptedReplacementClaim(
  owner: LocalThreadOwner,
  renewal: LocalCredentialReplacement,
  consumedOnly = false
): LocalReplacementKeyOperation | undefined {
  const receipt = renewal.receipt
  if (receipt?.state !== 'ACCEPTED') return undefined
  const claim = owner.replacementKeyOperations?.find(
    (entry) =>
      entry.intent.replacementOperationId === renewal.intent.operationId &&
      entry.intent.action === 'CLAIM' &&
      entry.receipt?.state === 'ACCEPTED' &&
      entry.delivery &&
      (consumedOnly
        ? entry.materialState === 'CONSUMED'
        : ['CONSUMED', 'CLEANUP_REQUIRED'].includes(entry.materialState ?? ''))
  )
  if (!claim?.delivery) return undefined
  const adopted = owner.nativeTurns?.some(
    (turn) =>
      turn.intent.preparationOperationId === renewal.intent.preparationOperationId &&
      (admittedV2Requests(turn).some(
        ({ owner }) =>
          owner.credentialId === receipt.credential.id &&
          owner.leaseId === receipt.lease.id &&
          owner.leaseSequence === receipt.lease.sequenceAfter &&
          owner.nativeKeyFingerprint === claim.delivery!.fingerprint
      ) ||
        turn.confirmations.some(
          ({ original, confirmationHash, outcome }) =>
            original.owner.credentialId === receipt.credential.id &&
            original.owner.leaseId === receipt.lease.id &&
            original.owner.leaseSequence === receipt.lease.sequenceAfter &&
            original.owner.nativeKeyFingerprint === claim.delivery!.fingerprint &&
            confirmationHash !== null &&
            outcome?.id === original.id &&
            outcome.confirmationHash === confirmationHash &&
            [
              'CONFIRMED',
              'SEND_CLAIMED',
              'UPSTREAM_FINISHED',
              'CANCELLED',
              'EXPIRED',
              'UNKNOWN'
            ].includes(outcome.state)
        ))
  )
  return adopted ? claim : undefined
}

/** Discovery only: actual adoption retires the predecessor, while original request scopes remain retained. */
export function adoptedCredentialPredecessors(
  owner: LocalThreadOwner,
  preparationOperationId: string
): ReadonlySet<string> {
  return new Set(
    (owner.credentialReplacements ?? []).flatMap((renewal) =>
      renewal.intent.preparationOperationId === preparationOperationId &&
      renewal.receipt?.state === 'ACCEPTED' &&
      adoptedReplacementClaim(owner, renewal)
        ? [renewal.receipt.credential.replacesCredentialId]
        : []
    )
  )
}

/** Next source within the immutable preparation; UNKNOWN and unadopted candidates stop the chain. */
export function credentialRotationSource(
  owner: LocalThreadOwner,
  preparationOperationId: string
): { credentialId: string; deliveryId: string; leaseSequence: string } {
  const prepared = owner.generationOperations?.find(
    (entry) => entry.intent.operationId === preparationOperationId
  )?.receipt
  if (prepared?.state !== 'PREPARED') throw new Error('Original preparation unavailable')
  const previous = owner.credentialReplacements?.findLast(
    (entry) =>
      entry.intent.preparationOperationId === preparationOperationId &&
      entry.receipt?.state !== 'REJECTED'
  )
  if (!previous)
    return {
      credentialId: prepared.preparation.credentialId,
      deliveryId: prepared.preparation.credentialDeliveryId,
      leaseSequence: prepared.preparation.lease.sequence
    }
  if (previous.receipt?.state !== 'ACCEPTED' || !adoptedReplacementClaim(owner, previous, true))
    throw new Error('Original unresolved or unadopted renewal already exists')
  return {
    credentialId: previous.receipt.credential.id,
    deliveryId: previous.receipt.credential.deliveryId,
    leaseSequence: previous.receipt.lease.sequenceAfter
  }
}
/** Validate retained source relationships. This journal grants no execution or native adoption rights. */
export function requireCredentialRotationOwner(owner: LocalThreadOwner): void {
  const renewals = owner.credentialReplacements ?? []
  const actions = owner.replacementKeyOperations ?? []
  const reserved = new Set([
    ...nativeChatWorkflows(owner).flatMap((entry) => [
      entry.requestId,
      ...nativeChatStepIds(entry)
    ]),
    ...(owner.chatStop ? nativeChatStopIds(owner.chatStop) : [])
  ])
  if ([...renewals, ...actions].some((entry) => reserved.has(entry.intent.operationId)))
    throw new Error('Rotation cannot reuse a reserved workflow or stop operation')
  const heads = new Map<string, LocalCredentialReplacement>()
  const credentialIds = new Set<string>()
  const deliveryIds = new Set<string>()
  for (const renewal of renewals) {
    const { intent, receipt } = renewal
    const preparation = owner.generationOperations?.find(
      (entry) => entry.intent.operationId === intent.preparationOperationId
    )?.receipt
    const turn = owner.nativeTurns?.find(
      (entry) => entry.intent.preparationOperationId === intent.preparationOperationId
    )
    const originalClaim = owner.credentialOperations?.find(
      (entry) => entry.intent.operationId === turn?.intent.claimOperationId
    )
    const previous = heads.get(intent.preparationOperationId)
    if (
      previous &&
      (previous.receipt?.state !== 'ACCEPTED' || !adoptedReplacementClaim(owner, previous))
    )
      throw new Error('Original unresolved or unadopted renewal already exists')
    const prior = previous?.receipt?.state === 'ACCEPTED' ? previous.receipt : undefined
    const root = preparation?.state === 'PREPARED' ? preparation.preparation : undefined
    const parentId = prior?.credential.id ?? root?.credentialId
    const parentDelivery = prior?.credential.deliveryId ?? root?.credentialDeliveryId
    const sequence = prior?.lease.sequenceAfter ?? root?.lease.sequence
    if (
      !owner.receipt ||
      preparation?.state !== 'PREPARED' ||
      !turn ||
      !originalClaim?.delivery ||
      originalClaim.receipt?.state !== 'ACCEPTED' ||
      intent.taskId !== owner.receipt.taskId ||
      intent.generation !== preparation.preparation.generation ||
      intent.expectedVersion !== (BigInt(preparation.version) + 1n).toString() ||
      intent.expectedLeaseSequence !== sequence ||
      renewal.sessionRef !== preparation.sessionRef ||
      intent.executionInstanceId !== preparation.executionInstanceId ||
      turn.intent.sessionRef !== renewal.sessionRef ||
      turn.intent.executionInstanceId !== intent.executionInstanceId ||
      (receipt && receipt.enterpriseId !== owner.enterpriseId) ||
      (receipt?.state === 'ACCEPTED' &&
        (receipt.credential.replacesCredentialId !== parentId ||
          receipt.credential.id === preparation.preparation.credentialId ||
          receipt.credential.id === parentId ||
          credentialIds.has(receipt.credential.id) ||
          receipt.credential.deliveryId === preparation.preparation.credentialDeliveryId ||
          receipt.credential.deliveryId === parentDelivery ||
          deliveryIds.has(receipt.credential.deliveryId) ||
          receipt.lease.id !== preparation.preparation.lease.id))
    )
      throw new Error('Renewal differs from its original activated preparation')
    if (receipt?.state !== 'REJECTED') heads.set(intent.preparationOperationId, renewal)
    if (receipt?.state === 'ACCEPTED') {
      credentialIds.add(receipt.credential.id)
      deliveryIds.add(receipt.credential.deliveryId)
    }
  }
  for (const [index, action] of actions.entries()) {
    const { intent, receipt } = action
    const source = renewals.find(
      (entry) => entry.intent.operationId === intent.replacementOperationId
    )
    if (
      source?.receipt?.state !== 'ACCEPTED' ||
      intent.taskId !== source.intent.taskId ||
      intent.generation !== source.intent.generation ||
      intent.expectedVersion !== source.intent.expectedVersion ||
      intent.expectedLeaseSequence !== source.receipt.lease.sequenceAfter ||
      intent.executionInstanceId !== source.intent.executionInstanceId ||
      action.sessionRef !== source.sessionRef ||
      (receipt && receipt.enterpriseId !== owner.enterpriseId) ||
      (receipt?.state === 'ACCEPTED' &&
        (receipt.credential.id !== source.receipt.credential.id ||
          receipt.credential.deliveryId !== source.receipt.credential.deliveryId))
    )
      throw new Error('Replacement Key differs from its exact accepted renewal')
    if (
      intent.action === 'CLAIM' &&
      !actions
        .slice(0, index)
        .some(
          (entry) =>
            entry.intent.action === 'ISSUE' &&
            entry.intent.replacementOperationId === intent.replacementOperationId &&
            entry.receipt?.state === 'ACCEPTED'
        )
    )
      throw new Error('Replacement CLAIM requires its original accepted ISSUE')
    if (
      receipt?.state !== 'REJECTED' &&
      actions.some(
        (other) =>
          other !== action &&
          other.intent.action === intent.action &&
          other.intent.replacementOperationId === intent.replacementOperationId &&
          other.receipt?.state !== 'REJECTED'
      )
    )
      throw new Error('Original unresolved or accepted replacement action already exists')
  }
}

export function requireNewCredentialRotation(
  owner: LocalThreadOwner,
  preparationOperationId: string
): void {
  const turn = owner.nativeTurns?.find(
    (entry) => entry.intent.preparationOperationId === preparationOperationId
  )
  const installed = owner.replacementKeyOperations?.findLast(
    (entry) =>
      entry.intent.action === 'CLAIM' &&
      entry.materialState === 'CONSUMED' &&
      entry.delivery &&
      owner.credentialReplacements?.some(
        (renewal) =>
          renewal.intent.operationId === entry.intent.replacementOperationId &&
          renewal.intent.preparationOperationId === preparationOperationId &&
          renewal.receipt?.state === 'ACCEPTED'
      )
  )
  const deadline = Math.min(
    Date.parse(turn?.intent.authorityExpiresAt ?? turn?.intent.expiresAt ?? ''),
    Date.parse(installed?.delivery?.expiresAt ?? turn?.intent.expiresAt ?? ''),
    ...((installed && owner.credentialReplacements) || []).flatMap((renewal) =>
      renewal.intent.operationId === installed?.intent.replacementOperationId &&
      renewal.receipt?.state === 'ACCEPTED'
        ? [Date.parse(renewal.receipt.lease.expiresAt)]
        : []
    )
  )
  if (
    owner.chatStop ||
    turn?.state !== 'ACTIVE' ||
    !turn.nativeTurnId ||
    !Number.isFinite(deadline) ||
    deadline <= Date.now() ||
    !(
      admittedV2Requests(turn).some(({ state }) =>
        ['SEND_CLAIMED', 'UPSTREAM_FINISHED'].includes(state)
      ) ||
      turn.confirmations.some(
        (entry) =>
          entry.confirmationHash !== null &&
          entry.outcome !== null &&
          entry.outcome.confirmationHash === entry.confirmationHash &&
          ['CONFIRMED', 'SEND_CLAIMED', 'UPSTREAM_FINISHED'].includes(entry.outcome.state)
      )
    )
  )
    throw new Error('New rotation action requires the original confirmed active native execution')
}

export function requireCredentialReplacementTransition(
  previous: LocalCredentialReplacement,
  next: LocalCredentialReplacement
): void {
  if (
    !same(previous.intent, next.intent) ||
    previous.sessionRef !== next.sessionRef ||
    (previous.receipt && !same(previous.receipt, next.receipt))
  )
    throw new Error('Original renewal intent and receipt cannot be changed or removed')
}

type MaterialState = z.infer<typeof materialState>
const allowed: Record<MaterialState, readonly MaterialState[]> = {
  UNCONFIRMED: ['UNCONFIRMED', 'NOT_RECEIVED', 'CONSUMING', 'CLEANUP_REQUIRED'],
  NOT_RECEIVED: ['NOT_RECEIVED'],
  CONSUMING: ['CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'],
  CONSUMED: ['CONSUMED', 'CLEANUP_REQUIRED'],
  CLEANUP_REQUIRED: ['CLEANUP_REQUIRED', 'NOT_RECEIVED']
}
export function requireReplacementKeyTransition(
  previous: LocalReplacementKeyOperation,
  next: LocalReplacementKeyOperation
): void {
  if (
    !same(previous.intent, next.intent) ||
    previous.sessionRef !== next.sessionRef ||
    (previous.receipt && !same(previous.receipt, next.receipt)) ||
    (previous.delivery && !same(previous.delivery, next.delivery)) ||
    (!previous.delivery &&
      next.delivery &&
      (previous.materialState !== 'UNCONFIRMED' || next.materialState !== 'CONSUMING')) ||
    (previous.intent.action === 'CLAIM' &&
      (!previous.materialState ||
        !next.materialState ||
        !allowed[previous.materialState].includes(next.materialState)))
  )
    throw new Error(
      'Original replacement action or material state cannot be changed, removed or reset'
    )
}

/** Ordinary control writes can retain an older snapshot, but cannot advance or rewrite these atomic journals. */
export function requireCredentialRotationSnapshot(
  input: LocalThreadOwner,
  actual: LocalThreadOwner
): void {
  for (const entry of input.credentialReplacements ?? []) {
    const current = actual.credentialReplacements?.find(
      (value) => value.intent.operationId === entry.intent.operationId
    )
    if (!current) throw new Error('Renewal requires its atomic journal entry')
    requireCredentialReplacementTransition(entry, current)
  }
  for (const entry of input.replacementKeyOperations ?? []) {
    const current = actual.replacementKeyOperations?.find(
      (value) => value.intent.operationId === entry.intent.operationId
    )
    if (
      !current ||
      !same(entry.intent, current.intent) ||
      entry.sessionRef !== current.sessionRef ||
      (entry.receipt && !same(entry.receipt, current.receipt)) ||
      (entry.delivery && !same(entry.delivery, current.delivery))
    )
      throw new Error('Replacement Key requires its atomic journal entry')
    if (entry.intent.action === 'CLAIM') {
      const reachable = new Set<MaterialState>([entry.materialState!])
      for (let n = 0; n < 5; n++)
        for (const value of [...reachable]) for (const next of allowed[value]) reachable.add(next)
      if (!reachable.has(current.materialState!))
        throw new Error('Replacement material snapshot is ahead of the journal')
    }
  }
}
