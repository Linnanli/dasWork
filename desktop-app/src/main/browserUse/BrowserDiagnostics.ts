import type { WebContents } from 'electron'
import { z } from 'zod'

// These methods accept no target, URL, source text or arbitrary parameters.
// Keep the whitelist narrower than the reference's privileged raw connection.
const diagnosticCommand = z.enum([
  'Page.getLayoutMetrics',
  'Performance.getMetrics',
  'Memory.getDOMCounters'
])
export type DiagnosticCommand = z.infer<typeof diagnosticCommand>
const eventName = z.enum(['Page.frameResized', 'Page.domContentEventFired', 'Page.loadEventFired'])
export const diagnosticAction = z.union([
  z.strictObject({
    action: z.literal('cdp'),
    method: z.literal('send'),
    command: diagnosticCommand
  }),
  z.strictObject({
    action: z.literal('cdp'),
    method: z.literal('readEvents'),
    afterSequence: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    methods: z.array(eventName).min(1).max(eventName.options.length).optional(),
    timeoutMs: z.number().int().nonnegative().max(25000).optional()
  })
])
type ReadEvents = Extract<z.infer<typeof diagnosticAction>, { method: 'readEvents' }>
type Event = { sequence: number; method: z.infer<typeof eventName>; params?: { timestamp: number } }

/** Scoped to a single tab and document. Only readEvents temporarily retains
 * the existing debugger to observe subsequent events between calls. */
export class BrowserDiagnostics {
  private owner?: WebContents
  private events: Event[] = []
  private sequence = 0
  private wake?: () => void

  owns(contents: WebContents): boolean {
    return this.owner === contents
  }

  listen(contents: WebContents): void {
    if (this.owns(contents)) return
    this.release()
    this.owner = contents
    contents.debugger.on('message', this.receive)
    contents.debugger.once('detach', this.detached)
  }

  private readonly receive = (
    _event: unknown,
    method: string,
    data: { timestamp?: number },
    session?: string
  ): void => {
    if (session) return
    const match = eventName.safeParse(method)
    if (!match.success) return
    const timestamp = data?.timestamp
    this.events.push({
      sequence: ++this.sequence,
      method: match.data,
      ...(typeof timestamp === 'number' && Number.isFinite(timestamp) && { params: { timestamp } })
    })
    if (this.events.length > 1000) this.events.shift()
    this.wake?.()
  }

  private readonly detached = (): void => {
    this.owner?.debugger.off('message', this.receive)
    this.owner?.debugger.off('detach', this.detached)
    this.owner = undefined
    this.wake?.()
  }

  release(): void {
    const previous = this.owner
    this.detached()
    if (previous && !previous.isDestroyed() && previous.debugger.isAttached())
      previous.debugger.detach()
  }

  reset(): void {
    this.release()
    this.events = []
    this.sequence = 0
  }

  async read(op: ReadEvents, signal: AbortSignal): Promise<string> {
    const after = op.afterSequence ?? this.sequence
    const result = (): {
      cursor: number
      events: Event[]
      hasMore: boolean
      truncated: boolean
    } => {
      const filtered = this.events.filter(
        (event) => event.sequence > after && (!op.methods || op.methods.includes(event.method))
      )
      const events = filtered.slice(0, op.limit ?? 1000)
      const hasMore = events.length < filtered.length
      return {
        cursor: hasMore ? events[events.length - 1].sequence : this.sequence,
        events,
        hasMore,
        truncated: after < this.sequence - this.events.length
      }
    }
    const first = result()
    if (op.timeoutMs && !first.events.length && !first.truncated && !signal.aborted) {
      await new Promise<void>((resolve) => {
        const finish = (): void => {
          clearTimeout(timer)
          this.wake = undefined
          signal.removeEventListener('abort', finish)
          resolve()
        }
        const timer = setTimeout(finish, op.timeoutMs)
        signal.addEventListener('abort', finish, { once: true })
        this.wake = () => {
          const next = result()
          if (!this.owner || next.events.length || next.truncated) finish()
        }
      })
    }
    signal.throwIfAborted()
    return JSON.stringify(result())
  }
}
