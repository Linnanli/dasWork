import { z } from 'zod'

export type NativeCredentialAuthority = {
  authorityExpiresAt: string
  signal: AbortSignal
  requireCurrent(): void
  onInvalidated(): Promise<void>
  now?: () => number
}

const unavailable = (): Error => new Error('Native credential channel unavailable')

/** Owns the earliest original deadline and the withdrawal of one private native connection. */
export class NativeCredentialLifetime {
  readonly deadline: number
  readonly now: () => number
  private expiresAt: number
  private timer?: ReturnType<typeof setTimeout>
  private closing?: Promise<void>

  constructor(private readonly authority: NativeCredentialAuthority) {
    const wallClock = authority.now ?? Date.now,
      wallStarted = wallClock(),
      elapsedStarted = performance.now()
    // A wall-clock rollback cannot extend an issued session or Key.
    this.now = () => Math.max(wallClock(), wallStarted + performance.now() - elapsedStarted)
    this.deadline = this.expiresAt = Date.parse(
      z.string().datetime({ offset: true }).parse(authority.authorityExpiresAt)
    )
    if (this.deadline <= this.now() || authority.signal.aborted) throw unavailable()
  }

  watch(): void {
    this.requireCurrent()
    this.authority.signal.addEventListener('abort', this.abort, { once: true })
    this.schedule()
  }

  limitTo(expiresAt: number): void {
    this.expiresAt = Math.min(this.expiresAt, expiresAt)
    this.schedule()
  }

  requireCurrent(signal?: AbortSignal): void {
    if (this.closing) throw unavailable()
    if (this.authority.signal.aborted || this.expiresAt <= this.now()) {
      this.abort()
      throw unavailable()
    }
    if (signal?.aborted) throw unavailable()
    try {
      this.authority.requireCurrent()
    } catch {
      this.abort()
      throw unavailable()
    }
  }

  close(): Promise<void> {
    if (!this.closing) {
      clearTimeout(this.timer)
      this.authority.signal.removeEventListener('abort', this.abort)
      this.closing = Promise.resolve().then(() => this.authority.onInvalidated())
    }
    return this.closing
  }

  private readonly abort = (): void => {
    void this.close().catch(() => undefined)
  }

  private readonly schedule = (): void => {
    clearTimeout(this.timer)
    if (this.closing) return
    const remaining = this.expiresAt - this.now()
    if (remaining <= 0) {
      this.abort()
      return
    }
    this.timer = setTimeout(this.schedule, Math.min(remaining, 2_147_483_647))
    this.timer.unref()
  }
}
