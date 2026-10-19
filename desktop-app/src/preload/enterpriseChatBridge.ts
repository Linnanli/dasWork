import {
  enterpriseWorkspaceSelectSchema,
  enterpriseWorkspaceSelectResultSchema,
  enterpriseChatListResultSchema,
  enterpriseChatHistoryResultSchema,
  enterpriseChatContinueSchema,
  enterpriseChatRecoveryResultSchema
} from '../shared/enterpriseChatApi'
import type { ZodType } from 'zod'
import {
  enterpriseChatChannels,
  enterpriseChatStartSchema,
  enterpriseChatReadSchema,
  enterpriseChatStopSchema,
  enterpriseChatAttachSchema,
  enterpriseChatPortMessageSchema,
  enterpriseChatResultSchema,
  type DesktopEnterpriseChatApi,
  type EnterpriseChatResult,
  type EnterpriseChatError
} from '../shared/enterpriseChatApi'

export function createEnterpriseChatBridge(dependencies: {
  invoke(channel: string, payload: unknown): Promise<unknown>
  createMessageChannel(): MessageChannel
  createStreamId(): string
  postAttach(payload: unknown, port: MessagePort): void
}): DesktopEnterpriseChatApi {
  const request = async <T>(
    channel: string,
    schema: ZodType<T>,
    raw: T,
    workflowRequestId: string
  ): Promise<EnterpriseChatResult> => {
    const input = schema.safeParse(raw, { jitless: true })
    if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
    try {
      const result = enterpriseChatResultSchema.safeParse(
        await dependencies.invoke(channel, input.data),
        { jitless: true }
      )
      if (
        !result.success ||
        (result.data.ok && result.data.snapshot.requestId !== workflowRequestId)
      )
        return { ok: false, code: 'NATIVE_UNAVAILABLE' }
      return result.data
    } catch {
      return { ok: false, code: 'NATIVE_UNAVAILABLE' }
    }
  }
  return {
    selectWorkspace: async (raw) => {
      const input = enterpriseWorkspaceSelectSchema.safeParse(raw, { jitless: true })
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const result = enterpriseWorkspaceSelectResultSchema.safeParse(
          await dependencies.invoke(enterpriseChatChannels.selectWorkspace, input.data),
          { jitless: true }
        )
        if (
          !result.success ||
          (result.data.ok &&
            result.data.selection &&
            result.data.selection.mode !== input.data.mode)
        )
          return { ok: false, code: 'WORKSPACE_UNAVAILABLE' }
        return result.data
      } catch {
        return { ok: false, code: 'WORKSPACE_UNAVAILABLE' }
      }
    },
    list: async () => {
      try {
        const result = enterpriseChatListResultSchema.safeParse(
          await dependencies.invoke(enterpriseChatChannels.list, {}),
          { jitless: true }
        )
        return result.success ? result.data : { ok: false, code: 'NATIVE_UNAVAILABLE' }
      } catch {
        return { ok: false, code: 'NATIVE_UNAVAILABLE' }
      }
    },
    history: async (raw) => {
      const input = enterpriseChatReadSchema.safeParse(raw, { jitless: true })
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const result = enterpriseChatHistoryResultSchema.safeParse(
          await dependencies.invoke(enterpriseChatChannels.history, input.data),
          { jitless: true }
        )
        if (
          !result.success ||
          (result.data.ok &&
            !result.data.snapshots.some((entry) => entry.requestId === input.data.requestId))
        )
          return { ok: false, code: 'NATIVE_UNAVAILABLE' }
        return result.data
      } catch {
        return { ok: false, code: 'NATIVE_UNAVAILABLE' }
      }
    },
    continue: (input) =>
      request(
        enterpriseChatChannels.continue,
        enterpriseChatContinueSchema,
        input,
        input?.requestId
      ),
    recover: async (raw) => {
      const input = enterpriseChatReadSchema.safeParse(raw, { jitless: true })
      if (!input.success) return { ok: false, code: 'INVALID_REQUEST' }
      try {
        const result = enterpriseChatRecoveryResultSchema.safeParse(
          await dependencies.invoke(enterpriseChatChannels.recover, input.data),
          { jitless: true }
        )
        if (
          !result.success ||
          (result.data.ok && result.data.snapshot.requestId !== input.data.requestId)
        )
          return { ok: false, code: 'NATIVE_UNAVAILABLE' }
        return result.data
      } catch {
        return { ok: false, code: 'NATIVE_UNAVAILABLE' }
      }
    },
    start: (input) =>
      request(enterpriseChatChannels.start, enterpriseChatStartSchema, input, input?.requestId),
    read: (input) =>
      request(enterpriseChatChannels.read, enterpriseChatReadSchema, input, input?.requestId),
    stop: (input) =>
      request(
        enterpriseChatChannels.stop,
        enterpriseChatStopSchema,
        input,
        input?.workflowRequestId
      ),
    attach: (raw, callbacks) => {
      let closed = false,
        ready = false,
        lastSequence = 0,
        channel: MessageChannel | undefined
      const close = (): void => {
        if (closed) return
        closed = true
        if (channel) {
          channel.port1.onmessage = null
          channel.port1.onmessageerror = null
          channel.port1.close()
        }
      }
      const fail = (code: EnterpriseChatError): void => {
        if (closed) return
        close()
        try {
          callbacks.onUnavailable(code)
        } catch {
          /* The receiver cannot reopen a failed stream. */
        }
      }
      const business = enterpriseChatReadSchema
        .extend({ afterSequence: enterpriseChatAttachSchema.shape.afterSequence.optional() })
        .safeParse(raw, { jitless: true })
      if (!business.success) {
        fail('INVALID_REQUEST')
        return close
      }
      lastSequence = business.data.afterSequence ?? 0
      try {
        const input = enterpriseChatAttachSchema.parse(
          {
            ...business.data,
            afterSequence: lastSequence,
            streamId: dependencies.createStreamId()
          },
          { jitless: true }
        )
        channel = dependencies.createMessageChannel()
        channel.port1.onmessage = (event): void => {
          if (closed) return
          const parsed = enterpriseChatPortMessageSchema.safeParse(event.data, { jitless: true })
          if (!parsed.success) {
            fail('STREAM_UNAVAILABLE')
            return
          }
          const message = parsed.data
          if (message.type === 'unavailable') {
            fail(message.code)
            return
          }
          if (message.type === 'ready') {
            if (
              ready ||
              message.requestId !== input.requestId ||
              message.lastSequence < lastSequence
            ) {
              fail('STREAM_UNAVAILABLE')
              return
            }
            ready = true
            if (message.terminal && message.lastSequence === lastSequence) close()
            return
          }
          const envelope = message.envelope
          if (!ready || envelope.runId !== input.requestId) {
            fail('STREAM_UNAVAILABLE')
            return
          }
          if (envelope.sequence <= lastSequence) return
          if (envelope.sequence !== lastSequence + 1) {
            fail('STREAM_UNAVAILABLE')
            return
          }
          lastSequence = envelope.sequence
          try {
            callbacks.onEvent(envelope)
          } catch {
            fail('STREAM_UNAVAILABLE')
            return
          }
          if (['finish', 'aborted', 'error'].includes(envelope.event.type)) close()
        }
        channel.port1.onmessageerror = (): void => fail('STREAM_UNAVAILABLE')
        channel.port1.start()
        dependencies.postAttach(input, channel.port2)
      } catch {
        channel?.port2.close()
        fail('STREAM_UNAVAILABLE')
      }
      return close
    }
  }
}
