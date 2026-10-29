import { describe, expect, it } from 'vitest'
import {
  desktopCredentialReplacementBodyHash,
  desktopCredentialReplacementInputSchema,
  desktopCredentialReplacementPayload,
  desktopCredentialReplacementReceiptSchema,
  desktopReplacementKeyBodyHash,
  desktopReplacementKeyChallengeSchema,
  desktopReplacementKeyInputSchema,
  desktopReplacementKeyPayload,
  requireDesktopCredentialReplacementReceipt,
  type DesktopCredentialReplacementIntent
} from './DesktopCredentialReplacementProof'

// Same fixed inputs and field order as the independent Java proof tests.
const id = '12345678-1234-1234-1234-123456789abc'
const renewal = {
  schemaVersion: 1 as const,
  operationId: id,
  taskId: id,
  generation: '1',
  preparationOperationId: id,
  executionInstanceId: id,
  expectedVersion: '3',
  expectedLeaseSequence: '1'
}
const key = {
  schemaVersion: 1 as const,
  operationId: id,
  taskId: id,
  generation: '1',
  replacementOperationId: id,
  executionInstanceId: id,
  expectedVersion: '3',
  expectedLeaseSequence: '2',
  action: 'ISSUE' as const
}
const challenge = {
  schemaVersion: 1 as const,
  method: 'POST' as const,
  challengeId: id,
  operationId: id,
  taskId: id,
  generation: '1',
  enterpriseId: id,
  sessionRef: id,
  executionInstanceId: id,
  keyFingerprint: 'a'.repeat(64),
  bodyHash: 'b'.repeat(64),
  nonce: 'c'.repeat(64),
  issuedAt: '2026-10-23T01:00:00Z',
  expiresAt: '2026-10-23T01:01:00Z'
}

describe('Main replacement business proof', () => {
  it('matches Java canonical input vectors and separates renewal, ISSUE and CLAIM', () => {
    expect(desktopCredentialReplacementBodyHash(renewal)).toBe(
      'd04c4de6b389acf634b08486c3166f6526f94b4849a7bf118a7c074810ce698e'
    )
    expect(desktopReplacementKeyBodyHash(key)).toBe(
      '94bebef1b0255a471ffecf312b669a9c615f1e7a4f08e9966bce4910e9465575'
    )
    expect(desktopReplacementKeyBodyHash({ ...key, action: 'CLAIM' })).not.toBe(
      desktopReplacementKeyBodyHash(key)
    )
    const path = `/desktop/ai/tasks/${id}/generations/1/credential-replacement`
    expect(
      desktopCredentialReplacementPayload({
        ...challenge,
        path,
        profile: 'DESKTOP_CREDENTIAL_REPLACEMENT_V1'
      }).toString('ascii')
    ).toBe(
      `DESKTOP_CREDENTIAL_REPLACEMENT_V1\nPOST\n${path}\n${'b'.repeat(64)}\n${'c'.repeat(64)}\n2026-10-23T01:00:00Z\n2026-10-23T01:01:00Z\n${id}\n${id}\n${id}\n${'a'.repeat(64)}\n${id}\n${id}\n`
    )
    for (const action of ['ISSUE', 'CLAIM'] as const) {
      const keyPath = `/desktop/ai/tasks/${id}/generations/1/replacement-key:${action.toLowerCase()}`
      expect(
        desktopReplacementKeyPayload({
          ...challenge,
          action,
          path: keyPath,
          profile: `DESKTOP_REPLACEMENT_KEY_${action}_V1`
        }).toString('ascii')
      ).toBe(
        `DESKTOP_REPLACEMENT_KEY_${action}_V1\nPOST\n${keyPath}\n${'b'.repeat(64)}\n${'c'.repeat(64)}\n2026-10-23T01:00:00Z\n2026-10-23T01:01:00Z\n${id}\n${id}\n${id}\n${'a'.repeat(64)}\n${id}\n${id}\n`
      )
    }
  })

  it.each([null, '0', '01', '-1', '1e2', ' 1', '9223372036854775808', '99999999999999999999'])(
    'rejects invalid lease sequence %s without throwing from safeParse',
    (sequence) => {
      const input = Object.fromEntries(
        Object.entries(renewal).filter(
          ([name]) => !['schemaVersion', 'executionInstanceId'].includes(name)
        )
      )
      expect(
        desktopCredentialReplacementInputSchema.safeParse({
          ...input,
          expectedLeaseSequence: sequence
        }).success
      ).toBe(false)
      const keyInput = Object.fromEntries(
        Object.entries(key).filter(
          ([name]) => !['schemaVersion', 'executionInstanceId'].includes(name)
        )
      )
      expect(
        desktopReplacementKeyInputSchema.safeParse({ ...keyInput, expectedLeaseSequence: sequence })
          .success
      ).toBe(false)
    }
  )

  it('rejects lease increment overflow while allowing the maximum sequence for independent key actions', () => {
    const input = Object.fromEntries(
      Object.entries(renewal).filter(
        ([name]) => !['schemaVersion', 'executionInstanceId'].includes(name)
      )
    )
    expect(
      desktopCredentialReplacementInputSchema.safeParse({
        ...input,
        expectedLeaseSequence: '9223372036854775807'
      }).success
    ).toBe(false)
    const keyInput = Object.fromEntries(
      Object.entries(key).filter(
        ([name]) => !['schemaVersion', 'executionInstanceId'].includes(name)
      )
    )
    expect(
      desktopReplacementKeyInputSchema.safeParse({
        ...keyInput,
        expectedLeaseSequence: '9223372036854775807'
      }).success
    ).toBe(true)
  })

  it.each([
    { profile: 'DESKTOP_REPLACEMENT_KEY_CLAIM_V1' },
    { path: `/desktop/ai/tasks/${id}/generations/1/replacement-key:claim` },
    { key: 'unexpected-material' },
    { executionAuthorized: true }
  ])('rejects a changed profile, path or extra material in a challenge: %j', (change) => {
    expect(
      desktopReplacementKeyChallengeSchema.safeParse({
        ...challenge,
        action: 'ISSUE',
        profile: 'DESKTOP_REPLACEMENT_KEY_ISSUE_V1',
        path: `/desktop/ai/tasks/${id}/generations/1/replacement-key:issue`,
        ...change
      }).success
    ).toBe(false)
  })

  it('binds an immutable refusal to the original operation and preparation without granting authority', () => {
    const result = desktopCredentialReplacementReceiptSchema.parse({
      ...renewal,
      profile: 'DESKTOP_CREDENTIAL_REPLACEMENT_V1',
      enterpriseId: id,
      sessionRef: id,
      bodyHash: desktopCredentialReplacementBodyHash(renewal),
      createdAt: challenge.issuedAt,
      executionAuthorized: false,
      adoptionState: 'UNCONFIRMED',
      oldKeyRevocationState: 'NOT_REQUESTED',
      state: 'REJECTED',
      errorCode: 'TASK_VERSION_CONFLICT',
      httpStatus: 409
    })
    expect(() => requireDesktopCredentialReplacementReceipt(result, renewal, id)).not.toThrow()
    expect(() =>
      requireDesktopCredentialReplacementReceipt(
        result,
        { ...renewal, preparationOperationId: '12345678-1234-1234-1234-123456789abd' },
        id
      )
    ).toThrow()
    expect(
      desktopCredentialReplacementReceiptSchema.safeParse({ ...result, executionAuthorized: true })
        .success
    ).toBe(false)
    expect(
      desktopCredentialReplacementReceiptSchema.safeParse({ ...result, key: 'unexpected-material' })
        .success
    ).toBe(false)
  })

  it('rejects a non-consecutive or malformed accepted lease without coercion', () => {
    const base = {
      ...renewal,
      profile: 'DESKTOP_CREDENTIAL_REPLACEMENT_V1',
      enterpriseId: id,
      sessionRef: id,
      bodyHash: desktopCredentialReplacementBodyHash(renewal as DesktopCredentialReplacementIntent),
      createdAt: challenge.issuedAt,
      executionAuthorized: false,
      adoptionState: 'UNCONFIRMED',
      oldKeyRevocationState: 'NOT_REQUESTED',
      state: 'ACCEPTED',
      errorCode: null,
      httpStatus: 200,
      credential: {
        id,
        deliveryId: id,
        replacesCredentialId: '12345678-1234-1234-1234-123456789abd',
        preparedState: 'ISSUING'
      },
      lease: { id, sequenceBefore: '1', sequenceAfter: '2', expiresAt: challenge.expiresAt }
    }
    expect(desktopCredentialReplacementReceiptSchema.safeParse(base).success).toBe(true)
    for (const sequenceAfter of ['3', '1e2', '9223372036854775808']) {
      expect(
        desktopCredentialReplacementReceiptSchema.safeParse({
          ...base,
          lease: { ...base.lease, sequenceAfter }
        }).success
      ).toBe(false)
    }
  })
})
