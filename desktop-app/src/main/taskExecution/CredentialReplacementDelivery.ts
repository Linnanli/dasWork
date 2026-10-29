import {
  localCredentialReplacementSchema,
  localReplacementKeyOperationSchema,
  type LocalCredentialReplacement,
  type LocalReplacementKeyOperation
} from './CredentialRotationJournal'
import type { CredentialClaimScope } from './TaskService'
import type { CredentialDeliveryMetadata } from './CredentialDelivery'

/** Main journal evidence, already saved as CONSUMING before material reaches the native channel. */
export type CredentialReplacementDelivery = Readonly<{
  renewal: LocalCredentialReplacement
  claim: LocalReplacementKeyOperation
}>

/** Derive a candidate scope without changing task, generation, binding, lease or native thread. */
export function replacementCredentialDelivery(
  original: CredentialClaimScope,
  evidence: CredentialReplacementDelivery,
  authorityExpiresAt: number
): { scope: CredentialClaimScope; metadata: CredentialDeliveryMetadata } {
  const renewal = localCredentialReplacementSchema.parse(evidence.renewal)
  const action = localReplacementKeyOperationSchema.parse(evidence.claim)
  const source = renewal.receipt,
    receipt = action.receipt
  if (
    source?.state !== 'ACCEPTED' ||
    receipt?.state !== 'ACCEPTED' ||
    action.intent.action !== 'CLAIM' ||
    action.materialState !== 'CONSUMING' ||
    !action.delivery ||
    receipt.credential.state !== 'ACTIVE' ||
    receipt.credential.cleanupState !== 'NOT_REQUESTED' ||
    source.credential.replacesCredentialId !== original.credentialId ||
    source.credential.id === original.credentialId ||
    source.credential.deliveryId === original.deliveryId ||
    action.intent.operationId === original.operationId ||
    action.intent.operationId === renewal.intent.operationId ||
    receipt.credential.id !== source.credential.id ||
    receipt.credential.deliveryId !== source.credential.deliveryId ||
    source.lease.id !== original.leaseId ||
    action.intent.replacementOperationId !== renewal.intent.operationId ||
    action.intent.expectedVersion !== renewal.intent.expectedVersion ||
    action.intent.expectedLeaseSequence !== source.lease.sequenceAfter ||
    [source, receipt].some(
      (value) =>
        value.enterpriseId !== original.enterpriseId ||
        value.taskId !== original.taskId ||
        value.generation !== original.generation ||
        value.sessionRef !== original.sessionRef ||
        value.executionInstanceId !== original.executionInstanceId
    ) ||
    !Number.isFinite(authorityExpiresAt)
  )
    throw new Error('Replacement delivery differs from the original native credential owner')
  const scope = Object.freeze({
    ...original,
    operationId: action.intent.operationId,
    credentialId: source.credential.id,
    deliveryId: source.credential.deliveryId,
    expiresAt: new Date(
      Math.min(
        authorityExpiresAt,
        Date.parse(source.lease.expiresAt),
        Date.parse(action.delivery.expiresAt)
      )
    ).toISOString()
  })
  return { scope, metadata: action.delivery }
}
