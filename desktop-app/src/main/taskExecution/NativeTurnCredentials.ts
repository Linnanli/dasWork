import { requireCredentialRotationOwner } from './CredentialRotationJournal'
import type { LocalReplacementKeyOperation } from './CredentialRotationJournal'
import type { LocalThreadOwner } from './ThreadOwnerStore'
import type { LocalNativeTurn } from './NativeTurn'

export type NativeTurnCredential = Readonly<{
  credentialId: string
  deliveryId: string
  leaseSequence: string
  fingerprint: string
  expiresAt: number
  replacement?: LocalReplacementKeyOperation
}>

/** Retained request scopes, including the old sequence. No snapshot proves native cache adoption. */
export function nativeTurnCredentials(
  owner: LocalThreadOwner,
  turn: LocalNativeTurn
): NativeTurnCredential[] {
  requireCredentialRotationOwner(owner)
  const prepared = owner.generationOperations?.find(
    (entry) => entry.intent.operationId === turn.intent.preparationOperationId
  )?.receipt
  const claim = owner.credentialOperations?.find(
    (entry) => entry.intent.operationId === turn.intent.claimOperationId
  )
  if (prepared?.state !== 'PREPARED' || !claim?.delivery)
    throw new Error('Original turn credential source unavailable')
  const p = prepared.preparation
  const ceiling = Date.parse(turn.intent.serverDeadline?.expiresAt ?? turn.intent.expiresAt)
  const original = {
    credentialId: p.credentialId,
    deliveryId: p.credentialDeliveryId,
    leaseSequence: p.lease.sequence,
    fingerprint: claim.delivery.fingerprint,
    expiresAt: Math.min(
      ceiling,
      Date.parse(p.lease.expiresAt),
      Date.parse(claim.delivery.expiresAt)
    )
  }
  const scopes: NativeTurnCredential[] = [original]
  for (const renewal of owner.credentialReplacements ?? []) {
    const receipt = renewal.receipt
    if (
      renewal.intent.preparationOperationId !== turn.intent.preparationOperationId ||
      receipt?.state !== 'ACCEPTED'
    )
      continue
    const expiresAt = Math.min(ceiling, Date.parse(receipt.lease.expiresAt))
    const parent = scopes.findLast(
      (entry) => entry.credentialId === receipt.credential.replacesCredentialId
    )
    if (!parent) throw new Error('Renewal parent lacks its retained native credential')
    scopes.push({
      ...parent,
      leaseSequence: receipt.lease.sequenceAfter,
      expiresAt: Math.min(
        expiresAt,
        Date.parse(parent.replacement?.delivery?.expiresAt ?? claim.delivery.expiresAt)
      )
    })
    for (const action of owner.replacementKeyOperations ?? []) {
      if (
        action.intent.replacementOperationId !== renewal.intent.operationId ||
        action.intent.action !== 'CLAIM' ||
        !['CONSUMED', 'CLEANUP_REQUIRED'].includes(action.materialState ?? '') ||
        action.receipt?.state !== 'ACCEPTED' ||
        !action.delivery
      )
        continue
      scopes.push({
        credentialId: receipt.credential.id,
        deliveryId: receipt.credential.deliveryId,
        leaseSequence: receipt.lease.sequenceAfter,
        fingerprint: action.delivery.fingerprint,
        expiresAt: Math.min(expiresAt, Date.parse(action.delivery.expiresAt)),
        replacement: action
      })
    }
  }
  return scopes
}
