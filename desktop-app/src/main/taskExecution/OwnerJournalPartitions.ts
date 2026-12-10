import {
  nativeChatStepIds,
  nativeChatStopIds,
  nativeChatWorkflows,
  type NativeChatWorkflow
} from './NativeChatWorkflow'
import type { LocalThreadOwner } from './ThreadOwnerStore'

const activeGenerations = 4
export function workflowGeneration(owner: LocalThreadOwner, workflow: NativeChatWorkflow): string {
  if (workflow.requestId === owner.operationId) return '1'
  const continuation = owner.chatContinuations?.find(
    (entry) => entry.workflow.requestId === workflow.requestId
  )
  if (!continuation) throw new Error('Original workflow generation unavailable')
  return (BigInt(continuation.predecessor.generation) + 1n).toString()
}

/** Reserved IDs remain indexed even after their immutable records leave the active window. */
export function ownerJournalReservations(owner: LocalThreadOwner): Map<string, string> {
  const ids = new Map<string, string>([[owner.operationId, owner.chatWorkflow ? '1' : '0']])
  const byPreparation = new Map<string, string>()
  for (const workflow of [
    owner.chatWorkflow,
    ...(owner.chatContinuations ?? []).map((entry) => entry.workflow)
  ]) {
    if (!workflow) continue
    const generation = workflowGeneration(owner, workflow)
    for (const id of [workflow.requestId, ...nativeChatStepIds(workflow)]) ids.set(id, generation)
    byPreparation.set(workflow.preparationOperationId, generation)
  }
  for (const entry of owner.generationOperations ?? []) {
    const generation =
      entry.receipt?.state === 'PREPARED'
        ? entry.receipt.preparation.generation
        : (BigInt(entry.intent.resumeFromGeneration ?? '0') + 1n).toString()
    byPreparation.set(entry.intent.operationId, generation)
    ids.set(entry.intent.operationId, generation)
  }
  const replacements = new Map(
    (owner.credentialReplacements ?? []).map((entry) => [
      entry.intent.operationId,
      entry.intent.preparationOperationId
    ])
  )
  for (const entries of [
    owner.credentialOperations,
    owner.credentialReplacements,
    owner.nativeTurns,
    owner.generationLifecycles,
    owner.generationClosures
  ] as const)
    for (const entry of entries ?? [])
      ids.set(
        entry.intent.operationId,
        byPreparation.get(entry.intent.preparationOperationId) ?? '0'
      )
  for (const entry of owner.replacementKeyOperations ?? [])
    ids.set(
      entry.intent.operationId,
      byPreparation.get(replacements.get(entry.intent.replacementOperationId) ?? '') ?? '0'
    )
  for (const entry of owner.credentialCleanups ?? [])
    ids.set(entry.intent.operationId, ids.get(entry.intent.credentialOperationId) ?? '0')
  if (owner.chatStop) {
    const workflow = nativeChatWorkflows(owner).find(
      (entry) => entry.requestId === owner.chatStop!.workflowRequestId
    )
    for (const id of nativeChatStopIds(owner.chatStop))
      ids.set(id, workflow ? workflowGeneration(owner, workflow) : '0')
  }
  return ids
}

function partition(owner: LocalThreadOwner, workflows: NativeChatWorkflow[]): LocalThreadOwner {
  const preparations = new Set(workflows.map((workflow) => workflow.preparationOperationId))
  const retained = new Set(workflows.map((workflow) => workflow.requestId))
  const credentialOperations = owner.credentialOperations?.filter((entry) =>
    preparations.has(entry.intent.preparationOperationId)
  )
  const credentialReplacements = owner.credentialReplacements?.filter((entry) =>
    preparations.has(entry.intent.preparationOperationId)
  )
  const replacements = new Set(credentialReplacements?.map((entry) => entry.intent.operationId))
  const replacementKeyOperations = owner.replacementKeyOperations?.filter((entry) =>
    replacements.has(entry.intent.replacementOperationId)
  )
  const credentials = new Set(
    [...(credentialOperations ?? []), ...(replacementKeyOperations ?? [])].map(
      (entry) => entry.intent.operationId
    )
  )
  const first = workflowGeneration(owner, workflows[0])
  return {
    ...owner,
    ...(first !== '1'
      ? { journal: { profile: 'MAIN_SEGMENTED_OWNER_JOURNAL_V2', firstGeneration: first } as const }
      : { journal: undefined }),
    chatContinuations: owner.chatContinuations?.filter((entry) =>
      retained.has(entry.workflow.requestId)
    ),
    generationOperations: owner.generationOperations?.filter((entry) =>
      preparations.has(entry.intent.operationId)
    ),
    credentialOperations,
    credentialReplacements,
    replacementKeyOperations,
    credentialCleanups: owner.credentialCleanups?.filter((entry) =>
      credentials.has(entry.intent.credentialOperationId)
    ),
    nativeTurns: owner.nativeTurns?.filter((entry) =>
      preparations.has(entry.intent.preparationOperationId)
    ),
    generationLifecycles: owner.generationLifecycles?.filter((entry) =>
      preparations.has(entry.intent.preparationOperationId)
    ),
    generationClosures: owner.generationClosures?.filter((entry) =>
      preparations.has(entry.intent.preparationOperationId)
    ),
    chatStop:
      owner.chatStop && retained.has(owner.chatStop.workflowRequestId) ? owner.chatStop : undefined
  }
}

/** Only an accepted business closure can leave the activity index. Unknown operations stay active. */
export function partitionClosedOwner(owner: LocalThreadOwner): {
  current: LocalThreadOwner
  archives: Array<{ generation: string; owner: LocalThreadOwner }>
} {
  const workflows = nativeChatWorkflows(owner)
  const archives: Array<{ generation: string; owner: LocalThreadOwner }> = []
  if (!owner.chatWorkflow || workflows.length <= activeGenerations)
    return { current: owner, archives }
  for (const workflow of workflows.slice(0, -activeGenerations)) {
    const page = partition(owner, [workflow])
    if (
      !page.generationClosures?.some((entry) => entry.receipt?.state === 'ACCEPTED') ||
      page.generationOperations?.some((entry) => !entry.receipt) ||
      page.credentialOperations?.some((entry) => !entry.receipt) ||
      page.credentialReplacements?.some((entry) => !entry.receipt) ||
      page.replacementKeyOperations?.some((entry) => !entry.receipt) ||
      page.generationLifecycles?.some((entry) => !entry.receipt) ||
      page.credentialCleanups?.some(
        (entry) => !entry.receipt || entry.observedCleanupState !== 'CONFIRMED'
      )
    )
      break
    archives.push({ generation: workflowGeneration(owner, workflow), owner: page })
  }
  return {
    current: archives.length ? partition(owner, workflows.slice(archives.length)) : owner,
    archives
  }
}
