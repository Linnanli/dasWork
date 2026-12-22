import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  legacySessionWorkflowSchema,
  legacySessionThreadOwnerSchema
} from './LegacySessionWorkflow'
import { nativeTurnPositionSchema, type NativeTurnPosition } from './NativeTurnPosition'

const workflowFactSchema = z.object(legacySessionWorkflowSchema.shape).omit({
  state: true,
  terminal: true,
  closedAt: true
})
const workflowFacts = workflowFactSchema.shape
export const nativeSessionWorkflowIntentSchema = workflowFacts.intent
const currentWorkflowSchema = z
  .object({
    ...workflowFacts,
    schemaVersion: z.literal(3),
    profile: z.literal('MAIN_NATIVE_SESSION_WORKFLOW_V2')
  })
  .strict()
  .superRefine((value, context) => {
    const { intent, bootstrap, creation, turn, stop } = value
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
      (stop && [intent.requestId, intent.predecessor?.requestId].includes(stop.requestId))
    )
      context.addIssue({
        code: 'custom',
        message: 'Session workflow differs from its original effects'
      })
  })

/** Decode old pages without rewriting them or retaining their business closure rules. */
export const nativeSessionWorkflowSchema = z.union([
  currentWorkflowSchema,
  legacySessionWorkflowSchema.transform((value) =>
    currentWorkflowSchema.parse({
      ...workflowFactSchema.parse(value),
      schemaVersion: 3,
      profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V2'
    })
  )
])
export type NativeSessionWorkflow = z.infer<typeof nativeSessionWorkflowSchema>

// A fork references the original native history on disk. It has a separate owner,
// no synthetic turn and no credential until the first explicit user message.
const sessionForkSchema = z
  .object({
    threadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    turnId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    requestId: z.string().uuid(),
    layoutId: z.string().uuid(),
    layoutTaskId: z.string().uuid(),
    worktree: z.literal(true).optional()
  })
  .strict()

const currentOwnerSchema = z
  .object({
    ...legacySessionThreadOwnerSchema.shape,
    schemaVersion: z.literal(3),
    source: z.literal('MAIN_NATIVE_SESSION_THREAD_V2'),
    workflow: currentWorkflowSchema,
    fork: sessionForkSchema.optional(),
    // Native receipt, kept out of the navigable history until verification and project commit.
    pendingForkThreadId: sessionForkSchema.shape.threadId.optional(),
    deletedAt: z.iso.datetime({ offset: true }).optional(),
    environment: z
      .object({ cwd: z.string().min(1), runtimeWorkspaceRoots: z.array(z.string()) })
      .strict()
      .optional()
  })
  .strict()
  .superRefine((owner, context) => {
    const { workflow, layout, fork } = owner
    if (
      (owner.pendingForkThreadId &&
        (!fork || owner.nativeThreadId || owner.pendingForkThreadId === fork.threadId)) ||
      (owner.deletedAt && !owner.nativeThreadId) ||
      (fork &&
        (owner.legacyBoundary ||
          owner.nativeThreadId === fork.threadId ||
          !owner.environment ||
          owner.operationId === fork.requestId ||
          Boolean(layout) !== Boolean(owner.nativeThreadId) ||
          (!workflow.intent.predecessor &&
            (workflow.bootstrap ||
              workflow.creation ||
              workflow.turn ||
              workflow.stop ||
              workflow.credentialInstalledAt ||
              workflow.intent.gitCommitMessage ||
              workflow.intent.executionMode !== 'TURN')))) ||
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
          layout.intent.clientTaskId !== (fork?.layoutTaskId ?? owner.clientTaskId) ||
          layout.intent.creationOperationId !== (fork?.layoutId ?? owner.operationId))) ||
      (!fork &&
        !workflow.intent.predecessor &&
        layout &&
        !isDeepStrictEqual(layout, workflow.bootstrap)) ||
      workflow.stop?.requestId === owner.operationId ||
      (workflow.bootstrap &&
        (workflow.bootstrap.intent.enterpriseId !== owner.enterpriseId ||
          workflow.bootstrap.intent.subjectId !== owner.subjectId ||
          workflow.bootstrap.intent.clientTaskId !== owner.clientTaskId)) ||
      (workflow.creation && !layout) ||
      (workflow.creation?.nativeThreadId &&
        workflow.creation.nativeThreadId !== owner.nativeThreadId) ||
      (!fork &&
        !workflow.intent.predecessor &&
        owner.nativeThreadId !== (workflow.creation?.nativeThreadId ?? null))
    )
      context.addIssue({
        code: 'custom',
        message: 'Session workflow has a foreign permanent owner'
      })
  })

export const localSessionThreadOwnerSchema = z.union([
  currentOwnerSchema,
  legacySessionThreadOwnerSchema.transform((owner) =>
    currentOwnerSchema.parse({
      ...owner,
      schemaVersion: 3,
      source: 'MAIN_NATIVE_SESSION_THREAD_V2',
      workflow: nativeSessionWorkflowSchema.parse(owner.workflow)
    })
  )
])
export type LocalSessionThreadOwner = z.infer<typeof localSessionThreadOwnerSchema>

/** The original native result, not a separately granted closure permission. */
export function sessionNativePosition(
  owner: LocalSessionThreadOwner
): NativeTurnPosition | undefined {
  const turn = owner.workflow.turn
  if (owner.fork && owner.nativeThreadId && !owner.workflow.intent.predecessor) {
    return {
      nativeThreadId: owner.nativeThreadId,
      nativeTurnId: owner.fork.turnId,
      nativeResult: 'COMPLETED'
    }
  }
  return owner.nativeThreadId && turn?.nativeTurnId && turn.nativeResult
    ? nativeTurnPositionSchema.parse({
        nativeThreadId: owner.nativeThreadId,
        nativeTurnId: turn.nativeTurnId,
        nativeResult: turn.nativeResult
      })
    : undefined
}

export function sessionWorkflowIds(owner: LocalSessionThreadOwner): string[] {
  return [
    ...new Set([
      ...(owner.legacyBoundary ? [] : [owner.operationId]),
      owner.workflow.intent.requestId,
      ...(owner.workflow.stop ? [owner.workflow.stop.requestId] : [])
    ])
  ]
}

/** Check the whole replacement before publishing it; callers cannot erase an uncertain attempt. */
export function requireSessionOwnerTransition(
  previous: LocalSessionThreadOwner,
  next: LocalSessionThreadOwner
): void {
  const fail = (): never => {
    throw new Error('Original session workflow cannot be changed or replayed')
  }
  for (const field of ['enterpriseId', 'subjectId', 'operationId', 'clientTaskId'] as const)
    if (previous[field] !== next[field]) fail()
  if (
    previous.deletedAt ||
    previous.deletedAt !== next.deletedAt ||
    !isDeepStrictEqual(previous.fork, next.fork) ||
    (previous.pendingForkThreadId &&
      previous.pendingForkThreadId !== (next.pendingForkThreadId ?? next.nativeThreadId)) ||
    (previous.nativeThreadId !== null && previous.nativeThreadId !== next.nativeThreadId) ||
    (previous.layout && !isDeepStrictEqual(previous.layout, next.layout)) ||
    !isDeepStrictEqual(previous.legacyBoundary, next.legacyBoundary) ||
    (previous.environment && !isDeepStrictEqual(previous.environment, next.environment))
  )
    fail()
  const a = previous.workflow,
    b = next.workflow
  if (!isDeepStrictEqual(a.intent, b.intent)) fail()
  if (
    a.bootstrap &&
    (!b.bootstrap ||
      !isDeepStrictEqual(a.bootstrap.intent, b.bootstrap.intent) ||
      (a.bootstrap.receipt && !isDeepStrictEqual(a.bootstrap.receipt, b.bootstrap.receipt)))
  )
    fail()
  if (!a.bootstrap && b.bootstrap && (b.bootstrap.receipt || a.creation || a.stop)) fail()
  if (!a.bootstrap?.receipt && b.bootstrap?.receipt && b.creation) fail()
  if (
    a.creation &&
    (!b.creation ||
      a.creation.attemptedAt !== b.creation.attemptedAt ||
      (a.creation.nativeThreadId !== null &&
        a.creation.nativeThreadId !== b.creation.nativeThreadId))
  )
    fail()
  if (!a.creation && b.creation && (b.creation.nativeThreadId !== null || a.stop)) fail()
  if (a.credentialInstalledAt && a.credentialInstalledAt !== b.credentialInstalledAt) fail()
  if (!a.credentialInstalledAt && b.credentialInstalledAt && (a.stop || a.turn)) fail()
  if (
    !a.turn &&
    b.turn &&
    (b.turn.nativeTurnId !== null ||
      b.turn.firstNativeTurnId !== null ||
      b.turn.nativeResult !== null ||
      a.stop)
  )
    fail()
  if (a.turn) {
    if (
      !b.turn ||
      a.turn.attemptedAt !== b.turn.attemptedAt ||
      (a.turn.firstNativeTurnId !== null && a.turn.firstNativeTurnId !== b.turn.firstNativeTurnId)
    )
      fail()
    if (a.turn.nativeTurnId !== b.turn!.nativeTurnId) {
      if (
        b.turn!.nativeTurnId === null ||
        b.turn!.nativeResult !== null ||
        (a.turn.nativeTurnId === null && b.turn!.firstNativeTurnId !== b.turn!.nativeTurnId) ||
        (a.turn.nativeTurnId !== null &&
          (a.intent.executionMode !== 'GOAL' || a.turn.nativeResult !== 'COMPLETED' || a.stop))
      )
        fail()
    } else if (a.turn.nativeResult !== null && a.turn.nativeResult !== b.turn!.nativeResult) fail()
  }
  if (
    a.stop &&
    (!b.stop ||
      a.stop.requestId !== b.stop.requestId ||
      a.stop.requestedAt !== b.stop.requestedAt ||
      (a.stop.localCacheState === 'CLEARED' && b.stop.localCacheState !== 'CLEARED'))
  )
    fail()
  if (!a.stop && b.stop?.localCacheState === 'CLEARED') fail()
}
