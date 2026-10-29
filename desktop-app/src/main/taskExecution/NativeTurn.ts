import {
  nativeActivityEvidenceSchema,
  nativeActivitySnapshotSchema
} from './NativeActivityEvidence'
import { z } from 'zod'
import { desktopGenerationSelectionSchema } from './DesktopGenerationProof'
import {
  nativeRequestHoldSchema,
  nativeRequestHoldConfirmationPayload
} from './NativeRequestHoldProof'
import {
  nativeRequestRegistrationSchema,
  nativeRequestRegistrationProofPayload,
  nativeRequestSnapshotSchema,
  requireNativeRequestSnapshotTransition
} from './NativeRequestRegistration'
import type { LocalThreadOwner } from './ThreadOwnerStore'
import { nativeChatBootstrapForPreparation } from './NativeChatWorkflow'
import { taskExecutionDeadlineSchema } from './TaskExecutionDeadline'
import { nativeTurnCredentials } from './NativeTurnCredentials'

const uuid = z.string().uuid()
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const version = z.string().regex(/^[1-9][0-9]{0,18}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const turnIntent = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('MAIN_NATIVE_TURN_V1'),
    operationId: uuid,
    preparationOperationId: uuid,
    claimOperationId: uuid,
    taskId: uuid,
    nativeThreadId: nativeId,
    sessionRef: uuid,
    executionInstanceId: uuid,
    authVersion: version,
    selection: desktopGenerationSelectionSchema,
    expiresAt: z.string().datetime(),
    // The server's original authority ceiling and Main's conservative local timer use distinct clocks.
    // Older journals retain their original, stricter expiresAt-only behavior.
    serverDeadline: taskExecutionDeadlineSchema.optional(),
    authorityExpiresAt: z.string().datetime().optional(),
    executionMode: z.literal('GOAL').optional()
  })
  .strict()
export const nativeTurnIntentSchema = z
  .discriminatedUnion('schemaVersion', [
    turnIntent,
    turnIntent
      .extend({ schemaVersion: z.literal(2), profile: z.literal('MAIN_NATIVE_TURN_V2') })
      .strict()
  ])
  .superRefine((intent, ctx) => {
    const deadline = intent.serverDeadline
    if (
      intent.authorityExpiresAt &&
      (!deadline ||
        Date.parse(intent.authorityExpiresAt) < Date.parse(intent.expiresAt) ||
        Date.parse(intent.authorityExpiresAt) > Date.parse(deadline.expiresAt))
    )
      ctx.addIssue({ code: 'custom', message: 'Local authority exceeds original server deadline' })
    if (
      deadline &&
      (deadline.taskId !== intent.taskId ||
        deadline.nativeThreadId !== intent.nativeThreadId ||
        deadline.preparationOperationId !== intent.preparationOperationId ||
        deadline.sessionRef !== intent.sessionRef ||
        deadline.executionInstanceId !== intent.executionInstanceId ||
        Date.parse(intent.expiresAt) > Date.parse(deadline.expiresAt))
    )
      ctx.addIssue({ code: 'custom', message: 'Server deadline differs from original turn' })
  })
const confirmationSchema = z
  .object({
    original: nativeRequestHoldSchema,
    // A hash is retained before POST; neither the signature nor request/response bodies are journaled.
    confirmationHash: hash.nullable(),
    outcome: nativeRequestHoldSchema.nullable()
  })
  .strict()
  .superRefine((entry, ctx) => {
    const { original, outcome, confirmationHash } = entry
    if (
      original.state !== 'HELD' ||
      original.confirmationHash !== null ||
      original.sendClaimedAt !== null ||
      (outcome &&
        (!nativeRequestHoldConfirmationPayload(original).equals(
          nativeRequestHoldConfirmationPayload(outcome)
        ) ||
          BigInt(outcome.version) < BigInt(original.version) ||
          (outcome.confirmationHash !== null && outcome.confirmationHash !== confirmationHash) ||
          (outcome.version === original.version &&
            JSON.stringify(original) !== JSON.stringify(outcome))))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Confirmation differs from original hold intent'
      })
  })
const registrationProofSchema = z
  .object({
    original: nativeRequestRegistrationSchema,
    confirmationHash: hash.nullable(),
    outcome: nativeRequestSnapshotSchema.nullable()
  })
  .strict()
  .superRefine(({ original, confirmationHash, outcome }, ctx) => {
    if (
      original.state !== 'REGISTERED' ||
      original.confirmationHash !== null ||
      (outcome &&
        (!nativeRequestRegistrationProofPayload(original).equals(
          nativeRequestRegistrationProofPayload(outcome.registration)
        ) ||
          (outcome.registration.confirmationHash !== null &&
            outcome.registration.confirmationHash !== confirmationHash)))
    ) {
      ctx.addIssue({ code: 'custom', message: 'V2 proof differs from original request intent' })
      return
    }
    if (outcome) {
      try {
        requireNativeRequestSnapshotTransition(
          {
            schemaVersion: 2,
            profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
            registration: original,
            execution: null
          },
          outcome
        )
      } catch {
        ctx.addIssue({ code: 'custom', message: 'V2 proof observation regressed' })
      }
    }
  })
export const localNativeTurnSchema = z
  .object({
    intent: nativeTurnIntentSchema,
    nativeTurnId: nativeId.nullable(),
    state: z.enum(['STARTING', 'ACTIVE', 'COMPLETED', 'FAILED', 'INTERRUPTED', 'UNKNOWN']),
    confirmations: z.array(confirmationSchema),
    registrations: z.array(registrationProofSchema).optional(),
    goalTurns: z
      .array(
        z
          .object({
            id: nativeId,
            status: z.enum(['inProgress', 'completed', 'failed', 'interrupted'])
          })
          .strict()
      )
      .min(1)
      .optional(),
    goalSnapshots: z.array(nativeActivitySnapshotSchema).min(1).optional(),
    activityEvidence: nativeActivityEvidenceSchema.optional(),
    activitySnapshot: nativeActivitySnapshotSchema.optional()
  })
  .strict()
  .superRefine((turn, ctx) => {
    const observations = [...turn.confirmations, ...(turn.registrations ?? [])]
    if (
      (turn.intent.schemaVersion === 2
        ? turn.confirmations.length !== 0 || turn.registrations === undefined
        : turn.registrations !== undefined) ||
      (turn.goalTurns &&
        (turn.intent.executionMode !== 'GOAL' ||
          turn.goalTurns.at(-1)?.id !== turn.nativeTurnId ||
          new Set(turn.goalTurns.map((value) => value.id)).size !== turn.goalTurns.length ||
          turn.goalTurns.slice(0, -1).some((value) => value.status !== 'completed'))) ||
      (turn.goalSnapshots &&
        (!turn.activitySnapshot ||
          JSON.stringify(turn.goalSnapshots.at(-1)) !== JSON.stringify(turn.activitySnapshot) ||
          !turn.goalTurns ||
          turn.goalSnapshots.length !== turn.goalTurns.length ||
          turn.goalSnapshots.some(
            (snapshot, index) =>
              snapshot.activity.nativeTurnId !== turn.goalTurns![index].id ||
              snapshot.activity.nativeThreadId !== turn.intent.nativeThreadId ||
              snapshot.activity.nativeResult !== turn.goalTurns![index].status.toUpperCase()
          ))) ||
      (turn.activitySnapshot?.schemaVersion === 2 &&
        turn.activitySnapshot.goalContinuation &&
        turn.intent.executionMode !== 'GOAL') ||
      (turn.activitySnapshot &&
        (!turn.activityEvidence ||
          JSON.stringify(turn.activitySnapshot.activity) !==
            JSON.stringify(turn.activityEvidence))) ||
      (turn.activityEvidence &&
        (!['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state) ||
          turn.activityEvidence.nativeResult !== turn.state ||
          turn.activityEvidence.nativeThreadId !== turn.intent.nativeThreadId ||
          turn.activityEvidence.nativeTurnId !== turn.nativeTurnId)) ||
      (turn.state === 'STARTING' && (turn.nativeTurnId !== null || observations.length !== 0)) ||
      (!['STARTING', 'UNKNOWN'].includes(turn.state) && turn.nativeTurnId === null) ||
      new Set(observations.map((entry) => entry.original.id)).size !== observations.length ||
      observations.some(
        ({ original }) =>
          turn.nativeTurnId === null ||
          !(turn.goalTurns
            ? turn.goalTurns.some((value) => value.id === original.nativeTurnId)
            : original.nativeTurnId === turn.nativeTurnId) ||
          original.owner.nativeThreadId !== turn.intent.nativeThreadId ||
          original.owner.taskId !== turn.intent.taskId ||
          original.owner.sessionRef !== turn.intent.sessionRef ||
          original.owner.executionInstanceId !== turn.intent.executionInstanceId ||
          original.owner.authVersion !== turn.intent.authVersion ||
          original.owner.policyEpoch !== turn.intent.selection.policyEpoch ||
          original.owner.processGeneration !== null ||
          Date.parse(original.owner.expiresAt) >
            Date.parse(turn.intent.serverDeadline?.expiresAt ?? turn.intent.expiresAt)
      )
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Hold lacks original Main turn context'
      })
  })
export type LocalNativeTurn = z.infer<typeof localNativeTurnSchema>
export type NativeTurnIntent = z.infer<typeof nativeTurnIntentSchema>

export function requireNativeTurnOwner(owner: LocalThreadOwner, turn: LocalNativeTurn): void {
  turn = localNativeTurnSchema.parse(turn)
  const { intent } = turn
  const preparation = owner.generationOperations?.find(
    (entry) => entry.intent.operationId === intent.preparationOperationId
  )
  const prepared = preparation?.receipt
  const claim = owner.credentialOperations?.find(
    (entry) => entry.intent.operationId === intent.claimOperationId
  )
  const config = nativeChatBootstrapForPreparation(owner, intent.preparationOperationId)?.receipt
  if (
    !config ||
    (intent.schemaVersion === 2) !==
      (config.schemaVersion === 2 &&
        config.requestAdmissionProfile === 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2') ||
    !owner.receipt ||
    !prepared ||
    preparation?.intent.executionMode !== intent.executionMode ||
    prepared.state !== 'PREPARED' ||
    !claim?.delivery ||
    claim.intent.action !== 'CLAIM' ||
    claim.receipt?.state !== 'ACCEPTED' ||
    claim.intent.preparationOperationId !== intent.preparationOperationId ||
    !['CONSUMED', 'CLEANUP_REQUIRED'].includes(claim.materialState ?? '') ||
    intent.taskId !== owner.receipt.taskId ||
    intent.nativeThreadId !== owner.nativeThreadId ||
    intent.sessionRef !== prepared.sessionRef ||
    intent.executionInstanceId !== prepared.executionInstanceId ||
    intent.authVersion !== config.authVersion ||
    intent.sessionRef !== config.sessionRef ||
    intent.executionInstanceId !== config.executionInstanceId ||
    (intent.serverDeadline !== undefined &&
      (intent.serverDeadline.enterpriseId !== owner.enterpriseId ||
        intent.serverDeadline.generation !== prepared.preparation.generation ||
        intent.serverDeadline.taskVersion !== prepared.version)) ||
    JSON.stringify(intent.selection) !== JSON.stringify(preparation.intent.selection) ||
    Date.parse(intent.expiresAt) >
      Math.min(
        Date.parse(prepared.preparation.lease.expiresAt),
        Date.parse(claim.delivery.expiresAt)
      )
  )
    throw new Error('Native turn differs from original business owner')
  const credentials = nativeTurnCredentials(owner, turn)
  if (
    [...turn.confirmations, ...(turn.registrations ?? [])].some(({ original }) => {
      const hold = original.owner
      const credential = credentials.find(
        (entry) =>
          entry.credentialId === hold.credentialId &&
          entry.leaseSequence === hold.leaseSequence &&
          entry.fingerprint === hold.nativeKeyFingerprint
      )
      return (
        original.serviceId !== config.serviceId ||
        original.gatewayId !== config.gatewayId ||
        (original.schemaVersion === 2 &&
          original.route !==
            `dw-model-${intent.selection.modelId}-r${intent.selection.revision}-p${intent.selection.priceRevision}`) ||
        hold.enterpriseId !== owner.enterpriseId ||
        hold.generation !== prepared.preparation.generation ||
        ![prepared.version, (BigInt(prepared.version) + 1n).toString()].includes(
          hold.taskVersion
        ) ||
        !credential ||
        hold.bindingId !== prepared.preparation.bindingId ||
        hold.leaseId !== prepared.preparation.lease.id ||
        hold.proofKeyFingerprint !== config.proofKeyFingerprint ||
        Date.parse(hold.expiresAt) > (credential?.expiresAt ?? 0)
      )
    })
  )
    throw new Error('Native turn differs from original business owner')
}

/** Append-only intent and monotonic observations; UNKNOWN never authorizes a new turn or signature. */
const observationStates: Record<string, readonly string[]> = {
  HELD: [
    'HELD',
    'CONFIRMED',
    'SEND_CLAIMED',
    'CANCELLED',
    'EXPIRED',
    'UNKNOWN',
    'UPSTREAM_FINISHED',
    'REJECTED'
  ],
  CONFIRMED: ['CONFIRMED', 'SEND_CLAIMED', 'CANCELLED', 'EXPIRED', 'UNKNOWN', 'UPSTREAM_FINISHED'],
  SEND_CLAIMED: ['SEND_CLAIMED', 'UNKNOWN', 'UPSTREAM_FINISHED'],
  UNKNOWN: ['UNKNOWN', 'UPSTREAM_FINISHED'],
  UPSTREAM_FINISHED: ['UPSTREAM_FINISHED'],
  CANCELLED: ['CANCELLED'],
  EXPIRED: ['EXPIRED'],
  REJECTED: ['REJECTED']
}
export function requireNativeTurnTransition(
  previous: LocalNativeTurn | undefined,
  current: LocalNativeTurn
): void {
  if (!previous) {
    if (
      current.state !== 'STARTING' ||
      current.nativeTurnId !== null ||
      current.confirmations.length ||
      current.registrations?.length
    )
      throw new Error('New turn must persist original intent before native effects')
    return
  }
  const allowed: Record<LocalNativeTurn['state'], readonly LocalNativeTurn['state'][]> = {
    STARTING: ['STARTING', 'ACTIVE', 'UNKNOWN'],
    ACTIVE: ['ACTIVE', 'COMPLETED', 'FAILED', 'INTERRUPTED', 'UNKNOWN'],
    UNKNOWN: ['UNKNOWN', 'COMPLETED', 'FAILED', 'INTERRUPTED'],
    COMPLETED: ['COMPLETED'],
    FAILED: ['FAILED'],
    INTERRUPTED: ['INTERRUPTED']
  }
  if (
    JSON.stringify(previous.intent) !== JSON.stringify(current.intent) ||
    (previous.nativeTurnId !== null &&
      previous.nativeTurnId !== current.nativeTurnId &&
      !(
        previous.intent.executionMode === 'GOAL' &&
        previous.state === 'ACTIVE' &&
        current.state === 'ACTIVE' &&
        previous.goalTurns?.at(-1)?.status === 'completed' &&
        current.goalTurns?.length === previous.goalTurns.length + 1
      )) ||
    !allowed[previous.state].includes(current.state) ||
    (previous.activityEvidence !== undefined &&
      JSON.stringify(previous.activityEvidence) !== JSON.stringify(current.activityEvidence)) ||
    (previous.activitySnapshot !== undefined &&
      JSON.stringify(previous.activitySnapshot) !== JSON.stringify(current.activitySnapshot)) ||
    (current.activitySnapshot !== undefined &&
      previous.activitySnapshot === undefined &&
      !['ACTIVE', 'UNKNOWN'].includes(previous.state))
  )
    throw new Error('Original turn cannot be reassigned or restarted')
  if (
    previous.goalTurns?.some((old, index) => {
      const next = current.goalTurns?.[index]
      return (
        !next || next.id !== old.id || (old.status !== 'inProgress' && next.status !== old.status)
      )
    }) ||
    (previous.goalSnapshots &&
      JSON.stringify(previous.goalSnapshots) !== JSON.stringify(current.goalSnapshots))
  )
    throw new Error('Original goal turn history cannot be reassigned')
  for (const old of previous.confirmations) {
    const next = current.confirmations.find((entry) => entry.original.id === old.original.id)
    if (
      !next ||
      JSON.stringify(old.original) !== JSON.stringify(next.original) ||
      (old.confirmationHash !== null && next.confirmationHash !== old.confirmationHash) ||
      (old.confirmationHash === null &&
        next.confirmationHash !== null &&
        previous.state !== 'ACTIVE') ||
      (old.outcome &&
        (!next.outcome ||
          !observationStates[old.outcome.state].includes(next.outcome.state) ||
          BigInt(next.outcome.version) < BigInt(old.outcome.version) ||
          (next.outcome.version === old.outcome.version &&
            JSON.stringify(old.outcome) !== JSON.stringify(next.outcome)) ||
          (old.outcome.confirmationHash !== null &&
            next.outcome.confirmationHash !== old.outcome.confirmationHash) ||
          (old.outcome.sendClaimedAt !== null &&
            next.outcome.sendClaimedAt !== old.outcome.sendClaimedAt)))
    )
      throw new Error('Original hold confirmation cannot be changed, removed or reset')
  }
  for (const old of previous.registrations ?? []) {
    const next = current.registrations?.find((entry) => entry.original.id === old.original.id)
    if (
      !next ||
      JSON.stringify(old.original) !== JSON.stringify(next.original) ||
      (old.confirmationHash !== null && next.confirmationHash !== old.confirmationHash) ||
      (old.confirmationHash === null &&
        next.confirmationHash !== null &&
        previous.state !== 'ACTIVE') ||
      (old.outcome && !next.outcome)
    )
      throw new Error('Original V2 proof cannot be changed, removed or reset')
    if (old.outcome && next.outcome)
      requireNativeRequestSnapshotTransition(old.outcome, next.outcome)
  }
  for (const entry of current.registrations ?? []) {
    if (
      !(previous.registrations ?? []).some((old) => old.original.id === entry.original.id) &&
      (previous.state !== 'ACTIVE' ||
        current.state !== 'ACTIVE' ||
        entry.original.nativeTurnId !== current.nativeTurnId ||
        entry.confirmationHash !== null ||
        entry.outcome !== null)
    )
      throw new Error('Original V2 request must be persisted before signing')
  }
  for (const entry of current.confirmations) {
    if (
      !previous.confirmations.some((old) => old.original.id === entry.original.id) &&
      (previous.state !== 'ACTIVE' ||
        current.state !== 'ACTIVE' ||
        entry.original.nativeTurnId !== current.nativeTurnId ||
        entry.confirmationHash !== null ||
        entry.outcome !== null)
    )
      throw new Error('Original hold must be persisted before signing')
  }
}
