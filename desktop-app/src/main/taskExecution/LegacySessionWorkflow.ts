import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { desktopGenerationSelectionSchema } from './DesktopGenerationProof'
import { nativeSessionModelSelectionSchema } from '../models/ModelCatalogContracts'
import { gitCommitMessageBindingSchema } from './NativeChatWorkflow'
import {
  localNativeSessionThreadBootstrapSchema,
  localNativeThreadBootstrapSchema
} from './NativeThreadBootstrap'
import { nativeClosedPositionSchema, nativeExecutionTerminalSchema } from './NativeActivityEvidence'

const id = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const instant = z.iso.datetime({ offset: true })

/** Immutable Main input metadata only. No text, Key, proof, registration or synthetic generation. */
export const nativeSessionWorkflowIntentSchema = z
  .object({
    requestId: z.string().uuid(),
    sessionRef: z.string().uuid(),
    sessionExpiresAt: instant,
    textHash: z.string().regex(/^[a-f0-9]{64}$/),
    // Earlier V2 pages retain their original price identity for query/Stop only.
    selection: z.union([nativeSessionModelSelectionSchema, desktopGenerationSelectionSchema]),
    executionMode: z.enum(['TURN', 'GOAL']),
    gitCommitMessage: gitCommitMessageBindingSchema.optional(),
    predecessor: z
      .object({ requestId: z.string().uuid(), position: nativeClosedPositionSchema })
      .strict()
      .nullable()
  })
  .strict()
  .refine(
    (value) =>
      value.predecessor?.requestId !== value.requestId &&
      (!value.gitCommitMessage ||
        (value.executionMode === 'TURN' &&
          !value.predecessor &&
          isDeepStrictEqual(value.selection, value.gitCommitMessage.selection)))
  )

export const legacySessionWorkflowSchema = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal('MAIN_NATIVE_SESSION_WORKFLOW_V1'),
    intent: nativeSessionWorkflowIntentSchema,
    state: z.enum(['OPEN', 'UNKNOWN', 'ABANDONED', 'CLOSED']),
    bootstrap: localNativeSessionThreadBootstrapSchema.optional(),
    creation: z.object({ attemptedAt: instant, nativeThreadId: id.nullable() }).strict().optional(),
    credentialInstalledAt: instant.optional(),
    turn: z
      .object({
        attemptedAt: instant,
        firstNativeTurnId: id.nullable(),
        nativeTurnId: id.nullable(),
        nativeResult: z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED']).nullable()
      })
      .strict()
      .optional(),
    terminal: nativeExecutionTerminalSchema.optional(),
    closedAt: instant.optional(),
    stop: z
      .object({
        requestId: z.string().uuid(),
        requestedAt: instant,
        // This is the connection's local copy, never a shared-Key revocation receipt.
        localCacheState: z.enum(['UNCONFIRMED', 'CLEARED'])
      })
      .strict()
      .optional()
  })
  .strict()
  .superRefine((value, context) => {
    const { intent, bootstrap, creation, turn, terminal, stop } = value
    if (
      (bootstrap &&
        (bootstrap.intent.creationOperationId !== intent.requestId ||
          bootstrap.intent.sessionRef !== intent.sessionRef ||
          bootstrap.intent.sessionExpiresAt !== intent.sessionExpiresAt)) ||
      (creation && !bootstrap?.receipt) ||
      (value.credentialInstalledAt && !creation?.nativeThreadId) ||
      (turn && !value.credentialInstalledAt) ||
      (turn &&
        ((turn.firstNativeTurnId === null) !== (turn.nativeTurnId === null) ||
          (turn.nativeResult !== null && turn.nativeTurnId === null))) ||
      (intent.executionMode === 'TURN' && turn?.firstNativeTurnId !== turn?.nativeTurnId) ||
      (terminal &&
        (terminal.nativeThreadId !== creation?.nativeThreadId ||
          terminal.nativeTurnId !== turn?.nativeTurnId ||
          terminal.nativeResult !== turn?.nativeResult)) ||
      (value.state === 'CLOSED') !== !!terminal ||
      (value.state === 'CLOSED') !== !!value.closedAt ||
      (value.state === 'ABANDONED' && !!turn) ||
      (stop && [intent.requestId, intent.predecessor?.requestId].includes(stop.requestId))
    )
      context.addIssue({
        code: 'custom',
        message: 'Session workflow differs from its original effects'
      })
  })
export type LegacySessionWorkflow = z.infer<typeof legacySessionWorkflowSchema>

/** One active workflow per permanent account/thread. Closed predecessors use existing encrypted pages. */
export const legacySessionThreadOwnerSchema = z
  .object({
    schemaVersion: z.literal(2),
    source: z.literal('MAIN_NATIVE_SESSION_THREAD_V1'),
    enterpriseId: z.string().uuid(),
    subjectId: z.string().regex(/^[1-9][0-9]{0,19}$/),
    operationId: z.string().uuid(),
    clientTaskId: z.string().uuid(),
    nativeThreadId: id.nullable(),
    layout: z
      .union([localNativeSessionThreadBootstrapSchema, localNativeThreadBootstrapSchema])
      .optional(),
    // Immutable boundary into retained V1 pages; it is never a V3 authority or a replay permission.
    legacyBoundary: z
      .object({ requestId: z.string().uuid(), position: nativeClosedPositionSchema })
      .strict()
      .optional(),
    workflow: legacySessionWorkflowSchema
  })
  .strict()
  .superRefine((owner, context) => {
    const { workflow, layout } = owner
    if (
      (!workflow.intent.predecessor && owner.operationId !== workflow.intent.requestId) ||
      (owner.legacyBoundary &&
        (!layout ||
          layout.intent.schemaVersion === 3 ||
          owner.legacyBoundary.position.nativeThreadId !== owner.nativeThreadId ||
          !workflow.intent.predecessor)) ||
      (layout && (layout.intent.schemaVersion !== 3) !== !!owner.legacyBoundary) ||
      (workflow.intent.predecessor &&
        workflow.intent.predecessor.position.nativeThreadId !== owner.nativeThreadId) ||
      (layout &&
        (!layout.receipt ||
          layout.intent.enterpriseId !== owner.enterpriseId ||
          layout.intent.subjectId !== owner.subjectId ||
          layout.intent.clientTaskId !== owner.clientTaskId ||
          layout.intent.creationOperationId !== owner.operationId)) ||
      (!workflow.intent.predecessor && layout && !isDeepStrictEqual(layout, workflow.bootstrap)) ||
      workflow.stop?.requestId === owner.operationId ||
      (workflow.bootstrap &&
        (workflow.bootstrap.intent.enterpriseId !== owner.enterpriseId ||
          workflow.bootstrap.intent.subjectId !== owner.subjectId ||
          workflow.bootstrap.intent.clientTaskId !== owner.clientTaskId)) ||
      (workflow.creation && !layout) ||
      (workflow.creation?.nativeThreadId &&
        workflow.creation.nativeThreadId !== owner.nativeThreadId) ||
      (!workflow.intent.predecessor &&
        owner.nativeThreadId !== (workflow.creation?.nativeThreadId ?? null))
    )
      context.addIssue({
        code: 'custom',
        message: 'Session workflow has a foreign permanent owner'
      })
  })
export type LegacySessionThreadOwner = z.infer<typeof legacySessionThreadOwnerSchema>
