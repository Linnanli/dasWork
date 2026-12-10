import { createHash } from 'node:crypto'
import { z } from 'zod'

const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const result = z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED'])
export const nativeTextActivitySchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_TEXT_ACTIVITY_V1'),
    nativeThreadId: nativeId,
    nativeTurnId: nativeId,
    nativeResult: result,
    itemCount: z.number().int().min(1).max(4096),
    observedItemCount: z.number().int().min(0).max(4096),
    digest: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
export type NativeTextActivity = z.infer<typeof nativeTextActivitySchema>
export type NativeActivityReader = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>
const textItemMetadata = z
  .object({
    id: nativeId,
    type: z.enum(['userMessage', 'agentMessage', 'plan', 'reasoning'])
  })
  .strict()
/** Legacy journal decoding only. New executions use MAIN_NATIVE_EXECUTION_TERMINAL_V3. */
export const nativeTextActivitySnapshotSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_TEXT_SNAPSHOT_V1'),
    activity: nativeTextActivitySchema,
    items: z.array(textItemMetadata).min(1).max(4096),
    observedItems: z.array(z.tuple([nativeId, textItemMetadata.shape.type])).max(4096)
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    const { activity, items, observedItems } = snapshot
    const byId = new Map(items.map((item) => [item.id, item.type]))
    if (
      byId.size !== items.length ||
      !items.some((item) => item.type === 'userMessage') ||
      activity.itemCount !== items.length ||
      activity.observedItemCount !== observedItems.length ||
      new Set(observedItems.map(([id]) => id)).size !== observedItems.length ||
      observedItems.some(
        ([id, type], index) =>
          byId.get(id) !== type || (index > 0 && observedItems[index - 1][0] >= id)
      ) ||
      activity.digest !== activityDigest(activity, items, observedItems)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Snapshot differs from original activity digest'
      })
  })
export type NativeTextActivitySnapshot = z.infer<typeof nativeTextActivitySnapshotSchema>

function activityDigest(
  activity: Pick<NativeTextActivity, 'nativeThreadId' | 'nativeTurnId' | 'nativeResult'>,
  items: Array<z.infer<typeof textItemMetadata>>,
  observedItems: Array<[string, z.infer<typeof textItemMetadata>['type']]>
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
        nativeThreadId: activity.nativeThreadId,
        nativeTurnId: activity.nativeTurnId,
        nativeResult: activity.nativeResult,
        items,
        observedItems
      }),
      'utf8'
    )
    .digest('hex')
}
