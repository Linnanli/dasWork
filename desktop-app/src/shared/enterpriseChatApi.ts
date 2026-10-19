import { z } from 'zod'
import {
  enterpriseGenerationReasonSchema,
  enterpriseCredentialReasonSchema
} from './enterpriseTaskApi'
import { codexChatStreamEnvelopeSchema, type CodexChatStreamEnvelope } from './codexIpcApi'

export const enterpriseChatChannels = {
  list: 'enterprise-chat:list',
  selectWorkspace: 'enterprise-chat:select-workspace',
  start: 'enterprise-chat:start',
  continue: 'enterprise-chat:continue',
  history: 'enterprise-chat:history',
  read: 'enterprise-chat:read',
  recover: 'enterprise-chat:recover',
  stop: 'enterprise-chat:stop',
  attach: 'enterprise-chat:attach'
} as const
export const enterpriseChatReadSchema = z.object({ requestId: z.string().uuid() }).strict()
export const enterpriseWorkspaceModeSchema = z.enum(['READ_ONLY', 'READ_WRITE'])
export const enterpriseWorkspaceSelectionSchema = z
  .object({
    id: z.string().uuid(),
    root: z.string().min(1).max(32768),
    mode: enterpriseWorkspaceModeSchema
  })
  .strict()
export type EnterpriseWorkspaceSelection = z.infer<typeof enterpriseWorkspaceSelectionSchema>
export const enterpriseWorkspaceSelectSchema = z
  .object({ mode: enterpriseWorkspaceModeSchema.nullable() })
  .strict()
const enterpriseChatTextSchema = enterpriseChatReadSchema.extend({
  text: z
    .string()
    .min(1)
    .max(256_000)
    .refine((value) => value.trim().length > 0)
})
export const enterpriseChatStartSchema = enterpriseChatTextSchema.extend({
  workspaceSelectionId: z.string().uuid().optional()
})
export const enterpriseChatContinueSchema = enterpriseChatTextSchema
  .extend({ workflowRequestId: z.string().uuid() })
  .refine((value) => value.requestId !== value.workflowRequestId, {
    message: 'New input requires a fresh workflow ID'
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
    workspace: enterpriseWorkspaceSelectionSchema.nullable().optional(),
    // Optional for existing metadata-only bridge fixtures; Main always emits its current observation.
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
      .object({
        requestId: z.string().uuid(),
        credentialCleanupState: z.enum(['UNCONFIRMED', 'PENDING', 'CONFIRMED']),
        upstreamStopState: z.literal('UNKNOWN')
      })
      .strict()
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
  'STREAM_UNAVAILABLE',
  'WORKSPACE_UNAVAILABLE'
])
export const enterpriseChatResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), snapshot: enterpriseChatSnapshotSchema }).strict(),
  z.object({ ok: z.literal(false), code: enterpriseChatErrorSchema }).strict()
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
export type EnterpriseChatResult = z.infer<typeof enterpriseChatResultSchema>
export type EnterpriseChatError = z.infer<typeof enterpriseChatErrorSchema>
export type EnterpriseChatPortMessage = z.infer<typeof enterpriseChatPortMessageSchema>
export type EnterpriseChatSubscriber = {
  send(message: EnterpriseChatPortMessage): void
  close(): void
}
export const enterpriseWorkspaceSelectResultSchema = z.discriminatedUnion('ok', [
  z
    .object({ ok: z.literal(true), selection: enterpriseWorkspaceSelectionSchema.nullable() })
    .strict(),
  z.object({ ok: z.literal(false), code: enterpriseChatErrorSchema }).strict()
])
export type EnterpriseWorkspaceSelectResult = z.infer<typeof enterpriseWorkspaceSelectResultSchema>
export type DesktopEnterpriseChatApi = {
  selectWorkspace(
    input: z.infer<typeof enterpriseWorkspaceSelectSchema>
  ): Promise<EnterpriseWorkspaceSelectResult>
  list(): Promise<EnterpriseChatListResult>
  history(input: z.infer<typeof enterpriseChatReadSchema>): Promise<EnterpriseChatHistoryResult>
  continue(input: z.infer<typeof enterpriseChatContinueSchema>): Promise<EnterpriseChatResult>
  start(input: z.infer<typeof enterpriseChatStartSchema>): Promise<EnterpriseChatResult>
  read(input: z.infer<typeof enterpriseChatReadSchema>): Promise<EnterpriseChatResult>
  recover(input: z.infer<typeof enterpriseChatReadSchema>): Promise<EnterpriseChatRecoveryResult>
  stop(input: z.infer<typeof enterpriseChatStopSchema>): Promise<EnterpriseChatResult>
  attach(
    input: { requestId: string; afterSequence?: number },
    callbacks: {
      onEvent(envelope: CodexChatStreamEnvelope): void
      onUnavailable(code: EnterpriseChatError): void
    }
  ): () => void
}

export const enterpriseChatListSchema = z.object({}).strict()
export const enterpriseChatListResultSchema = z.discriminatedUnion('ok', [
  z
    .object({ ok: z.literal(true), snapshots: z.array(enterpriseChatSnapshotSchema).max(2048) })
    .strict(),
  z.object({ ok: z.literal(false), code: enterpriseChatErrorSchema }).strict()
])
export type EnterpriseChatListResult = z.infer<typeof enterpriseChatListResultSchema>

/** Ordered original workflow metadata for one permanent task. No prompt, configuration or key. */
export const enterpriseChatHistoryResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      clientTaskId: z.string().uuid(),
      snapshots: z.array(enterpriseChatSnapshotSchema).min(1).max(64)
    })
    .strict()
    .superRefine((value, context) => {
      if (
        new Set(value.snapshots.map((entry) => entry.requestId)).size !== value.snapshots.length ||
        value.snapshots.some((entry) => entry.clientTaskId !== value.clientTaskId)
      )
        context.addIssue({
          code: 'custom',
          message: 'History must contain unique original workflows from one task'
        })
    }),
  z.object({ ok: z.literal(false), code: enterpriseChatErrorSchema }).strict()
])
export type EnterpriseChatHistoryResult = z.infer<typeof enterpriseChatHistoryResultSchema>
