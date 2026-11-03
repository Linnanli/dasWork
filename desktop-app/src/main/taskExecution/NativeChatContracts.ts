import { z } from 'zod'

import {
  enterpriseGenerationReasonSchema,
  enterpriseCredentialReasonSchema
} from './TaskControlContracts'
import { codexChatStreamEnvelopeSchema } from '../../shared/codexIpcApi'

// Main-only task observations and bounded replay; never a preload API.

export const enterpriseChatReadSchema = z.object({ requestId: z.string().uuid() }).strict()
export const enterpriseChatStartSchema = enterpriseChatReadSchema.extend({
  text: z
    .string()
    .min(1)
    .max(256_000)
    .refine((value) => value.trim().length > 0)
})
export const enterpriseChatStopSchema = enterpriseChatReadSchema.extend({
  workflowRequestId: z.string().uuid()
})
export const enterpriseChatAttachSchema = enterpriseChatReadSchema.extend({
  streamId: z.string().uuid(),
  afterSequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
})
export const enterpriseChatRejectionSchema = z.discriminatedUnion('stage', [
  z
    .object({ stage: z.literal('PREPARATION'), reasonCode: enterpriseGenerationReasonSchema })
    .strict(),
  z.object({ stage: z.literal('ISSUE'), reasonCode: enterpriseCredentialReasonSchema }).strict(),
  z.object({ stage: z.literal('CLAIM'), reasonCode: enterpriseCredentialReasonSchema }).strict()
])
export const enterpriseChatSnapshotSchema = z
  .object({
    requestId: z.string().uuid(),
    clientTaskId: z.string().uuid(),
    phase: z.enum([
      'CREATING',
      'PREPARING',
      'ISSUING',
      'CLAIMING',
      'STARTING',
      'ACTIVE',
      'COMPLETED',
      'FAILED',
      'INTERRUPTED',
      'UNKNOWN',
      'REJECTED',
      'STOP_REQUESTED'
    ]),
    nativeTurnId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/)
      .nullable(),
    runtimeQualified: z.literal(false),
    // Optional for historical metadata; Main always emits its current observation.
    rejection: enterpriseChatRejectionSchema.nullable().optional(),
    closure: z
      .object({
        state: z.enum(['UNCONFIRMED', 'CLOSED', 'REJECTED']),
        closedAt: z.string().datetime({ offset: true }).nullable(),
        upstreamStopState: z.literal('UNKNOWN'),
        costSettlementState: z.literal('UNKNOWN')
      })
      .strict()
      .nullable()
      .optional(),
    stop: z
      .union([
        z
          .object({
            requestId: z.string().uuid(),
            credentialCleanupState: z.enum(['UNCONFIRMED', 'PENDING', 'CONFIRMED']),
            upstreamStopState: z.literal('UNKNOWN')
          })
          .strict(),
        z
          .object({
            profile: z.literal('SESSION_LOCAL_STOP_V1'),
            requestId: z.string().uuid(),
            localCacheState: z.enum(['UNCONFIRMED', 'CLEARED']),
            upstreamStopState: z.literal('UNKNOWN')
          })
          .strict()
      ])
      .nullable()
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.closure &&
      (!value.nativeTurnId ||
        !['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(value.phase) ||
        (value.closure.state === 'CLOSED') !== (value.closure.closedAt !== null))
    )
      context.addIssue({
        code: 'custom',
        message: 'Closure metadata must match its original known terminal and receipt'
      })
    if ((value.phase === 'REJECTED') !== !!value.rejection)
      context.addIssue({
        code: 'custom',
        message: 'Rejection must match its original pre-turn result'
      })
  })
export const enterpriseChatErrorSchema = z.enum([
  'INVALID_REQUEST',
  'AUTH_UNAVAILABLE',
  'AUTH_CHANGED',
  'OWNER_UNAVAILABLE',
  'NOT_FOUND',
  'NATIVE_UNAVAILABLE',
  'STREAM_UNAVAILABLE'
])
export const enterpriseChatRecoveryResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      snapshot: enterpriseChatSnapshotSchema,
      replay: z.discriminatedUnion('state', [
        z
          .object({
            state: z.literal('AVAILABLE'),
            originalText: enterpriseChatStartSchema.shape.text
          })
          .strict(),
        z.object({ state: z.literal('UNAVAILABLE') }).strict()
      ])
    })
    .strict(),
  z.object({ ok: z.literal(false), code: enterpriseChatErrorSchema }).strict()
])
export type EnterpriseChatRecoveryResult = z.infer<typeof enterpriseChatRecoveryResultSchema>
export type EnterpriseChatRejection = z.infer<typeof enterpriseChatRejectionSchema>
export const enterpriseChatPortMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('ready'),
      requestId: z.string().uuid(),
      lastSequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      terminal: z.boolean()
    })
    .strict(),
  z.object({ type: z.literal('event'), envelope: codexChatStreamEnvelopeSchema }).strict(),
  z.object({ type: z.literal('unavailable'), code: enterpriseChatErrorSchema }).strict()
])
export type EnterpriseChatSnapshot = z.infer<typeof enterpriseChatSnapshotSchema>
export type EnterpriseChatError = z.infer<typeof enterpriseChatErrorSchema>
export type EnterpriseChatPortMessage = z.infer<typeof enterpriseChatPortMessageSchema>
export type EnterpriseChatSubscriber = {
  send(message: EnterpriseChatPortMessage): void
  close(): void
}
