import type { LocalThreadOwner } from './ThreadOwnerStore'
import { nativeChatWorkflows, type NativeChatContinuation } from './NativeChatWorkflow'
import { nativeActivitySnapshotSchema, type NativeActivitySnapshot } from './NativeActivityEvidence'

/** Reserve every count-limited journal slot needed by one further generation. */
export function requireNativeChatContinuationCapacity(owner: LocalThreadOwner): void {
  for (const [used, additional, maximum] of [
    [owner.chatContinuations?.length ?? 0, 1, 127],
    [owner.generationOperations?.length ?? 0, 1, 128],
    [owner.credentialOperations?.length ?? 0, 2, 128],
    [owner.credentialCleanups?.length ?? 0, 1, 128],
    [owner.nativeTurns?.length ?? 0, 1, 128],
    [owner.generationLifecycles?.length ?? 0, 2, 256],
    [owner.generationClosures?.length ?? 0, 1, 128],
    [nativeChatWorkflows(owner).length, 1, 64],
    [
      (owner.nativeTurns ?? []).reduce(
        (count, turn) => count + (turn.goalTurns?.length ?? (turn.nativeTurnId ? 1 : 0)),
        0
      ),
      1,
      64
    ]
  ])
    if (used + additional > maximum) throw new Error('OWNER_UNAVAILABLE')
}

/** Select original durable snapshots from every ACCEPTED closure, never from a later native read. */
export function nativeChatContinuationSource(
  owner: LocalThreadOwner,
  beforeRequestId?: string
): { predecessor: NativeChatContinuation['predecessor']; prior: NativeActivitySnapshot[] } {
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
    index > 63 ||
    (beforeRequestId !== undefined && index !== all.length - 1)
  )
    throw new Error('NATIVE_UNAVAILABLE')
  const workflows = all.slice(0, index)
  const prior: NativeActivitySnapshot[] = []
  let predecessor!: NativeChatContinuation['predecessor']
  for (const [position, workflow] of workflows.entries()) {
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
      preparation.preparation.generation !== String(position + 1) ||
      turns.length !== 1 ||
      closures.length !== 1 ||
      !turn?.activitySnapshot ||
      !turn.nativeTurnId ||
      !['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state) ||
      closure.receipt?.state !== 'ACCEPTED' ||
      closure.intent.nativeTurnId !== turn.nativeTurnId ||
      closure.intent.generation !== preparation.preparation.generation ||
      closure.intent.nativeThreadId !== owner.nativeThreadId ||
      JSON.stringify(closure.intent.activityEvidence) !== JSON.stringify(turn.activityEvidence)
    )
      throw new Error('NATIVE_UNAVAILABLE')
    const snapshot = nativeActivitySnapshotSchema.parse(turn.activitySnapshot)
    if (
      snapshot.activity.nativeThreadId !== owner.nativeThreadId ||
      snapshot.activity.nativeTurnId !== turn.nativeTurnId ||
      snapshot.activity.nativeResult !== turn.state ||
      JSON.stringify(snapshot.activity) !== JSON.stringify(turn.activityEvidence)
    )
      throw new Error('NATIVE_UNAVAILABLE')
    prior.push(...(turn.goalSnapshots ?? [snapshot]))
    predecessor = {
      workflowRequestId: workflow.requestId,
      generation: preparation.preparation.generation,
      closureOperationId: closure.intent.operationId,
      taskVersion: closure.receipt.version
    }
  }
  return { predecessor, prior }
}
