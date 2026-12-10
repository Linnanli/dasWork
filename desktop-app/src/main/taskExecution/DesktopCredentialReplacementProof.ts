import { createHash } from 'node:crypto'
import { z } from 'zod'

// These are Java business contracts. They do not describe or extend the app-server protocol.
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const isVersion = (value: string): boolean =>
  /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n
const version = z.string().refine(isVersion)
const time = z.string().datetime({ offset: true })
const action = z.enum(['ISSUE', 'CLAIM'])
const replacementProfile = 'DESKTOP_CREDENTIAL_REPLACEMENT_V1'
const keyProfile = z.enum(['DESKTOP_REPLACEMENT_KEY_ISSUE_V1', 'DESKTOP_REPLACEMENT_KEY_CLAIM_V1'])
const inputFields = {
  operationId: uuid,
  taskId: uuid,
  generation: version,
  expectedVersion: version,
  expectedLeaseSequence: version
}
export const desktopCredentialReplacementInputSchema = z
  .object({
    ...inputFields,
    preparationOperationId: uuid,
    expectedLeaseSequence: version.refine((value) => value !== '9223372036854775807')
  })
  .strict()
export const desktopCredentialReplacementIntentSchema =
  desktopCredentialReplacementInputSchema.extend({
    schemaVersion: z.literal(1),
    executionInstanceId: uuid
  })
export const desktopReplacementKeyInputSchema = z
  .object({
    ...inputFields,
    replacementOperationId: uuid,
    action
  })
  .strict()
export const desktopReplacementKeyIntentSchema = desktopReplacementKeyInputSchema.extend({
  schemaVersion: z.literal(1),
  executionInstanceId: uuid
})
const challengeFields = {
  schemaVersion: z.literal(1),
  method: z.literal('POST'),
  path: z.string(),
  challengeId: uuid,
  operationId: uuid,
  taskId: uuid,
  generation: version,
  enterpriseId: uuid,
  sessionRef: uuid,
  executionInstanceId: uuid,
  keyFingerprint: hash,
  bodyHash: hash,
  nonce: hash,
  issuedAt: time,
  expiresAt: time
}
export const desktopCredentialReplacementPath = (taskId: string, generation: string): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/generations/${version.parse(generation)}/credential-replacement`
const keyBasePath = (taskId: string, generation: string): string =>
  `/desktop/ai/tasks/${uuid.parse(taskId)}/generations/${version.parse(generation)}/replacement-key`
export const desktopReplacementKeyPath = (
  taskId: string,
  generation: string,
  value: 'ISSUE' | 'CLAIM'
): string => `${keyBasePath(taskId, generation)}:${action.parse(value).toLowerCase()}`
export const desktopReplacementKeyChallengePath = (taskId: string, generation: string): string =>
  `${keyBasePath(taskId, generation)}/challenges`
export const desktopCredentialReplacementChallengeSchema = z
  .object({
    ...challengeFields,
    profile: z.literal(replacementProfile)
  })
  .strict()
  .refine(
    (value) => value.path === desktopCredentialReplacementPath(value.taskId, value.generation)
  )
export const desktopReplacementKeyChallengeSchema = z
  .object({
    ...challengeFields,
    profile: keyProfile,
    action
  })
  .strict()
  .refine(
    (value) =>
      value.profile === `DESKTOP_REPLACEMENT_KEY_${value.action}_V1` &&
      value.path === desktopReplacementKeyPath(value.taskId, value.generation, value.action)
  )
const receiptFields = {
  schemaVersion: z.literal(1),
  operationId: uuid,
  enterpriseId: uuid,
  taskId: uuid,
  generation: version,
  sessionRef: uuid,
  executionInstanceId: uuid,
  expectedVersion: version,
  expectedLeaseSequence: version,
  bodyHash: hash,
  createdAt: time,
  executionAuthorized: z.literal(false),
  adoptionState: z.literal('UNCONFIRMED'),
  oldKeyRevocationState: z.literal('NOT_REQUESTED')
}
// A rejected original receipt may describe a stale task version or another refusal from admission.
const refusal = {
  state: z.literal('REJECTED'),
  errorCode: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
  httpStatus: z.number().int().min(400).max(599)
}
const renewalReceipt = z
  .object({
    ...receiptFields,
    profile: z.literal(replacementProfile),
    preparationOperationId: uuid
  })
  .strict()
export const desktopCredentialReplacementReceiptSchema = z.discriminatedUnion('state', [
  renewalReceipt.extend(refusal),
  renewalReceipt
    .extend({
      state: z.literal('ACCEPTED'),
      errorCode: z.null(),
      httpStatus: z.literal(200),
      credential: z
        .object({
          id: uuid,
          deliveryId: uuid,
          replacesCredentialId: uuid,
          preparedState: z.literal('ISSUING')
        })
        .strict(),
      lease: z
        .object({ id: uuid, sequenceBefore: version, sequenceAfter: version, expiresAt: time })
        .strict()
    })
    .refine(
      (value) =>
        isVersion(value.lease.sequenceBefore) &&
        isVersion(value.lease.sequenceAfter) &&
        value.lease.sequenceBefore === value.expectedLeaseSequence &&
        BigInt(value.lease.sequenceAfter) === BigInt(value.lease.sequenceBefore) + 1n &&
        value.credential.id !== value.credential.replacesCredentialId
    )
])
const keyReceipt = z
  .object({
    ...receiptFields,
    profile: keyProfile,
    replacementOperationId: uuid,
    action,
    version
  })
  .strict()
export const desktopReplacementKeyReceiptSchema = z
  .discriminatedUnion('state', [
    keyReceipt.extend(refusal),
    keyReceipt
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
  .refine((value) => value.profile === `DESKTOP_REPLACEMENT_KEY_${value.action}_V1`)
export type DesktopCredentialReplacementInput = z.infer<
  typeof desktopCredentialReplacementInputSchema
>
export type DesktopCredentialReplacementIntent = z.infer<
  typeof desktopCredentialReplacementIntentSchema
>
export type DesktopCredentialReplacementReceipt = z.infer<
  typeof desktopCredentialReplacementReceiptSchema
>
export type DesktopReplacementKeyInput = z.infer<typeof desktopReplacementKeyInputSchema>
export type DesktopReplacementKeyIntent = z.infer<typeof desktopReplacementKeyIntentSchema>
export type DesktopReplacementKeyReceipt = z.infer<typeof desktopReplacementKeyReceiptSchema>

export function desktopCredentialReplacementBodyHash(
  raw: DesktopCredentialReplacementIntent
): string {
  const i = desktopCredentialReplacementIntentSchema.parse(raw)
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: i.operationId,
        taskId: i.taskId,
        generation: i.generation,
        preparationOperationId: i.preparationOperationId,
        executionInstanceId: i.executionInstanceId,
        expectedVersion: i.expectedVersion,
        expectedLeaseSequence: i.expectedLeaseSequence
      }),
      'ascii'
    )
    .digest('hex')
}
export function desktopReplacementKeyBodyHash(raw: DesktopReplacementKeyIntent): string {
  const i = desktopReplacementKeyIntentSchema.parse(raw)
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: i.operationId,
        taskId: i.taskId,
        generation: i.generation,
        replacementOperationId: i.replacementOperationId,
        executionInstanceId: i.executionInstanceId,
        expectedVersion: i.expectedVersion,
        expectedLeaseSequence: i.expectedLeaseSequence,
        action: i.action
      }),
      'ascii'
    )
    .digest('hex')
}
function payload(
  c:
    | z.infer<typeof desktopCredentialReplacementChallengeSchema>
    | z.infer<typeof desktopReplacementKeyChallengeSchema>
): Buffer {
  return Buffer.from(
    [
      c.profile,
      'POST',
      c.path,
      c.bodyHash,
      c.nonce,
      c.issuedAt,
      c.expiresAt,
      c.enterpriseId,
      c.sessionRef,
      c.executionInstanceId,
      c.keyFingerprint,
      c.challengeId,
      c.operationId,
      ''
    ].join('\n'),
    'ascii'
  )
}
export const desktopCredentialReplacementPayload = (
  raw: z.infer<typeof desktopCredentialReplacementChallengeSchema>
): Buffer => payload(desktopCredentialReplacementChallengeSchema.parse(raw))
export const desktopReplacementKeyPayload = (
  raw: z.infer<typeof desktopReplacementKeyChallengeSchema>
): Buffer => payload(desktopReplacementKeyChallengeSchema.parse(raw))

export function requireDesktopCredentialReplacementReceipt(
  r: DesktopCredentialReplacementReceipt,
  i: DesktopCredentialReplacementIntent,
  enterpriseId: string
): void {
  if (
    r.enterpriseId !== enterpriseId ||
    r.operationId !== i.operationId ||
    r.taskId !== i.taskId ||
    r.generation !== i.generation ||
    r.preparationOperationId !== i.preparationOperationId ||
    r.executionInstanceId !== i.executionInstanceId ||
    r.expectedVersion !== i.expectedVersion ||
    r.expectedLeaseSequence !== i.expectedLeaseSequence ||
    r.bodyHash !== desktopCredentialReplacementBodyHash(i)
  )
    throw new Error('Replacement receipt differs from original Main intent')
}
export function requireDesktopReplacementKeyReceipt(
  r: DesktopReplacementKeyReceipt,
  i: DesktopReplacementKeyIntent,
  enterpriseId: string
): void {
  if (
    r.enterpriseId !== enterpriseId ||
    r.operationId !== i.operationId ||
    r.taskId !== i.taskId ||
    r.generation !== i.generation ||
    r.replacementOperationId !== i.replacementOperationId ||
    r.executionInstanceId !== i.executionInstanceId ||
    r.expectedVersion !== i.expectedVersion ||
    r.expectedLeaseSequence !== i.expectedLeaseSequence ||
    r.action !== i.action ||
    r.bodyHash !== desktopReplacementKeyBodyHash(i)
  )
    throw new Error('Replacement Key receipt differs from original Main intent')
}
