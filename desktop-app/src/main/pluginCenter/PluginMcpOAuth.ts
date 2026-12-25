import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import {
  PLUGIN_CENTER_API_VERSION,
  type PluginCenterLoginMcpServerRequest,
  type PluginCenterMutationResult,
  type PluginCenterSnapshot
} from '../../shared/pluginCenterApi'

type PendingLogin = { name: string; pluginId?: string; stale: boolean }
type LoginDependencies = {
  login: CodexContextCatalogClient['loginMcpServer']
  open: (url: string) => Promise<void>
  invalidate: (name: string) => void
  snapshot: () => Promise<PluginCenterSnapshot>
  verifyLegacyOwner: (pluginId: string) => Promise<boolean>
  canUsePlugin?: (pluginId: string) => boolean
}

const errors = {
  failed: '授权未完成，请在服务网站检查账号和权限后重试。',
  pending: '此服务已有授权请求。请完成原浏览器中的授权，或等待请求超时。',
  timeout: '等待授权超时，请重新连接。',
  unavailable: '无法发起或刷新授权，请检查服务是否允许此客户端登录。'
}

function problem(message: string): PluginCenterMutationResult {
  return { version: PLUGIN_CENTER_API_VERSION, status: 'partial', changedSections: [], message }
}

function findServer(
  snapshot: PluginCenterSnapshot,
  name: string
): PluginCenterSnapshot['mcp']['pluginServers' | 'userServers'][number] | undefined {
  return [...snapshot.mcp.pluginServers, ...snapshot.mcp.userServers].find((s) => s.id === name)
}

export class PluginMcpOAuth {
  private readonly attempts = new Set<PendingLogin>()
  private disposed = false

  dispose(): void {
    this.disposed = true
    this.attempts.clear()
  }

  invalidateServer(name: string): void {
    for (const attempt of this.attempts) if (attempt.name === name) attempt.stale = true
  }

  invalidatePlugin(pluginId: string): void {
    for (const attempt of this.attempts) if (attempt.pluginId === pluginId) attempt.stale = true
  }

  async authorize(
    input: PluginCenterLoginMcpServerRequest,
    dependencies: LoginDependencies,
    signal?: AbortSignal
  ): Promise<PluginCenterMutationResult> {
    const name = input.server.id
    const stale = (): PluginCenterMutationResult =>
      problem('服务已变更或不可用，请刷新后重新连接。')
    if (this.disposed || name === 'codex_apps' || name === 'daswork_app') return stale()
    const attempt: PendingLogin = { name, pluginId: input.pluginId, stale: false }
    this.attempts.add(attempt)
    const inactive = (): boolean =>
      this.disposed ||
      attempt.stale ||
      signal?.aborted === true ||
      Boolean(attempt.pluginId && dependencies.canUsePlugin?.(attempt.pluginId) === false)
    try {
      const server = findServer(await dependencies.snapshot(), name)
      if (
        !server?.enabled ||
        server.transport === 'stdio' ||
        !['notLoggedIn', 'oAuth'].includes(server.authStatus) ||
        (input.httpOrigin && input.httpOrigin !== server.httpOrigin)
      )
        return stale()
      const owner = 'pluginId' in server ? server.pluginId : undefined
      if (
        input.pluginId &&
        (server.origin !== 'plugin' ||
          (owner
            ? owner !== input.pluginId
            : !(await dependencies.verifyLegacyOwner(input.pluginId))))
      )
        return stale()
      attempt.pluginId = owner ?? input.pluginId
      if (inactive()) return stale()
      let opened = false
      const result = await dependencies.login(
        {
          name,
          openAuthorization: async (value) => {
            const url = new URL(value)
            if (url.protocol !== 'https:' || url.username || url.password || inactive())
              throw new Error('无效的授权请求。')
            await dependencies.open(url.href)
            opened = true
          }
        },
        { signal }
      )
      // Completion can arrive after dismissal. A failed reload also leaves the
      // old page's authority unknown. Never resume a stale or cancelled task.
      if (!this.disposed && (result === 'connected' || (opened && result === 'unavailable')))
        dependencies.invalidate(name)
      if (result !== 'connected') return problem(errors[result])
      if (inactive()) return stale()
      const snapshot = await dependencies.snapshot()
      const next = findServer(snapshot, name)
      if (
        inactive() ||
        !next?.enabled ||
        server.origin !== next.origin ||
        server.httpOrigin !== next.httpOrigin ||
        owner !== ('pluginId' in next ? next.pluginId : undefined)
      )
        return stale()
      if (next.authStatus !== 'oAuth' || !next.connected)
        return problem('授权后服务尚未连接，请刷新 MCP 服务并确认工具可用。')
      return {
        version: PLUGIN_CENTER_API_VERSION,
        status: 'applied',
        changedSections: ['mcp'],
        changedItemId: name,
        snapshot
      }
    } catch {
      return problem(errors.unavailable)
    } finally {
      this.attempts.delete(attempt)
    }
  }
}
