import { createHash } from 'node:crypto'
import { z } from 'zod'
import { nativeActivityEvidenceSchema } from './NativeActivityEvidence'

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((v) => BigInt(v) <= 9223372036854775807n)
const expectedVersion = version.refine((v) => BigInt(v) < 9223372036854775807n)
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
export const generationClosureProfile = 'DESKTOP_GENERATION_CLOSURE_V1'
const intentBase = z
  .object({
    schemaVersion: z.literal(1),
    operationId: uuid,
    taskId: uuid,
    generation: version,
    expectedVersion,
    preparationOperationId: uuid,
    lifecycleOperationId: uuid,
    executionInstanceId: uuid,
    nativeThreadId: nativeId,
    nativeTurnId: nativeId,
    nativeResult: z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED']),
    activityEvidence: nativeActivityEvidenceSchema
  })
  .strict()
export const generationClosureIntentSchema = intentBase.refine(
  (i) =>
    i.activityEvidence.nativeThreadId === i.nativeThreadId &&
    i.activityEvidence.nativeTurnId === i.nativeTurnId &&
    i.activityEvidence.nativeResult === i.nativeResult &&
    (i.activityEvidence.schemaVersion === 3 ||
      i.activityEvidence.observedItemCount <= i.activityEvidence.itemCount)
)
export const generationClosurePath = (taskId: string, generation: string): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/generations/${version.parse(generation)}/closure`
export const generationClosureChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(generationClosureProfile),
    method: z.literal('POST'),
    path: z.string(),
    enterpriseId: uuid,
    keyFingerprint: hash,
    challengeId: uuid,
    operationId: uuid,
    taskId: uuid,
    generation: version,
    sessionRef: uuid,
    executionInstanceId: uuid,
    bodyHash: hash,
    nonce: hash,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
  .refine((v) => v.path === generationClosurePath(v.taskId, v.generation))
export const generationClosureReceiptSchema = intentBase
  .omit({ activityEvidence: true })
  .extend({
    profile: z.literal(generationClosureProfile),
    enterpriseId: uuid,
    sessionRef: uuid,
    bodyHash: hash,
    state: z.enum(['ACCEPTED', 'REJECTED']),
    errorCode: z
      .enum([
        'CLOSURE_ALREADY_RECORDED',
        'CLOSURE_TASK_VERSION_CONFLICT',
        'CLOSURE_SOURCE_UNAVAILABLE',
        'CLOSURE_OPERATIONS_UNRESOLVED',
        'CLOSURE_CLOCK_UNAVAILABLE'
      ])
      .nullable(),
    createdAt: z.string().datetime({ offset: true }),
    generationClosureState: z.enum(['CLOSED', 'UNCONFIRMED']),
    taskClosureState: z.enum(['CLOSED', 'UNCONFIRMED']),
    closedAt: z.string().datetime({ offset: true }).nullable(),
    version,
    nativeResultSource: z.literal('MAIN_REPORT'),
    activitySource: z.enum([
      'MAIN_NATIVE_TEXT_ACTIVITY_V1',
      'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2',
      'MAIN_NATIVE_EXECUTION_TERMINAL_V3'
    ]),
    upstreamStopState: z.literal('UNKNOWN'),
    costSettlementState: z.literal('UNKNOWN'),
    runtimeQualified: z.literal(false),
    executionAuthorized: z.literal(false)
  })
  .strict()
  .refine((v) =>
    v.state === 'ACCEPTED'
      ? v.errorCode === null &&
        v.generationClosureState === 'CLOSED' &&
        v.taskClosureState === 'CLOSED' &&
        v.closedAt === v.createdAt &&
        v.version === (BigInt(v.expectedVersion) + 1n).toString()
      : v.errorCode !== null &&
        v.generationClosureState === 'UNCONFIRMED' &&
        v.taskClosureState === 'UNCONFIRMED' &&
        v.closedAt === null &&
        v.version === v.expectedVersion
  )
export type GenerationClosureIntent = z.infer<typeof generationClosureIntentSchema>
export type GenerationClosureReceipt = z.infer<typeof generationClosureReceiptSchema>
/** Fixed object order is the Java/PG canonical ASCII contract, including the complete activity metadata. */
export function generationClosureBodyHash(raw: GenerationClosureIntent): string {
  return createHash('sha256')
    .update(JSON.stringify(generationClosureIntentSchema.parse(raw)), 'ascii')
    .digest('hex')
}
export function generationClosurePayload(
  raw: z.infer<typeof generationClosureChallengeSchema>
): Buffer {
  const v = generationClosureChallengeSchema.parse(raw)
  return Buffer.from(
    [
      v.profile,
      'POST',
      v.path,
      v.bodyHash,
      v.nonce,
      v.issuedAt,
      v.expiresAt,
      v.enterpriseId,
      v.sessionRef,
      v.executionInstanceId,
      v.keyFingerprint,
      v.challengeId,
      v.operationId,
      ''
    ].join('\n'),
    'ascii'
  )
}
export function requireGenerationClosureReceipt(
  receipt: GenerationClosureReceipt,
  intent: GenerationClosureIntent,
  enterpriseId: string,
  sessionRef: string
): void {
  if (
    receipt.enterpriseId !== enterpriseId ||
    receipt.sessionRef !== sessionRef ||
    receipt.bodyHash !== generationClosureBodyHash(intent) ||
    receipt.activitySource !== intent.activityEvidence.profile ||
    Object.entries(intent).some(
      ([key, value]) =>
        key !== 'activityEvidence' && receipt[key as keyof GenerationClosureReceipt] !== value
    )
  )
    throw new Error('Closure receipt differs from the permanent original intent')
}
export const localGenerationClosureSchema = z
  .object({
    intent: generationClosureIntentSchema,
    sessionRef: uuid,
    receipt: generationClosureReceiptSchema.nullable()
  })
  .strict()
  .superRefine((v, context) => {
    if (!v.receipt) return
    try {
      requireGenerationClosureReceipt(v.receipt, v.intent, v.receipt.enterpriseId, v.sessionRef)
    } catch {
      context.addIssue({ code: 'custom', message: 'Closure receipt differs from original journal' })
    }
  })
export type LocalGenerationClosure = z.infer<typeof localGenerationClosureSchema>
