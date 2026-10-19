import { enterpriseChatStartSchema } from '../../shared/enterpriseChatApi'
import type { CodexChatStreamEnvelope, CodexChatStreamEvent } from '../../shared/codexIpcApi'
import type {
  EnterpriseChatSubscriber,
  EnterpriseChatSnapshot
} from '../../shared/enterpriseChatApi'

/** Bounded process-local UI replay only. It never starts, recovers or authorizes native execution. */
export class EnterpriseNativeChatJournal {
  private events: CodexChatStreamEnvelope[] = []
  private readonly subscribers = new Set<EnterpriseChatSubscriber>()
  private sequence = 0
  private retainedBytes = 0
  private terminal = false
  private unavailable = false
  private originalText: string | null = null
  constructor(
    readonly requestId: string,
    private readonly canRetain: (additionalBytes: number) => boolean = () => true,
    originalText: string | null = null
  ) {
    if (originalText !== null) {
      const text = enterpriseChatStartSchema.shape.text.parse(originalText)
      const bytes = Buffer.byteLength(JSON.stringify(text), 'utf8')
      if (bytes > 16 * 1024 * 1024 || !this.canRetain(bytes))
        throw new Error('Original replay journal capacity exceeded')
      this.originalText = text
      this.retainedBytes = bytes
    }
  }
  /** Only a fresh owner-checked Main read may expose this process-local UI baseline. */
  readOriginalText(): string | null {
    return this.unavailable ? null : this.originalText
  }
  get bytes(): number {
    return this.retainedBytes
  }
  get settled(): boolean {
    return this.terminal
  }

  append(event: CodexChatStreamEvent): void {
    if (this.terminal || this.unavailable) throw new Error('Original replay journal closed')
    const envelope: CodexChatStreamEnvelope = {
      runId: this.requestId,
      sequence: this.sequence + 1,
      event: structuredClone(event)
    }
    const bytes = Buffer.byteLength(JSON.stringify(envelope), 'utf8')
    if (
      this.events.length >= 65_536 ||
      this.retainedBytes + bytes > 16 * 1024 * 1024 ||
      !this.canRetain(bytes)
    ) {
      this.unavailable = true
      this.originalText = null
      this.events = []
      this.retainedBytes = 0
      this.complete('UNKNOWN')
      throw new Error('Original replay journal capacity exceeded')
    }
    this.sequence++
    this.events.push(envelope)
    this.retainedBytes += bytes
    this.broadcast({ type: 'event', envelope })
  }
  complete(phase: EnterpriseChatSnapshot['phase']): void {
    if (this.terminal) return
    const event: CodexChatStreamEvent =
      phase === 'COMPLETED'
        ? { type: 'finish' }
        : phase === 'INTERRUPTED'
          ? { type: 'aborted' }
          : phase === 'REJECTED'
            ? { type: 'error', error: '本次模型调用未获准，请查看原调用的拒绝原因。' }
            : phase === 'FAILED'
              ? { type: 'error', error: '企业模型调用失败，请核对原调用状态。' }
              : {
                  type: 'error',
                  error: {
                    code: 'unknown-recovery',
                    message: '本次调用已结束，结果尚未确认。请核对原调用状态。'
                  }
                }
    if (this.unavailable) this.broadcast({ type: 'unavailable', code: 'STREAM_UNAVAILABLE' })
    else {
      // Terminal metadata is retained under the same cap. Capacity failure reports unavailable, never fake completion.
      try {
        this.append(event)
      } catch {
        return
      }
    }
    this.terminal = true
  }
  attach(afterSequence: number, subscriber: EnterpriseChatSubscriber): () => void {
    if (
      this.unavailable ||
      !Number.isSafeInteger(afterSequence) ||
      afterSequence < 0 ||
      afterSequence > this.sequence ||
      this.subscribers.size >= 4
    )
      throw new Error('STREAM_UNAVAILABLE')
    this.subscribers.add(subscriber)
    try {
      subscriber.send({
        type: 'ready',
        requestId: this.requestId,
        lastSequence: this.sequence,
        terminal: this.terminal
      })
      for (const envelope of this.events)
        if (envelope.sequence > afterSequence)
          subscriber.send({ type: 'event', envelope: structuredClone(envelope) })
    } catch {
      this.detach(subscriber)
    }
    return () => this.detach(subscriber)
  }
  invalidate(code: 'AUTH_CHANGED' | 'STREAM_UNAVAILABLE' = 'AUTH_CHANGED'): void {
    this.unavailable = true
    this.originalText = null
    this.terminal = true
    this.events = []
    this.retainedBytes = 0
    this.broadcast({ type: 'unavailable', code })
    for (const subscriber of [...this.subscribers]) this.detach(subscriber)
  }
  private broadcast(message: Parameters<EnterpriseChatSubscriber['send']>[0]): void {
    for (const subscriber of [...this.subscribers]) {
      try {
        subscriber.send(structuredClone(message))
      } catch {
        this.detach(subscriber)
      }
    }
  }
  private detach(subscriber: EnterpriseChatSubscriber): void {
    if (!this.subscribers.delete(subscriber)) return
    try {
      subscriber.close()
    } catch {
      /* A dead subscriber cannot interrupt the original workflow. */
    }
  }
}
