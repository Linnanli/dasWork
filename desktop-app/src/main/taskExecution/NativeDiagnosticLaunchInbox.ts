/** External URLs are navigation requests, never authority to execute a diagnostic. */
export class NativeDiagnosticLaunchInbox {
  private pending: { operationId: string } | null = null

  constructor(private readonly notify: () => void) {}

  offer(raw: unknown): boolean {
    if (typeof raw !== 'string' || raw.length !== 64) return false
    const match =
      /^daswork:\/\/model-diagnostics\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(
        raw
      )
    if (!match || (this.pending && this.pending.operationId !== match[1])) return false
    this.pending = { operationId: match[1] }
    this.notify()
    return true
  }

  take(): { operationId: string } | null {
    const value = this.pending
    this.pending = null
    return value
  }
}
