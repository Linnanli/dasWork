import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { NativeTextActivitySnapshot } from './NativeActivity'
import {
  localNativeTurnSchema,
  requireNativeTurnTransition,
  type LocalNativeTurn
} from './NativeTurn'
import { nativeRequestHoldOwnerHash, type NativeRequestHold } from './NativeRequestHoldProof'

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
