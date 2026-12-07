import type { PrimaryRuntimeDiagnostic, PrimaryRuntimeManifest } from './primaryRuntimeTypes'

export type PrimaryRuntimeLoaderFeatureGate = {
  isEnabled(input: { hostId: 'local' | 'remote' }): Promise<boolean>
  invalidate?(): void
}

export type PrimaryRuntimeCapabilityPolicyInput = {
  /** Product-owned static feature; disabled must not query app-server. */
  productFeatureEnabled: boolean
  /** Main-owned app-server feature lookup. Omit only for isolated unit fixtures. */
  loaderFeatureGate?: PrimaryRuntimeLoaderFeatureGate
}

export type PrimaryRuntimeCapabilityState = {
  revision: string
  runtimeStatus: PrimaryRuntimeDiagnostic['status']
  bundleVersion?: string
  runtimeFormatVersion?: PrimaryRuntimeManifest['bundleFormatVersion']
  runtimePluginsSynchronized: boolean
  loaderPublished: boolean
  workspaceInstructionsEnabled: boolean
  presentationsEligible: boolean
}

/**
 * Main-owned observation cache for Runtime-derived capabilities. It does not
 * gate thread creation or participate in Runtime/plugin publication.
 */
export class PrimaryRuntimeCapabilityPolicy {
  private revision = 0
  private committed: PrimaryRuntimeCapabilityState
  private readonly productFeatureEnabled: boolean
  private loaderFeatureGate: PrimaryRuntimeLoaderFeatureGate | undefined

  constructor(input: boolean | PrimaryRuntimeCapabilityPolicyInput) {
    this.productFeatureEnabled = typeof input === 'boolean' ? input : input.productFeatureEnabled
    this.loaderFeatureGate = typeof input === 'boolean' ? undefined : input.loaderFeatureGate
    this.committed = this.makeState(
      { status: this.productFeatureEnabled ? 'missing' : 'unsupported', issues: [] },
      false
    )
  }

  async snapshot(
    input: { hostId?: 'local' | 'remote' } = {}
  ): Promise<PrimaryRuntimeCapabilityState> {
    const loaderPublished = await this.loaderEligible(input.hostId ?? 'local')
    return {
      ...this.committed,
      loaderPublished,
      workspaceInstructionsEnabled:
        loaderPublished &&
        this.committed.runtimeStatus === 'ready' &&
        this.committed.runtimePluginsSynchronized
    }
  }

  update(input: {
    diagnostic: PrimaryRuntimeDiagnostic
    runtimePluginsSynchronized: boolean
  }): PrimaryRuntimeCapabilityState {
    this.revision += 1
    this.committed = this.makeState(input.diagnostic, input.runtimePluginsSynchronized)
    return { ...this.committed }
  }

  /** Called when the product config or host connection changes. */
  invalidateLoaderFeatureCache(): void {
    this.loaderFeatureGate?.invalidate?.()
    this.revision += 1
    this.committed = {
      ...this.committed,
      revision: `primary-runtime-capabilities-${this.revision}`
    }
  }

  /** Completes Main wiring once the shared app-server connection is available. */
  setLoaderFeatureGate(featureGate: PrimaryRuntimeLoaderFeatureGate | undefined): void {
    if (this.loaderFeatureGate === featureGate) return
    this.loaderFeatureGate = featureGate
    this.invalidateLoaderFeatureCache()
  }

  invalidateSkillReadiness(): void {
    this.revision += 1
    this.committed = {
      ...this.committed,
      revision: `primary-runtime-capabilities-${this.revision}`,
      runtimePluginsSynchronized: false,
      workspaceInstructionsEnabled: false
    }
  }

  async loaderEligible(hostId: 'local' | 'remote'): Promise<boolean> {
    if (hostId !== 'local' || !this.productFeatureEnabled) return false
    return this.loaderFeatureGate ? this.loaderFeatureGate.isEnabled({ hostId }) : true
  }

  private makeState(
    diagnostic: PrimaryRuntimeDiagnostic,
    runtimePluginsSynchronized: boolean
  ): PrimaryRuntimeCapabilityState {
    const runtimeReady = diagnostic.status === 'ready'
    const loaderPublished = this.productFeatureEnabled && !this.loaderFeatureGate
    return {
      revision: `primary-runtime-capabilities-${this.revision}`,
      runtimeStatus: diagnostic.status,
      ...(diagnostic.manifest
        ? {
            bundleVersion: diagnostic.manifest.bundleVersion,
            runtimeFormatVersion: diagnostic.manifest.bundleFormatVersion
          }
        : {}),
      runtimePluginsSynchronized,
      loaderPublished,
      workspaceInstructionsEnabled: loaderPublished && runtimeReady && runtimePluginsSynchronized,
      presentationsEligible: runtimeReady
    }
  }
}
