import type { PrimaryRuntimeDiagnostic } from '../primaryRuntime'

export type BundledPluginReconcileContext = {
  reason: string
  diagnostic?: PrimaryRuntimeDiagnostic
}

export type BundledPluginReconcileCoordinatorInput = {
  reconcile(context: BundledPluginReconcileContext): Promise<void>
  refreshCapabilities(): void
  onFailure(error: unknown): void
  warn(message: string, error: unknown): void
}

export class BundledPluginReconcileCoordinator {
  private tail: Promise<void> = Promise.resolve()

  constructor(private readonly input: BundledPluginReconcileCoordinatorInput) {}

  run(
    reason: string,
    {
      propagateFailure = false,
      diagnostic
    }: { propagateFailure?: boolean; diagnostic?: PrimaryRuntimeDiagnostic } = {}
  ): Promise<void> {
    const task = this.tail
      .catch(() => undefined)
      .then(() => this.runOnce(reason, propagateFailure, diagnostic))

    this.tail = task
    return task
  }

  private async runOnce(
    reason: string,
    propagateFailure: boolean,
    diagnostic: PrimaryRuntimeDiagnostic | undefined
  ): Promise<void> {
    try {
      await this.input.reconcile({
        reason,
        ...(diagnostic ? { diagnostic } : {})
      })
    } catch (error) {
      this.input.onFailure(error)
      this.input.warn(`[bundled-plugins] reconcile failed after ${reason}`, error)
      if (propagateFailure) throw error
    } finally {
      this.input.refreshCapabilities()
    }
  }
}
