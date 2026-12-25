import type { ControlTransport, PolicyReply } from '../../desktopControl/DesktopControl'
import { Outcome, type Disable, type Result } from '../../desktopControl/generated/desktop_control'
import type {
  WorkbenchCapabilities,
  WorkbenchPluginConfig
} from '../../taskExecution/WorkbenchCapabilities'
import { Installations, type Installation, isHubPlugin, pluginId } from './Installations'
import { MarketError, type Release } from './MarketClient'
import { MarketReferences } from './MarketReferences'
import { MarketRuntimes } from './MarketRuntimes'
import type { MarketLocal } from '../../../shared/enterpriseMarketApi'

type Bound = Pick<Installation, 'itemId' | 'revocationRevision'>
type Lease = { item: Installation; expires: number }
const denied = (): MarketError => new MarketError('当前版本未获许可，请刷新市场并重新安装或更新。')
const newer = (next: string, old = '0'): boolean => BigInt(next) > BigInt(old)

export class MarketPolicy {
  private readonly changingBindings = new Set<string>()
  private readonly leases = new Map<string, Lease>()
  private readonly floor = new Map<string, string>()
  private readonly errors = new Set<string>()
  private readonly receipts = new Map<string, Result>()
  private readonly runtime = new MarketRuntimes()
  // All plugin preferences use one native config file and its shared CAS version.
  private preferenceWrite = Promise.resolve()
  private readonly disabling = new Set<string>()
  private timer?: NodeJS.Timeout
  private epoch = 0
  private refreshing?: Promise<void>

  constructor(
    readonly store: Installations,
    private readonly control: ControlTransport,
    private readonly events: {
      signal: AbortSignal
      changed(item?: Installation): void
      setPlugin(id: string, enabled: boolean): Promise<void>
    }
  ) {
    events.signal.addEventListener(
      'abort',
      () => {
        clearTimeout(this.timer)
        this.epoch++
        this.leases.clear()
        this.receipts.clear()
      },
      { once: true }
    )
  }

  private current(item: Installation): boolean {
    return !this.events.signal.aborted && this.store.items.get(item.itemId) === item
  }

  private revoked(item: Bound): boolean {
    return newer(this.floor.get(item.itemId) ?? '0', item.revocationRevision)
  }

  private permitted(item: Installation): boolean {
    const grant = this.leases.get(item.itemId)
    return (
      !this.changingBindings.has(item.itemId) &&
      grant?.item === item &&
      this.current(item) &&
      !item.pending &&
      !this.revoked(item) &&
      !this.errors.has(item.itemId) &&
      grant.expires > performance.now()
    )
  }

  status(item: Installation): MarketLocal['state'] {
    if (this.revoked(item)) return 'revoked'
    if (item.pending || this.errors.has(item.itemId)) return 'unverified'
    if (!this.permitted(item)) return 'checking'
    return item.enabled ? 'enabled' : 'disabled'
  }

  references(): MarketReferences {
    return new MarketReferences(
      this.store,
      [...this.leases.values()]
        .map((g) => g.item)
        .filter((item) => item.enabled && this.permitted(item))
    )
  }

  async project({ plugins, skills }: WorkbenchCapabilities): Promise<void> {
    await this.projectPlugins(plugins, skills.extraRoots)
  }

  // Global/settings pages share plugin grants with chat, but never load standalone skills.
  async projectPlugins(
    plugins: WorkbenchPluginConfig,
    skillRoots?: string[]
  ): Promise<Record<string, { enabled: boolean }>> {
    // Native plugin/install sets enabled before the caller receives a response.
    // A missing or unreadable binding must therefore also be denied by default.
    const settings = Object.fromEntries(
      Object.keys(plugins.settings)
        .filter(isHubPlugin)
        .map((id) => [id, { enabled: false }])
    )
    const selected: Lease[] = []
    for (const grant of [...this.leases.values()]) {
      const item = grant.item
      if (
        !item.enabled ||
        !this.permitted(item) ||
        (item.type === 'PLUGIN' ? !plugins.enabled : !skillRoots)
      )
        continue
      if (!(await this.store.matches(item))) {
        this.errors.add(item.itemId)
        void this.withdraw(item)
        continue
      }
      selected.push(grant)
    }
    const current = (g: Lease): boolean =>
      this.leases.get(g.item.itemId) === g && this.permitted(g.item)
    const active = selected.filter(current)
    for (const { item } of active) {
      if (item.type === 'PLUGIN') {
        const id = pluginId(item.name)
        settings[id] = { enabled: true }
      } else skillRoots?.push(this.store.skillRoot(item.itemId))
    }
    // Page tool authorization and the native thread must see the same enabled flags.
    for (const [id, value] of Object.entries(settings))
      plugins.settings[id] = { ...plugins.settings[id], ...value }
    plugins.enterprise = this.runtime.snapshot(
      active.map((g) => g.item.itemId),
      new MarketReferences(
        this.store,
        active.map((g) => g.item)
      ),
      (item) => (item ? active.some((g) => g.item === item && current(g)) : active.every(current))
    )
    return settings
  }

  private schedule(): void {
    clearTimeout(this.timer)
    const next = Math.min(...[...this.leases.values()].map((g) => g.expires))
    if (!Number.isFinite(next) || this.events.signal.aborted) return
    this.timer = setTimeout(
      () => {
        for (const { item, expires } of this.leases.values())
          if (expires <= performance.now()) void this.withdraw(item)
        this.schedule()
      },
      Math.max(next - performance.now(), 0)
    )
    this.timer.unref()
  }

  // The persistent native preference drives the catalog. Per-thread overrides
  // above remain authoritative even while a config write is queued or fails.
  private sync(item: Installation): Promise<void> {
    if (item.type !== 'PLUGIN') return Promise.resolve()
    const id = pluginId(item.name)
    const task = this.preferenceWrite.then(async () => {
      if (!this.current(item)) return
      await this.events.setPlugin(id, this.status(item) === 'enabled')
    })
    this.preferenceWrite = task.catch(() => undefined)
    return task
  }

  private async withdraw(item: Installation): Promise<string | undefined> {
    if (this.leases.get(item.itemId)?.item === item) this.leases.delete(item.itemId)
    this.events.changed(item)
    const [failure, setting] = await Promise.all([
      this.runtime.retire(item.itemId),
      this.sync(item).then(
        () => undefined,
        () => 'STORAGE_ERROR'
      )
    ])
    return failure ?? setting
  }

  private async grant(item: Installation, expires: number, generation: number): Promise<void> {
    if (
      this.epoch !== generation ||
      !this.current(item) ||
      this.changingBindings.has(item.itemId) ||
      item.pending ||
      this.revoked(item) ||
      performance.now() >= expires
    )
      return
    const existing = this.leases.get(item.itemId)
    if (existing?.item === item && existing.expires > performance.now()) {
      existing.expires = Math.max(expires, existing.expires)
      return
    }
    if (!(await this.store.matches(item))) {
      if (this.epoch === generation && this.current(item)) {
        this.errors.add(item.itemId)
        await this.withdraw(item)
      }
      return
    }
    if (
      this.epoch !== generation ||
      !this.current(item) ||
      this.changingBindings.has(item.itemId) ||
      this.revoked(item) ||
      performance.now() >= expires
    )
      return
    this.errors.delete(item.itemId)
    this.leases.set(item.itemId, { item, expires })
    this.schedule()
    await this.sync(item).catch(() => {
      console.warn('[enterprise-market] CATALOG_PREFERENCE_UNAVAILABLE')
    })
    this.events.changed(item)
  }

  private note({ itemId, revocationRevision }: Bound): void {
    if (newer(revocationRevision, this.floor.get(itemId)))
      this.floor.set(itemId, revocationRevision)
  }

  async reconcile(): Promise<void> {
    if (this.refreshing) return this.refreshing
    const generation = this.epoch
    const all = [...this.store.items.values()].filter((i) => !i.pending)
    const run = async (): Promise<void> => {
      for (let start = 0; start < all.length; start += 256) {
        const group = all.slice(start, start + 256)
        const { decisions, validUntil } = await this.control.check(
          group.map(({ itemId, revocationRevision }) => ({
            itemId,
            revocationRevision,
            releaseRef: ''
          }))
        )
        if (this.epoch !== generation) return
        for (const decision of decisions) {
          if (generation !== this.epoch) return
          const item = this.store.items.get(decision.itemId)
          if (!item || !group.includes(item) || this.changingBindings.has(item.itemId)) continue
          this.note(decision)
          if (
            decision.canUse &&
            decision.revocationRevision === item.revocationRevision &&
            !this.revoked(item)
          ) {
            await this.grant(item, validUntil, generation)
          } else if (this.revoked(item) && decision.operationId) {
            if (!this.receipts.has(decision.operationId)) this.disable(decision)
          } else if (this.leases.has(item.itemId)) void this.withdraw(item)
        }
      }
      this.schedule()
    }
    const job = run()
      .catch(() => {
        /* Only an explicit decision renews a lease. */
      })
      .finally(() => {
        if (this.refreshing === job) this.refreshing = undefined
      })
    this.refreshing = job
    return job
  }

  suspend(): void {
    this.epoch++
    this.refreshing = undefined
    clearTimeout(this.timer)
    for (const { item } of this.leases.values()) void this.withdraw(item)
  }

  async initialize(): Promise<void> {
    await this.store.open()
    for (const item of this.store.items.values())
      if (item.type === 'PLUGIN')
        void this.sync(item).catch(() =>
          console.warn('[enterprise-market] INITIAL_DISABLE_UNVERIFIED')
        )
  }

  private report(event: Disable, outcome: Outcome, reasonCode = ''): void {
    if (this.events.signal.aborted) return
    const { operationId, revocationRevision } = event
    const result = {
      operationId,
      revocationRevision,
      sequence: outcome === Outcome.WAITING ? 1 : 2,
      outcome,
      reasonCode
    }
    this.receipts.set(operationId, result)
    if (this.receipts.size > 2048) this.receipts.delete(this.receipts.keys().next().value!)
    this.control.report(result)
  }

  disable(event: Disable): void {
    if (this.events.signal.aborted) return
    const prior = this.receipts.get(event.operationId)
    if (prior) {
      this.control.report(prior)
      return
    }
    this.note(event)
    const item = this.store.items.get(event.itemId)
    try {
      this.store.assertReadable()
    } catch {
      this.report(event, Outcome.FAILED, 'STORAGE_ERROR')
      return
    }
    if (!item || !newer(event.revocationRevision, item.revocationRevision)) {
      this.report(event, Outcome.NOT_INSTALLED)
      return
    }
    if (this.disabling.has(event.operationId)) return
    this.disabling.add(event.operationId)
    if (this.runtime.hasActive(item.itemId)) this.report(event, Outcome.WAITING)
    const installationConflict = item.pending || this.changingBindings.has(item.itemId)
    void this.withdraw(item)
      .then((failure) => {
        if (installationConflict) this.report(event, Outcome.FAILED, 'INSTALL_CONFLICT')
        else if (failure || this.permitted(item))
          this.report(event, Outcome.FAILED, failure ?? 'RUNTIME_UNVERIFIED')
        else this.report(event, Outcome.DISABLED)
      })
      .catch(() => this.report(event, Outcome.FAILED, 'RUNTIME_UNVERIFIED'))
      .finally(() => this.disabling.delete(event.operationId))
  }

  requireIdle(item: Installation): void {
    if (this.runtime.hasActive(item.itemId))
      throw new MarketError('当前轮仍在使用此副本，请在本轮结束后重试。')
  }

  async authorize(item: Bound, releaseRef = ''): Promise<PolicyReply> {
    this.events.signal.throwIfAborted()
    const generation = this.epoch
    const { itemId, revocationRevision } = item
    const reply = await this.control
      .check([{ itemId, revocationRevision, releaseRef }])
      .catch(() => {
        throw new MarketError('暂时无法核验企业许可，请稍后重试。')
      })
    const [decision] = reply.decisions
    this.events.signal.throwIfAborted()
    if (generation !== this.epoch || !decision || decision.itemId !== itemId) throw denied()
    this.note(decision)
    const local = this.store.items.get(itemId)
    if (local && this.revoked(local)) {
      if (decision.operationId && !this.receipts.has(decision.operationId)) this.disable(decision)
      else if (this.leases.has(itemId)) void this.withdraw(local)
    }
    if (
      !decision.canUse ||
      (releaseRef && !decision.canInstall) ||
      decision.revocationRevision !== revocationRevision ||
      this.revoked(item) ||
      reply.validUntil <= performance.now()
    )
      throw denied()
    return reply
  }

  async replace(old: Installation | undefined, entry?: Installation): Promise<void> {
    if (!entry && !old) return
    const id = (entry ?? old!).itemId
    this.changingBindings.add(id)
    try {
      if (old) {
        this.requireIdle(old)
        await this.runtime.recheckFailed(old.itemId)
        if (await this.withdraw(old)) throw new MarketError('未能确认旧副本已停用，请稍后重试。')
      }
      this.events.signal.throwIfAborted()
      await this.store.save(id, entry)
      this.errors.delete(id)
    } finally {
      this.changingBindings.delete(id)
    }
  }

  async commit(item: Installation, release?: Release): Promise<void> {
    const generation = this.epoch
    const reply = await this.authorize(item, release?.releaseRef)
    const complete = { ...item, pending: false }
    if (item.pending) await this.store.save(item.itemId, complete)
    const binding = item.pending ? complete : item
    await this.grant(binding, reply.validUntil, generation)
    if (!this.permitted(binding)) {
      if (item.pending && this.store.items.get(item.itemId) === binding)
        await this.store.save(item.itemId, item)
      throw denied()
    }
  }
}
