import { createHash } from 'node:crypto'
import { z } from 'zod'

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
export const desktopCredentialCleanupProfile = 'DESKTOP_CREDENTIAL_CLEANUP_V1'
export const desktopCredentialCleanupInputSchema = z
  .object({
    operationId: uuid,
    taskId: uuid,
    credentialOperationId: uuid
  })
  .strict()
export const desktopCredentialCleanupIntentSchema = desktopCredentialCleanupInputSchema.extend({
  schemaVersion: z.literal(1),
  executionInstanceId: uuid
})
export const desktopCredentialCleanupPath = (taskId: string): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/credentials:revoke`
export const desktopCredentialCleanupChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(desktopCredentialCleanupProfile),
    method: z.literal('POST'),
    path: z.string(),
    challengeId: uuid,
    operationId: uuid,
    taskId: uuid,
    credentialOperationId: uuid,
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
  .refine((value) => value.path === desktopCredentialCleanupPath(value.taskId))
const receiptBase = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(desktopCredentialCleanupProfile),
    operationId: uuid,
    taskId: uuid,
    credentialOperationId: uuid,
    enterpriseId: uuid,
    sessionRef: uuid,
    executionInstanceId: uuid,
    bodyHash: hash,
    createdAt: z.string().datetime({ offset: true }),
    executionAuthorized: z.literal(false)
  })
  .strict()
export const desktopCredentialCleanupReceiptSchema = z.discriminatedUnion('state', [
  receiptBase.extend({
    state: z.literal('REJECTED'),
    errorCode: z.literal('CREDENTIAL_SOURCE_UNAVAILABLE'),
    httpStatus: z.literal(410)
  }),
  receiptBase.extend({
    state: z.literal('ACCEPTED'),
    errorCode: z.null(),
    httpStatus: z.literal(200),
    credential: z
      .object({
        id: uuid,
        deliveryId: uuid,
        state: z.enum(['REVOKED', 'EXPIRED']),
        version,
        cleanupState: z.enum(['PENDING', 'CONFIRMED'])
      })
      .strict()
  })
])
export type DesktopCredentialCleanupInput = z.infer<typeof desktopCredentialCleanupInputSchema>
export type DesktopCredentialCleanupIntent = z.infer<typeof desktopCredentialCleanupIntentSchema>
export type DesktopCredentialCleanupReceipt = z.infer<typeof desktopCredentialCleanupReceiptSchema>
export function desktopCredentialCleanupBodyHash(raw: DesktopCredentialCleanupIntent): string {
  const value = desktopCredentialCleanupIntentSchema.parse(raw)
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: value.operationId,
        taskId: value.taskId,
        executionInstanceId: value.executionInstanceId,
        credentialOperationId: value.credentialOperationId
      }),
      'ascii'
    )
    .digest('hex')
}
export function desktopCredentialCleanupPayload(
  value: z.infer<typeof desktopCredentialCleanupChallengeSchema>
): Buffer {
  const challenge = desktopCredentialCleanupChallengeSchema.parse(value)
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
