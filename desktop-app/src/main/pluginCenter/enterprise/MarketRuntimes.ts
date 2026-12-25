import type { Installation } from './Installations'
import { enterpriseReference, type MarketReferences, type ReferenceInput } from './MarketReferences'

type DrainFailure = 'GOAL_PAUSE_FAILED' | 'RUNTIME_UNVERIFIED'
// A shared page thread requests retirement synchronously and confirms it via closed()
// when its final borrower releases it. Dedicated processes return their shutdown promise.
type RequestClose = () => Promise<void> | void
type InitialPhase = 'idle' | 'preparing'
export type MarketSnapshot = { attach(close: RequestClose, phase?: InitialPhase): MarketRuntime }
export class MarketPermissionChanged extends Error {
  constructor() {
    super('企业插件或技能的权限已变化，请检查引用后重新发送。')
  }
}

export function checkMarketInputs(
  inputs: readonly ReferenceInput[],
  runtime?: MarketRuntime
): void {
  for (const input of inputs) {
    if (enterpriseReference(input) && !runtime?.allows(input)) throw new MarketPermissionChanged()
  }
}

// A runtime can outlive a turn while MCP pages still use it.
export class MarketRuntime {
  private retired = false
  private pause?: () => Promise<void>
  private closing?: Promise<void>
  private verifyClose?: () => Promise<boolean>
  private finish!: (failure?: DrainFailure) => void
  private readonly drained = new Promise<DrainFailure | undefined>((resolve) => {
    this.finish = resolve
  })

  constructor(
    readonly items: ReadonlySet<string>,
    private readonly references: MarketReferences,
    private readonly valid: (item?: Installation) => boolean,
    private readonly close: RequestClose,
    private readonly remove: () => void,
    private phase: InitialPhase | 'running' = 'idle'
  ) {}

  allows(input: ReferenceInput): boolean {
    // Steering an existing turn uses the original grant of each referenced item.
    // A new turn must still pass the full snapshot check in submit().
    if (this.retired && !this.running) return false
    const item = this.references.resolve(input)
    return item !== undefined && this.valid(item)
  }

  get running(): boolean {
    return this.phase === 'running'
  }

  // Synchronous with the RPC write, after all asynchronous preparation.
  submit(pause?: () => Promise<void>): void {
    if (this.retired || !this.valid()) throw new MarketPermissionChanged()
    this.phase = 'running'
    this.pause = pause ?? this.pause
  }

  settle(): void {
    this.phase = 'idle'
    this.pause = undefined
    if (this.retired) this.stop()
  }

  retire(): Promise<DrainFailure | undefined> {
    if (!this.retired) {
      this.retired = true
      // During preparation submit() will reject. Closing the credential first would
      // turn that unsent attempt into a user Stop before the driver can roll it back.
      if (this.phase === 'idle') this.stop()
      else if (this.pause) {
        void this.pause().catch(() => {
          if (this.running) this.finish('GOAL_PAUSE_FAILED')
        })
      }
    }
    return this.drained
  }

  private stop(): void {
    this.closing ??= this.close()?.then(
      () => this.closed(),
      () => this.closed(false)
    )
  }

  closed(verified = true, verifyClose?: () => Promise<boolean>): void {
    this.retired = true
    // A disconnect or lease expiry may have initiated shutdown before the disable RPC.
    if (verified) this.remove()
    else this.verifyClose = verifyClose
    this.finish(verified ? undefined : 'RUNTIME_UNVERIFIED')
  }

  async recheckClose(): Promise<void> {
    if (!this.verifyClose) return
    try {
      if (await this.verifyClose()) this.remove()
    } catch {
      console.warn('[enterprise-market] RUNTIME_RECHECK_FAILED')
    }
  }
}

export class MarketRuntimes {
  private readonly owners = new Set<MarketRuntime>()

  snapshot(
    ids: string[],
    references: MarketReferences,
    valid: (item?: Installation) => boolean
  ): MarketSnapshot | undefined {
    if (!ids.length) return
    return {
      attach: (close, phase) => {
        if (!valid()) throw new MarketPermissionChanged()
        const runtime = new MarketRuntime(
          new Set(ids),
          references,
          valid,
          close,
          () => this.owners.delete(runtime),
          phase
        )
        this.owners.add(runtime)
        return runtime
      }
    }
  }

  hasActive(id: string): boolean {
    return [...this.owners].some((owner) => owner.items.has(id) && owner.running)
  }

  // Only a new local operation can recheck a failed close. Replayed commands keep their receipt.
  async recheckFailed(id: string): Promise<void> {
    for (const owner of this.owners) if (owner.items.has(id)) await owner.recheckClose()
  }

  async retire(id: string): Promise<DrainFailure | undefined> {
    const affected = [...this.owners].filter((owner) => owner.items.has(id))
    const results = await Promise.all(affected.map((owner) => owner.retire()))
    return results.find(Boolean)
  }
}
