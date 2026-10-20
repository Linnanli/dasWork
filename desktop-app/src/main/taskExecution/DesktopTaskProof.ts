import { createHash } from 'node:crypto'
import { z } from 'zod'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
export const desktopTaskCreateProfile = 'DESKTOP_TASK_CREATE_V1'
export const desktopTaskCreatePath = '/desktop/ai/tasks'
export const desktopTaskInputSchema = z
  .object({
    operationId: uuid,
    clientTaskId: uuid,
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
  })
  .strict()
export const desktopTaskChallengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(desktopTaskCreateProfile),
    method: z.literal('POST'),
    path: z.literal(desktopTaskCreatePath),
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
export const desktopTaskReceiptSchema = z
  .object({
    schemaVersion: z.literal(1),
    taskId: uuid,
    operationId: uuid,
    clientTaskId: uuid,
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    enterpriseId: uuid,
    createdSessionRef: uuid,
    createdInstanceId: uuid,
    version: z.literal('1'),
    state: z.literal('READY'),
    runtimeQualified: z.literal(false)
  })
  .strict()
export type DesktopTaskInput = z.infer<typeof desktopTaskInputSchema>
export type DesktopTaskChallenge = z.infer<typeof desktopTaskChallengeSchema>
export type DesktopTaskReceipt = z.infer<typeof desktopTaskReceiptSchema>
export type DesktopTaskIntent = DesktopTaskInput & {
  schemaVersion: 1
  executionInstanceId: string
}
export function desktopTaskBodyHash(intent: DesktopTaskIntent): string {
  const input = desktopTaskInputSchema.parse({
    operationId: intent.operationId,
    clientTaskId: intent.clientTaskId,
    nativeThreadId: intent.nativeThreadId
  })
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: 1,
        operationId: input.operationId,
        executionInstanceId: uuid.parse(intent.executionInstanceId),
        clientTaskId: input.clientTaskId,
        nativeThreadId: input.nativeThreadId
      }),
      'ascii'
    )
    .digest('hex')
}
export function desktopTaskPayload(challenge: DesktopTaskChallenge): Buffer {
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
