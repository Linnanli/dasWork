import { createHash } from 'node:crypto'
import { z } from 'zod'

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const generation = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
export const generationLifecycleProfile = 'DESKTOP_GENERATION_LIFECYCLE_V1'
const intentBase = z
  .object({
    schemaVersion: z.literal(1),
    operationId: uuid,
    taskId: uuid,
    generation,
    preparationOperationId: uuid,
    executionInstanceId: uuid,
    nativeThreadId: nativeId,
    nativeTurnId: nativeId.nullable(),
    action: z.enum(['STOP', 'NATIVE_TERMINAL']),
    nativeResult: z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED']).nullable()
  })
  .strict()
const validAction = (value: z.infer<typeof intentBase>): boolean =>
  value.action === 'STOP'
    ? value.nativeResult === null
    : value.nativeTurnId !== null && value.nativeResult !== null
export const generationLifecycleIntentSchema = intentBase.refine(validAction)
export const generationLifecyclePath = (taskId: string, value: string): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/generations/${generation.parse(value)}/lifecycle`
export const generationLifecycleChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(generationLifecycleProfile),
    method: z.literal('POST'),
    path: z.string(),
    enterpriseId: uuid,
    keyFingerprint: hash,
    challengeId: uuid,
    operationId: uuid,
    taskId: uuid,
    generation,
    sessionRef: uuid,
    executionInstanceId: uuid,
    bodyHash: hash,
    nonce: hash,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
  .refine((value) => value.path === generationLifecyclePath(value.taskId, value.generation))
export const generationLifecycleReceiptSchema = intentBase
  .extend({
    profile: z.literal(generationLifecycleProfile),
    enterpriseId: uuid,
    sessionRef: uuid,
    bodyHash: hash,
    state: z.enum(['ACCEPTED', 'REJECTED']),
    errorCode: z.enum(['LIFECYCLE_ALREADY_RECORDED', 'LIFECYCLE_SOURCE_UNAVAILABLE']).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    fenceRecorded: z.boolean(),
    nativeResultSource: z.literal('MAIN_REPORT').nullable(),
    taskClosureState: z.literal('UNCONFIRMED'),
    upstreamStopState: z.literal('UNKNOWN'),
    costSettlementState: z.literal('UNKNOWN'),
    runtimeQualified: z.literal(false),
    executionAuthorized: z.literal(false)
  })
  .strict()
  .refine(
    (value) =>
      validAction(value) &&
      (value.state === 'ACCEPTED'
        ? value.errorCode === null && value.fenceRecorded
        : value.errorCode !== null && !value.fenceRecorded) &&
      value.nativeResultSource === (value.action === 'STOP' ? null : 'MAIN_REPORT')
  )
export type GenerationLifecycleIntent = z.infer<typeof generationLifecycleIntentSchema>
export type GenerationLifecycleReceipt = z.infer<typeof generationLifecycleReceiptSchema>
export function generationLifecycleBodyHash(raw: GenerationLifecycleIntent): string {
  // Zod's fixed property order matches the Java/PG canonical ASCII JSON, including explicit nulls.
  return createHash('sha256')
    .update(JSON.stringify(generationLifecycleIntentSchema.parse(raw)), 'ascii')
    .digest('hex')
}
export function generationLifecyclePayload(
  raw: z.infer<typeof generationLifecycleChallengeSchema>
): Buffer {
  const value = generationLifecycleChallengeSchema.parse(raw)
  return Buffer.from(
    [
      value.profile,
      'POST',
      value.path,
      value.bodyHash,
      value.nonce,
      value.issuedAt,
      value.expiresAt,
      value.enterpriseId,
      value.sessionRef,
      value.executionInstanceId,
      value.keyFingerprint,
      value.challengeId,
      value.operationId,
      ''
    ].join('\n'),
    'ascii'
  )
}
export function requireGenerationLifecycleReceipt(
  receipt: GenerationLifecycleReceipt,
  intent: GenerationLifecycleIntent,
  enterpriseId: string,
  sessionRef: string
): void {
  if (
    receipt.enterpriseId !== enterpriseId ||
    receipt.sessionRef !== sessionRef ||
    receipt.bodyHash !== generationLifecycleBodyHash(intent) ||
    Object.keys(intent).some(
      (key) =>
        receipt[key as keyof GenerationLifecycleIntent] !==
        intent[key as keyof GenerationLifecycleIntent]
    )
  )
    throw new Error('Lifecycle receipt differs from the permanent original intent')
}
export const localGenerationLifecycleSchema = z
  .object({
    intent: generationLifecycleIntentSchema,
    sessionRef: uuid,
    receipt: generationLifecycleReceiptSchema.nullable()
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.receipt) return
    try {
      requireGenerationLifecycleReceipt(
        value.receipt,
        value.intent,
        value.receipt.enterpriseId,
        value.sessionRef
      )
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Lifecycle receipt differs from original journal'
      })
    }
  })
export type LocalGenerationLifecycle = z.infer<typeof localGenerationLifecycleSchema>
