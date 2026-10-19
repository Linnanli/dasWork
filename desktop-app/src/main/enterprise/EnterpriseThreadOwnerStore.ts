import { taskWorkspaceBindingSchema } from './EnterpriseWorkspaceSelection'
import { requireNativeChatContinuationCapacity } from './EnterpriseNativeChatContinuation'
import {
  localGenerationClosureSchema,
  generationClosureReceiptSchema,
  requireGenerationClosureReceipt,
  type LocalGenerationClosure,
  type GenerationClosureReceipt
} from './EnterpriseGenerationClosure'
import {
  localGenerationLifecycleSchema,
  type LocalGenerationLifecycle,
  generationLifecycleReceiptSchema,
  requireGenerationLifecycleReceipt,
  type GenerationLifecycleReceipt
} from './EnterpriseGenerationLifecycle'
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
} from './EnterpriseNativeChatWorkflow'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { EnterpriseSessionStore, type EnterpriseSecretStorage } from './EnterpriseSessionStore'
import { desktopTaskReceiptSchema } from './EnterpriseDesktopTaskProof'
import { enterpriseCredentialDeliveryMetadataSchema } from './EnterpriseCredentialDelivery'
import {
  localNativeThreadBootstrapSchema,
  nativeThreadBootstrapConfigSchema,
  type NativeThreadBootstrapConfig
} from './EnterpriseNativeThreadBootstrap'
import {
  desktopGenerationIntentSchema,
  desktopGenerationReceiptSchema,
  desktopGenerationBodyHash
} from './EnterpriseDesktopGenerationProof'
import {
  desktopCredentialIntentSchema,
  desktopCredentialReceiptSchema,
  desktopCredentialBodyHash
} from './EnterpriseDesktopCredentialProof'
import {
  desktopCredentialCleanupIntentSchema,
  desktopCredentialCleanupReceiptSchema,
  desktopCredentialCleanupBodyHash
} from './EnterpriseDesktopCredentialCleanupProof'

import {
  localNativeTurnSchema,
  requireNativeTurnOwner,
  requireNativeTurnTransition,
  type LocalNativeTurn
} from './EnterpriseNativeTurn'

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
    generationOperations: z.array(localGenerationOperationSchema).max(128).optional(),
    credentialOperations: z.array(localCredentialOperationSchema).max(128).optional(),
    credentialCleanups: z.array(localCredentialCleanupSchema).max(128).optional(),
    nativeTurns: z.array(localNativeTurnSchema).max(128).optional(),
    generationLifecycles: z.array(localGenerationLifecycleSchema).max(256).optional(),
    generationClosures: z.array(localGenerationClosureSchema).max(128).optional(),
    chatWorkflow: nativeChatWorkflowSchema.optional(),
    workspace: taskWorkspaceBindingSchema.optional(),
    chatContinuations: z.array(nativeChatContinuationSchema).max(127).optional(),
    chatStop: nativeChatStopIntentSchema.optional()
  })
  .strict()
  .superRefine((owner, context) => {
    if (
      owner.workspace &&
      (!owner.chatWorkflow ||
        owner.workspace.enterpriseId !== owner.enterpriseId ||
        owner.workspace.subjectId !== owner.subjectId ||
        owner.workspace.sessionRef !== owner.chatWorkflow.sessionRef)
    )
      context.addIssue({ code: 'custom', message: 'Workspace differs from original chat owner' })
    const receipt = owner.receipt
    const bootstrap = owner.bootstrap
    const workflow = owner.chatWorkflow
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
      (!workflow || !receipt || !owner.nativeThreadId || !bootstrap?.receipt)
    )
      context.addIssue({
        code: 'custom',
        message: 'Continuation requires the permanent original task'
      })
    for (const [index, continuation] of (owner.chatContinuations ?? []).entries()) {
      const priorWorkflow = workflows[index]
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
        !priorWorkflow ||
        predecessor.workflowRequestId !== priorWorkflow.requestId ||
        predecessor.generation !== String(index + 1) ||
        priorPreparation?.state !== 'PREPARED' ||
        priorPreparation.preparation.generation !== predecessor.generation ||
        closure?.receipt?.state !== 'ACCEPTED' ||
        closure.intent.preparationOperationId !== priorWorkflow.preparationOperationId ||
        closure.intent.generation !== predecessor.generation ||
        closure.receipt.version !== predecessor.taskVersion ||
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
    for (const cleanup of owner.credentialCleanups ?? []) {
      const source = owner.credentialOperations?.find(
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
const encryptedSchema = z
  .object({
    schemaVersion: z.literal(1),
    encrypted: z
      .string()
      .min(1)
      .max(4 * 1024 * 1024)
      .regex(/^[A-Za-z0-9+/]+=*$/)
  })
  .strict()

/** Main-only durable ownership. Missing/corrupt native history is never claimed or deleted here. */
export class EnterpriseThreadOwnerStore {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(
    private readonly root: string,
    private readonly secrets: EnterpriseSecretStorage,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  read(): Promise<LocalThreadOwner[]> {
    return this.serial(async () => (await this.load()).owners)
  }
  add(owner: LocalThreadOwner): Promise<void> {
    return this.serial(async () => {
      const document = await this.load()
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
        owner.generationClosures?.length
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
      if (
        !previous ||
        JSON.stringify(previous.workspace) !== JSON.stringify(owner.workspace) ||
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
      // Preserve a newly persisted stop when an in-flight control effect retains a known receipt.
      document.owners[index] = localThreadOwnerSchema.parse({
        ...owner,
        chatStop: previous.chatStop,
        chatContinuations: previous.chatContinuations,
        generationLifecycles: previous.generationLifecycles,
        generationClosures: previous.generationClosures
      })
      await this.save(document)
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
      requireNativeChatContinuationCapacity(owner)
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
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => undefined)
    return result
  }
  private async directory(): Promise<string> {
    new EnterpriseSessionStore(this.root, this.secrets, this.platform).requireEncryption()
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
  private async load(): Promise<z.infer<typeof documentSchema>> {
    const path = join(await this.directory(), 'thread-owners.json')
    let info
    try {
      info = await lstat(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // Once a native home exists, losing the index is a storage fault rather than an empty history.
        try {
          await lstat(join(await this.directory(), 'native'))
        } catch (nativeError) {
          if ((nativeError as NodeJS.ErrnoException).code === 'ENOENT')
            return { schemaVersion: 1, owners: [] }
          throw nativeError
        }
        throw new Error('Native history exists without its owner index')
      }
      throw error
    }
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > 4 * 1024 * 1024 ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Owner index unavailable')
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const opened = await file.stat()
      if (
        !opened.isFile() ||
        opened.ino !== info.ino ||
        opened.dev !== info.dev ||
        opened.size > 4 * 1024 * 1024 ||
        (this.platform !== 'win32' && (opened.mode & 0o077) !== 0)
      )
        throw new Error('Owner index changed while opening')
      const encrypted = encryptedSchema.parse(JSON.parse(await file.readFile('utf8')))
      return documentSchema.parse(
        JSON.parse(this.secrets.decryptString(Buffer.from(encrypted.encrypted, 'base64')))
      )
    } finally {
      await file.close()
    }
  }
  private async save(document: z.infer<typeof documentSchema>): Promise<void> {
    const directory = await this.directory(),
      destination = join(directory, 'thread-owners.json')
    const encrypted = this.secrets
      .encryptString(JSON.stringify(documentSchema.parse(document)))
      .toString('base64')
    const content = JSON.stringify(encryptedSchema.parse({ schemaVersion: 1, encrypted })) + '\n'
    if (Buffer.byteLength(content) > 4 * 1024 * 1024)
      throw new Error('Owner index capacity exceeded')
    const temporary = join(directory, `.${randomUUID()}.owners.tmp`)
    try {
      const file = await open(temporary, 'wx', 0o600)
      try {
        await file.writeFile(content)
        await file.sync()
      } finally {
        await file.close()
      }
      await rename(temporary, destination)
      if (this.platform !== 'win32') {
        const parent = await open(directory, constants.O_RDONLY)
        try {
          await parent.sync()
        } finally {
          await parent.close()
        }
      }
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }
}
