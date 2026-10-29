import type { ExecutionIdentity } from './ExecutionIdentity'
import type { CredentialDeliveryMetadata } from './CredentialDelivery'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import {
  nativeDiagnosticBootstrapConfigSchema,
  type NativeDiagnosticBootstrapConfig
} from './NativeDiagnosticBootstrap'
import {
  nativeDiagnosticKeyDeliverySchema,
  type NativeDiagnosticKeyDelivery as DeliveryReceipt
} from './NativeDiagnosticKeyClaim'

/** Main-only coordinator. A retained claim is read back after restart; material is never requested again. */
export class NativeDiagnosticKeyDelivery {
  constructor(
    private readonly identity: Pick<
      ExecutionIdentity,
      'claimNativeDiagnosticKey' | 'readNativeDiagnosticKeyDelivery'
    >,
    private readonly journal: NativeDiagnosticCaseJournal
  ) {}

  async claim(
    raw: NativeDiagnosticBootstrapConfig,
    context: { signal?: AbortSignal; requireCurrent(): void },
    consume: (
      metadata: Readonly<CredentialDeliveryMetadata>,
      material: Uint8Array,
      signal: AbortSignal
    ) => Promise<void>
  ): Promise<{
    delivery: 'CONSUMED' | 'UNCONFIRMED'
    receipt: Readonly<DeliveryReceipt>
  }> {
    const config = nativeDiagnosticBootstrapConfigSchema.parse(raw)
    this.current(context)
    const previous = await this.journal.readKeyClaim(config.operationId)
    this.current(context)
    if (previous)
      return { delivery: 'UNCONFIRMED', receipt: await this.recover(config.operationId, context) }
    return this.identity.claimNativeDiagnosticKey(
      config,
      {
        ...context,
        beforePost: (intent) => this.journal.reserveKeyClaim(intent)
      },
      consume
    )
  }

  async recover(
    operationId: string,
    context: { signal?: AbortSignal; requireCurrent(): void }
  ): Promise<Readonly<DeliveryReceipt>> {
    this.current(context)
    const original = await this.journal.readKeyClaim(operationId)
    if (!original) throw new Error('Original diagnostic Key claim unavailable')
    this.current(context)
    const receipt = nativeDiagnosticKeyDeliverySchema.parse(
      await this.identity.readNativeDiagnosticKeyDelivery({ operationId })
    )
    this.current(context)
    if (
      Object.entries(original.delivery).some(
        ([field, value]) => field !== 'state' && receipt[field as keyof DeliveryReceipt] !== value
      )
    )
      throw new Error('Diagnostic Key readback differs from retained claim')
    return Object.freeze(receipt)
  }

  private current(context: { signal?: AbortSignal; requireCurrent(): void }): void {
    if (context.signal?.aborted) throw new Error('Diagnostic Key delivery cancelled')
    context.requireCurrent()
  }
}
