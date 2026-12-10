import type { LocalThreadOwner } from './ThreadOwnerStore'
import { nativeChatWorkflows, type NativeChatContinuation } from './NativeChatWorkflow'
import { nativeClosedPositionSchema, type NativeClosedPosition } from './NativeActivityEvidence'

/** Select only the last original ACCEPTED closure; old snapshots are not authorization facts. */
export function nativeChatContinuationSource(
  owner: LocalThreadOwner,
  beforeRequestId?: string
): { predecessor: NativeChatContinuation['predecessor']; position: NativeClosedPosition } {
  const all = nativeChatWorkflows(owner)
  const index =
    beforeRequestId === undefined
      ? all.length
      : all.findIndex((entry) => entry.requestId === beforeRequestId)
  if (
    !owner.receipt ||
    !owner.bootstrap?.receipt ||
    !owner.nativeThreadId ||
    owner.chatStop ||
    index < 1 ||
    (beforeRequestId !== undefined && index !== all.length - 1)
  )
    throw new Error('NATIVE_UNAVAILABLE')
  const workflow = all[index - 1]
  const preparation = owner.generationOperations?.find(
    (entry) => entry.intent.operationId === workflow.preparationOperationId
  )?.receipt
  const turns =
    owner.nativeTurns?.filter((entry) => entry.intent.operationId === workflow.turnOperationId) ??
    []
  const closures =
    owner.generationClosures?.filter(
      (entry) => entry.intent.preparationOperationId === workflow.preparationOperationId
    ) ?? []
  const turn = turns[0],
    closure = closures[0]
  if (
    preparation?.state !== 'PREPARED' ||
    turns.length !== 1 ||
    closures.length !== 1 ||
    !turn?.nativeTurnId ||
    !['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state) ||
    closure.receipt?.state !== 'ACCEPTED' ||
    closure.intent.nativeTurnId !== turn.nativeTurnId ||
    closure.intent.nativeResult !== turn.state ||
    closure.intent.generation !== preparation.preparation.generation ||
    closure.intent.nativeThreadId !== owner.nativeThreadId ||
    JSON.stringify(closure.intent.activityEvidence) !== JSON.stringify(turn.activityEvidence)
  )
    throw new Error('NATIVE_UNAVAILABLE')
  return {
    predecessor: {
      workflowRequestId: workflow.requestId,
      generation: preparation.preparation.generation,
      closureOperationId: closure.intent.operationId,
      taskVersion: closure.receipt.version
    },
    position: nativeClosedPositionSchema.parse({
      nativeThreadId: closure.intent.nativeThreadId,
      nativeTurnId: closure.intent.nativeTurnId,
      nativeResult: closure.intent.nativeResult
    })
  }
}
