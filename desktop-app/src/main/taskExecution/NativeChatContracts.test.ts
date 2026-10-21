import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  type EnterpriseChatSnapshot,
  enterpriseChatStartSchema,
  enterpriseChatStopSchema,
  enterpriseChatAttachSchema,
  enterpriseChatRecoveryResultSchema,
  enterpriseChatSnapshotSchema
} from './NativeChatContracts'
describe('Main native chat business boundary', () => {
  it.each([
    'model',
    'provider',
    'apiKey',
    'nativeTurnId',
    'taskId',
    'executionInstanceId',
    'sessionRef',
    'cleanupOperationId',
    'signature'
  ])('refuses caller-provided %s', (field) => {
    const requestId = randomUUID()
    expect(
      enterpriseChatStartSchema.safeParse({ requestId, text: 'hello', [field]: 'injected' }).success
    ).toBe(false)
    expect(
      enterpriseChatStopSchema.safeParse({
        requestId,
        workflowRequestId: randomUUID(),
        [field]: 'injected'
      }).success
    ).toBe(false)
    expect(
      enterpriseChatAttachSchema.safeParse({
        requestId,
        streamId: randomUUID(),
        afterSequence: 0,
        [field]: 'injected'
      }).success
    ).toBe(false)
  })
  it('requires finite safe replay cursors and leaves upstream stop unknown', () => {
    for (const afterSequence of [-1, Infinity, NaN, 0.1, Number.MAX_SAFE_INTEGER + 1])
      expect(
        enterpriseChatAttachSchema.safeParse({
          requestId: randomUUID(),
          streamId: randomUUID(),
          afterSequence
        }).success
      ).toBe(false)
    const snapshot = {
      requestId: randomUUID(),
      clientTaskId: randomUUID(),
      phase: 'STOP_REQUESTED',
      nativeTurnId: null,
      runtimeQualified: false,
      stop: {
        requestId: randomUUID(),
        credentialCleanupState: 'CONFIRMED',
        upstreamStopState: 'UNKNOWN'
      }
    }
    expect(enterpriseChatSnapshotSchema.safeParse(snapshot).success).toBe(true)
    expect(
      enterpriseChatSnapshotSchema.safeParse({ ...snapshot, runtimeQualified: true }).success
    ).toBe(false)
    expect(
      enterpriseChatSnapshotSchema.safeParse({
        ...snapshot,
        stop: { ...snapshot.stop, upstreamStopState: 'CONFIRMED' }
      }).success
    ).toBe(false)
    expect(enterpriseChatSnapshotSchema.safeParse({ ...snapshot, key: 'private' }).success).toBe(
      false
    )
  })
})

describe('read-only native replay contract', () => {
  const snapshot = (): EnterpriseChatSnapshot => ({
    requestId: randomUUID(),
    clientTaskId: randomUUID(),
    phase: 'UNKNOWN',
    nativeTurnId: null,
    runtimeQualified: false,
    stop: null
  })
  it('accepts an explicit missing replay without fabricating an empty prompt', () => {
    expect(
      enterpriseChatRecoveryResultSchema.safeParse({
        ok: true,
        snapshot: snapshot(),
        replay: { state: 'UNAVAILABLE' }
      }).success
    ).toBe(true)
    for (const originalText of ['', '   ', 'x'.repeat(256001)])
      expect(
        enterpriseChatRecoveryResultSchema.safeParse({
          ok: true,
          snapshot: snapshot(),
          replay: { state: 'AVAILABLE', originalText }
        }).success
      ).toBe(false)
  })
  it('refuses secrets, raw native data and a body attached to unavailable replay', () => {
    for (const replay of [
      { state: 'UNAVAILABLE', originalText: 'leaked' },
      { state: 'AVAILABLE', originalText: 'original', apiKey: 'private' },
      { state: 'AVAILABLE', originalText: 'original', nativeConfig: {} }
    ])
      expect(
        enterpriseChatRecoveryResultSchema.safeParse({ ok: true, snapshot: snapshot(), replay })
          .success
      ).toBe(false)
  })
  it('requires a typed matching pre-turn rejection instead of labelling an unknown result rejected', () => {
    const rejected = {
      ...snapshot(),
      phase: 'REJECTED',
      rejection: { stage: 'PREPARATION', reasonCode: 'TASK_LIMITS_NOT_CONFIGURED' }
    }
    expect(enterpriseChatSnapshotSchema.safeParse(rejected).success).toBe(true)
    for (const change of [
      { rejection: null },
      { rejection: { stage: 'ISSUE', reasonCode: 'TASK_LIMITS_NOT_CONFIGURED' } },
      { phase: 'UNKNOWN' },
      { rejection: { stage: 'PREPARATION', reasonCode: 'private free text' } }
    ])
      expect(enterpriseChatSnapshotSchema.safeParse({ ...rejected, ...change }).success).toBe(false)
  })
})

describe('sanitized original closure projection', () => {
  const closed = {
    requestId: randomUUID(),
    clientTaskId: randomUUID(),
    phase: 'COMPLETED',
    nativeTurnId: 'original',
    runtimeQualified: false,
    stop: null,
    closure: {
      state: 'CLOSED',
      closedAt: '2026-10-17T00:00:00.000Z',
      upstreamStopState: 'UNKNOWN',
      costSettlementState: 'UNKNOWN'
    }
  }
  it('separates closure from original result, upstream stop and money', () => {
    expect(enterpriseChatSnapshotSchema.safeParse(closed).success).toBe(true)
    for (const state of ['UNCONFIRMED', 'REJECTED'])
      expect(
        enterpriseChatSnapshotSchema.safeParse({
          ...closed,
          closure: { ...closed.closure, state, closedAt: null }
        }).success
      ).toBe(true)
  })
  it.each([
    { phase: 'UNKNOWN' },
    { nativeTurnId: null },
    { runtimeQualified: true },
    ...[
      { closedAt: null },
      { state: 'UNCONFIRMED' },
      { upstreamStopState: 'STOPPED' },
      { costSettlementState: 'SETTLED' },
      { activityEvidence: {} },
      { signature: 'secret' },
      { apiKey: 'secret' }
    ].map((change) => ({ closure: { ...closed.closure, ...change } }))
  ])('refuses false closure or private metadata %j', (change) => {
    expect(enterpriseChatSnapshotSchema.safeParse({ ...closed, ...change }).success).toBe(false)
  })
})
