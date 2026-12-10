import { createHash } from 'node:crypto'
import { z } from 'zod'
import { localNativeThreadBootstrapSchema } from './NativeThreadBootstrap'
import { desktopGenerationSelectionSchema } from './DesktopGenerationProof'
import { nativeSessionModelSelectionSchema } from '../models/ModelCatalogContracts'

/** Main-only business binding. Reuses the original workflow journal; contains no repository contents. */
export const gitCommitMessageBindingSchema = z
  .object({
    repositoryHash: z.string().regex(/^[a-f0-9]{64}$/),
    selection: z.union([nativeSessionModelSelectionSchema, desktopGenerationSelectionSchema])
  })
  .strict()
export type GitCommitMessageBinding = z.infer<typeof gitCommitMessageBindingSchema>

import {
  enterpriseChatStartSchema,
  enterpriseChatStopSchema,
  type EnterpriseChatSnapshot
} from './NativeChatContracts'
export const nativeChatStartSchema = enterpriseChatStartSchema

/** Immutable Main-only intent. Message bodies and credential material never enter this journal. */
export const nativeChatWorkflowSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_CHAT_WORKFLOW_V1'),
    requestId: z.string().uuid(),
    sessionRef: z.string().uuid(),
    textHash: z.string().regex(/^[a-f0-9]{64}$/),
    executionMode: z.literal('GOAL').optional(),
    gitCommitMessage: gitCommitMessageBindingSchema.optional(),
    preparationOperationId: z.string().uuid(),
    issueOperationId: z.string().uuid(),
    claimOperationId: z.string().uuid(),
    turnOperationId: z.string().uuid()
  })
  .strict()
  .superRefine((intent, context) => {
    const ids = [intent.requestId, ...nativeChatStepIds(intent)]
    if (new Set(ids).size !== ids.length || (intent.gitCommitMessage && intent.executionMode))
      context.addIssue({
        code: 'custom',
        message: 'Workflow steps must have distinct original IDs'
      })
  })

export type NativeChatWorkflow = z.infer<typeof nativeChatWorkflowSchema>

/** A new explicit input under the permanent task; the previous accepted closure is immutable. */
export const nativeChatContinuationSchema = z
  .object({
    workflow: nativeChatWorkflowSchema,
    predecessor: z
      .object({
        workflowRequestId: z.string().uuid(),
        generation: z
          .string()
          .regex(/^[1-9][0-9]{0,18}$/)
          .refine((value) => BigInt(value) < 9223372036854775807n),
        closureOperationId: z.string().uuid(),
        taskVersion: z
          .string()
          .regex(/^[1-9][0-9]{0,18}$/)
          .refine((value) => BigInt(value) < 9223372036854775807n)
      })
      .strict(),
    bootstrap: localNativeThreadBootstrapSchema.optional()
  })
  .strict()
  .superRefine(({ workflow, predecessor, bootstrap }, context) => {
    if (
      [predecessor.workflowRequestId, predecessor.closureOperationId].some((id) =>
        [workflow.requestId, ...nativeChatStepIds(workflow)].includes(id)
      ) ||
      (bootstrap &&
        (bootstrap.intent.creationOperationId !== workflow.requestId ||
          bootstrap.intent.sessionRef !== workflow.sessionRef))
    )
      context.addIssue({ code: 'custom', message: 'Continuation differs from its original input' })
  })
export type NativeChatContinuation = z.infer<typeof nativeChatContinuationSchema>

type WorkflowOwner = {
  chatWorkflow?: NativeChatWorkflow
  chatContinuations?: NativeChatContinuation[]
  bootstrap?: z.infer<typeof localNativeThreadBootstrapSchema>
  journal?: { firstGeneration: string }
}
export function nativeChatWorkflows(owner: WorkflowOwner): NativeChatWorkflow[] {
  return [
    ...(owner.chatWorkflow && !owner.journal ? [owner.chatWorkflow] : []),
    ...(owner.chatContinuations ?? []).map((entry) => entry.workflow)
  ]
}
export function nativeChatWorkflowForPreparation(
  owner: WorkflowOwner,
  operationId: string
): NativeChatWorkflow | undefined {
  return nativeChatWorkflows(owner).find((entry) => entry.preparationOperationId === operationId)
}
export function nativeChatBootstrapForPreparation(
  owner: WorkflowOwner,
  operationId: string
): z.infer<typeof localNativeThreadBootstrapSchema> | undefined {
  if (!owner.chatWorkflow || owner.chatWorkflow.preparationOperationId === operationId)
    return owner.bootstrap
  return owner.chatContinuations?.find(
    (entry) => entry.workflow.preparationOperationId === operationId
  )?.bootstrap
}
export function nativeChatStepIds(intent: NativeChatWorkflow): string[] {
  return [
    intent.preparationOperationId,
    intent.issueOperationId,
    intent.claimOperationId,
    intent.turnOperationId
  ]
}
export function nativeChatTextHash(text: string): string {
  return createHash('sha256')
    .update('MAIN_NATIVE_CHAT_WORKFLOW_V1\0')
    .update(text, 'utf8')
    .digest('hex')
}

export const nativeChatStopRequestSchema = enterpriseChatStopSchema
export const nativeChatStopIntentSchema = nativeChatStopRequestSchema
  .extend({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_CHAT_STOP_V1'),
    sessionRef: z.string().uuid(),
    requestedAt: z.iso.datetime(),
    cleanupOperationId: z.string().uuid()
  })
  .superRefine((intent, context) => {
    if (new Set([intent.requestId, intent.workflowRequestId, intent.cleanupOperationId]).size !== 3)
      context.addIssue({
        code: 'custom',
        message: 'Stop and cleanup require distinct original IDs'
      })
  })
export type NativeChatStopIntent = z.infer<typeof nativeChatStopIntentSchema>
export function nativeChatStopIds(intent: NativeChatStopIntent): string[] {
  return [intent.requestId, intent.cleanupOperationId]
}

export type NativeChatPhase = 'CREATING' | 'PREPARING' | 'ISSUING' | 'CLAIMING' | 'STARTING'
/** Main metadata projection only. A terminal native result does not certify remote task closure or final fees. */
export type NativeChatSnapshot = EnterpriseChatSnapshot
