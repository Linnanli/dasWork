import { generateKeyPairSync, sign, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  desktopGenerationBodyHash,
  desktopGenerationIntentSchema,
  desktopGenerationPayload,
  desktopGenerationReceiptSchema,
  type DesktopGenerationIntent
} from './DesktopGenerationProof'

const id = '00000000-0000-4000-8000-000000000001'
const intent: DesktopGenerationIntent = {
  schemaVersion: 1,
  operationId: id,
  taskId: id,
  expectedVersion: '1',
  executionInstanceId: id,
  nativeThreadId: 'thread.1',
  contextMode: 'REUSE',
  resumeFromGeneration: null,
  selection: {
    modelId: '2',
    revision: '3',
    priceRevision: '4',
    policyEpoch: '5',
    catalogVersion: '6',
    capabilityDigest: 'a'.repeat(64)
  }
}
describe('generation signature boundaries', () => {
  it('has fixed language independent canonical vectors for explicit and absent model choice', () => {
    expect(desktopGenerationBodyHash(intent)).toBe(
      'c6aef1dba9334b48463359a88373e8fe847843cd15436eafc8d0004a9f058d06'
    )
    expect(desktopGenerationBodyHash({ ...intent, selection: null })).toBe(
      'b3240c2635141c6fa138f7c1a47f49880842dab1f5808e10c330744c4a922143'
    )
    expect(
      desktopGenerationIntentSchema.safeParse({
        ...intent,
        expectedVersion: '9223372036854775807'
      }).success
    ).toBe(false)
    expect(
      desktopGenerationIntentSchema.safeParse({
        ...intent,
        expectedVersion: '01'
      }).success
    ).toBe(false)
    expect(desktopGenerationIntentSchema.safeParse({ ...intent, token: 'private' }).success).toBe(
      false
    )
  })
  it('signs Goal scope separately while retaining legacy ordinary hashes', () => {
    const goal = { ...intent, executionMode: 'GOAL' as const }
    expect(desktopGenerationBodyHash(goal)).not.toBe(desktopGenerationBodyHash(intent))
    expect(desktopGenerationBodyHash(goal)).toBe(
      'b04c56020915f823f6c0211e036b1426915c9a969c9decd5b8b11dedcdece778'
    )
    expect(desktopGenerationIntentSchema.parse(goal).executionMode).toBe('GOAL')
    for (const executionMode of ['TURN', 'goal', '', null])
      expect(desktopGenerationIntentSchema.safeParse({ ...intent, executionMode }).success).toBe(
        false
      )
  })
  it('covers the task specific path and each challenge byte with real Ed25519', () => {
    const pair = generateKeyPairSync('ed25519')
    const payload = desktopGenerationPayload({
      schemaVersion: 1,
      profile: 'DESKTOP_GENERATION_CREATE_V1',
      method: 'POST',
      path: `/desktop/ai/tasks/${id}/generations`,
      taskId: id,
      challengeId: id,
      operationId: id,
      executionInstanceId: id,
      enterpriseId: id,
      sessionRef: id,
      keyFingerprint: 'a'.repeat(64),
      bodyHash: desktopGenerationBodyHash(intent),
      nonce: 'b'.repeat(64),
      issuedAt: '2026-10-13T06:00:00Z',
      expiresAt: '2026-10-13T06:01:00Z'
    })
    const signature = sign(null, payload, pair.privateKey)
    expect(verify(null, payload, pair.publicKey, signature)).toBe(true)
    for (let index = 0; index < payload.length; index++) {
      const changed = Buffer.from(payload)
      changed[index] ^= 1
      expect(verify(null, changed, pair.publicKey, signature)).toBe(false)
    }
  })
  it('cannot turn a refusal into runtime qualification or accept inconsistent status', () => {
    const receipt = {
      schemaVersion: 1,
      profile: 'DESKTOP_GENERATION_CREATE_V1',
      operationId: id,
      taskId: id,
      enterpriseId: id,
      sessionRef: id,
      executionInstanceId: id,
      version: '1',
      expectedVersion: '1',
      nativeThreadId: 'thread.1',
      bodyHash: desktopGenerationBodyHash(intent),
      state: 'REJECTED',
      errorCode: 'RUNTIME_NOT_QUALIFIED',
      httpStatus: 409,
      createdAt: '2026-10-13T06:00:01Z',
      runtimeQualified: false,
      executionAuthorized: false
    }
    expect(desktopGenerationReceiptSchema.safeParse(receipt).success).toBe(true)
    for (const extra of [
      { state: 'PREPARED' },
      { runtimeQualified: true },
      { executionAuthorized: true },
      { httpStatus: 503 },
      { credential: 'private' }
    ])
      expect(desktopGenerationReceiptSchema.safeParse({ ...receipt, ...extra }).success).toBe(false)
  })
  it('accepts only complete bounded preparation metadata with a task version CAS and no execution grant', () => {
    const receipt = {
      schemaVersion: 1,
      profile: 'DESKTOP_GENERATION_CREATE_V1',
      operationId: id,
      taskId: id,
      enterpriseId: id,
      sessionRef: id,
      executionInstanceId: id,
      version: '2',
      expectedVersion: '1',
      nativeThreadId: 'thread.1',
      bodyHash: desktopGenerationBodyHash(intent),
      state: 'PREPARED',
      errorCode: null,
      httpStatus: 200,
      createdAt: '2026-10-14T06:00:01Z',
      runtimeQualified: false,
      executionAuthorized: false,
      preparation: {
        generation: '1',
        bindingId: id,
        credentialId: id,
        credentialDeliveryId: id,
        credentialState: 'ISSUING',
        lease: {
          id,
          sequence: '1',
          issuedAt: '2026-10-14T06:00:00Z',
          expiresAt: '2026-10-14T06:05:00Z'
        }
      }
    }
    expect(desktopGenerationReceiptSchema.safeParse(receipt).success).toBe(true)
    const later = {
      ...receipt,
      preparation: {
        ...receipt.preparation,
        generation: '2',
        predecessorClosureOperationId: id
      }
    }
    expect(desktopGenerationReceiptSchema.safeParse(later).success).toBe(true)
    for (const preparation of [
      { ...receipt.preparation, generation: '2' },
      { ...receipt.preparation, predecessorClosureOperationId: id },
      { ...later.preparation, generation: '01' },
      { ...later.preparation, generation: '9223372036854775807' },
      { ...later.preparation, predecessorClosureOperationId: null }
    ])
      expect(desktopGenerationReceiptSchema.safeParse({ ...receipt, preparation }).success).toBe(
        false
      )
    for (const extra of [
      { version: '1' },
      { version: '3' },
      { state: 'RUNNING' },
      { runtimeQualified: true },
      { executionAuthorized: true },
      { httpStatus: 409 },
      { errorCode: 'RUNTIME_NOT_QUALIFIED' },
      { preparation: undefined },
      { preparation: { ...receipt.preparation, credentialState: 'ACTIVE' } },
      { preparation: { ...receipt.preparation, nativeKey: 'private' } },
      {
        preparation: {
          ...receipt.preparation,
          lease: {
            ...receipt.preparation.lease,
            expiresAt: '2026-10-14T06:06:00Z'
          }
        }
      }
    ])
      expect(desktopGenerationReceiptSchema.safeParse({ ...receipt, ...extra }).success).toBe(false)
  })
})
