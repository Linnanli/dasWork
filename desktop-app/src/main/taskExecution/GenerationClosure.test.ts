import { describe, it, expect } from 'vitest'
import {
  generationClosureIntentSchema,
  generationClosureBodyHash,
  generationClosurePayload,
  generationClosurePath
} from './GenerationClosure'
const vector = {
  schemaVersion: 1,
  operationId: '00000000-0000-4000-8000-000000000001',
  taskId: '00000000-0000-4000-8000-000000000001',
  generation: '1',
  expectedVersion: '3',
  preparationOperationId: '00000000-0000-4000-8000-000000000001',
  lifecycleOperationId: '00000000-0000-4000-8000-000000000001',
  executionInstanceId: '00000000-0000-4000-8000-000000000001',
  nativeThreadId: 'thread',
  nativeTurnId: 'turn',
  nativeResult: 'COMPLETED',
  activityEvidence: {
    schemaVersion: 1,
    profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED',
    itemCount: 2,
    observedItemCount: 1,
    digest: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  }
} as const
describe('original generation closure canonical contract', () => {
  it('binds complete original activity and version with fixed Java-compatible ASCII order and signature domain', () => {
    expect(generationClosureBodyHash(vector)).toBe(
      '952d190789537c3c5448efe52d02e942f6209ce6c83190eeef2bf410cc290d17'
    )
    expect(
      generationClosureBodyHash(
        Object.fromEntries(Object.entries(vector).reverse()) as typeof vector
      )
    ).toBe('952d190789537c3c5448efe52d02e942f6209ce6c83190eeef2bf410cc290d17')
    for (const change of [
      { expectedVersion: '4' },
      { lifecycleOperationId: '00000000-0000-4000-8000-000000000002' },
      { activityEvidence: { ...vector.activityEvidence, digest: 'b'.repeat(64) } }
    ])
      expect(generationClosureBodyHash({ ...vector, ...change })).not.toBe(
        '952d190789537c3c5448efe52d02e942f6209ce6c83190eeef2bf410cc290d17'
      )
    const challenge = {
      schemaVersion: 1,
      profile: 'DESKTOP_GENERATION_CLOSURE_V1',
      method: 'POST',
      path: generationClosurePath(vector.taskId, '1'),
      enterpriseId: vector.taskId,
      keyFingerprint: 'a'.repeat(64),
      challengeId: vector.taskId,
      operationId: vector.operationId,
      taskId: vector.taskId,
      generation: '1',
      sessionRef: vector.taskId,
      executionInstanceId: vector.taskId,
      bodyHash: 'b'.repeat(64),
      nonce: 'c'.repeat(64),
      issuedAt: '2026-10-17T00:00:00.000Z',
      expiresAt: '2026-10-17T00:01:00.000Z'
    } as const
    expect(generationClosurePayload(challenge).toString('ascii')).toBe(
      [
        challenge.profile,
        'POST',
        challenge.path,
        challenge.bodyHash,
        challenge.nonce,
        challenge.issuedAt,
        challenge.expiresAt,
        challenge.enterpriseId,
        challenge.sessionRef,
        challenge.executionInstanceId,
        challenge.keyFingerprint,
        challenge.challengeId,
        challenge.operationId,
        ''
      ].join('\n')
    )
  })
  it.each([
    { expectedVersion: '9223372036854775807' },
    { expectedVersion: '03' },
    { generation: '0' },
    { nativeResult: 'UNKNOWN' },
    { activityEvidence: null },
    ...[
      { itemCount: 0 },
      { itemCount: 4097 },
      { observedItemCount: 3 },
      { nativeTurnId: 'other' },
      { nativeResult: 'FAILED' },
      { content: 'private' }
    ].map((change) => ({ activityEvidence: { ...vector.activityEvidence, ...change } }))
  ])('refuses absent, false, unknown or unbounded original evidence %j', (change) => {
    expect(generationClosureIntentSchema.safeParse({ ...vector, ...change }).success).toBe(false)
  })
})

it('binds the workbench activity profile to the same Java and PG canonical hash', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const input = generationClosureIntentSchema.parse({
    schemaVersion: 1,
    operationId: id,
    taskId: id,
    generation: '1',
    expectedVersion: '3',
    preparationOperationId: id,
    lifecycleOperationId: id,
    executionInstanceId: id,
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED',
    activityEvidence: {
      schemaVersion: 2,
      profile: 'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2',
      nativeThreadId: 'thread',
      nativeTurnId: 'turn',
      nativeResult: 'COMPLETED',
      itemCount: 2,
      observedItemCount: 1,
      digest: 'a'.repeat(64)
    }
  })
  expect(generationClosureBodyHash(input)).toBe(
    'dcfc39665aafd8280dbade42df36724a5f5ffa71da2377a05b028a706e534032'
  )
  expect(
    generationClosureIntentSchema.safeParse({
      ...input,
      activityEvidence: { ...input.activityEvidence, schemaVersion: 1 }
    }).success
  ).toBe(false)
})

it('binds V3 current terminal without introducing an old snapshot or fake digest', () => {
  const activityEvidence = {
    schemaVersion: 3 as const,
    profile: 'MAIN_NATIVE_EXECUTION_TERMINAL_V3' as const,
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED' as const
  }
  const input = { ...vector, activityEvidence }
  expect(generationClosureBodyHash(input)).toBe(
    '3431ba4b05602b3ea13efc161b25c14c479f18c28e66de5b924d619e02e35d89'
  )
  for (const change of [{ itemCount: 0 }, { digest: 'a'.repeat(64) }, { schemaVersion: 2 }])
    expect(
      generationClosureIntentSchema.safeParse({
        ...input,
        activityEvidence: { ...activityEvidence, ...change }
      }).success
    ).toBe(false)
})
