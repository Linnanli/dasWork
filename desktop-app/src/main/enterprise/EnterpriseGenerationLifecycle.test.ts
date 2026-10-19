import { describe, expect, it } from 'vitest'
import {
  generationLifecycleBodyHash,
  generationLifecycleIntentSchema,
  generationLifecyclePayload,
  generationLifecyclePath
} from './EnterpriseGenerationLifecycle'

describe('Java V056 lifecycle canonical contract', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const stop = {
    schemaVersion: 1 as const,
    operationId: id,
    taskId: id,
    generation: '1',
    preparationOperationId: id,
    executionInstanceId: id,
    nativeThreadId: 'thread',
    nativeTurnId: null,
    action: 'STOP' as const,
    nativeResult: null
  }
  it('matches Java canonical property order, nulls and newline payload, including a terminal result', () => {
    expect(generationLifecycleBodyHash(stop)).toBe(
      '9af25ae503e64c2f08c45afebd59a5c1666843cb0bb829215cd12e556ddbdea4'
    )
    expect(
      generationLifecycleBodyHash({
        ...stop,
        nativeTurnId: 'turn',
        action: 'NATIVE_TERMINAL',
        nativeResult: 'COMPLETED'
      })
    ).toBe('25d25cf186df04057be2a912a44ae389ad537e1be31ed8cad6d0156efb12d60c')
    const path = generationLifecyclePath(id, '1')
    expect(
      generationLifecyclePayload({
        schemaVersion: 1,
        profile: 'DESKTOP_GENERATION_LIFECYCLE_V1',
        method: 'POST',
        path,
        enterpriseId: id,
        keyFingerprint: 'a'.repeat(64),
        challengeId: id,
        operationId: id,
        taskId: id,
        generation: '1',
        sessionRef: id,
        executionInstanceId: id,
        bodyHash: 'b'.repeat(64),
        nonce: 'c'.repeat(64),
        issuedAt: '2026-10-17T00:00:00Z',
        expiresAt: '2026-10-17T00:01:00Z'
      }).toString('ascii')
    ).toBe(
      [
        'DESKTOP_GENERATION_LIFECYCLE_V1',
        'POST',
        path,
        'b'.repeat(64),
        'c'.repeat(64),
        '2026-10-17T00:00:00Z',
        '2026-10-17T00:01:00Z',
        id,
        id,
        id,
        'a'.repeat(64),
        id,
        id,
        ''
      ].join('\n')
    )
  })
  it('rejects invented terminal results, invalid native IDs and overflows before signing', () => {
    for (const change of [
      { action: 'NATIVE_TERMINAL' },
      { nativeResult: 'COMPLETED' },
      { nativeThreadId: 'thread\n' },
      { nativeTurnId: 'turn', action: 'NATIVE_TERMINAL', nativeResult: 'CLOSED' },
      { generation: '01' },
      { generation: '9223372036854775808' },
      { key: 'secret' }
    ])
      expect(generationLifecycleIntentSchema.safeParse({ ...stop, ...change }).success).toBe(false)
  })
})
