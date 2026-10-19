import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  nativeChatStartSchema,
  nativeChatWorkflowSchema,
  nativeChatTextHash,
  nativeChatStopRequestSchema,
  nativeChatStopIntentSchema,
  nativeChatContinuationSchema,
  nativeChatWorkflows,
  nativeChatBootstrapForPreparation
} from './EnterpriseNativeChatWorkflow'

describe('Main business chat input boundary', () => {
  it.each(['model', 'provider', 'apiKey', 'nativeTurnId', 'runtimeQualified'])(
    'refuses injected %s instead of accepting runtime authority',
    (field) => {
      expect(
        nativeChatStartSchema.safeParse({
          requestId: randomUUID(),
          text: 'hello',
          [field]: 'injected'
        }).success
      ).toBe(false)
    }
  )
  it('rejects blank and excessive text before an operation can be reserved', () => {
    for (const text of ['', '  \n\t', 'a'.repeat(256_001)])
      expect(nativeChatStartSchema.safeParse({ requestId: randomUUID(), text }).success).toBe(false)
  })
  it('requires each original step to be distinct and journals only a digest of exact input', () => {
    const requestId = randomUUID()
    expect(
      nativeChatWorkflowSchema.safeParse({
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_CHAT_WORKFLOW_V1',
        requestId,
        sessionRef: randomUUID(),
        textHash: nativeChatTextHash('original text'),
        preparationOperationId: randomUUID(),
        issueOperationId: randomUUID(),
        claimOperationId: requestId,
        turnOperationId: randomUUID()
      }).success
    ).toBe(false)
    expect(nativeChatTextHash('hello')).not.toBe(nativeChatTextHash('hello '))
  })
  it('accepts stop business identifiers only, without caller-provided cleanup, native or cancellation authority', () => {
    const request = { requestId: randomUUID(), workflowRequestId: randomUUID() }
    for (const field of ['cleanupOperationId', 'nativeTurnId', 'taskId', 'upstreamStopState'])
      expect(
        nativeChatStopRequestSchema.safeParse({ ...request, [field]: 'injected' }).success
      ).toBe(false)
    expect(
      nativeChatStopIntentSchema.safeParse({
        ...request,
        schemaVersion: 1,
        profile: 'MAIN_NATIVE_CHAT_STOP_V1',
        cleanupOperationId: request.requestId,
        sessionRef: randomUUID(),
        requestedAt: new Date().toISOString()
      }).success
    ).toBe(false)
  })
  it('requires a distinct follow-up reservation and a bounded prior generation/version without accepting message bodies', () => {
    const original = nativeChatWorkflowSchema.parse({
      schemaVersion: 1,
      profile: 'MAIN_NATIVE_CHAT_WORKFLOW_V1',
      requestId: randomUUID(),
      sessionRef: randomUUID(),
      textHash: nativeChatTextHash('follow-up'),
      preparationOperationId: randomUUID(),
      issueOperationId: randomUUID(),
      claimOperationId: randomUUID(),
      turnOperationId: randomUUID()
    })
    const continuation = {
      workflow: original,
      predecessor: {
        workflowRequestId: randomUUID(),
        generation: '1',
        closureOperationId: randomUUID(),
        taskVersion: '4'
      }
    }
    expect(nativeChatContinuationSchema.parse(continuation)).toEqual(continuation)
    for (const field of ['text', 'apiKey', 'nativeThreadId'])
      expect(
        nativeChatContinuationSchema.safeParse({ ...continuation, [field]: 'unexpected' }).success
      ).toBe(false)
    for (const generation of ['0', '-1', '01', '9223372036854775807', '9223372036854775808'])
      expect(
        nativeChatContinuationSchema.safeParse({
          ...continuation,
          predecessor: { ...continuation.predecessor, generation }
        }).success
      ).toBe(false)
    expect(
      nativeChatContinuationSchema.safeParse({
        ...continuation,
        predecessor: { ...continuation.predecessor, closureOperationId: original.issueOperationId }
      }).success
    ).toBe(false)
    expect(nativeChatWorkflows({ chatWorkflow: original })).toEqual([original])
    // An unknown preparation never falls back to the first generation's credentials.
    expect(
      nativeChatBootstrapForPreparation({ chatWorkflow: original }, randomUUID())
    ).toBeUndefined()
  })
})
