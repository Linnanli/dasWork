import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import {
  PLUGIN_CENTER_API_VERSION,
  type ManagedMcpServer,
  type PluginCenterApp,
  type PluginCenterManageConnectorRequest,
  type PluginCenterMutationResult,
  type PluginCenterPlugin,
  type PluginCenterPluginDetail
} from '../../shared/pluginCenterApi'
import type { AuthService } from '../auth/AuthService'

// Cold OAuth servers can use LiteLLM's full tools/list deadline on startup and reload.
export const MANAGED_MCP_DISCOVERY_SECONDS = 30

const binding = z.strictObject({
  pluginId: z.string().min(1).max(512),
  marketplaceId: z.string().min(1).max(512),
  appId: z.string().min(1).max(512)
})
const connector = z.strictObject({
  serverId: z.string().uuid(),
  alias: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u),
  name: z.string().min(1).max(128),
  oauth: z.boolean(),
  status: z.enum(['disconnected', 'connected', 'paused', 'reauthorize', 'failed']),
  bindings: z.array(binding)
})
type Connector = z.infer<typeof connector>
function matches(plugin: PluginCenterPlugin, b: z.infer<typeof binding>): boolean {
  return b.pluginId === plugin.id && b.marketplaceId === plugin.marketplaceId
}

function state(
  c: Connector
): Pick<PluginCenterApp, 'managed' | 'accessible' | 'enabled' | 'canToggle'> {
  return {
    managed: { serverId: c.serverId, status: c.status, oauth: c.oauth },
    accessible: c.status === 'connected',
    enabled: c.status !== 'paused',
    canToggle: false
  }
}

// One cache per signed-in workbench. No token, authorization URL or gateway configuration crosses IPC.
export class ManagedConnectors {
  private cache?: { until: number; rows: Promise<Connector[]> }
  private preferenceWrite = Promise.resolve()
  constructor(
    private readonly auth: Pick<AuthService, 'connectorRequest'>,
    private readonly base: string,
    private readonly scope: AbortSignal,
    private readonly accountRoot: string,
    private readonly open: (url: string) => Promise<void>,
    private readonly refreshTools?: (
      threadId: string,
      alias: string,
      action: 'connect' | 'disconnect'
    ) => Promise<boolean>
  ) {}

  private directory(refresh = false): Promise<Connector[]> {
    if (this.scope.aborted) return Promise.resolve([])
    if (!refresh && this.cache && this.cache.until > Date.now()) return this.cache.rows
    const rows = this.auth
      .connectorRequest('/mcp', undefined, AbortSignal.any([this.scope, AbortSignal.timeout(4000)]))
      .then((value) => z.array(connector).parse(value))
      .catch(() => [] as Connector[])
    this.cache = { until: Date.now() + 30_000, rows }
    return rows
  }

  async detail(detail: PluginCenterPluginDetail): Promise<PluginCenterPluginDetail> {
    const apps = new Map(detail.apps.map((a) => [a.id, a]))
    for (const c of await this.directory())
      for (const b of c.bindings) {
        if (!matches(detail.plugin, b)) continue
        const original = apps.get(b.appId)
        apps.set(b.appId, {
          id: b.appId,
          name: original?.name ?? c.name,
          icon: original?.icon,
          description: original?.description ?? '企业托管连接器',
          mention: original?.mention ?? {
            path: 'app://' + encodeURIComponent(b.appId),
            name: c.name
          },
          multiAccountCapability: 'unsupported',
          ...state(c)
        })
      }
    return { ...detail, apps: [...apps.values()].slice(0, 50) }
  }

  async apps(native: PluginCenterApp[]): Promise<PluginCenterApp[]> {
    const apps = new Map(native.map((a) => [a.id, a]))
    for (const c of await this.directory())
      for (const b of c.bindings) {
        const old = apps.get(b.appId)
        if (old && old.managed?.serverId !== c.serverId) continue
        apps.set(b.appId, {
          id: b.appId,
          name: c.name,
          sourceKind: 'marketplace',
          pluginDisplayNames: [],
          pluginIds: [...new Set([...(old?.pluginIds ?? []), b.pluginId])],
          ...state(c)
        })
      }
    return [...apps.values()]
  }

  private get preferenceFile(): string {
    return join(this.accountRoot, 'enabled-enterprise-mcp.json')
  }

  private async enabledIds(): Promise<Set<string>> {
    try {
      const data = JSON.parse(await readFile(this.preferenceFile, 'utf8'))
      return new Set(z.array(z.string().uuid()).parse(data))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn('[managed-mcp] PREFERENCES_UNAVAILABLE')
      return new Set()
    }
  }

  private setEnabled(serverId: string, enabled: boolean, signal: AbortSignal): Promise<void> {
    const write = this.preferenceWrite.then(async () => {
      const ids = await this.enabledIds()
      if (enabled) ids.add(serverId)
      else ids.delete(serverId)
      signal.throwIfAborted()
      const temp = this.preferenceFile + '.' + randomUUID()
      try {
        await writeFile(temp, JSON.stringify([...ids].sort()), { mode: 0o600, flag: 'wx' })
        signal.throwIfAborted()
        await rename(temp, this.preferenceFile)
      } catch (error) {
        await unlink(temp).catch(() => undefined)
        throw error
      }
    })
    this.preferenceWrite = write.catch(() => undefined)
    return write
  }

  async servers(refresh = false): Promise<ManagedMcpServer[]> {
    const [rows, ids] = await Promise.all([this.directory(refresh), this.enabledIds()])
    return rows.map(({ serverId, name, oauth, status }) => ({
      serverId,
      name,
      oauth,
      status,
      enabled: ids.has(serverId)
    }))
  }

  async aliases(): Promise<string[]> {
    const ids = await this.enabledIds()
    if (!ids.size) return []
    return (await this.directory(true))
      .filter((c) => ids.has(c.serverId) && c.status === 'connected')
      .map((c) => c.alias)
      .sort()
  }

  async manage(
    input: PluginCenterManageConnectorRequest,
    caller?: AbortSignal
  ): Promise<PluginCenterMutationResult> {
    const signal = AbortSignal.any([
      this.scope,
      AbortSignal.timeout(305000),
      ...(caller ? [caller] : [])
    ])
    const { serverId, action } = input
    const reply = (
      status: PluginCenterMutationResult['status'],
      message?: string
    ): PluginCenterMutationResult => ({
      version: PLUGIN_CENTER_API_VERSION,
      status,
      message,
      changedConnectorId: serverId,
      changedSections: ['apps', 'mcp']
    })
    try {
      signal.throwIfAborted()
      const c =
        action === 'disable'
          ? undefined
          : (await this.directory()).find((v) => v.serverId === serverId)
      if (action === 'enable' || action === 'disable') {
        if (action === 'enable' && (!c || c.status === 'paused'))
          return reply('partial', '连接器已暂停或未获授权。')
        await this.setEnabled(serverId, action === 'enable', signal)
        return reply('applied', '已保存到本机，下次恢复或新建对话时生效。')
      }
      if (!c?.oauth || c.status === 'paused') return reply('partial', '连接器已暂停或未获授权。')
      if (action === 'disconnect') {
        await this.auth.connectorRequest('/mcp/disconnect', { serverId }, signal)
      } else {
        const { flowId } = z
          .strictObject({ flowId: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) })
          .parse(await this.auth.connectorRequest('/mcp/connect', { serverId }, signal))
        signal.throwIfAborted()
        const start = new URL(this.base.replace(/\/+$/u, '') + '/desktop/ai/mcp/start/' + flowId)
        if (start.protocol !== 'https:' || start.username || start.password)
          throw new Error('invalid origin')
        await this.open(start.href)
        for (;;) {
          await delay(1500, undefined, { signal })
          const { status } = z
            .strictObject({
              status: z.enum(['authorizing', 'cancelled', 'expired', 'connected', 'failed'])
            })
            .parse(await this.auth.connectorRequest('/mcp/result', { flowId }, signal))
          if (status === 'authorizing') continue
          if (status === 'cancelled') return reply('cancelled')
          if (status !== 'connected') return reply('partial', '授权未完成，请重新连接。')
          break
        }
      }
      this.cache = undefined
      if (input.threadId && this.refreshTools) {
        const verified = await this.refreshTools(input.threadId, c.alias, action).catch(() => false)
        if (!verified)
          return reply('applied', '授权状态已更新，工具列表将在下次恢复或新建对话时更新。')
      }
      return reply('applied')
    } catch {
      return signal.aborted && !signal.reason?.name?.includes('Timeout')
        ? reply('cancelled')
        : reply('partial', '连接器操作未完成，请稍后重试。')
    } finally {
      this.cache = undefined
    }
  }
}

// Only called after enterprise bootstrap. Personal and plugin MCP servers retain their own settings.
export function withManagedMcp(
  config: Record<string, unknown> | undefined,
  inferenceBase: string,
  key: string,
  aliases: string[]
): Record<string, unknown> | undefined {
  const servers = { ...(config?.mcp_servers as Record<string, unknown>) }
  delete servers.daswork_managed
  if (aliases.length) {
    const url = new URL('/mcp', inferenceBase)
    if (url.protocol === 'https:' && !url.username && !url.password)
      servers.daswork_managed = {
        url: url.href,
        enabled: true,
        required: false,
        startup_timeout_sec: MANAGED_MCP_DISCOVERY_SECONDS,
        http_headers: { Authorization: 'Bearer ' + key, 'x-mcp-servers': aliases.join(',') }
      }
  }
  return Object.keys(servers).length || config ? { ...config, mcp_servers: servers } : undefined
}
