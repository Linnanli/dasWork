import { createHash } from 'node:crypto'
import { z } from 'zod'
import { desktopTaskReceiptSchema } from './DesktopTaskProof'
import { enterpriseGenerationReasonSchema } from '../../shared/enterpriseTaskApi'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
export const desktopGenerationProfile = 'DESKTOP_GENERATION_CREATE_V1'
export const desktopGenerationSelectionSchema = z
  .object({
    modelId: version,
    revision: version,
    priceRevision: version,
    policyEpoch: version,
    catalogVersion: version,
    capabilityDigest: hash
  })
  .strict()
export const desktopGenerationInputSchema = z
  .object({
    operationId: uuid,
    taskId: uuid,
    expectedVersion: version.refine((value) => BigInt(value) < 9223372036854775807n),
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    contextMode: z.enum(['REUSE', 'CLEAN']),
    resumeFromGeneration: version.nullable(),
    executionMode: z.literal('GOAL').optional(),
    selection: desktopGenerationSelectionSchema.nullable()
  })
  .strict()
export const desktopGenerationIntentSchema = desktopGenerationInputSchema.extend({
  schemaVersion: z.literal(1),
  executionInstanceId: uuid
})
export const desktopGenerationChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(desktopGenerationProfile),
    method: z.literal('POST'),
    path: z.string(),
    challengeId: uuid,
    operationId: uuid,
    taskId: uuid,
    executionInstanceId: uuid,
    enterpriseId: uuid,
    sessionRef: uuid,
    keyFingerprint: hash,
    bodyHash: hash,
    nonce: hash,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
  .refine((value) => value.path === desktopGenerationPath(value.taskId))
const desktopGenerationReceiptBase = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(desktopGenerationProfile),
    operationId: uuid,
    taskId: uuid,
    enterpriseId: uuid,
    sessionRef: uuid,
    executionInstanceId: uuid,
    version,
    expectedVersion: version,
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    bodyHash: hash,
    createdAt: z.string().datetime({ offset: true }),
    runtimeQualified: z.literal(false),
    executionAuthorized: z.literal(false)
  })
  .strict()
const unavailableReasons = [
  'RUNTIME_QUALIFICATION_UNAVAILABLE',
  'GENERATION_PREPARATION_UNAVAILABLE',
  'TASK_LIMITS_NOT_CONFIGURED',
  'TASK_COUNTERS_UNAVAILABLE'
]
const rejectedGenerationReceiptSchema = desktopGenerationReceiptBase
  .extend({
    state: z.literal('REJECTED'),
    errorCode: enterpriseGenerationReasonSchema,
    httpStatus: z.union([z.literal(409), z.literal(503)])
  })
  .refine((value) => (value.httpStatus === 503) === unavailableReasons.includes(value.errorCode))
const preparedGenerationReceiptSchema = desktopGenerationReceiptBase
  .extend({
    state: z.literal('PREPARED'),
    errorCode: z.null(),
    httpStatus: z.literal(200),
    preparation: z
      .object({
        generation: version.refine((value) => BigInt(value) < 9223372036854775807n),
        predecessorClosureOperationId: uuid.optional(),
        bindingId: uuid,
        credentialId: uuid,
        credentialDeliveryId: uuid,
        credentialState: z.literal('ISSUING'),
        lease: z
          .object({
            id: uuid,
            sequence: z.literal('1'),
            issuedAt: z.string().datetime({ offset: true }),
            expiresAt: z.string().datetime({ offset: true })
          })
          .strict()
          .refine((value) => Date.parse(value.expiresAt) - Date.parse(value.issuedAt) === 300_000)
      })
      .strict()
      .refine(
        (value) =>
          (value.generation === '1') === (value.predecessorClosureOperationId === undefined)
      )
  })
  .refine((value) => BigInt(value.version) === BigInt(value.expectedVersion) + 1n)
export const desktopGenerationReceiptSchema = z.union([
  rejectedGenerationReceiptSchema,
  preparedGenerationReceiptSchema
])
export const desktopCurrentTaskSchema = desktopTaskReceiptSchema.extend({
  version,
  state: z.enum(['READY', 'RUNNING', 'STOPPING', 'CLOSED'])
})
export type DesktopGenerationInput = z.infer<typeof desktopGenerationInputSchema>
export type DesktopGenerationIntent = z.infer<typeof desktopGenerationIntentSchema>
export type DesktopGenerationReceipt = z.infer<typeof desktopGenerationReceiptSchema>
export type DesktopCurrentTask = z.infer<typeof desktopCurrentTaskSchema>
export function desktopGenerationPath(taskId: string): string {
  return `/desktop/ai/tasks/${uuid.parse(taskId)}/generations`
}
export function desktopGenerationBodyHash(value: DesktopGenerationIntent): string {
  const input = desktopGenerationIntentSchema.parse(value),
    choice = input.selection
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: input.operationId,
        taskId: input.taskId,
        expectedVersion: input.expectedVersion,
        executionInstanceId: input.executionInstanceId,
        nativeThreadId: input.nativeThreadId,
        contextMode: input.contextMode,
        resumeFromGeneration: input.resumeFromGeneration,
        selection: choice
          ? {
              modelId: choice.modelId,
              revision: choice.revision,
              priceRevision: choice.priceRevision,
              policyEpoch: choice.policyEpoch,
              catalogVersion: choice.catalogVersion,
              capabilityDigest: choice.capabilityDigest
            }
          : null,
        ...(input.executionMode ? { executionMode: input.executionMode } : {})
      }),
      'ascii'
    )
    .digest('hex')
}
export function desktopGenerationPayload(
  challenge: z.infer<typeof desktopGenerationChallengeSchema>
): Buffer {
  return Buffer.from(
    [
      challenge.profile,
      challenge.method,
      challenge.path,
      challenge.bodyHash,
      challenge.nonce,
      challenge.issuedAt,
      challenge.expiresAt,
      challenge.enterpriseId,
      challenge.sessionRef,
      challenge.executionInstanceId,
      challenge.keyFingerprint,
      challenge.challengeId,
      challenge.operationId,
      ''
    ].join('\n'),
    'ascii'
  )
}
