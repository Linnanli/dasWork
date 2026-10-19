import type { UIMessageChunk } from 'ai'
import {
  enterpriseChatReadSchema,
  enterpriseChatStartSchema,
  enterpriseChatContinueSchema,
  enterpriseChatResultSchema,
  enterpriseChatRecoveryResultSchema,
  enterpriseChatSnapshotSchema,
  type DesktopEnterpriseChatApi,
  type EnterpriseChatSnapshot,
  type EnterpriseChatError
} from '../../../shared/enterpriseChatApi'
import {
  codexChatStreamEnvelopeSchema,
  type CodexChatStreamEnvelope
} from '../../../shared/codexIpcApi'
import {
  ConversationTranscriptController,
  type ConversationTranscriptSnapshot
} from '../runtime/ConversationTranscriptController'

export type EnterpriseConversationSnapshot = {
  readonly requestId: string
  /** A start acknowledgement only reserves the original workflow; it is not execution success. */
  readonly submission: 'UNSUBMITTED' | 'PENDING' | 'RESERVED' | 'UNCERTAIN' | 'EXISTING'
  readonly business: EnterpriseChatSnapshot | null
  readonly originalText: string | null
  readonly replay: 'UNREAD' | 'AVAILABLE' | 'UNAVAILABLE'
  readonly connection: 'DETACHED' | 'CONNECTING' | 'ATTACHED' | 'CLOSED' | 'UNAVAILABLE'
  readonly transcript: ConversationTranscriptSnapshot
  readonly error: EnterpriseChatError | null
  readonly stopping: boolean
}

const emptyTranscript: ConversationTranscriptSnapshot = {
  messages: [],
  status: 'ready',
  version: 0
}
const unknownStream = {
  code: 'unknown-recovery' as const,
  message: '原调用的消息连接未完成，请核对原调用状态。'
}
const isAuthError = (code: EnterpriseChatError): boolean =>
  code === 'AUTH_CHANGED' || code === 'AUTH_UNAVAILABLE' || code === 'OWNER_UNAVAILABLE'

/**
 * One original business workflow, using the existing native transcript parser.
 * This adapter has no raw RPC, model configuration, credential or execution recovery surface.
 */
export class EnterpriseChatConversation {
  private state: EnterpriseConversationSnapshot
  private readonly listeners = new Set<() => void>()
  private unsubscribeTranscript: (() => void) | undefined
  private detachStream: (() => void) | undefined
  private closeStream: (() => void) | undefined
  private connectionVersion = 0
  private statusVersion = 0
  private connecting: Promise<boolean> | undefined
  private reading: Promise<boolean> | undefined
  private stopRequest: { requestId: string; result: Promise<boolean> } | undefined
  private disposed = false

  constructor(
    readonly requestId: string,
    private readonly api: DesktopEnterpriseChatApi,
    mode: 'new' | 'existing',
    private readonly createId: () => string = () => crypto.randomUUID(),
    private readonly predecessor?: Pick<EnterpriseChatSnapshot, 'requestId' | 'clientTaskId'>,
    existingSnapshot?: EnterpriseChatSnapshot
  ) {
    enterpriseChatReadSchema.parse({ requestId })
    if (predecessor) {
      enterpriseChatContinueSchema.parse({
        requestId,
        workflowRequestId: predecessor.requestId,
        text: 'validation'
      })
      if (mode !== 'new') throw new Error('Only explicit new input can continue a workflow')
    }
    if (existingSnapshot && (mode !== 'existing' || existingSnapshot.requestId !== requestId))
      throw new Error('Existing workflow metadata mismatch')
    this.state = {
      requestId,
      submission: mode === 'new' ? 'UNSUBMITTED' : 'EXISTING',
      business: existingSnapshot ? enterpriseChatSnapshotSchema.parse(existingSnapshot) : null,
      originalText: null,
      replay: 'UNREAD',
      connection: 'DETACHED',
      transcript: emptyTranscript,
      error: null,
      stopping: false
    }
  }

  getSnapshot = (): EnterpriseConversationSnapshot => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** At most one start submission, including a lost acknowledgement. Never resubmit on reconnect. */
  async start(text: string, workspaceSelectionId?: string): Promise<boolean> {
    if (this.disposed || this.state.submission !== 'UNSUBMITTED') return false
    if (this.predecessor && workspaceSelectionId) return false
    const input = enterpriseChatStartSchema.safeParse({
      requestId: this.requestId,
      text,
      ...(workspaceSelectionId ? { workspaceSelectionId } : {})
    })
    if (!input.success) {
      this.update({ error: 'INVALID_REQUEST' })
      return false
    }
    this.update({ submission: 'PENDING', originalText: text, error: null })
    const version = ++this.statusVersion
    try {
      const result = enterpriseChatResultSchema.parse(
        await (this.predecessor
          ? this.api.continue({ ...input.data, workflowRequestId: this.predecessor.requestId })
          : this.api.start(input.data))
      )
      if (this.disposed) return false
      if (version !== this.statusVersion) {
        if (this.getSnapshot().submission === 'PENDING') this.update({ submission: 'UNCERTAIN' })
        return false
      }
      if (!result.ok) {
        this.update({ submission: 'UNCERTAIN' })
        this.fail(result.code)
        return false
      }
      this.checkRoot(result.snapshot)
      this.update({ submission: 'RESERVED', business: result.snapshot })
      // This is a read and original journal attachment, never another execution request.
      await this.reconnect()
      return !this.disposed
    } catch {
      if (!this.disposed && version === this.statusVersion) {
        this.update({ submission: 'UNCERTAIN' })
        this.fail('NATIVE_UNAVAILABLE')
      }
      return false
    }
  }

  /** Fresh original status only. It neither replays messages nor advances the workflow. */
  refreshStatus(): Promise<boolean> {
    if (this.disposed || this.state.submission === 'UNSUBMITTED') return Promise.resolve(false)
    if (this.reading) return this.reading
    const version = ++this.statusVersion
    const operation = (async (): Promise<boolean> => {
      try {
        const result = enterpriseChatResultSchema.parse(
          await this.api.read({ requestId: this.requestId })
        )
        if (this.disposed || version !== this.statusVersion) return false
        if (!result.ok) {
          this.fail(result.code)
          return false
        }
        this.checkRoot(result.snapshot)
        this.update({
          business: result.snapshot,
          error: null,
          ...(this.state.submission === 'PENDING' || this.state.submission === 'UNCERTAIN'
            ? { submission: 'RESERVED' as const }
            : {})
        })
        return true
      } catch {
        if (!this.disposed && version === this.statusVersion) this.fail('NATIVE_UNAVAILABLE')
        return false
      }
    })()
    this.reading = operation
    void operation.then(() => {
      if (this.reading === operation) this.reading = undefined
    })
    return operation
  }

  /** Rebuild from the original prompt and sequence zero; never append a second user message. */
  reconnect(): Promise<boolean> {
    if (this.disposed || this.state.submission === 'UNSUBMITTED') return Promise.resolve(false)
    if (this.connecting) return this.connecting
    if (this.state.submission === 'PENDING') return Promise.resolve(false)
    this.disconnect()
    const version = ++this.connectionVersion
    const statusVersion = ++this.statusVersion
    this.update({ connection: 'CONNECTING', error: null })
    const operation = (async (): Promise<boolean> => {
      try {
        const result = enterpriseChatRecoveryResultSchema.parse(
          await this.api.recover({ requestId: this.requestId })
        )
        if (!this.current(version)) return false
        if (statusVersion !== this.statusVersion) {
          this.update({ connection: 'DETACHED' })
          return false
        }
        if (!result.ok) {
          this.fail(result.code)
          return false
        }
        this.checkRoot(result.snapshot)
        if (
          result.replay.state === 'AVAILABLE' &&
          this.state.originalText !== null &&
          this.state.originalText !== result.replay.originalText
        )
          throw new Error('Original prompt mismatch')
        this.update({ business: result.snapshot, replay: result.replay.state })
        if (result.replay.state === 'UNAVAILABLE') {
          // Cold metadata is useful, but cannot manufacture a body or a resumed execution.
          this.update({ connection: 'UNAVAILABLE', error: 'STREAM_UNAVAILABLE' })
          return false
        }
        this.update({ originalText: result.replay.originalText })
        this.attachOriginal(version, result.replay.originalText)
        return this.state.connection !== 'UNAVAILABLE'
      } catch {
        if (this.current(version)) this.fail('NATIVE_UNAVAILABLE')
        return false
      }
    })()
    this.connecting = operation
    void operation.then(() => {
      if (this.connecting === operation) this.connecting = undefined
    })
    return operation
  }

  /** One immutable stop intent. An uncertain reply can only be checked with read/recover. */
  stop(): Promise<boolean> {
    if (this.disposed || this.state.submission === 'UNSUBMITTED') return Promise.resolve(false)
    if (this.stopRequest) return this.stopRequest.result
    if (this.state.business?.stop) return Promise.resolve(true)
    let requestId: string
    try {
      requestId = enterpriseChatReadSchema.parse({ requestId: this.createId() }).requestId
    } catch {
      this.fail('INVALID_REQUEST')
      return Promise.resolve(false)
    }
    // Install the immutable intent before invoking the bridge, even for synchronous test bridges.
    let begin!: () => void
    const ready = new Promise<void>((resolve) => {
      begin = resolve
    })
    const result = ready.then(async (): Promise<boolean> => {
      this.update({ stopping: true, error: null })
      const version = ++this.statusVersion
      try {
        const response = enterpriseChatResultSchema.parse(
          await this.api.stop({ requestId, workflowRequestId: this.requestId })
        )
        if (this.disposed) return false
        if (version !== this.statusVersion) return false
        if (!response.ok) {
          this.fail(response.code)
          return false
        }
        this.checkRoot(response.snapshot)
        if (!response.snapshot.stop) throw new Error('Original stop intent unconfirmed')
        // Main may already hold an earlier immutable stop from another renderer. Observe it as-is.
        this.update({ business: response.snapshot })
        return true
      } catch {
        if (!this.disposed) this.fail('NATIVE_UNAVAILABLE')
        return false
      } finally {
        if (!this.disposed) this.update({ stopping: false })
      }
    })
    this.stopRequest = { requestId, result }
    begin()
    return result
  }

  /** View cleanup only. The authoritative original call keeps running in Main. */
  disconnect(): void {
    ++this.connectionVersion
    this.unsubscribeTranscript?.()
    this.unsubscribeTranscript = undefined
    this.detachStream?.()
    this.detachStream = undefined
    this.closeStream?.()
    this.closeStream = undefined
    if (!this.disposed) this.update({ connection: 'DETACHED' })
  }

  dispose(): void {
    this.disposed = true
    ++this.statusVersion
    this.disconnect()
    this.state = {
      ...this.state,
      business: null,
      originalText: null,
      transcript: emptyTranscript,
      connection: 'DETACHED',
      stopping: false,
      replay: 'UNAVAILABLE'
    }
    this.listeners.clear()
  }

  private attachOriginal(version: number, originalText: string): void {
    let streamController: ReadableStreamDefaultController<UIMessageChunk> | undefined
    let ended = false
    let lastSequence = 0
    const close = (): void => {
      if (ended) return
      ended = true
      streamController?.close()
      const detach = this.detachStream
      this.detachStream = undefined
      detach?.()
    }
    const transcript = new ConversationTranscriptController({
      id: this.requestId,
      transport: {
        sendMessages: async () => {
          throw new Error('Only original replay is permitted')
        },
        reconnectToStream: async () =>
          new ReadableStream<UIMessageChunk>({
            start: (controller) => {
              streamController = controller
            },
            cancel: () => {
              ended = true
              const detach = this.detachStream
              this.detachStream = undefined
              detach?.()
              if (this.current(version)) this.fail('STREAM_UNAVAILABLE')
            }
          })
      }
    })
    transcript.replaceMessages([
      { id: this.requestId, role: 'user', parts: [{ type: 'text', text: originalText }] }
    ])
    this.unsubscribeTranscript = transcript.subscribe(() => {
      if (this.current(version)) this.update({ transcript: transcript.getSnapshot() })
    })
    this.update({ transcript: transcript.getSnapshot() })
    this.closeStream = close
    // resumeStream obtains the ReadableStream before MessagePort events can be delivered.
    const consuming = transcript.resumeStream()
    const unavailable = (code: EnterpriseChatError): void => {
      if (!this.current(version) || ended) return
      transcript.handleStreamError(unknownStream)
      close()
      this.fail(code)
    }
    const event = (raw: CodexChatStreamEnvelope): void => {
      if (!this.current(version) || ended) return
      const parsed = codexChatStreamEnvelopeSchema.safeParse(raw)
      if (!parsed.success || parsed.data.runId !== this.requestId) {
        unavailable('STREAM_UNAVAILABLE')
        return
      }
      const envelope = parsed.data
      if (envelope.sequence <= lastSequence) return
      if (envelope.sequence !== lastSequence + 1) {
        unavailable('STREAM_UNAVAILABLE')
        return
      }
      lastSequence = envelope.sequence
      transcript.handleStreamAccepted()
      switch (envelope.event.type) {
        case 'chunk':
          if (envelope.event.chunk.type === 'error') transcript.handleStreamError(unknownStream)
          else streamController?.enqueue(envelope.event.chunk)
          break
        case 'turn-lifecycle':
          transcript.handleTurnLifecycle(envelope.event.event)
          break
        case 'finish':
          transcript.handleStreamFinished()
          close()
          this.update({ connection: 'CLOSED' })
          void this.refreshStatus()
          break
        case 'aborted':
          transcript.handleStreamAborted()
          close()
          this.update({ connection: 'CLOSED' })
          void this.refreshStatus()
          break
        case 'error':
          transcript.handleStreamError(unknownStream)
          close()
          this.update({ connection: 'CLOSED' })
          void this.refreshStatus()
          break
        case 'resync-required':
          unavailable('STREAM_UNAVAILABLE')
          break
      }
    }
    this.update({ connection: 'ATTACHED' })
    try {
      const detach = this.api.attach(
        { requestId: this.requestId, afterSequence: 0 },
        { onEvent: event, onUnavailable: unavailable }
      )
      if (!this.current(version) || ended) detach()
      else this.detachStream = detach
    } catch {
      unavailable('STREAM_UNAVAILABLE')
    }
    // Consume errors are presentation/replay failures, never authority to resend or mark success.
    void consuming.then(() => {
      if (this.current(version) && !ended) unavailable('STREAM_UNAVAILABLE')
    })
  }

  private checkRoot(snapshot: EnterpriseChatSnapshot): void {
    if (
      snapshot.requestId !== this.requestId ||
      (this.predecessor && snapshot.clientTaskId !== this.predecessor.clientTaskId) ||
      (this.state.business && this.state.business.clientTaskId !== snapshot.clientTaskId) ||
      (this.state.business?.nativeTurnId &&
        snapshot.nativeTurnId &&
        this.state.business.nativeTurnId !== snapshot.nativeTurnId)
    )
      throw new Error('Original workflow mismatch')
  }

  private current(version: number): boolean {
    return !this.disposed && version === this.connectionVersion
  }

  private fail(code: EnterpriseChatError): void {
    if (isAuthError(code)) {
      ++this.statusVersion
      this.disconnect()
      this.update({
        business: null,
        originalText: null,
        replay: 'UNAVAILABLE',
        transcript: emptyTranscript,
        connection: 'UNAVAILABLE',
        error: code
      })
    } else this.update({ connection: 'UNAVAILABLE', error: code })
  }

  private update(patch: Partial<EnterpriseConversationSnapshot>): void {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}
