import type { CodexRunEvent } from '@daswork/codex-app-server-client'
import type { UIMessageChunk } from 'ai'
import { CodexUiMessageAdapter } from '../codexRun/CodexUiMessageAdapter'

/** Ephemeral Main projection for the existing chat UI. This is neither a body archive nor turn authority. */
export class EnterpriseNativeMessageStream {
  private readonly adapter = new CodexUiMessageAdapter()
  private chunks = 0
  private bytes = 0
  private closed = false

  constructor(private readonly publish: (chunk: UIMessageChunk) => void) {}

  write(event: CodexRunEvent): void {
    if (this.closed) throw new Error('Original message stream closed')
    try {
      const metadata: Record<string, unknown> = {}
      for (const key of ['threadId', 'turnId', 'messagePhase']) {
        const value = event.metadata?.[key]
        if (typeof value === 'string') metadata[key] = value
      }
      const projected = {
        ...event,
        metadata,
        ...(event.type === 'error' ? { error: '企业模型调用未完成，请核对本次调用状态。' } : {})
      }
      for (const chunk of this.adapter.map(projected)) {
        this.chunks++
        this.bytes += Buffer.byteLength(JSON.stringify(chunk), 'utf8')
        if (this.chunks > 65_536 || this.bytes > 16 * 1024 * 1024)
          throw new Error('Original message stream capacity exceeded')
        this.publish(chunk)
      }
      if (event.type === 'finish') this.closed = true
    } catch (error) {
      this.closed = true
      throw error
    }
  }
}
