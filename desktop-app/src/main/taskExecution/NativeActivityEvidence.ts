import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { ThreadItem } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadItem'
import { nativeTextActivitySchema, nativeTextActivitySnapshotSchema } from './NativeActivity'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
// Exhaustiveness is checked against the generated protocol; this is a metadata projection.
const itemTypes = {
  userMessage: true,
  hookPrompt: true,
  agentMessage: true,
  functionCallOutput: true,
  plan: true,
  reasoning: true,
  commandExecution: true,
  fileChange: true,
  mcpToolCall: true,
  dynamicToolCall: true,
  collabAgentToolCall: true,
  subAgentActivity: true,
  webSearch: true,
  imageView: true,
  sleep: true,
  imageGeneration: true,
  enteredReviewMode: true,
  exitedReviewMode: true,
  contextCompaction: true
} satisfies Record<ThreadItem['type'], true>
export const nativeActivityItemSchema = z
  .object({ id: nativeId, type: z.enum(Object.keys(itemTypes) as Array<ThreadItem['type']>) })
  .strict()
export type NativeActivityItem = z.infer<typeof nativeActivityItemSchema>
/** Current execution terminal, without a claim about historical items or a fabricated digest. */
export const nativeExecutionTerminalSchema = z
  .object({
    schemaVersion: z.literal(3),
    profile: z.literal('MAIN_NATIVE_EXECUTION_TERMINAL_V3'),
    nativeThreadId: nativeId,
    nativeTurnId: nativeId,
    nativeResult: z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED'])
  })
  .strict()
export type NativeExecutionTerminal = z.infer<typeof nativeExecutionTerminalSchema>
export const nativeClosedPositionSchema = nativeExecutionTerminalSchema.pick({
  nativeThreadId: true,
  nativeTurnId: true,
  nativeResult: true
})
export type NativeClosedPosition = z.infer<typeof nativeClosedPositionSchema>
export const nativeWorkbenchActivitySchema = nativeTextActivitySchema.extend({
  schemaVersion: z.literal(2),
  profile: z.literal('MAIN_NATIVE_WORKBENCH_ACTIVITY_V2')
})
const snapshotBase = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal('MAIN_NATIVE_WORKBENCH_SNAPSHOT_V2'),
    activity: nativeWorkbenchActivitySchema,
    goalContinuation: z.literal(true).optional(),
    items: z.array(nativeActivityItemSchema).min(1).max(4096),
    observedItems: z.array(z.tuple([nativeId, nativeActivityItemSchema.shape.type])).max(4096),
    backgroundTerminals: z
      .array(z.object({ itemId: nativeId, processId: nativeId }).strict())
      .max(4096)
  })
  .strict()

export function workbenchActivityDigest(value: z.infer<typeof snapshotBase>): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        profile: value.activity.profile,
        nativeThreadId: value.activity.nativeThreadId,
        nativeTurnId: value.activity.nativeTurnId,
        nativeResult: value.activity.nativeResult,
        items: value.items,
        observedItems: value.observedItems,
        backgroundTerminals: value.backgroundTerminals,
        ...(value.goalContinuation ? { goalContinuation: true } : {})
      }),
      'utf8'
    )
    .digest('hex')
}

export const nativeWorkbenchSnapshotSchema = snapshotBase.superRefine((snapshot, ctx) => {
  const { activity, items, observedItems, backgroundTerminals } = snapshot
  const byId = new Map(items.map((item) => [item.id, item.type]))
  if (
    byId.size !== items.length ||
    (!snapshot.goalContinuation && !items.some((item) => item.type === 'userMessage')) ||
    activity.itemCount !== items.length ||
    activity.observedItemCount !== observedItems.length ||
    new Set(observedItems.map(([id]) => id)).size !== observedItems.length ||
    observedItems.some(
      ([id, type], index) =>
        byId.get(id) !== type || (index > 0 && observedItems[index - 1][0] >= id)
    ) ||
    new Set(backgroundTerminals.map(({ itemId }) => itemId)).size !== backgroundTerminals.length ||
    backgroundTerminals.some(
      (entry, index) => index > 0 && backgroundTerminals[index - 1].itemId >= entry.itemId
    ) ||
    activity.digest !== workbenchActivityDigest(snapshot)
  )
    ctx.addIssue({ code: 'custom', message: 'Workbench snapshot differs from original activity' })
})

export const nativeActivityEvidenceSchema = z.union([
  nativeTextActivitySchema,
  nativeWorkbenchActivitySchema,
  nativeExecutionTerminalSchema
])
export const nativeActivitySnapshotSchema = z.union([
  nativeTextActivitySnapshotSchema,
  nativeWorkbenchSnapshotSchema
])
export type NativeActivityEvidence = z.infer<typeof nativeActivityEvidenceSchema>
export type NativeActivitySnapshot = z.infer<typeof nativeActivitySnapshotSchema>
export type NativeWorkbenchSnapshot = z.infer<typeof nativeWorkbenchSnapshotSchema>
