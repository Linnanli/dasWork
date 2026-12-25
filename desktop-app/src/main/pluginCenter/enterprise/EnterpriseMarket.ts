import { z } from 'zod'
import {
  marketDisplay,
  marketSummary,
  type MarketActionInput,
  type MarketActionResult,
  type MarketCard,
  type MarketDetailInput,
  type MarketDetailResult,
  type MarketListInput,
  type MarketListResult
} from '../../../shared/enterpriseMarketApi'
import type { PrivateSession } from '../../auth/SessionStore'
import { DesktopControl } from '../../desktopControl/DesktopControl'
import type { PluginCenterProvider } from '../PluginCenterService'
import type { PluginInstallPrompts } from '../PluginInstallPrompts'
import { PackageError } from '../ManagedPluginPackages'
import { Installations, pluginId } from './Installations'
import { MarketClient, MarketError, type Row } from './MarketClient'
import { MarketInstaller } from './MarketInstaller'
import { MarketPolicy } from './MarketPolicy'

function problem(error: unknown): { ok: false; message: string } {
  if (error instanceof MarketError || error instanceof PackageError)
    return { ok: false, message: error.message.slice(0, 500) }
  return { ok: false, message: '无法完成企业市场操作，请刷新后重试。' }
}

type Options = {
  session: PrivateSession
  allowLoopback: boolean
  signal: AbortSignal
  version: string
  home: string
  provider: PluginCenterProvider
  prompts: PluginInstallPrompts
  changed(plugin?: string): void
}

export async function writePluginPreference(
  provider: PluginCenterProvider,
  id: string,
  enabled: boolean
): Promise<void> {
  const write = await provider.setPluginEnabled({ pluginId: id, enabled })
  const readback = z
    .object({
      readback: z.object({
        config: z.object({
          plugins: z.record(z.string(), z.object({ enabled: z.boolean().optional() }))
        })
      })
    })
    .parse(write)
  if (readback.readback.config.plugins[id]?.enabled !== enabled)
    throw new MarketError('无法核对原生插件的启用状态。')
}

export class EnterpriseMarket {
  readonly policy: MarketPolicy
  readonly client: MarketClient
  private readonly control: DesktopControl
  private readonly installer: MarketInstaller
  constructor(private readonly options: Options) {
    const changed = (id?: string): void => {
      if (!options.signal.aborted) options.changed(id)
    }
    this.client = new MarketClient(options)
    this.control = new DesktopControl(options, {
      reconcile: () => void this.policy.reconcile(),
      invalidate: (id) => {
        this.client.invalidate(id)
        changed()
      },
      disable: (event) => {
        this.client.invalidate(event.itemId)
        this.policy.disable(event)
        changed()
      }
    })
    this.policy = new MarketPolicy(new Installations(options.home), this.control, {
      signal: options.signal,
      setPlugin: (id, enabled) => writePluginPreference(options.provider, id, enabled),
      changed: (item) => changed(item?.type === 'PLUGIN' ? pluginId(item.name) : undefined)
    })
    this.installer = new MarketInstaller(
      options.provider,
      options.prompts,
      this.client,
      this.policy
    )
  }

  async start(): Promise<void> {
    await this.policy.initialize()
    this.control.start()
  }

  suspend(): void {
    this.client.invalidate()
    this.policy.suspend()
  }

  resume(): void {
    this.suspend()
    this.control.resume()
  }

  private card(row: Row & { sourceSha256?: string }): MarketCard {
    const item = this.policy.store.items.get(row.itemId)
    const local =
      item && item.name === row.name && item.type === row.type
        ? {
            installationId: item.installationId,
            version: item.version,
            state: this.policy.status(item),
            updateAvailable:
              item.version !== row.version ||
              Boolean(row.sourceSha256 && row.sourceSha256 !== item.sourceSha256)
          }
        : undefined
    return { ...marketSummary.strip().parse(row), icon: this.client.image(row, 'icon'), local }
  }

  async list(input: MarketListInput, signal?: AbortSignal): Promise<MarketListResult> {
    try {
      if (input.installed) {
        this.policy.store.assertReadable()
        const query = input.query.toLowerCase()
        const items = [...this.policy.store.items.values()]
          .filter(
            (item) =>
              item.type === input.type &&
              (!input.tag || item.tags.includes(input.tag)) &&
              [item.name, item.description ?? '', ...item.tags].some((value) =>
                value.toLowerCase().includes(query)
              )
          )
          .sort((a, b) => a.name.localeCompare(b.name))
        const start = (input.page - 1) * 20
        return {
          ok: true,
          items: items.slice(start, start + 20).map((item) => this.card(item)),
          total: items.length,
          more: items.length > start + 20
        }
      }
      const { items, total, more } = await this.client.list(input, signal)
      return { ok: true, items: items.map((row) => this.card(row)), total, more }
    } catch (error) {
      return problem(error)
    }
  }

  async detail(input: MarketDetailInput, signal?: AbortSignal): Promise<MarketDetailResult> {
    try {
      const row = await this.client.detail(input, signal)
      return {
        ok: true,
        item: {
          ...this.card(row),
          releaseRef: row.releaseRef,
          installationPaused: row.installationPaused,
          packageVersion: row.packageVersion,
          skills: row.skills,
          display: row.display && marketDisplay.parse(row.display),
          screenshot: this.client.image(row, 'screenshot')
        }
      }
    } catch (error) {
      return problem(error)
    }
  }

  async act(input: MarketActionInput): Promise<MarketActionResult> {
    const { items } = this.policy.store
    const previous = items.get(input.itemId)
    try {
      const applied = await this.installer.act(input, this.options.signal)
      return { ok: true, cancelled: !applied }
    } catch (error) {
      return problem(error)
    } finally {
      // MarketPolicy owns plugin invalidation. Refresh the list even on a partial write.
      if (!this.options.signal.aborted && items.get(input.itemId) !== previous)
        this.options.changed()
    }
  }
}
