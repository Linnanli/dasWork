import { OwnerJournalFiles } from './OwnerJournalFiles'
import {
  ownerJournalReservations,
  partitionClosedOwner,
  workflowGeneration
} from './OwnerJournalPartitions'
import {
  localCredentialReplacementSchema,
  localReplacementKeyOperationSchema,
  requireCredentialRotationOwner,
  requireCredentialRotationSnapshot,
  requireCredentialReplacementTransition,
  requireReplacementKeyTransition,
  requireNewCredentialRotation,
  credentialRotationSource,
  type LocalCredentialReplacement,
  type LocalReplacementKeyOperation
} from './CredentialRotationJournal'
import {
  desktopCredentialReplacementReceiptSchema,
  type DesktopCredentialReplacementReceipt
} from './DesktopCredentialReplacementProof'
import {
  localGenerationClosureSchema,
  generationClosureReceiptSchema,
  requireGenerationClosureReceipt,
  type LocalGenerationClosure,
  type GenerationClosureReceipt
} from './GenerationClosure'
import {
  localGenerationLifecycleSchema,
  type LocalGenerationLifecycle,
  generationLifecycleReceiptSchema,
  requireGenerationLifecycleReceipt,
  type GenerationLifecycleReceipt
} from './GenerationLifecycle'
import {
  nativeChatWorkflowSchema,
  nativeChatContinuationSchema,
  nativeChatWorkflows,
  nativeChatWorkflowForPreparation,
  type NativeChatContinuation,
  nativeChatStepIds,
  nativeChatStopIntentSchema,
  nativeChatStopIds,
  type NativeChatStopIntent
} from './NativeChatWorkflow'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  localSessionThreadOwnerSchema,
  nativeSessionWorkflowSchema,
  requireSessionOwnerTransition,
  sessionWorkflowIds,
  type LocalSessionThreadOwner,
  type NativeSessionWorkflow
} from './NativeSessionWorkflow'
import { SessionStore, type SecretStorage } from '../auth/SessionStore'
import { nativeChatContinuationSource } from './NativeChatContinuation'
import { desktopTaskReceiptSchema } from './DesktopTaskProof'
import { enterpriseCredentialDeliveryMetadataSchema } from './CredentialDelivery'
import {
  localNativeThreadBootstrapSchema,
  nativeThreadBootstrapConfigSchema,
  type NativeThreadBootstrapConfig
} from './NativeThreadBootstrap'
import {
  desktopGenerationIntentSchema,
  desktopGenerationReceiptSchema,
  desktopGenerationBodyHash
} from './DesktopGenerationProof'
import {
  desktopCredentialIntentSchema,
  desktopCredentialReceiptSchema,
  desktopCredentialBodyHash
} from './DesktopCredentialProof'
import {
  desktopCredentialCleanupIntentSchema,
  desktopCredentialCleanupReceiptSchema,
  desktopCredentialCleanupBodyHash
} from './DesktopCredentialCleanupProof'

import {
  localNativeTurnSchema,
  requireNativeTurnOwner,
  requireNativeTurnTransition,
  type LocalNativeTurn
} from './NativeTurn'

export const localCredentialCleanupSchema = z
  .object({
    intent: desktopCredentialCleanupIntentSchema,
    sessionRef: z.string().uuid(),
    receipt: desktopCredentialCleanupReceiptSchema.nullable(),
    observedCleanupState: z.enum(['PENDING', 'CONFIRMED']).optional()
  })
  .strict()
  .superRefine((operation, context) => {
    const { receipt, intent, observedCleanupState } = operation
    if (
      receipt &&
      (receipt.operationId !== intent.operationId ||
        receipt.taskId !== intent.taskId ||
        receipt.executionInstanceId !== intent.executionInstanceId ||
        receipt.sessionRef !== operation.sessionRef ||
        receipt.credentialOperationId !== intent.credentialOperationId ||
        receipt.bodyHash !== desktopCredentialCleanupBodyHash(intent))
    )
      context.addIssue({
        code: 'custom',
        message: 'Cleanup receipt differs from original operation'
      })
    if (
      (receipt?.state === 'ACCEPTED' &&
        (!observedCleanupState ||
          (receipt.credential.cleanupState === 'CONFIRMED' &&
            observedCleanupState !== 'CONFIRMED'))) ||
      (receipt?.state !== 'ACCEPTED' && observedCleanupState !== undefined)
    )
      context.addIssue({
        code: 'custom',
        message: 'Cleanup observation lacks its original accepted receipt'
      })
  })

export const localCredentialOperationSchema = z
  .object({
    intent: desktopCredentialIntentSchema,
    sessionRef: z.string().uuid(),
    receipt: desktopCredentialReceiptSchema.nullable(),
    // Original one-use delivery evidence only; no Key, native adoption or dispatch authority.
    delivery: enterpriseCredentialDeliveryMetadataSchema.optional(),
    materialState: z
      .enum(['UNCONFIRMED', 'NOT_RECEIVED', 'CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'])
      .optional()
  })
  .strict()
  .superRefine((operation, context) => {
    const { receipt, intent, delivery } = operation
    if (
      delivery &&
      (intent.action !== 'CLAIM' ||
        delivery.operationId !== intent.operationId ||
        receipt?.state !== 'ACCEPTED' ||
        receipt.credential.state !== 'ACTIVE' ||
        !['CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'].includes(operation.materialState ?? ''))
    )
      context.addIssue({
        code: 'custom',
        message: 'Delivery lacks its original accepted claim'
      })
    if (
      (intent.action === 'ISSUE' && operation.materialState !== undefined) ||
      (intent.action === 'CLAIM' &&
        (operation.materialState === undefined ||
          (receipt?.state === 'REJECTED' && operation.materialState !== 'NOT_RECEIVED') ||
          (operation.materialState === 'NOT_RECEIVED' && receipt?.state !== 'REJECTED') ||
          (['CONSUMING', 'CONSUMED'].includes(operation.materialState ?? '') &&
            (receipt?.state !== 'ACCEPTED' || receipt.credential.state !== 'ACTIVE'))))
    )
      context.addIssue({
        code: 'custom',
        message: 'Claim material state lacks its original evidence'
      })
    if (
      receipt &&
      (receipt.operationId !== intent.operationId ||
        receipt.taskId !== intent.taskId ||
        receipt.executionInstanceId !== intent.executionInstanceId ||
        receipt.sessionRef !== operation.sessionRef ||
        receipt.expectedVersion !== intent.expectedVersion ||
        receipt.action !== intent.action ||
        receipt.preparationOperationId !== intent.preparationOperationId ||
        receipt.bodyHash !== desktopCredentialBodyHash(intent))
    )
      context.addIssue({
        code: 'custom',
        message: 'Credential receipt differs from original operation'
      })
  })

export const localGenerationOperationSchema = z
  .object({
    intent: desktopGenerationIntentSchema,
    sessionRef: z.string().uuid(),
    receipt: desktopGenerationReceiptSchema.nullable()
  })
  .strict()
  .superRefine((operation, context) => {
    const receipt = operation.receipt,
      intent = operation.intent
    if (
      receipt &&
      (receipt.operationId !== intent.operationId ||
        receipt.taskId !== intent.taskId ||
        receipt.executionInstanceId !== intent.executionInstanceId ||
        receipt.sessionRef !== operation.sessionRef ||
        receipt.expectedVersion !== intent.expectedVersion ||
        receipt.nativeThreadId !== intent.nativeThreadId ||
        receipt.bodyHash !== desktopGenerationBodyHash(intent) ||
        (receipt.state === 'PREPARED' &&
          (intent.selection === null ||
            receipt.preparation.generation !==
              (BigInt(intent.resumeFromGeneration ?? '0') + 1n).toString() ||
            intent.contextMode !== 'REUSE')))
    )
      context.addIssue({
        code: 'custom',
        message: 'Generation receipt differs from original operation'
      })
  })

export const localThreadOwnerSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z.literal('MAIN_NATIVE_THREAD_START_V1'),
    enterpriseId: z.string().uuid(),
    subjectId: z.string().regex(/^[1-9][0-9]{0,19}$/),
    operationId: z.string().uuid(),
    clientTaskId: z.string().uuid(),
    nativeThreadId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/)
      .nullable(),
    receipt: desktopTaskReceiptSchema.nullable(),
    bootstrap: localNativeThreadBootstrapSchema.optional(),
    generationOperations: z.array(localGenerationOperationSchema).optional(),
    credentialOperations: z.array(localCredentialOperationSchema).optional(),
    credentialCleanups: z.array(localCredentialCleanupSchema).optional(),
    credentialReplacements: z.array(localCredentialReplacementSchema).optional(),
    replacementKeyOperations: z.array(localReplacementKeyOperationSchema).optional(),
    nativeTurns: z.array(localNativeTurnSchema).optional(),
    generationLifecycles: z.array(localGenerationLifecycleSchema).optional(),
    generationClosures: z.array(localGenerationClosureSchema).optional(),
    chatWorkflow: nativeChatWorkflowSchema.optional(),
    chatContinuations: z.array(nativeChatContinuationSchema).optional(),
    chatStop: nativeChatStopIntentSchema.optional(),
    journal: z
      .object({
        profile: z.literal('MAIN_SEGMENTED_OWNER_JOURNAL_V2'),
        firstGeneration: z
          .string()
          .regex(/^[1-9][0-9]{0,18}$/)
          .refine((value) => BigInt(value) > 1n && BigInt(value) < 9223372036854775807n)
      })
      .strict()
      .optional()
  })
  .strict()
  .superRefine((owner, context) => {
    const receipt = owner.receipt
    const bootstrap = owner.bootstrap
    const workflow = owner.chatWorkflow
    if (owner.journal && (!workflow || !owner.chatContinuations?.length))
      context.addIssue({
        code: 'custom',
        message: 'Segmented journal lacks its active original workflow'
      })
    const workflows = nativeChatWorkflows(owner)
    const workflowIds = workflows.flatMap((entry) => [entry.requestId, ...nativeChatStepIds(entry)])
    const stoppedWorkflow = workflows.find(
      (entry) => entry.requestId === owner.chatStop?.workflowRequestId
    )
    if (
      new Set(workflowIds).size !== workflowIds.length ||
      (owner.chatStop && nativeChatStopIds(owner.chatStop).some((id) => workflowIds.includes(id)))
    )
      context.addIssue({
        code: 'custom',
        message: 'Workflow IDs must be unique across all generations'
      })
    if (
      owner.chatStop &&
      (!stoppedWorkflow ||
        (owner.credentialCleanups ?? []).some(
          (entry) =>
            entry.intent.operationId === owner.chatStop!.cleanupOperationId &&
            entry.intent.credentialOperationId !== stoppedWorkflow.issueOperationId
        ))
    )
      context.addIssue({
        code: 'custom',
        message: 'Stop intent differs from its original workflow'
      })
    if (workflow) {
      if (
        workflow.requestId !== owner.operationId ||
        (bootstrap && bootstrap.intent.sessionRef !== workflow.sessionRef) ||
        (owner.generationOperations ?? []).some((entry) => {
          const source = nativeChatWorkflowForPreparation(owner, entry.intent.operationId)
          return !source || entry.sessionRef !== source.sessionRef
        }) ||
        (owner.credentialOperations ?? []).some((entry) => {
          const source = nativeChatWorkflowForPreparation(
            owner,
            entry.intent.preparationOperationId
          )
          return (
            !source ||
            entry.sessionRef !== source.sessionRef ||
            entry.intent.operationId !==
              (entry.intent.action === 'ISSUE' ? source.issueOperationId : source.claimOperationId)
          )
        }) ||
        (owner.nativeTurns ?? []).some((entry) => {
          const source = nativeChatWorkflowForPreparation(
            owner,
            entry.intent.preparationOperationId
          )
          return (
            !source ||
            entry.intent.operationId !== source.turnOperationId ||
            entry.intent.claimOperationId !== source.claimOperationId ||
            entry.intent.sessionRef !== source.sessionRef
          )
        })
      )
        context.addIssue({
          code: 'custom',
          message: 'Workflow differs from its original owner or steps'
        })
    }
    if (
      owner.chatContinuations?.length &&
      (!workflow ||
        workflow.gitCommitMessage ||
        !receipt ||
        !owner.nativeThreadId ||
        !bootstrap?.receipt)
    )
      context.addIssue({
        code: 'custom',
        message: 'Continuation requires the permanent original task'
      })
    for (const [index, continuation] of (owner.chatContinuations ?? []).entries()) {
      const priorWorkflow = workflows[owner.journal ? index - 1 : index]
      const archivedPredecessor = Boolean(owner.journal && index === 0)
      const predecessor = continuation.predecessor
      const priorPreparation = owner.generationOperations?.find(
        (entry) => entry.intent.operationId === priorWorkflow?.preparationOperationId
      )?.receipt
      const closure = owner.generationClosures?.find(
        (entry) => entry.intent.operationId === predecessor.closureOperationId
      )
      const preparation = owner.generationOperations?.find(
        (entry) => entry.intent.operationId === continuation.workflow.preparationOperationId
      )
      const source = continuation.bootstrap
      if (
        predecessor.generation !==
          (owner.journal
            ? BigInt(owner.journal.firstGeneration) + BigInt(index) - 1n
            : BigInt(index) + 1n
          ).toString() ||
        (!archivedPredecessor &&
          (!priorWorkflow ||
            predecessor.workflowRequestId !== priorWorkflow.requestId ||
            priorPreparation?.state !== 'PREPARED' ||
            priorPreparation.preparation.generation !== predecessor.generation ||
            closure?.receipt?.state !== 'ACCEPTED' ||
            closure.intent.preparationOperationId !== priorWorkflow.preparationOperationId ||
            closure.intent.generation !== predecessor.generation ||
            closure.receipt.version !== predecessor.taskVersion)) ||
        (owner.chatStop && workflows.findIndex((entry) => entry === stoppedWorkflow) <= index) ||
        (source &&
          (source.intent.clientTaskId !== owner.clientTaskId ||
            source.intent.enterpriseId !== owner.enterpriseId ||
            source.intent.subjectId !== owner.subjectId ||
            (source.receipt &&
              (
                ['serviceId', 'gatewayId', 'inferenceBaseUrl', 'providerId', 'wireApi'] as const
              ).some((field) => source.receipt![field] !== bootstrap?.receipt?.[field])))) ||
        (preparation &&
          (!source?.receipt ||
            preparation.intent.resumeFromGeneration !== predecessor.generation ||
            preparation.intent.expectedVersion !== predecessor.taskVersion ||
            preparation.intent.executionInstanceId !== source.intent.executionInstanceId ||
            preparation.intent.contextMode !== 'REUSE' ||
            (preparation.receipt?.state === 'PREPARED' &&
              preparation.receipt.preparation.predecessorClosureOperationId !==
                predecessor.closureOperationId)))
      )
        context.addIssue({
          code: 'custom',
          message: 'Continuation lacks its exact accepted predecessor closure or current source'
        })
    }
    if (
      bootstrap &&
      (bootstrap.intent.creationOperationId !== owner.operationId ||
        bootstrap.intent.clientTaskId !== owner.clientTaskId ||
        bootstrap.intent.enterpriseId !== owner.enterpriseId ||
        bootstrap.intent.subjectId !== owner.subjectId ||
        (owner.nativeThreadId !== null && bootstrap.receipt === null) ||
        (receipt &&
          (receipt.createdSessionRef !== bootstrap.intent.sessionRef ||
            receipt.createdInstanceId !== bootstrap.intent.executionInstanceId)))
    )
      context.addIssue({
        code: 'custom',
        message: 'Bootstrap differs from permanent creation owner'
      })
    if (
      receipt &&
      (receipt.enterpriseId !== owner.enterpriseId ||
        receipt.operationId !== owner.operationId ||
        receipt.clientTaskId !== owner.clientTaskId ||
        receipt.nativeThreadId !== owner.nativeThreadId)
    )
      context.addIssue({
        code: 'custom',
        message: 'Task receipt does not match permanent owner'
      })
    for (const operation of owner.generationOperations ?? []) {
      if (
        (workflow &&
          operation.intent.operationId === workflow.preparationOperationId &&
          operation.intent.resumeFromGeneration !== null) ||
        !receipt ||
        operation.intent.taskId !== receipt.taskId ||
        operation.intent.nativeThreadId !== owner.nativeThreadId ||
        (operation.receipt && operation.receipt.enterpriseId !== owner.enterpriseId)
      )
        context.addIssue({
          code: 'custom',
          message: 'Generation intent differs from permanent owner'
        })
    }
    const preparedSources = (owner.generationOperations ?? []).flatMap((entry) =>
      entry.receipt?.state === 'PREPARED' ? [entry.receipt.preparation] : []
    )
    for (const values of [
      ...(['generation', 'bindingId', 'credentialId', 'credentialDeliveryId'] as const).map(
        (field) => preparedSources.map((entry) => entry[field])
      ),
      preparedSources.map((entry) => entry.lease.id)
    ])
      if (new Set(values).size !== values.length)
        context.addIssue({
          code: 'custom',
          message: 'Each generation requires fresh preparation resources'
        })
    for (const [index, operation] of (owner.credentialOperations ?? []).entries()) {
      const prepared = owner.generationOperations?.find(
        (entry) => entry.intent.operationId === operation.intent.preparationOperationId
      )?.receipt
      if (
        !receipt ||
        !prepared ||
        prepared.state !== 'PREPARED' ||
        operation.intent.taskId !== receipt.taskId ||
        operation.intent.expectedVersion !== prepared.version ||
        operation.intent.executionInstanceId !== prepared.executionInstanceId ||
        operation.sessionRef !== prepared.sessionRef ||
        (operation.receipt &&
          (operation.receipt.enterpriseId !== owner.enterpriseId ||
            (operation.receipt.state === 'ACCEPTED' &&
              (operation.receipt.credential.id !== prepared.preparation.credentialId ||
                operation.receipt.credential.deliveryId !==
                  prepared.preparation.credentialDeliveryId))))
      )
        context.addIssue({
          code: 'custom',
          message: 'Credential intent differs from original preparation owner'
        })
      if (operation.intent.action === 'CLAIM') {
        const issues =
          owner.credentialOperations
            ?.slice(0, index)
            .filter(
              (entry) =>
                entry.intent.action === 'ISSUE' &&
                entry.receipt?.state === 'ACCEPTED' &&
                entry.intent.preparationOperationId === operation.intent.preparationOperationId
            ) ?? []
        if (
          issues.length !== 1 ||
          issues[0].sessionRef !== operation.sessionRef ||
          issues[0].intent.executionInstanceId !== operation.intent.executionInstanceId ||
          issues[0].intent.expectedVersion !== operation.intent.expectedVersion ||
          issues[0].intent.taskId !== operation.intent.taskId
        )
          context.addIssue({
            code: 'custom',
            message: 'Claim lacks its original accepted issue'
          })
      }
    }
    const nativeIds = (owner.nativeTurns ?? [])
      .map((turn) => turn.nativeTurnId)
      .filter((id) => id !== null)
    if (new Set(nativeIds).size !== nativeIds.length)
      context.addIssue({
        code: 'custom',
        message: 'Duplicate original native turn'
      })
    for (const turn of owner.nativeTurns ?? []) {
      try {
        requireNativeTurnOwner(owner, turn)
      } catch {
        context.addIssue({
          code: 'custom',
          message: 'Native turn differs from permanent owner'
        })
      }
    }
    const lifecycleSources = new Set<string>()
    for (const entry of owner.generationLifecycles ?? []) {
      const intent = entry.intent
      const prepared = owner.generationOperations?.find(
        (operation) => operation.intent.operationId === intent.preparationOperationId
      )?.receipt
      const turn = owner.nativeTurns?.find(
        (operation) =>
          operation.intent.preparationOperationId === intent.preparationOperationId &&
          operation.nativeTurnId === intent.nativeTurnId
      )
      const source = `${intent.generation}:${intent.action}`
      if (
        lifecycleSources.has(source) ||
        !receipt ||
        !prepared ||
        prepared.state !== 'PREPARED' ||
        intent.taskId !== receipt.taskId ||
        intent.generation !== prepared.preparation.generation ||
        intent.nativeThreadId !== owner.nativeThreadId ||
        (entry.receipt && entry.receipt.enterpriseId !== owner.enterpriseId) ||
        [...workflowIds, ...(owner.chatStop ? nativeChatStopIds(owner.chatStop) : [])].includes(
          intent.operationId
        ) ||
        (intent.action === 'STOP'
          ? !owner.chatStop ||
            owner.chatStop.sessionRef !== entry.sessionRef ||
            stoppedWorkflow?.preparationOperationId !== intent.preparationOperationId ||
            (intent.nativeTurnId !== null && !turn)
          : !turn ||
            turn.state !== intent.nativeResult ||
            turn.intent.sessionRef !== entry.sessionRef ||
            turn.intent.executionInstanceId !== intent.executionInstanceId)
      )
        context.addIssue({
          code: 'custom',
          message: 'Lifecycle differs from its original preparation, stop or actual terminal'
        })
      lifecycleSources.add(source)
    }
    const closureGenerations = new Set<string>()
    for (const entry of owner.generationClosures ?? []) {
      const intent = entry.intent
      const prepared = owner.generationOperations?.find(
        (v) => v.intent.operationId === intent.preparationOperationId
      )?.receipt
      const lifecycle = owner.generationLifecycles?.find(
        (v) => v.intent.operationId === intent.lifecycleOperationId
      )
      const turn = owner.nativeTurns?.find(
        (v) =>
          v.intent.preparationOperationId === intent.preparationOperationId &&
          v.nativeTurnId === intent.nativeTurnId
      )
      if (
        closureGenerations.has(intent.generation) ||
        !receipt ||
        !prepared ||
        prepared.state !== 'PREPARED' ||
        intent.taskId !== receipt.taskId ||
        intent.generation !== prepared.preparation.generation ||
        ![prepared.version, (BigInt(prepared.version) + 1n).toString()].includes(
          intent.expectedVersion
        ) ||
        intent.nativeThreadId !== owner.nativeThreadId ||
        lifecycle?.receipt?.state !== 'ACCEPTED' ||
        lifecycle.intent.action !== 'NATIVE_TERMINAL' ||
        lifecycle.intent.preparationOperationId !== intent.preparationOperationId ||
        lifecycle.intent.generation !== intent.generation ||
        lifecycle.intent.nativeTurnId !== intent.nativeTurnId ||
        lifecycle.intent.nativeResult !== intent.nativeResult ||
        lifecycle.sessionRef !== entry.sessionRef ||
        !turn?.activityEvidence ||
        turn.state !== intent.nativeResult ||
        turn.intent.sessionRef !== entry.sessionRef ||
        turn.intent.executionInstanceId !== intent.executionInstanceId ||
        lifecycle.intent.executionInstanceId !== intent.executionInstanceId ||
        JSON.stringify(turn.activityEvidence) !== JSON.stringify(intent.activityEvidence) ||
        (entry.receipt && entry.receipt.enterpriseId !== owner.enterpriseId) ||
        [...workflowIds, ...(owner.chatStop ? nativeChatStopIds(owner.chatStop) : [])].includes(
          intent.operationId
        )
      )
        context.addIssue({
          code: 'custom',
          message: 'Closure differs from its original preparation, accepted terminal or activity'
        })
      closureGenerations.add(intent.generation)
    }
    try {
      requireCredentialRotationOwner(owner)
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Rotation differs from original execution or source'
      })
    }
    for (const cleanup of owner.credentialCleanups ?? []) {
      const source =
        owner.credentialOperations?.find(
          (entry) => entry.intent.operationId === cleanup.intent.credentialOperationId
        ) ??
        owner.replacementKeyOperations?.find(
          (entry) => entry.intent.operationId === cleanup.intent.credentialOperationId
        )
      if (
        !receipt ||
        !source ||
        cleanup.intent.taskId !== receipt.taskId ||
        (cleanup.receipt && cleanup.receipt.enterpriseId !== owner.enterpriseId) ||
        (cleanup.receipt?.state === 'ACCEPTED' &&
          (source.receipt?.state !== 'ACCEPTED' ||
            cleanup.receipt.credential.id !== source.receipt.credential.id ||
            cleanup.receipt.credential.deliveryId !== source.receipt.credential.deliveryId))
      )
        context.addIssue({
          code: 'custom',
          message: 'Cleanup differs from permanent original credential owner'
        })
    }
  })
export type LocalThreadOwner = z.infer<typeof localThreadOwnerSchema>
export type LocalCredentialOperation = z.infer<typeof localCredentialOperationSchema>
export type LocalCredentialCleanup = z.infer<typeof localCredentialCleanupSchema>
const documentSchema = z
  .object({
    schemaVersion: z.literal(1),
    owners: z.array(localThreadOwnerSchema).max(2048)
  })
  .strict()
  .superRefine(({ owners }, context) => {
    for (const field of ['operationId', 'clientTaskId', 'nativeThreadId'] as const) {
      const values = owners.map((owner) => owner[field]).filter((value) => value !== null)
      if (new Set(values).size !== values.length)
        context.addIssue({
          code: 'custom',
          message: 'Duplicate permanent owner association'
        })
    }
    const operationIds = owners.flatMap((owner) => [
      owner.operationId,
      ...(owner.chatContinuations ?? []).map((entry) => entry.workflow.requestId),
      ...(owner.generationOperations ?? []).map((operation) => operation.intent.operationId),
      ...(owner.credentialOperations ?? []).map((operation) => operation.intent.operationId),
      ...(owner.credentialCleanups ?? []).map((operation) => operation.intent.operationId),
      ...(owner.credentialReplacements ?? []).map((entry) => entry.intent.operationId),
      ...(owner.replacementKeyOperations ?? []).map((entry) => entry.intent.operationId),
      ...(owner.nativeTurns ?? []).map((turn) => turn.intent.operationId),
      ...(owner.generationLifecycles ?? []).map((entry) => entry.intent.operationId),
      ...(owner.generationClosures ?? []).map((entry) => entry.intent.operationId)
    ])
    for (const owner of owners)
      if (owner.chatStop && operationIds.includes(owner.chatStop.requestId))
        context.addIssue({
          code: 'custom',
          message: 'Stop request cannot be reused as a control operation'
        })
    if (new Set(operationIds).size !== operationIds.length)
      context.addIssue({
        code: 'custom',
        message: 'Duplicate original control operation'
      })
    const reservations = owners.flatMap((owner) => [
      ...new Set([
        owner.operationId,
        ...nativeChatWorkflows(owner).flatMap((entry) => [
          entry.requestId,
          ...nativeChatStepIds(entry)
        ]),
        ...(owner.chatStop ? nativeChatStopIds(owner.chatStop) : []),
        ...(owner.generationOperations ?? []).map((entry) => entry.intent.operationId),
        ...(owner.credentialOperations ?? []).map((entry) => entry.intent.operationId),
        ...(owner.credentialCleanups ?? []).map((entry) => entry.intent.operationId),
        ...(owner.credentialReplacements ?? []).map((entry) => entry.intent.operationId),
        ...(owner.replacementKeyOperations ?? []).map((entry) => entry.intent.operationId),
        ...(owner.nativeTurns ?? []).map((entry) => entry.intent.operationId),
        ...(owner.generationLifecycles ?? []).map((entry) => entry.intent.operationId),
        ...(owner.generationClosures ?? []).map((entry) => entry.intent.operationId)
      ])
    ])
    if (new Set(reservations).size !== reservations.length)
      context.addIssue({
        code: 'custom',
        message: 'Workflow step reservation belongs to another owner'
      })
  })
const manifestSchema = z
  .object({
    schemaVersion: z.literal(2),
    owners: z
      .array(
        z
          .object({
            operationId: z.string().uuid(),
            revision: z.string().uuid(),
            format: z.literal('SESSION_V2').optional(),
            legacyRevision: z.string().uuid().optional()
          })
          .strict()
      )
      .max(2048)
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.owners.map((owner) => owner.operationId)).size === value.owners.length &&
      value.owners.every(
        (owner) =>
          !owner.legacyRevision ||
          (owner.format === 'SESSION_V2' && owner.legacyRevision !== owner.revision)
      )
  )
const reservationSchema = z
  .object({
    ownerOperationId: z.string().uuid(),
    generation: z.string().regex(/^(0|[1-9][0-9]{0,18})$/)
  })
  .strict()
const sessionReservationSchema = z
  .object({
    profile: z.literal('MAIN_NATIVE_SESSION_OPERATION_V1'),
    ownerOperationId: z.string().uuid(),
    workflowRequestId: z.string().uuid()
  })
  .strict()

/** Main-only durable ownership. Missing/corrupt native history is never claimed or deleted here. */
export class ThreadOwnerStore {
  private queue: Promise<unknown> = Promise.resolve()
  private manifest: z.infer<typeof manifestSchema> = { schemaVersion: 2, owners: [] }
  private loadedOwners = new Map<string, string>()
  private sessionOwners: LocalSessionThreadOwner[] = []
  constructor(
    private readonly root: string,
    private readonly secrets: SecretStorage,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  read(originalId?: string): Promise<LocalThreadOwner[]> {
    if (originalId) z.string().uuid().parse(originalId)
    return this.serial(async () => {
      const document = await this.load()
      if (!originalId) return document.owners
      const original = await this.originalFrom(document, originalId)
      return original
        ? document.owners.map((owner) =>
            owner.operationId === original.operationId ? original : owner
          )
        : document.owners
    })
  }
  /** Versioned heads share the physical journal, index, queue and operation reservations with V1. */
  readSessions(): Promise<LocalSessionThreadOwner[]> {
    return this.serial(async () => {
      await this.load()
      return this.sessionOwners.map((owner) => localSessionThreadOwnerSchema.parse(owner))
    })
  }
  addSession(owner: LocalSessionThreadOwner): Promise<void> {
    return this.serial(async () => {
      const document = await this.load()
      const value = localSessionThreadOwnerSchema.parse(owner),
        workflow = value.workflow
      if (
        this.manifest.owners.some((entry) => entry.operationId === value.operationId) ||
        workflow.state !== 'OPEN' ||
        workflow.intent.predecessor ||
        workflow.bootstrap ||
        workflow.creation ||
        workflow.turn ||
        workflow.credentialInstalledAt ||
        workflow.stop ||
        value.nativeThreadId !== null ||
        value.layout
      )
        throw new Error('New session owner must precede every native effect')
      if ((await (await this.files()).read(this.reservationPage(value.operationId))) !== undefined)
        throw new Error('Original session request was already reserved; query its original result')
      await this.publishSession(value, document)
    })
  }
  updateSession(owner: LocalSessionThreadOwner): Promise<void> {
    return this.serial(async () => {
      const document = await this.load()
      const value = localSessionThreadOwnerSchema.parse(owner)
      const previous = this.sessionOwners.find((entry) => entry.operationId === value.operationId)
      if (!previous) throw new Error('Original session owner unavailable')
      requireSessionOwnerTransition(previous, value)
      if (isDeepStrictEqual(previous, value)) return
      await this.publishSession(value, document)
    })
  }
  /** A new explicit input can advance only the latest, durably closed actual native position. */
  appendSessionWorkflow(ownerOperationId: string, workflow: NativeSessionWorkflow): Promise<void> {
    z.string().uuid().parse(ownerOperationId)
    return this.serial(async () => {
      const document = await this.load()
      const previous = this.sessionOwners.find((entry) => entry.operationId === ownerOperationId)
      const nextWorkflow = nativeSessionWorkflowSchema.parse(workflow)
      if (
        !previous ||
        previous.workflow.state !== 'CLOSED' ||
        !previous.workflow.terminal ||
        !previous.nativeThreadId ||
        previous.workflow.intent.gitCommitMessage ||
        nextWorkflow.state !== 'OPEN' ||
        nextWorkflow.bootstrap ||
        nextWorkflow.creation ||
        nextWorkflow.turn ||
        nextWorkflow.stop ||
        nextWorkflow.credentialInstalledAt ||
        nextWorkflow.intent.gitCommitMessage ||
        nextWorkflow.intent.requestId === previous.workflow.intent.requestId ||
        nextWorkflow.intent.predecessor?.requestId !== previous.workflow.intent.requestId ||
        !isDeepStrictEqual(nextWorkflow.intent.predecessor.position, {
          nativeThreadId: previous.workflow.terminal.nativeThreadId,
          nativeTurnId: previous.workflow.terminal.nativeTurnId,
          nativeResult: previous.workflow.terminal.nativeResult
        })
      )
        throw new Error('Continuation requires the latest original closed native position')
      if (
        (await (await this.files()).read(this.reservationPage(nextWorkflow.intent.requestId))) !==
        undefined
      )
        throw new Error('Original session request was already reserved; query its original result')
      const next = localSessionThreadOwnerSchema.parse({ ...previous, workflow: nextWorkflow })
      await this.publishSession(next, document, previous)
    })
  }
  /** Preserve the V1 owner/pages and advance its permanent thread with one explicit V3 input. */
  adoptSessionWorkflow(
    ownerOperationId: string,
    workflow: NativeSessionWorkflow
  ): Promise<LocalSessionThreadOwner> {
    z.string().uuid().parse(ownerOperationId)
    return this.serial(async () => {
      let document = await this.load()
      const legacy = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const next = nativeSessionWorkflowSchema.parse(workflow)
      if (
        !legacy ||
        this.sessionOwners.some((entry) => entry.operationId === ownerOperationId) ||
        legacy.chatWorkflow?.gitCommitMessage ||
        next.state !== 'OPEN' ||
        next.bootstrap ||
        next.creation ||
        next.turn ||
        next.credentialInstalledAt ||
        next.stop ||
        next.intent.gitCommitMessage
      )
        throw new Error('Legacy continuation requires an original closed owner')
      const source = nativeChatContinuationSource(legacy)
      if (
        next.intent.predecessor?.requestId !== source.predecessor.workflowRequestId ||
        !isDeepStrictEqual(next.intent.predecessor.position, source.position)
      )
        throw new Error('Legacy continuation differs from the latest closed position')
      const files = await this.files()
      if ((await files.read(this.reservationPage(next.intent.requestId))) !== undefined)
        throw new Error('Original session request was already reserved; query its original result')
      // Materialize old monolithic storage first; its exact typed pages remain queryable/cleanable.
      if (!this.manifest.owners.some((entry) => entry.operationId === ownerOperationId)) {
        await this.save(document)
        document = await this.load()
      }
      const owner = localSessionThreadOwnerSchema.parse({
        schemaVersion: 2,
        source: 'MAIN_NATIVE_SESSION_THREAD_V1',
        enterpriseId: legacy.enterpriseId,
        subjectId: legacy.subjectId,
        operationId: legacy.operationId,
        clientTaskId: legacy.clientTaskId,
        nativeThreadId: legacy.nativeThreadId,
        layout: legacy.bootstrap,
        legacyBoundary: {
          requestId: source.predecessor.workflowRequestId,
          position: source.position
        },
        workflow: next
      })
      await this.publishSession(owner, document)
      return owner
    })
  }
  /** Cold lookup returns original metadata only, including an archived Stop operation. */
  readSessionOriginal(id: string): Promise<LocalSessionThreadOwner | undefined> {
    z.string().uuid().parse(id)
    return this.serial(async () => {
      await this.load()
      return this.sessionOriginalFrom(id)
    })
  }
  readSessionHistoryPage(
    ownerOperationId: string,
    beforeRequestId?: string,
    limit = 32
  ): Promise<{
    entries: LocalSessionThreadOwner[]
    nextBeforeRequestId: string | null
  }> {
    z.string().uuid().parse(ownerOperationId)
    if (beforeRequestId !== undefined) z.string().uuid().parse(beforeRequestId)
    z.number().int().min(1).max(32).parse(limit)
    return this.serial(async () => {
      await this.load()
      const head = this.sessionOwners.find((owner) => owner.operationId === ownerOperationId)
      if (!head) throw new Error('Original session owner unavailable')
      let current = head
      if (beforeRequestId) {
        const original = await this.sessionOriginalFrom(beforeRequestId)
        if (
          !original ||
          original.operationId !== ownerOperationId ||
          original.workflow.intent.requestId !== beforeRequestId
        )
          throw new Error('Session history cursor belongs to another original')
        current = original
      }
      let requestId: string | null = beforeRequestId
        ? (current.workflow.intent.predecessor?.requestId ?? null)
        : current.workflow.intent.requestId
      const entries: LocalSessionThreadOwner[] = []
      const visited = new Set<string>()
      while (requestId && entries.length < limit) {
        if (requestId === head.legacyBoundary?.requestId) break
        if (visited.has(requestId)) throw new Error('Session history contains a cycle')
        visited.add(requestId)
        const original = await this.sessionOriginalFrom(requestId)
        if (
          !original ||
          original.operationId !== ownerOperationId ||
          original.enterpriseId !== head.enterpriseId ||
          original.subjectId !== head.subjectId ||
          original.clientTaskId !== head.clientTaskId ||
          original.nativeThreadId !== head.nativeThreadId ||
          original.workflow.intent.requestId !== requestId
        )
          throw new Error('Original session history page unavailable')
        entries.push(original)
        requestId = original.workflow.intent.predecessor?.requestId ?? null
      }
      return {
        entries,
        nextBeforeRequestId:
          requestId && requestId !== head.legacyBoundary?.requestId
            ? entries.at(-1)!.workflow.intent.requestId
            : null
      }
    })
  }
  add(owner: LocalThreadOwner): Promise<void> {
    return this.serial(async () => {
      const document = await this.load()
      if (owner.journal) throw new Error('New owner cannot contain archived execution state')
      if (document.owners.some((entry) => entry.operationId === owner.operationId))
        throw new Error('Original operation already exists')
      if (
        owner.bootstrap &&
        (owner.nativeThreadId !== null ||
          owner.receipt !== null ||
          owner.bootstrap.receipt !== null)
      )
        throw new Error('New owner must retain only its original bootstrap intent first')
      if (
        owner.nativeTurns?.length ||
        owner.generationLifecycles?.length ||
        owner.generationClosures?.length ||
        owner.credentialReplacements?.length ||
        owner.replacementKeyOperations?.length
      )
        throw new Error('New owner cannot contain native effects')
      if (owner.chatStop) throw new Error('Stop requires its existing original workflow')
      if (owner.chatContinuations?.length)
        throw new Error('Continuation requires its atomic append entry')
      if (
        owner.chatWorkflow &&
        (owner.bootstrap ||
          owner.nativeThreadId ||
          owner.receipt ||
          owner.generationOperations?.length ||
          owner.credentialOperations?.length ||
          owner.credentialCleanups?.length)
      )
        throw new Error('Workflow intent must be stored before any native or control effect')
      document.owners.push(localThreadOwnerSchema.parse(owner))
      await this.save(document)
    })
  }
  update(owner: LocalThreadOwner): Promise<void> {
    return this.serial(async () => {
      const document = await this.load(),
        index = document.owners.findIndex((entry) => entry.operationId === owner.operationId)
      const previous = document.owners[index]
      if (previous?.journal && owner.chatWorkflow) {
        const last = nativeChatWorkflows(owner).at(-1)
        if (
          last &&
          BigInt(workflowGeneration(owner, last)) < BigInt(previous.journal.firstGeneration)
        ) {
          const archived = await (
            await this.files()
          ).read(this.generationPage(owner.operationId, workflowGeneration(owner, last)))
          if (
            JSON.stringify(localThreadOwnerSchema.parse(archived)) ===
            JSON.stringify(localThreadOwnerSchema.parse(owner))
          )
            return
          throw new Error('Archived original operations are immutable; query their original result')
        }
      }
      if (JSON.stringify(previous?.journal) !== JSON.stringify(owner.journal))
        throw new Error('Owner journal position cannot be changed by a control snapshot')
      if (
        !previous ||
        ['enterpriseId', 'subjectId', 'clientTaskId', 'source'].some(
          (field) =>
            previous[field as keyof LocalThreadOwner] !== owner[field as keyof LocalThreadOwner]
        ) ||
        (previous.nativeThreadId !== null && previous.nativeThreadId !== owner.nativeThreadId) ||
        (previous.receipt !== null &&
          JSON.stringify(previous.receipt) !== JSON.stringify(owner.receipt))
      )
        throw new Error('Permanent owner cannot be reassigned')
      if (
        previous.bootstrap &&
        (!owner.bootstrap ||
          JSON.stringify(owner.bootstrap.intent) !== JSON.stringify(previous.bootstrap.intent) ||
          (previous.bootstrap.receipt &&
            JSON.stringify(owner.bootstrap.receipt) !== JSON.stringify(previous.bootstrap.receipt)))
      )
        throw new Error('Original bootstrap intent and configuration cannot be changed or removed')
      if (
        !previous.bootstrap &&
        owner.bootstrap &&
        (previous.nativeThreadId !== null ||
          previous.receipt !== null ||
          owner.nativeThreadId !== null ||
          owner.receipt !== null ||
          owner.bootstrap.receipt !== null)
      )
        throw new Error('Bootstrap cannot be attached after a native creation effect')
      if (
        previous.bootstrap?.receipt === null &&
        owner.bootstrap?.receipt &&
        owner.nativeThreadId !== null
      )
        throw new Error('Bootstrap configuration must be persisted before native thread creation')
      for (const original of previous.generationOperations ?? []) {
        const current = owner.generationOperations?.find(
          (entry) => entry.intent.operationId === original.intent.operationId
        )
        if (
          !current ||
          current.sessionRef !== original.sessionRef ||
          desktopGenerationBodyHash(current.intent) !==
            desktopGenerationBodyHash(original.intent) ||
          (original.receipt && JSON.stringify(current.receipt) !== JSON.stringify(original.receipt))
        )
          throw new Error('Original generation operation cannot be changed or removed')
      }
      for (const original of previous.credentialOperations ?? []) {
        const current = owner.credentialOperations?.find(
          (entry) => entry.intent.operationId === original.intent.operationId
        )
        if (
          !current ||
          current.sessionRef !== original.sessionRef ||
          desktopCredentialBodyHash(current.intent) !==
            desktopCredentialBodyHash(original.intent) ||
          (original.receipt &&
            (!current.receipt ||
              JSON.stringify(desktopCredentialReceiptSchema.parse(current.receipt)) !==
                JSON.stringify(desktopCredentialReceiptSchema.parse(original.receipt))))
        )
          throw new Error('Original credential operation cannot be changed or removed')
        if (
          original.delivery &&
          (!current.delivery ||
            JSON.stringify(enterpriseCredentialDeliveryMetadataSchema.parse(current.delivery)) !==
              JSON.stringify(enterpriseCredentialDeliveryMetadataSchema.parse(original.delivery)))
        )
          throw new Error('Original credential delivery cannot be changed or removed')
        if (
          !original.delivery &&
          current.delivery &&
          (original.materialState !== 'UNCONFIRMED' || current.materialState !== 'CONSUMING')
        )
          throw new Error('Delivery must be retained with the original consuming transition')
        if (original.intent.action === 'CLAIM') {
          if (
            original.materialState !== current.materialState &&
            ['CONSUMING', 'CONSUMED'].includes(current.materialState ?? '') &&
            !current.delivery
          )
            throw new Error('Consuming claim requires its original delivery evidence')
          const allowed: Record<
            NonNullable<LocalCredentialOperation['materialState']>,
            readonly string[]
          > = {
            UNCONFIRMED: ['UNCONFIRMED', 'NOT_RECEIVED', 'CONSUMING', 'CLEANUP_REQUIRED'],
            NOT_RECEIVED: ['NOT_RECEIVED'],
            CONSUMING: ['CONSUMING', 'CONSUMED', 'CLEANUP_REQUIRED'],
            CONSUMED: ['CONSUMED', 'CLEANUP_REQUIRED'],
            CLEANUP_REQUIRED: ['CLEANUP_REQUIRED', 'NOT_RECEIVED']
          }
          if (
            !original.materialState ||
            !current.materialState ||
            !allowed[original.materialState].includes(current.materialState)
          )
            throw new Error('Original claim material state cannot be reset')
        }
      }
      for (const operation of owner.credentialOperations ?? []) {
        if (
          operation.intent.action === 'CLAIM' &&
          !previous.credentialOperations?.some(
            (entry) => entry.intent.operationId === operation.intent.operationId
          ) &&
          (operation.materialState !== 'UNCONFIRMED' ||
            operation.receipt !== null ||
            operation.delivery !== undefined)
        )
          throw new Error('New claim must preserve its unconfirmed original intent first')
      }
      for (const original of previous.credentialCleanups ?? []) {
        const current = owner.credentialCleanups?.find(
          (entry) => entry.intent.operationId === original.intent.operationId
        )
        if (
          !current ||
          current.sessionRef !== original.sessionRef ||
          desktopCredentialCleanupBodyHash(current.intent) !==
            desktopCredentialCleanupBodyHash(original.intent) ||
          (original.receipt &&
            (!current.receipt ||
              JSON.stringify(desktopCredentialCleanupReceiptSchema.parse(current.receipt)) !==
                JSON.stringify(desktopCredentialCleanupReceiptSchema.parse(original.receipt)))) ||
          (original.observedCleanupState === 'CONFIRMED' &&
            current.observedCleanupState !== 'CONFIRMED') ||
          (original.observedCleanupState === 'PENDING' && !current.observedCleanupState)
        )
          throw new Error('Original credential cleanup cannot be changed, removed or reset')
      }
      for (const cleanup of owner.credentialCleanups ?? []) {
        if (
          !previous.credentialCleanups?.some(
            (entry) => entry.intent.operationId === cleanup.intent.operationId
          ) &&
          (cleanup.receipt !== null || cleanup.observedCleanupState !== undefined)
        )
          throw new Error('New cleanup must persist its unconfirmed original intent first')
      }
      if (JSON.stringify(previous.chatWorkflow) !== JSON.stringify(owner.chatWorkflow))
        throw new Error(
          'Original workflow cannot be attached, changed or removed after reservation'
        )
      for (const entry of owner.chatContinuations ?? []) {
        const original = previous.chatContinuations?.find(
          (value) => value.workflow.requestId === entry.workflow.requestId
        )
        if (
          !original ||
          JSON.stringify(original.workflow) !== JSON.stringify(entry.workflow) ||
          JSON.stringify(original.predecessor) !== JSON.stringify(entry.predecessor) ||
          (entry.bootstrap &&
            (!original.bootstrap ||
              JSON.stringify(entry.bootstrap.intent) !==
                JSON.stringify(original.bootstrap.intent) ||
              (entry.bootstrap.receipt &&
                JSON.stringify(entry.bootstrap.receipt) !==
                  JSON.stringify(original.bootstrap.receipt))))
        )
          throw new Error('Continuation journal requires its atomic update entry')
      }
      if (owner.chatStop && JSON.stringify(previous.chatStop) !== JSON.stringify(owner.chatStop))
        throw new Error('Stop intent requires its atomic update entry')
      // Turn writes have a separate atomic entry; stale control snapshots cannot erase them.
      if (JSON.stringify(previous.nativeTurns) !== JSON.stringify(owner.nativeTurns))
        throw new Error('Native turn journal requires its atomic update entry')
      // Dedicated atomic lifecycle writes may race an older preparation/cleanup snapshot.
      // That snapshot may retain an older null receipt, but cannot introduce or rewrite a report.
      for (const entry of owner.generationLifecycles ?? []) {
        const original = previous.generationLifecycles?.find(
          (value) => value.intent.operationId === entry.intent.operationId
        )
        if (
          !original ||
          JSON.stringify(original.intent) !== JSON.stringify(entry.intent) ||
          original.sessionRef !== entry.sessionRef ||
          (entry.receipt && JSON.stringify(entry.receipt) !== JSON.stringify(original.receipt))
        )
          throw new Error('Lifecycle journal requires its atomic update entry')
      }
      for (const entry of owner.generationClosures ?? []) {
        const original = previous.generationClosures?.find(
          (value) => value.intent.operationId === entry.intent.operationId
        )
        if (
          !original ||
          JSON.stringify(original.intent) !== JSON.stringify(entry.intent) ||
          original.sessionRef !== entry.sessionRef ||
          (entry.receipt && JSON.stringify(entry.receipt) !== JSON.stringify(original.receipt))
        )
          throw new Error('Closure journal requires its atomic update entry')
      }
      requireCredentialRotationSnapshot(owner, previous)
      // Preserve atomic journals when an in-flight control effect retains an older snapshot.
      document.owners[index] = localThreadOwnerSchema.parse({
        ...owner,
        chatStop: previous.chatStop,
        chatContinuations: previous.chatContinuations,
        generationLifecycles: previous.generationLifecycles,
        generationClosures: previous.generationClosures,
        credentialReplacements: previous.credentialReplacements,
        replacementKeyOperations: previous.replacementKeyOperations
      })
      await this.save(document)
    })
  }
  reserveCredentialReplacement(
    ownerOperationId: string,
    raw: LocalCredentialReplacement
  ): Promise<{ entry: LocalCredentialReplacement; fresh: boolean }> {
    const input = localCredentialReplacementSchema.parse(raw)
    if (input.receipt) throw new Error('Renewal intent must precede its receipt')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner) throw new Error('Original rotation owner unavailable')
      const original = owner.credentialReplacements?.find(
        (entry) => entry.intent.operationId === input.intent.operationId
      )
      if (original) {
        requireCredentialReplacementTransition(input, original)
        return { entry: original, fresh: false }
      }
      requireNewCredentialRotation(owner, input.intent.preparationOperationId)
      credentialRotationSource(owner, input.intent.preparationOperationId)
      owner.credentialReplacements = [...(owner.credentialReplacements ?? []), input]
      await this.save(document)
      return { entry: input, fresh: true }
    })
  }
  recordCredentialReplacementReceipt(
    ownerOperationId: string,
    raw: DesktopCredentialReplacementReceipt
  ): Promise<void> {
    const receipt = desktopCredentialReplacementReceiptSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const original = owner?.credentialReplacements?.find(
        (entry) => entry.intent.operationId === receipt.operationId
      )
      if (!owner || !original) throw new Error('Original renewal intent unavailable')
      const next = localCredentialReplacementSchema.parse({ ...original, receipt })
      requireCredentialReplacementTransition(original, next)
      owner.credentialReplacements![owner.credentialReplacements!.indexOf(original)] = next
      await this.save(document)
    })
  }
  reserveReplacementKeyOperation(
    ownerOperationId: string,
    raw: LocalReplacementKeyOperation
  ): Promise<{ entry: LocalReplacementKeyOperation; fresh: boolean }> {
    const input = localReplacementKeyOperationSchema.parse(raw)
    if (
      input.receipt ||
      input.delivery ||
      (input.intent.action === 'CLAIM' && input.materialState !== 'UNCONFIRMED')
    )
      throw new Error('Replacement action must retain its unconfirmed original intent first')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner) throw new Error('Original rotation owner unavailable')
      const original = owner.replacementKeyOperations?.find(
        (entry) => entry.intent.operationId === input.intent.operationId
      )
      if (original) {
        requireCredentialRotationSnapshot({ ...owner, replacementKeyOperations: [input] }, owner)
        return { entry: original, fresh: false }
      }
      const source = owner.credentialReplacements?.find(
        (entry) => entry.intent.operationId === input.intent.replacementOperationId
      )
      if (!source) throw new Error('Original renewal source unavailable')
      requireNewCredentialRotation(owner, source.intent.preparationOperationId)
      owner.replacementKeyOperations = [...(owner.replacementKeyOperations ?? []), input]
      await this.save(document)
      return { entry: input, fresh: true }
    })
  }
  updateReplacementKeyOperation(
    ownerOperationId: string,
    operationId: string,
    mutate: (previous: LocalReplacementKeyOperation) => LocalReplacementKeyOperation
  ): Promise<LocalReplacementKeyOperation> {
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const original = owner?.replacementKeyOperations?.find(
        (entry) => entry.intent.operationId === operationId
      )
      if (!owner || !original) throw new Error('Original replacement action unavailable')
      const next = localReplacementKeyOperationSchema.parse(mutate(structuredClone(original)))
      requireReplacementKeyTransition(original, next)
      owner.replacementKeyOperations![owner.replacementKeyOperations!.indexOf(original)] = next
      await this.save(document)
      return next
    })
  }
  requestNativeChatStop(
    ownerOperationId: string,
    raw: NativeChatStopIntent
  ): Promise<{ intent: NativeChatStopIntent; fresh: boolean }> {
    const input = nativeChatStopIntentSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (
        !owner ||
        !nativeChatWorkflows(owner).some((entry) => entry.requestId === input.workflowRequestId)
      )
        throw new Error('Original workflow unavailable')
      if (owner.chatStop) {
        if (owner.chatStop.requestId !== input.requestId)
          throw new Error('Original stop already exists')
        return { intent: owner.chatStop, fresh: false }
      }
      owner.chatStop = input
      await this.save(document)
      return { intent: input, fresh: true }
    })
  }
  /** Atomic reservation only. No bootstrap read, native resume, signature or credential effect. */
  async reserveNativeChatContinuation(
    ownerOperationId: string,
    raw: NativeChatContinuation
  ): Promise<{ entry: NativeChatContinuation; fresh: boolean }> {
    const input = nativeChatContinuationSchema.parse(raw)
    if (input.bootstrap)
      throw new Error('Continuation input must precede its bootstrap observation')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner?.chatWorkflow) throw new Error('Permanent original workflow unavailable')
      const original = owner.chatContinuations?.find(
        (entry) => entry.workflow.requestId === input.workflow.requestId
      )
      if (original) {
        if (
          JSON.stringify(original.workflow) !== JSON.stringify(input.workflow) ||
          JSON.stringify(original.predecessor) !== JSON.stringify(input.predecessor)
        )
          throw new Error('Original continuation input cannot be changed')
        return { entry: original, fresh: false }
      }
      if (owner.chatStop) throw new Error('Stopped task cannot accept a continuation')
      owner.chatContinuations = [...(owner.chatContinuations ?? []), input]
      // save validates the whole predecessor chain and all globally reserved operation IDs.
      await this.save(document)
      return { entry: input, fresh: true }
    })
  }
  async reserveNativeChatContinuationBootstrap(
    ownerOperationId: string,
    workflowRequestId: string,
    raw: z.infer<typeof localNativeThreadBootstrapSchema>
  ): Promise<{ source: z.infer<typeof localNativeThreadBootstrapSchema>; fresh: boolean }> {
    const input = localNativeThreadBootstrapSchema.parse(raw)
    if (input.receipt) throw new Error('Bootstrap intent must precede its configuration')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const entry = owner?.chatContinuations?.find(
        (value) => value.workflow.requestId === workflowRequestId
      )
      if (!entry || owner!.chatStop) throw new Error('Original continuation unavailable')
      if (entry.bootstrap) {
        if (JSON.stringify(entry.bootstrap.intent) !== JSON.stringify(input.intent))
          throw new Error('Original continuation bootstrap cannot be reassigned')
        return { source: entry.bootstrap, fresh: false }
      }
      entry.bootstrap = input
      await this.save(document)
      return { source: input, fresh: true }
    })
  }
  async recordNativeChatContinuationBootstrap(
    ownerOperationId: string,
    workflowRequestId: string,
    raw: NativeThreadBootstrapConfig
  ): Promise<void> {
    const receipt = nativeThreadBootstrapConfigSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const entry = owner?.chatContinuations?.find(
        (value) => value.workflow.requestId === workflowRequestId
      )
      if (!entry?.bootstrap) throw new Error('Original continuation bootstrap intent unavailable')
      if (
        entry.bootstrap.receipt &&
        JSON.stringify(entry.bootstrap.receipt) !== JSON.stringify(receipt)
      )
        throw new Error('Original continuation configuration cannot be replaced')
      entry.bootstrap.receipt = receipt
      await this.save(document)
    })
  }
  reserveGenerationLifecycle(
    ownerOperationId: string,
    raw: LocalGenerationLifecycle
  ): Promise<{ entry: LocalGenerationLifecycle; fresh: boolean }> {
    const input = localGenerationLifecycleSchema.parse(raw)
    if (input.receipt)
      throw new Error('Lifecycle must retain its original unconfirmed intent first')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner) throw new Error('Permanent lifecycle owner unavailable')
      const original = owner.generationLifecycles?.find(
        (entry) =>
          entry.intent.action === input.intent.action &&
          entry.intent.generation === input.intent.generation
      )
      if (original) return { entry: original, fresh: false }
      owner.generationLifecycles = [...(owner.generationLifecycles ?? []), input]
      await this.save(document)
      return { entry: input, fresh: true }
    })
  }
  recordGenerationLifecycleReceipt(
    ownerOperationId: string,
    raw: GenerationLifecycleReceipt
  ): Promise<void> {
    const receipt = generationLifecycleReceiptSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const entry = owner?.generationLifecycles?.find(
        (value) => value.intent.operationId === receipt.operationId
      )
      if (!owner || !entry) throw new Error('Original lifecycle intent unavailable')
      requireGenerationLifecycleReceipt(receipt, entry.intent, owner.enterpriseId, entry.sessionRef)
      if (entry.receipt && JSON.stringify(entry.receipt) !== JSON.stringify(receipt))
        throw new Error('Original lifecycle receipt cannot be replaced')
      entry.receipt = receipt
      await this.save(document)
    })
  }
  reserveGenerationClosure(
    ownerOperationId: string,
    raw: LocalGenerationClosure
  ): Promise<{ entry: LocalGenerationClosure; fresh: boolean }> {
    const input = localGenerationClosureSchema.parse(raw)
    if (input.receipt) throw new Error('Closure must retain its original unconfirmed intent first')
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner) throw new Error('Permanent closure owner unavailable')
      const original = owner.generationClosures?.find(
        (entry) => entry.intent.generation === input.intent.generation
      )
      if (original) return { entry: original, fresh: false }
      owner.generationClosures = [...(owner.generationClosures ?? []), input]
      await this.save(document)
      return { entry: input, fresh: true }
    })
  }
  recordGenerationClosureReceipt(
    ownerOperationId: string,
    raw: GenerationClosureReceipt
  ): Promise<void> {
    const receipt = generationClosureReceiptSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      const entry = owner?.generationClosures?.find(
        (value) => value.intent.operationId === receipt.operationId
      )
      if (!owner || !entry) throw new Error('Original closure intent unavailable')
      requireGenerationClosureReceipt(receipt, entry.intent, owner.enterpriseId, entry.sessionRef)
      if (entry.receipt && JSON.stringify(entry.receipt) !== JSON.stringify(receipt))
        throw new Error('Original closure receipt cannot be replaced')
      entry.receipt = receipt
      await this.save(document)
    })
  }
  updateNativeTurn(
    ownerOperationId: string,
    turnOperationId: string,
    mutate: (previous: LocalNativeTurn | undefined) => LocalNativeTurn
  ): Promise<LocalNativeTurn> {
    return this.serial(async () => {
      const document = await this.load()
      const owner = document.owners.find((entry) => entry.operationId === ownerOperationId)
      if (!owner) throw new Error('Original owner unavailable')
      const previous = owner.nativeTurns?.find(
        (turn) => turn.intent.operationId === turnOperationId
      )
      const current = localNativeTurnSchema.parse(
        mutate(previous ? structuredClone(previous) : undefined)
      )
      if (current.intent.operationId !== turnOperationId)
        throw new Error('Original turn operation changed')
      requireNativeTurnTransition(previous, current)
      requireNativeTurnOwner(owner, current)
      if (!previous) {
        const claim = owner.credentialOperations?.find(
          (entry) => entry.intent.operationId === current.intent.claimOperationId
        )
        if (claim?.materialState !== 'CONSUMED') throw new Error('Original live claim unavailable')
        owner.nativeTurns ??= []
        owner.nativeTurns.push(current)
      } else owner.nativeTurns![owner.nativeTurns!.indexOf(previous)] = current
      await this.save(document)
      return current
    })
  }
  private requireDistinctOwners(
    legacy: LocalThreadOwner[],
    sessions: LocalSessionThreadOwner[]
  ): void {
    // V1 already validates its document. Only mixed/session heads need the version boundary check.
    if (!sessions.length) return
    const owners: Array<Pick<LocalThreadOwner, 'operationId' | 'clientTaskId' | 'nativeThreadId'>> =
      [...legacy]
    for (const owner of sessions) {
      const old = legacy.find((entry) => entry.operationId === owner.operationId)
      if (owner.legacyBoundary) {
        if (
          !old ||
          old.enterpriseId !== owner.enterpriseId ||
          old.subjectId !== owner.subjectId ||
          old.clientTaskId !== owner.clientTaskId ||
          old.nativeThreadId !== owner.nativeThreadId ||
          !isDeepStrictEqual(old.bootstrap, owner.layout)
        )
          throw new Error('Session adoption differs from the retained permanent owner')
        // A later cleanup of the old copy cannot rewrite the already accepted migration boundary.
        const source = nativeChatContinuationSource({ ...old, chatStop: undefined })
        if (
          source.predecessor.workflowRequestId !== owner.legacyBoundary.requestId ||
          !isDeepStrictEqual(source.position, owner.legacyBoundary.position)
        )
          throw new Error('Session adoption differs from the original closure')
      } else owners.push(owner)
    }
    for (const field of ['operationId', 'clientTaskId', 'nativeThreadId'] as const) {
      const ids = owners.map((owner) => owner[field]).filter((value) => value !== null)
      if (new Set(ids).size !== ids.length)
        throw new Error('Permanent owner association belongs to another journal version')
    }
    const operations = [
      ...legacy.flatMap((owner) => [...ownerJournalReservations(owner).keys()]),
      ...sessions.flatMap(sessionWorkflowIds)
    ]
    if (new Set(operations).size !== operations.length)
      throw new Error('Original operation belongs to another journal version')
  }
  private sessionArchivePage(requestId: string): string {
    z.string().uuid().parse(requestId)
    return `owner-journal/session-workflows/${requestId.slice(0, 2)}/${requestId}.json`
  }
  private async publishSession(
    owner: LocalSessionThreadOwner,
    document: z.infer<typeof documentSchema>,
    archive?: LocalSessionThreadOwner
  ): Promise<void> {
    const sessions = this.sessionOwners.filter((entry) => entry.operationId !== owner.operationId)
    sessions.push(owner)
    this.requireDistinctOwners(document.owners, sessions)
    // Upgrade an existing V1 monolithic document before publishing a session head; keep every V1 owner.
    if (
      this.manifest.owners.filter((entry) => !entry.format || entry.legacyRevision).length !==
      document.owners.length
    )
      await this.save(document)
    const files = await this.files()
    for (const id of sessionWorkflowIds(owner)) {
      const expected = sessionReservationSchema.parse({
        profile: 'MAIN_NATIVE_SESSION_OPERATION_V1',
        ownerOperationId: owner.operationId,
        workflowRequestId:
          id === owner.operationId ? owner.operationId : owner.workflow.intent.requestId
      })
      const path = this.reservationPage(id),
        raw = await files.read(path)
      if (raw !== undefined) {
        if (!isDeepStrictEqual(raw, expected))
          throw new Error('Original operation ID is already reserved')
      } else await files.write(path, expected)
    }
    if (archive)
      await files.write(this.sessionArchivePage(archive.workflow.intent.requestId), archive)
    const previous = this.manifest.owners.find((value) => value.operationId === owner.operationId)
    const entry = {
      operationId: owner.operationId,
      revision: randomUUID(),
      format: 'SESSION_V2' as const,
      ...(owner.legacyBoundary
        ? { legacyRevision: previous?.legacyRevision ?? previous?.revision }
        : {})
    }
    if (owner.legacyBoundary && !entry.legacyRevision)
      throw new Error('Original legacy journal revision unavailable')
    await files.write(this.activePage(entry), owner)
    const next = manifestSchema.parse({
      schemaVersion: 2,
      owners: [
        ...this.manifest.owners.filter((value) => value.operationId !== owner.operationId),
        entry
      ]
    })
    // The same one-page manifest commits the new head and the preceding archive atomically.
    await files.write('thread-owners.json', next)
    this.manifest = next
    this.sessionOwners = sessions
    if (previous && previous.revision !== entry.legacyRevision)
      await files.remove(this.activePage(previous))
  }
  private async sessionOriginalFrom(id: string): Promise<LocalSessionThreadOwner | undefined> {
    const files = await this.files(),
      raw = await files.read(this.reservationPage(id))
    if (raw === undefined) return undefined
    const parsed = sessionReservationSchema.safeParse(raw)
    if (!parsed.success) {
      reservationSchema.parse(raw)
      return undefined
    }
    const reference = parsed.data
    const head = this.sessionOwners.find(
      (owner) => owner.operationId === reference.ownerOperationId
    )
    if (!head) return undefined // An unpublished reservation cannot resurrect a workflow.
    const rawOriginal =
      reference.workflowRequestId === head.workflow.intent.requestId
        ? head
        : await files.read(this.sessionArchivePage(reference.workflowRequestId))
    // A reservation can precede a failed manifest commit. Absence supplies no send rights;
    // history pagination still rejects a missing predecessor instead of skipping it.
    if (rawOriginal === undefined) return undefined
    const original = rawOriginal === head ? head : localSessionThreadOwnerSchema.parse(rawOriginal)
    if (
      original.operationId !== head.operationId ||
      original.enterpriseId !== head.enterpriseId ||
      original.subjectId !== head.subjectId ||
      original.clientTaskId !== head.clientTaskId ||
      original.nativeThreadId !== head.nativeThreadId ||
      !isDeepStrictEqual(original.layout, head.layout) ||
      original.workflow.intent.requestId !== reference.workflowRequestId ||
      !sessionWorkflowIds(original).includes(id) ||
      (original !== head && original.workflow.state !== 'CLOSED')
    )
      throw new Error('Original session archive differs from its permanent owner')
    return localSessionThreadOwnerSchema.parse(original)
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => undefined)
    return result
  }
  private async directory(): Promise<string> {
    new SessionStore(this.root, this.secrets, this.platform).requireEncryption()
    const directory = join(await realpath(this.root), 'enterprise')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const info = await lstat(directory)
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Private owner directory unavailable')
    return directory
  }
  private async files(): Promise<OwnerJournalFiles> {
    return new OwnerJournalFiles(await this.directory(), this.secrets, this.platform)
  }
  private async load(): Promise<z.infer<typeof documentSchema>> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.loadOnce()
      } catch (error) {
        if (
          !(error instanceof Error) ||
          attempt >= 2 ||
          ![
            'Owner index changed while opening',
            'Owner journal page changed while opening'
          ].includes(error.message)
        )
          throw error
      }
    }
  }
  private async loadOnce(): Promise<z.infer<typeof documentSchema>> {
    const files = await this.files()
    const raw = await files.read('thread-owners.json')
    if (raw === undefined) {
      try {
        await lstat(join(await this.directory(), 'native'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.manifest = { schemaVersion: 2, owners: [] }
          this.loadedOwners.clear()
          this.sessionOwners = []
          return { schemaVersion: 1, owners: [] }
        }
        throw error
      }
      throw new Error('Native history exists without its owner index')
    }
    const manifest = manifestSchema.safeParse(raw)
    if (!manifest.success) {
      const legacy = documentSchema.parse(raw)
      this.manifest = { schemaVersion: 2, owners: [] }
      this.loadedOwners.clear()
      this.sessionOwners = []
      return legacy
    }
    const owners: LocalThreadOwner[] = []
    const sessionOwners: LocalSessionThreadOwner[] = []
    try {
      for (const entry of manifest.data.owners) {
        const rawOwner = await files.read(this.activePage(entry))
        const owner =
          entry.format === 'SESSION_V2'
            ? localSessionThreadOwnerSchema.parse(rawOwner)
            : localThreadOwnerSchema.parse(rawOwner)
        if (owner.operationId !== entry.operationId)
          throw new Error('Owner journal page has a foreign owner')
        if (owner.schemaVersion === 2) sessionOwners.push(owner)
        else owners.push(owner)
        if (entry.legacyRevision) {
          const legacy = localThreadOwnerSchema.parse(
            await files.read(
              this.activePage({
                operationId: entry.operationId,
                revision: entry.legacyRevision
              })
            )
          )
          if (
            legacy.operationId !== entry.operationId ||
            owner.schemaVersion !== 2 ||
            !owner.legacyBoundary
          )
            throw new Error('Retained legacy page has a foreign owner')
          owners.push(legacy)
        } else if (owner.schemaVersion === 2 && owner.legacyBoundary)
          throw new Error('Retained legacy journal revision unavailable')
      }
    } catch (error) {
      if (JSON.stringify(await files.read('thread-owners.json')) !== JSON.stringify(raw))
        throw new Error('Owner index changed while opening')
      throw error
    }
    if (JSON.stringify(await files.read('thread-owners.json')) !== JSON.stringify(raw))
      throw new Error('Owner index changed while opening')
    this.manifest = manifest.data
    this.requireDistinctOwners(owners, sessionOwners)
    this.sessionOwners = sessionOwners
    this.loadedOwners = new Map(owners.map((owner) => [owner.operationId, JSON.stringify(owner)]))
    return documentSchema.parse({ schemaVersion: 1, owners })
  }
  private activePage(entry: { operationId: string; revision: string }): string {
    return `owner-journal/${entry.operationId}/active/${entry.revision}.json`
  }
  private generationPage(owner: string, generation: string): string {
    z.string().uuid().parse(owner)
    z.string()
      .regex(/^[1-9][0-9]{0,18}$/)
      .parse(generation)
    return `owner-journal/${owner}/generations/${generation}.json`
  }
  private reservationPage(id: string): string {
    z.string().uuid().parse(id)
    return `owner-journal/operations/${id.slice(0, 2)}/${id}.json`
  }
  private async save(document: z.infer<typeof documentSchema>): Promise<void> {
    const validated = documentSchema.parse(document),
      files = await this.files()
    this.requireDistinctOwners(validated.owners, this.sessionOwners)
    const next: z.infer<typeof manifestSchema> = {
      schemaVersion: 2,
      owners: this.manifest.owners.filter(
        (entry) => entry.format === 'SESSION_V2' && !entry.legacyRevision
      )
    }
    for (const original of validated.owners) {
      const { current, archives } = partitionClosedOwner(original)
      const owner = localThreadOwnerSchema.parse(current)
      const loaded = this.loadedOwners.get(owner.operationId)
      const known = loaded
        ? ownerJournalReservations(JSON.parse(loaded) as LocalThreadOwner)
        : new Map<string, string>()
      for (const [id, generation] of ownerJournalReservations(original)) {
        if (known.get(id) === generation) continue
        const path = this.reservationPage(id)
        const prior = await files.read(path)
        if (prior !== undefined) {
          const existing = reservationSchema.parse(prior)
          if (existing.ownerOperationId !== owner.operationId || existing.generation !== generation)
            throw new Error('Original operation ID is already reserved')
        } else await files.write(path, { ownerOperationId: owner.operationId, generation })
      }
      for (const archive of archives)
        await files.write(
          this.generationPage(owner.operationId, archive.generation),
          localThreadOwnerSchema.parse(archive.owner)
        )
      const previous = this.manifest.owners.find((entry) => entry.operationId === owner.operationId)
      if (previous && this.loadedOwners.get(owner.operationId) === JSON.stringify(owner))
        next.owners.push(previous)
      else {
        const revision = randomUUID()
        const entry = previous?.legacyRevision
          ? { ...previous, legacyRevision: revision }
          : { operationId: owner.operationId, revision }
        await files.write(this.activePage({ operationId: owner.operationId, revision }), owner)
        next.owners.push(entry)
      }
    }
    // Publishing the one small manifest commits active pages and all preceding archives together.
    await files.write('thread-owners.json', manifestSchema.parse(next))
    for (const previous of this.manifest.owners) {
      const revisions = [
        previous.revision,
        ...(previous.legacyRevision ? [previous.legacyRevision] : [])
      ]
      for (const revision of revisions)
        if (
          !next.owners.some(
            (entry) => entry.revision === revision || entry.legacyRevision === revision
          )
        )
          await files.remove(this.activePage({ operationId: previous.operationId, revision }))
    }
    this.manifest = next
  }

  /** Direct original-ID lookup; never hydrates the full historical journal or grants send rights. */
  readOriginal(id: string): Promise<LocalThreadOwner | undefined> {
    z.string().uuid().parse(id)
    return this.serial(async () => this.originalFrom(await this.load(), id))
  }
  private async originalFrom(
    document: z.infer<typeof documentSchema>,
    id: string
  ): Promise<LocalThreadOwner | undefined> {
    const active = document.owners.find((owner) => ownerJournalReservations(owner).has(id))
    const files = await this.files(),
      raw = await files.read(this.reservationPage(id))
    if (raw === undefined) return active
    if (sessionReservationSchema.safeParse(raw).success) return undefined
    const reference = reservationSchema.parse(raw)
    const head = document.owners.find((owner) => owner.operationId === reference.ownerOperationId)
    if (!head) return undefined
    if (!head.journal || BigInt(reference.generation) >= BigInt(head.journal.firstGeneration))
      return active
    const page = localThreadOwnerSchema.parse(
      await files.read(this.generationPage(head.operationId, reference.generation))
    )
    if (
      page.operationId !== head.operationId ||
      page.enterpriseId !== head.enterpriseId ||
      page.subjectId !== head.subjectId ||
      !ownerJournalReservations(page).has(id)
    )
      throw new Error('Original operation archive differs from its owner')
    return page
  }

  /** Bounded business metadata pages. Native message history keeps using app-server pagination. */
  readHistoryPage(
    ownerOperationId: string,
    beforeGeneration?: string,
    limit = 32
  ): Promise<{
    entries: Array<{ owner: LocalThreadOwner; workflowRequestId: string }>
    nextBeforeGeneration: string | null
  }> {
    z.string().uuid().parse(ownerOperationId)
    if (beforeGeneration !== undefined)
      z.string()
        .regex(/^[1-9][0-9]{0,18}$/)
        .parse(beforeGeneration)
    z.number().int().min(1).max(32).parse(limit)
    return this.serial(async () => {
      const head = (await this.load()).owners.find(
        (owner) => owner.operationId === ownerOperationId
      )
      if (!head?.chatWorkflow) throw new Error('Original workflow unavailable')
      const workflows = nativeChatWorkflows(head)
      const last = BigInt(workflowGeneration(head, workflows.at(-1)!))
      let generation = beforeGeneration ? BigInt(beforeGeneration) - 1n : last
      if (generation > last) throw new Error('History cursor is outside its original journal')
      const entries: Array<{ owner: LocalThreadOwner; workflowRequestId: string }> = [],
        files = await this.files()
      const first = BigInt(head.journal?.firstGeneration ?? '1')
      while (generation >= 1n && entries.length < limit) {
        if (generation >= first) {
          // Return one generation per page element, using the same immutable originals as the active index.
          const workflow = workflows.find(
            (value) => workflowGeneration(head, value) === generation.toString()
          )
          if (!workflow) throw new Error('Original workflow page is missing')
          entries.push({ owner: head, workflowRequestId: workflow.requestId })
        } else {
          const page = localThreadOwnerSchema.parse(
            await files.read(this.generationPage(head.operationId, generation.toString()))
          )
          if (page.operationId !== head.operationId)
            throw new Error('Foreign original history page')
          const workflow = nativeChatWorkflows(page).find(
            (value) => workflowGeneration(page, value) === generation.toString()
          )
          if (!workflow) throw new Error('Original workflow archive is missing')
          entries.push({ owner: page, workflowRequestId: workflow.requestId })
        }
        generation--
      }
      return {
        entries,
        nextBeforeGeneration: generation >= 1n ? (generation + 1n).toString() : null
      }
    })
  }
}
