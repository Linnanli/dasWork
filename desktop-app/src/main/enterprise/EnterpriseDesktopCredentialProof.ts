import { createHash } from 'node:crypto'
import { z } from 'zod'
import { enterpriseCredentialReasonSchema } from '../../shared/enterpriseTaskApi'

// The Java/PG contract accepts canonical UUID strings, including fixed vectors without RFC version bits.
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const action = z.enum(['ISSUE', 'CLAIM'])
const profile = z.enum(['DESKTOP_CREDENTIAL_ISSUE_V1', 'DESKTOP_CREDENTIAL_CLAIM_V1'])
export const desktopCredentialInputSchema = z
  .object({
    operationId: uuid,
    taskId: uuid,
    expectedVersion: version,
    preparationOperationId: uuid,
    action
  })
  .strict()
export const desktopCredentialIntentSchema = desktopCredentialInputSchema.extend({
  schemaVersion: z.literal(1),
  executionInstanceId: uuid
})
export const desktopCredentialChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile,
    method: z.literal('POST'),
    path: z.string(),
    action,
    challengeId: uuid,
    operationId: uuid,
    taskId: uuid,
    enterpriseId: uuid,
    sessionRef: uuid,
    executionInstanceId: uuid,
    keyFingerprint: hash,
    bodyHash: hash,
    nonce: hash,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
  .refine(
    (value) =>
      value.profile === desktopCredentialProfile(value.action) &&
      value.path === desktopCredentialPath(value.taskId, value.action)
  )
const receiptBase = z
  .object({
    schemaVersion: z.literal(1),
    profile,
    operationId: uuid,
    enterpriseId: uuid,
    action,
    taskId: uuid,
    sessionRef: uuid,
    executionInstanceId: uuid,
    expectedVersion: version,
    version,
    preparationOperationId: uuid,
    bodyHash: hash,
    createdAt: z.string().datetime({ offset: true }),
    executionAuthorized: z.literal(false)
  })
  .strict()
const unavailable = [
  'RUNTIME_QUALIFICATION_UNAVAILABLE',
  'MODEL_CATALOG_UNAVAILABLE',
  'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
]
export const desktopCredentialReceiptSchema = z
  .discriminatedUnion('state', [
    receiptBase
      .extend({
        state: z.literal('REJECTED'),
        errorCode: enterpriseCredentialReasonSchema,
        httpStatus: z.union([z.literal(409), z.literal(410), z.literal(503)])
      })
      .refine(
        (value) =>
          value.httpStatus ===
          (unavailable.includes(value.errorCode)
            ? 503
            : value.errorCode === 'CREDENTIAL_SOURCE_UNAVAILABLE'
              ? 410
              : 409)
      ),
    receiptBase
      .extend({
        state: z.literal('ACCEPTED'),
        errorCode: z.null(),
        httpStatus: z.literal(200),
        credential: z
          .object({
            id: uuid,
            deliveryId: uuid,
            state: z.enum(['ISSUING', 'ISSUE_UNKNOWN', 'ACTIVE', 'REVOKED', 'EXPIRED']),
            version,
            cleanupState: z.enum(['NOT_REQUESTED', 'PENDING', 'CONFIRMED'])
          })
          .strict()
      })
      .refine((value) => value.version === value.expectedVersion)
  ])
  .refine((value) => value.profile === desktopCredentialProfile(value.action))
export type DesktopCredentialInput = z.infer<typeof desktopCredentialInputSchema>
export type DesktopCredentialIntent = z.infer<typeof desktopCredentialIntentSchema>
export type DesktopCredentialReceipt = z.infer<typeof desktopCredentialReceiptSchema>
export const desktopCredentialProfile = (value: DesktopCredentialIntent['action']): string =>
  `DESKTOP_CREDENTIAL_${action.parse(value)}_V1`
export const desktopCredentialPath = (
  taskId: string,
  value: DesktopCredentialIntent['action']
): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/credentials:${action.parse(value).toLowerCase()}`
export function desktopCredentialBodyHash(raw: DesktopCredentialIntent): string {
  const value = desktopCredentialIntentSchema.parse(raw)
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: value.operationId,
        taskId: value.taskId,
        expectedVersion: value.expectedVersion,
        executionInstanceId: value.executionInstanceId,
        preparationOperationId: value.preparationOperationId,
        action: value.action
      }),
      'ascii'
    )
    .digest('hex')
}
export function desktopCredentialPayload(
  value: z.infer<typeof desktopCredentialChallengeSchema>
): Buffer {
  const challenge = desktopCredentialChallengeSchema.parse(value)
  return Buffer.from(
    [
      challenge.profile,
      'POST',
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
