import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { PrivateSession } from '../auth/SessionStore'

/** Session refresh may return a new object. Compare authority fields, while rejecting account/token changes. */
export function nativeDiagnosticReadinessSessionCurrent(
  original: PrivateSession | null,
  current: PrivateSession | null
): boolean {
  return (
    !!original &&
    !!current &&
    current.purpose === 'NORMAL' &&
    current.user.role === 'ENTERPRISE_ADMIN' &&
    current.user.state === 'ACTIVE' &&
    Date.parse(current.expiresAt) > Date.now() &&
    original.user.id === current.user.id &&
    (['baseUrl', 'enterpriseId', 'sessionRef', 'token', 'expiresAt', 'purpose'] as const).every(
      (field) => original[field] === current[field]
    )
  )
}

export const nativeDiagnosticReadinessPath = '/desktop/ai/native-diagnostic-readiness'
export const nativeDiagnosticReadinessSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_READINESS_V1'),
    id: z.string().uuid(),
    executionInstanceId: z.string().uuid(),
    sessionRef: z.string().uuid(),
    enterpriseId: z.string().uuid(),
    sequence: z.string().regex(/^[1-9][0-9]{0,15}$/),
    suiteId: z.literal('main-client-appserver'),
    suiteVersion: z.literal('1'),
    state: z.enum(['READY', 'UNAVAILABLE']),
    observedAt: z.string().datetime({ precision: 3 }),
    expiresAt: z.string().datetime({ precision: 3 })
  })
  .strict()
export type NativeDiagnosticReadiness = z.infer<typeof nativeDiagnosticReadinessSchema>
export const nativeDiagnosticReadinessReceiptSchema = z
  .object({
    id: z.string().uuid(),
    executionInstanceId: z.string().uuid(),
    sequence: z.string(),
    payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
export function nativeDiagnosticReadinessPayload(raw: NativeDiagnosticReadiness): Buffer {
  const value = nativeDiagnosticReadinessSchema.parse(raw)
  return Buffer.from(
    [
      value.profile,
      'POST',
      nativeDiagnosticReadinessPath,
      value.id,
      value.executionInstanceId,
      value.sessionRef,
      value.enterpriseId,
      value.sequence,
      value.suiteId,
      value.suiteVersion,
      value.state,
      value.observedAt,
      value.expiresAt,
      ''
    ].join('\n'),
    'ascii'
  )
}
export function nativeDiagnosticReadinessHash(value: NativeDiagnosticReadiness): string {
  return createHash('sha256').update(nativeDiagnosticReadinessPayload(value)).digest('hex')
}

/** A background observation only. Failure expires readiness without interrupting ordinary chat. */
export class NativeDiagnosticReadinessPublisher {
  private readonly stop = new AbortController()
  private timer?: ReturnType<typeof setTimeout>
  private pendingProbe?: Promise<void>
  private started = false
  constructor(
    private readonly options: {
      current(): boolean
      probe(signal: AbortSignal): Promise<void>
      publish(
        state: NativeDiagnosticReadiness['state'],
        observedAt: string,
        signal: AbortSignal
      ): Promise<void>
    }
  ) {}

  start(): void {
    if (this.started || this.stop.signal.aborted) return
    this.started = true
    void this.tick()
  }
  dispose(): void {
    this.stop.abort()
    clearTimeout(this.timer)
  }
  private async tick(): Promise<void> {
    if (this.stop.signal.aborted) return
    try {
      if (this.options.current()) {
        const signal = AbortSignal.any([this.stop.signal, AbortSignal.timeout(8_000)])
        let state: NativeDiagnosticReadiness['state'] = 'UNAVAILABLE'
        const observedAt = new Date().toISOString()
        try {
          if (this.pendingProbe) throw new Error('Prior readiness probe is still pending')
          const probe = this.options.probe(signal)
          this.pendingProbe = probe
          void probe
            .finally(() => {
              if (this.pendingProbe === probe) this.pendingProbe = undefined
            })
            .catch(() => undefined)
          await new Promise<void>((resolve, reject) => {
            const abort = (): void => reject(new Error('Readiness probe stopped'))
            signal.addEventListener('abort', abort, { once: true })
            if (signal.aborted) abort()
            void probe
              .then(resolve, reject)
              .finally(() => signal.removeEventListener('abort', abort))
          })
          if (!signal.aborted) state = 'READY'
        } catch {
          /* A failed/slow probe publishes unavailability instead of renewing READY. */
        }
        if (!this.stop.signal.aborted && this.options.current())
          await this.options.publish(state, observedAt, this.stop.signal)
      }
    } catch {
      /* Missing backend/session support leaves the prior observation to expire. */
    }
    if (!this.stop.signal.aborted) {
      this.timer = setTimeout(() => {
        void this.tick()
      }, 20_000)
      this.timer.unref()
    }
  }
}
