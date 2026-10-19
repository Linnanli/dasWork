import { describe, expect, it } from 'vitest'
import {
  desktopCredentialBodyHash,
  desktopCredentialIntentSchema
} from './EnterpriseDesktopCredentialProof'

describe('cross-language original credential intent', () => {
  const input = {
    schemaVersion: 1 as const,
    operationId: '00000000-0000-0000-0000-000000000001',
    taskId: '00000000-0000-0000-0000-000000000002',
    expectedVersion: '2',
    executionInstanceId: '00000000-0000-0000-0000-000000000003',
    preparationOperationId: '00000000-0000-0000-0000-000000000004',
    action: 'ISSUE' as const
  }
  it('matches the fixed V038 Java/PG canonical vector and separates claim from issue', () => {
    expect(desktopCredentialBodyHash(input)).toBe(
      '0286c57aa0a8cf57d881c6ae47fc6d5345a5bbf4c04d93d03627ecbdd5e71de7'
    )
    expect(desktopCredentialBodyHash({ ...input, action: 'CLAIM' })).not.toBe(
      desktopCredentialBodyHash(input)
    )
    expect(desktopCredentialBodyHash({ ...input, preparationOperationId: input.taskId })).not.toBe(
      desktopCredentialBodyHash(input)
    )
  })
  it('rejects extra authority, noncanonical versions, unsupported actions and uppercase UUIDs', () => {
    for (const changed of [
      { expectedVersion: '02' },
      { expectedVersion: '9223372036854775808' },
      { taskId: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA' },
      { action: 'RETRY' },
      { key: 'private' }
    ])
      expect(desktopCredentialIntentSchema.safeParse({ ...input, ...changed }).success).toBe(false)
  })
})
