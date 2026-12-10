import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { NativeTextActivitySnapshot } from './NativeActivity'
import {
  localNativeTurnSchema,
  requireNativeTurnTransition,
  type LocalNativeTurn
} from './NativeTurn'
import { nativeRequestHoldOwnerHash, type NativeRequestHold } from './NativeRequestHoldProof'
import type { NativeRequestRegistration, NativeRequestSnapshot } from './NativeRequestRegistration'

function fixture(): { turn: LocalNativeTurn; hold: NativeRequestHold } {
  const intent = {
    schemaVersion: 1 as const,
    profile: 'MAIN_NATIVE_TURN_V1' as const,
    operationId: randomUUID(),
    preparationOperationId: randomUUID(),
    claimOperationId: randomUUID(),
    taskId: randomUUID(),
    nativeThreadId: 'thread',
    sessionRef: randomUUID(),
    executionInstanceId: randomUUID(),
    authVersion: '1',
    selection: {
      modelId: '1',
      revision: '1',
      priceRevision: '1',
      policyEpoch: '1',
      catalogVersion: '1',
      capabilityDigest: 'a'.repeat(64)
    },
    expiresAt: '2026-10-17T10:05:00Z'
  }
  const owner = {
    enterpriseId: randomUUID(),
    credentialId: randomUUID(),
    logicalRequestId: randomUUID(),
    taskId: intent.taskId,
    generation: '1',
    taskVersion: '2',
    authVersion: '1',
    policyEpoch: '1',
    bindingId: randomUUID(),
    leaseId: randomUUID(),
    leaseSequence: '1',
    sessionRef: intent.sessionRef,
    executionInstanceId: intent.executionInstanceId,
    processGeneration: null,
    nativeThreadId: intent.nativeThreadId,
    nativeKeyFingerprint: 'b'.repeat(64),
    proofKeyFingerprint: 'c'.repeat(64),
    publicKey: Buffer.alloc(44, 1).toString('base64'),
    expiresAt: intent.expiresAt
  }
  const hold: NativeRequestHold = {
    schemaVersion: 1,
    profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
    id: randomUUID(),
    serviceId: 'unit',
    gatewayId: 'gateway',
    owner,
    nativeTurnId: 'turn',
    requestDigest: 'd'.repeat(64),
    ownerHash: nativeRequestHoldOwnerHash(owner),
    nonce: 'e'.repeat(64),
    issuedAt: '2026-10-17T10:00:00.123456Z',
    expiresAt: '2026-10-17T10:00:10.123456Z',
    state: 'HELD',
    version: '1',
    confirmationHash: null,
    sendClaimedAt: null
  }
  return {
    turn: { intent, nativeTurnId: 'turn', state: 'ACTIVE', confirmations: [] },
    hold
  }
}
describe('immutable Main turn and hold journal', () => {
  it('retains more than 64 actual Goal turns and 128 original requests without resetting unknown observations', () => {
    const { turn, hold } = fixture()
    turn.intent.executionMode = 'GOAL'
    turn.goalTurns = [{ id: 'turn', status: 'inProgress' }]
    for (let index = 1; index < 140; index++) {
      const ended = {
        ...turn,
        goalTurns: turn.goalTurns.map((value) => ({ ...value, status: 'completed' as const }))
      }
      requireNativeTurnTransition(turn, ended)
      const next: LocalNativeTurn = {
        ...ended,
        nativeTurnId: `turn-${index}`,
        goalTurns: [...ended.goalTurns, { id: `turn-${index}`, status: 'inProgress' }]
      }
      requireNativeTurnTransition(ended, next)
      Object.assign(turn, localNativeTurnSchema.parse(next))
    }
    for (let index = 0; index < 140; index++) {
      const original = { ...hold, id: randomUUID(), nativeTurnId: turn.nativeTurnId! }
      const next = {
        ...turn,
        confirmations: [...turn.confirmations, { original, confirmationHash: null, outcome: null }]
      }
      requireNativeTurnTransition(turn, next)
      Object.assign(turn, localNativeTurnSchema.parse(next))
    }
    expect(turn.goalTurns).toHaveLength(140)
    expect(turn.confirmations).toHaveLength(140)
    expect(() => requireNativeTurnTransition(turn, { ...turn, confirmations: [] })).toThrow()
    expect(() =>
      requireNativeTurnTransition(turn, { ...turn, goalTurns: turn.goalTurns!.slice(-1) })
    ).toThrow()
  })
  it('requires original STARTING intent before any known ID or hold', () => {
    const { turn } = fixture()
    expect(() => requireNativeTurnTransition(undefined, turn)).toThrow()
    expect(() =>
      requireNativeTurnTransition(undefined, {
        ...turn,
        nativeTurnId: null,
        state: 'STARTING'
      })
    ).not.toThrow()
  })
  it('appends actual Goal turns only after a completed predecessor without replacing scope', () => {
    const { turn, hold } = fixture()
    turn.intent.executionMode = 'GOAL'
    turn.goalTurns = [{ id: 'turn', status: 'inProgress' }]
    const ended: LocalNativeTurn = { ...turn, goalTurns: [{ id: 'turn', status: 'completed' }] }
    requireNativeTurnTransition(turn, ended)
    const next: LocalNativeTurn = {
      ...ended,
      nativeTurnId: 'next',
      goalTurns: [...ended.goalTurns!, { id: 'next', status: 'inProgress' }]
    }
    requireNativeTurnTransition(ended, next)
    expect(() => requireNativeTurnTransition(turn, next)).toThrow()
    expect(() =>
      requireNativeTurnTransition(ended, {
        ...next,
        intent: { ...next.intent, claimOperationId: randomUUID() }
      })
    ).toThrow()
    const previousHold = { original: hold, confirmationHash: null, outcome: null }
    expect(() =>
      requireNativeTurnTransition(next, { ...next, confirmations: [previousHold] })
    ).toThrow()
    const kept: LocalNativeTurn = { ...ended, confirmations: [previousHold] }
    expect(() =>
      requireNativeTurnTransition(kept, { ...next, confirmations: [previousHold] })
    ).not.toThrow()
    expect(
      localNativeTurnSchema.safeParse({
        ...next,
        intent: { ...next.intent, executionMode: undefined }
      }).success
    ).toBe(false)
  })
  it('retains the exact microsecond original before retaining a signature hash', () => {
    const { turn, hold } = fixture(),
      recorded = {
        ...turn,
        confirmations: [{ original: hold, confirmationHash: null, outcome: null }]
      }
    expect(() => requireNativeTurnTransition(turn, recorded)).not.toThrow()
    expect(localNativeTurnSchema.parse(recorded).confirmations[0].original.issuedAt).toBe(
      hold.issuedAt
    )
    expect(() =>
      requireNativeTurnTransition(turn, {
        ...recorded,
        confirmations: [{ ...recorded.confirmations[0], confirmationHash: 'f'.repeat(64) }]
      })
    ).toThrow()
    expect(() =>
      requireNativeTurnTransition(recorded, {
        ...recorded,
        confirmations: [{ ...recorded.confirmations[0], confirmationHash: 'f'.repeat(64) }]
      })
    ).not.toThrow()
  })
  it('keeps the server authority ceiling separate from the shorter local timer', () => {
    const { turn, hold } = fixture()
    turn.intent.serverDeadline = {
      schemaVersion: 1,
      profile: 'DESKTOP_TASK_EXECUTION_DEADLINE_V1',
      taskId: turn.intent.taskId,
      taskVersion: hold.owner.taskVersion,
      generation: hold.owner.generation,
      preparationOperationId: turn.intent.preparationOperationId,
      nativeThreadId: turn.intent.nativeThreadId,
      enterpriseId: hold.owner.enterpriseId,
      sessionRef: turn.intent.sessionRef,
      executionInstanceId: turn.intent.executionInstanceId,
      observedAt: hold.issuedAt,
      expiresAt: hold.owner.expiresAt,
      executionAuthorized: false,
      runtimeQualified: false
    }
    turn.intent.expiresAt = '2026-10-17T10:04:59.641Z'
    const recorded = {
      ...turn,
      confirmations: [{ original: hold, confirmationHash: null, outcome: null }]
    }
    expect(localNativeTurnSchema.safeParse(recorded).success).toBe(true)
    turn.intent.authorityExpiresAt = turn.intent.serverDeadline.expiresAt
    expect(localNativeTurnSchema.safeParse(recorded).success).toBe(true)
    for (const authorityExpiresAt of ['2026-10-17T10:04:59.640Z', '2026-10-17T10:05:00.001Z'])
      expect(
        localNativeTurnSchema.safeParse({
          ...recorded,
          intent: { ...turn.intent, authorityExpiresAt }
        }).success
      ).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...recorded,
        intent: { ...turn.intent, serverDeadline: undefined }
      }).success
    ).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...recorded,
        intent: {
          ...turn.intent,
          serverDeadline: { ...turn.intent.serverDeadline, taskId: randomUUID() }
        }
      }).success
    ).toBe(false)
    hold.owner.expiresAt = '2026-10-17T10:05:00.001Z'
    hold.ownerHash = nativeRequestHoldOwnerHash(hold.owner)
    expect(localNativeTurnSchema.safeParse(recorded).success).toBe(false)
  })
  it.each(['id', 'intent', 'restart', 'remove', 'original', 'hash', 'outcome'] as const)(
    'rejects original %s reassignment or rollback',
    (field) => {
      const { turn, hold } = fixture()
      const original = {
        ...turn,
        confirmations: [
          {
            original: hold,
            confirmationHash: 'f'.repeat(64),
            outcome: {
              ...hold,
              state: 'CONFIRMED' as const,
              version: '2',
              confirmationHash: 'f'.repeat(64)
            }
          }
        ]
      }
      const changed = structuredClone(original)
      if (field === 'id') changed.nativeTurnId = 'foreign'
      if (field === 'intent') changed.intent.claimOperationId = randomUUID()
      if (field === 'restart') changed.state = 'STARTING'
      if (field === 'remove') changed.confirmations = []
      if (field === 'original') changed.confirmations[0].original.nonce = '0'.repeat(64)
      if (field === 'hash') changed.confirmations[0].confirmationHash = '0'.repeat(64)
      if (field === 'outcome') changed.confirmations[0].outcome.version = '1'
      expect(() => requireNativeTurnTransition(original, changed)).toThrow()
    }
  )
  it.each([
    'nativeTurnId',
    'nativeThreadId',
    'sessionRef',
    'authVersion',
    'processGeneration',
    'expiresAt'
  ] as const)('rejects a hold with foreign %s', (field) => {
    const { turn, hold } = fixture()
    if (field === 'nativeTurnId') hold.nativeTurnId = 'other'
    else if (field === 'nativeThreadId') hold.owner.nativeThreadId = 'other'
    else if (field === 'sessionRef') hold.owner.sessionRef = randomUUID()
    else if (field === 'authVersion') hold.owner.authVersion = '2'
    else if (field === 'processGeneration') hold.owner.processGeneration = '1'
    else hold.owner.expiresAt = '2026-10-17T10:06:00Z'
    hold.ownerHash = nativeRequestHoldOwnerHash(hold.owner)
    expect(
      localNativeTurnSchema.safeParse({
        ...turn,
        confirmations: [{ original: hold, confirmationHash: null, outcome: null }]
      }).success
    ).toBe(false)
  })
  it('does not allow UNKNOWN to become a fresh active turn or accept another signature', () => {
    const { turn, hold } = fixture(),
      unknown = { ...turn, state: 'UNKNOWN' as const }
    expect(() => requireNativeTurnTransition(unknown, turn)).toThrow()
    expect(() =>
      requireNativeTurnTransition(unknown, {
        ...unknown,
        confirmations: [{ original: hold, confirmationHash: null, outcome: null }]
      })
    ).toThrow()
    expect(() =>
      requireNativeTurnTransition(unknown, { ...unknown, state: 'COMPLETED' })
    ).not.toThrow()
  })
  it('binds immutable activity metadata to the exact actual terminal without promoting ACTIVE or UNKNOWN', () => {
    const { turn } = fixture()
    const activityEvidence = {
      schemaVersion: 1 as const,
      profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1' as const,
      nativeThreadId: turn.intent.nativeThreadId,
      nativeTurnId: turn.nativeTurnId!,
      nativeResult: 'COMPLETED' as const,
      itemCount: 2,
      observedItemCount: 1,
      digest: 'a'.repeat(64)
    }
    const terminal: LocalNativeTurn = {
      ...turn,
      state: 'COMPLETED',
      activityEvidence
    }
    expect(localNativeTurnSchema.safeParse(terminal).success).toBe(true)
    expect(() => requireNativeTurnTransition(turn, terminal)).not.toThrow()
    for (const state of ['ACTIVE', 'UNKNOWN', 'FAILED', 'INTERRUPTED'] as const)
      expect(localNativeTurnSchema.safeParse({ ...terminal, state }).success).toBe(false)
    for (const field of ['nativeThreadId', 'nativeTurnId'] as const)
      expect(
        localNativeTurnSchema.safeParse({
          ...terminal,
          activityEvidence: { ...activityEvidence, [field]: 'foreign' }
        }).success
      ).toBe(false)
    for (const activity of [undefined, { ...activityEvidence, digest: 'b'.repeat(64) }])
      expect(() =>
        requireNativeTurnTransition(terminal, {
          ...terminal,
          activityEvidence: activity
        })
      ).toThrow()
    expect(
      localNativeTurnSchema.safeParse({
        ...terminal,
        activityEvidence: { ...activityEvidence, text: 'body' }
      }).success
    ).toBe(false)
  })

  it('rejects unknown secret/body fields and foreign confirmation hashes', () => {
    const { turn, hold } = fixture()
    expect(localNativeTurnSchema.safeParse({ ...turn, text: 'body' }).success).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...turn,
        confirmations: [
          {
            original: hold,
            confirmationHash: null,
            signature: 'secret',
            outcome: null
          }
        ]
      }).success
    ).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...turn,
        confirmations: [
          {
            original: hold,
            confirmationHash: 'a'.repeat(64),
            outcome: {
              ...hold,
              state: 'CONFIRMED',
              version: '2',
              confirmationHash: 'b'.repeat(64)
            }
          }
        ]
      }).success
    ).toBe(false)
  })
})

function snapshotTerminal(): LocalNativeTurn & {
  activitySnapshot: NativeTextActivitySnapshot
} {
  const { turn } = fixture()
  const items = [
    { id: 'input', type: 'userMessage' as const },
    { id: 'answer', type: 'agentMessage' as const }
  ]
  const observedItems: NativeTextActivitySnapshot['observedItems'] = [['answer', 'agentMessage']]
  const activityEvidence = {
    schemaVersion: 1 as const,
    profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1' as const,
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED' as const,
    itemCount: 2,
    observedItemCount: 1,
    digest: createHash('sha256')
      .update(
        JSON.stringify({
          profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
          nativeThreadId: 'thread',
          nativeTurnId: 'turn',
          nativeResult: 'COMPLETED',
          items,
          observedItems
        })
      )
      .digest('hex')
  }
  return {
    ...turn,
    state: 'COMPLETED',
    activityEvidence,
    activitySnapshot: {
      schemaVersion: 1,
      profile: 'MAIN_NATIVE_TEXT_SNAPSHOT_V1',
      activity: activityEvidence,
      items,
      observedItems
    }
  }
}

describe('durable Main activity snapshot', () => {
  it('binds the metadata snapshot to the same actual terminal and exact activity evidence', () => {
    const terminal = snapshotTerminal()
    expect(localNativeTurnSchema.parse(terminal).activitySnapshot).toEqual(
      terminal.activitySnapshot
    )
    const legacy = { ...terminal, activitySnapshot: undefined }
    expect(localNativeTurnSchema.safeParse(legacy).success).toBe(true)
    expect(
      localNativeTurnSchema.safeParse({
        ...terminal,
        activityEvidence: undefined
      }).success
    ).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...terminal,
        activityEvidence: {
          ...terminal.activityEvidence!,
          digest: 'b'.repeat(64)
        }
      }).success
    ).toBe(false)
    for (const state of ['ACTIVE', 'UNKNOWN', 'FAILED', 'INTERRUPTED'] as const)
      expect(localNativeTurnSchema.safeParse({ ...terminal, state }).success).toBe(false)
  })
  it('does not allow an old snapshot to be removed or reassigned', () => {
    const terminal = snapshotTerminal()
    for (const snapshot of [undefined, { ...terminal.activitySnapshot, items: [] }])
      expect(() =>
        requireNativeTurnTransition(terminal, {
          ...terminal,
          activitySnapshot: snapshot
        })
      ).toThrow()
    expect(() => requireNativeTurnTransition(terminal, structuredClone(terminal))).not.toThrow()
  })
  it('retains compatible legacy terminal evidence without inventing an old observed-items list', () => {
    const terminal = snapshotTerminal()
    const legacy = { ...terminal, activitySnapshot: undefined }
    expect(() => requireNativeTurnTransition(legacy, terminal)).toThrow()
    expect(() =>
      requireNativeTurnTransition({ ...legacy, state: 'ACTIVE' }, terminal)
    ).not.toThrow()
    // Legacy terminal records cannot be backfilled from a later reconstruction.
    expect(
      localNativeTurnSchema.safeParse({
        ...terminal,
        activitySnapshot: { ...terminal.activitySnapshot, observedItems: [] }
      }).success
    ).toBe(false)
  })
})

function v2Fixture(): { turn: LocalNativeTurn; registration: NativeRequestRegistration } {
  const f = fixture()
  const { sendClaimedAt, ...common } = f.hold
  expect(sendClaimedAt).toBeNull()
  return {
    turn: {
      ...f.turn,
      intent: { ...f.turn.intent, schemaVersion: 2, profile: 'MAIN_NATIVE_TURN_V2' },
      registrations: []
    },
    registration: {
      ...common,
      schemaVersion: 2,
      profile: 'NATIVE_REQUEST_REGISTRATION_V2',
      route: 'dw-model-1-r1-p1',
      state: 'REGISTERED'
    }
  }
}
describe('V2 Main proof journal is separate from activation and legacy confirmations', () => {
  it('refuses a registration whose owner exceeds the task deadline even when its request wait fits', () => {
    const { turn, registration } = v2Fixture()
    const original = {
      ...registration,
      owner: { ...registration.owner, expiresAt: '2026-10-17T10:07:00Z' }
    }
    original.ownerHash = nativeRequestHoldOwnerHash(original.owner)
    const observed = {
      ...turn,
      registrations: [{ original, confirmationHash: null, outcome: null }]
    }
    expect(Date.parse(original.expiresAt)).toBeLessThan(Date.parse(turn.intent.expiresAt))
    expect(localNativeTurnSchema.safeParse(observed).success).toBe(false)
    original.owner.expiresAt = turn.intent.expiresAt
    original.ownerHash = nativeRequestHoldOwnerHash(original.owner)
    expect(localNativeTurnSchema.safeParse(observed).success).toBe(true)
  })
  it('requires explicit V2 intent and an empty V1 journal, preserving legacy records', () => {
    const { turn, registration } = v2Fixture()
    expect(localNativeTurnSchema.safeParse(turn).success).toBe(true)
    expect(localNativeTurnSchema.safeParse({ ...turn, registrations: undefined }).success).toBe(
      false
    )
    const old = fixture()
    expect(localNativeTurnSchema.safeParse(old.turn).success).toBe(true)
    expect(localNativeTurnSchema.safeParse({ ...old.turn, registrations: [] }).success).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...turn,
        confirmations: [{ original: old.hold, confirmationHash: null, outcome: null }]
      }).success
    ).toBe(false)
    expect(
      localNativeTurnSchema.safeParse({
        ...turn,
        registrations: [
          { original: registration, confirmationHash: null, outcome: null, signature: 'private' }
        ]
      }).success
    ).toBe(false)
  })
  it('persists the exact original before its signature hash, and proof without execution is valid', () => {
    const { turn, registration } = v2Fixture()
    const recorded: LocalNativeTurn = {
      ...turn,
      registrations: [{ original: registration, confirmationHash: null, outcome: null }]
    }
    requireNativeTurnTransition(turn, recorded)
    const signed: LocalNativeTurn = {
      ...recorded,
      registrations: [{ ...recorded.registrations![0], confirmationHash: 'a'.repeat(64) }]
    }
    expect(() => requireNativeTurnTransition(turn, signed)).toThrow('before signing')
    requireNativeTurnTransition(recorded, signed)
    const outcome: NativeRequestSnapshot = {
      schemaVersion: 2,
      profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
      registration: {
        ...registration,
        state: 'PROVED',
        version: '2',
        confirmationHash: 'a'.repeat(64)
      },
      execution: null
    }
    const proved = { ...signed, registrations: [{ ...signed.registrations![0], outcome }] }
    expect(localNativeTurnSchema.parse(proved).registrations![0].outcome!.execution).toBeNull()
    requireNativeTurnTransition(signed, proved)
    expect(() => requireNativeTurnTransition(proved, signed)).toThrow()
    for (const changed of [
      { ...proved, registrations: [] },
      {
        ...proved,
        intent: {
          ...proved.intent,
          schemaVersion: 1 as const,
          profile: 'MAIN_NATIVE_TURN_V1' as const
        }
      }
    ])
      expect(() => requireNativeTurnTransition(proved, changed)).toThrow()
    const unknown = { ...recorded, state: 'UNKNOWN' as const }
    expect(() => requireNativeTurnTransition(unknown, { ...signed, state: 'UNKNOWN' })).toThrow()
    expect(() =>
      requireNativeTurnTransition(unknown, {
        ...unknown,
        registrations: [
          ...unknown.registrations!,
          { original: { ...registration, id: randomUUID() }, confirmationHash: null, outcome: null }
        ]
      })
    ).toThrow()
  })
  it('can recover the original execution after UNKNOWN but cannot reset it or change route', () => {
    const { turn, registration } = v2Fixture()
    const outcome: NativeRequestSnapshot = {
      schemaVersion: 2,
      profile: 'NATIVE_REQUEST_SNAPSHOT_V2',
      registration: {
        ...registration,
        state: 'PROVED',
        version: '2',
        confirmationHash: 'a'.repeat(64)
      },
      execution: null
    }
    const unknown: LocalNativeTurn = {
      ...turn,
      state: 'UNKNOWN',
      registrations: [{ original: registration, confirmationHash: 'a'.repeat(64), outcome }]
    }
    const recovered: LocalNativeTurn = {
      ...unknown,
      registrations: [
        {
          ...unknown.registrations![0],
          outcome: {
            ...outcome,
            execution: {
              schemaVersion: 2,
              profile: 'NATIVE_REQUEST_EXECUTION_V2',
              registrationId: registration.id,
              serviceId: registration.serviceId,
              gatewayId: registration.gatewayId,
              ownerHash: registration.ownerHash,
              nativeTurnId: registration.nativeTurnId,
              requestDigest: registration.requestDigest,
              confirmationHash: 'a'.repeat(64),
              state: 'UNKNOWN',
              version: '4',
              sendClaimedAt: registration.issuedAt
            }
          }
        }
      ]
    }
    expect(localNativeTurnSchema.safeParse(recovered).success).toBe(true)
    requireNativeTurnTransition(unknown, recovered)
    expect(() => requireNativeTurnTransition(recovered, unknown)).toThrow()
    const changed = structuredClone(recovered)
    changed.registrations![0].original.route = 'foreign'
    expect(() => requireNativeTurnTransition(recovered, changed)).toThrow()
    expect(localNativeTurnSchema.safeParse(changed).success).toBe(false)
  })
})
