import { describe, expect, it } from 'vitest'
import {
  desktopCredentialCleanupBodyHash,
  desktopCredentialCleanupIntentSchema,
  desktopCredentialCleanupReceiptSchema
} from './EnterpriseDesktopCredentialCleanupProof'

describe('fixed original cleanup contract', () => {
  const intent = {
    schemaVersion: 1 as const,
    operationId: '00000000-0000-0000-0000-000000000001',
    taskId: '00000000-0000-0000-0000-000000000002',
    executionInstanceId: '00000000-0000-0000-0000-000000000003',
    credentialOperationId: '00000000-0000-0000-0000-000000000004'
  }
  it('matches the V039 Java/PG canonical vector and fixes the source operation', () => {
    expect(desktopCredentialCleanupBodyHash(intent)).toBe(
      '767c1f31aeef6a1f5d0a761c9a45ed865b408390e081eabb1c9ceae0e8fa81fc'
    )
    expect(
      desktopCredentialCleanupBodyHash({ ...intent, credentialOperationId: intent.operationId })
    ).not.toBe(desktopCredentialCleanupBodyHash(intent))
    for (const changed of [
      { credentialId: intent.taskId },
      { deliveryId: intent.taskId },
      { key: 'private' },
      { action: 'CLAIM' },
      { taskId: intent.taskId.toUpperCase().replace('0000', 'AAAA') }
    ])
      expect(
        desktopCredentialCleanupIntentSchema.safeParse({ ...intent, ...changed }).success
      ).toBe(false)
  })
  it('accepts only terminal enterprise revocation and never equates it with execution permission', () => {
    const receipt = {
      ...intent,
      profile: 'DESKTOP_CREDENTIAL_CLEANUP_V1',
      enterpriseId: intent.taskId,
      sessionRef: intent.taskId,
      bodyHash: desktopCredentialCleanupBodyHash(intent),
      createdAt: '2026-10-14T00:00:00Z',
      executionAuthorized: false,
      state: 'ACCEPTED',
      errorCode: null,
      httpStatus: 200,
      credential: {
        id: intent.taskId,
        deliveryId: intent.taskId,
        state: 'REVOKED',
        version: '1',
        cleanupState: 'PENDING'
      }
    }
    expect(desktopCredentialCleanupReceiptSchema.safeParse(receipt).success).toBe(true)
    for (const changed of [
      { state: 'ACTIVE' },
      { cleanupState: 'NOT_REQUESTED' },
      { version: '01' },
      { key: 'private' }
    ])
      expect(
        desktopCredentialCleanupReceiptSchema.safeParse({
          ...receipt,
          credential: { ...receipt.credential, ...changed }
        }).success
      ).toBe(false)
    expect(
      desktopCredentialCleanupReceiptSchema.safeParse({ ...receipt, executionAuthorized: true })
        .success
    ).toBe(false)
  })
})
