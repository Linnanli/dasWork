import * as React from 'react'
import { ExternalLinkIcon, Loader2Icon } from 'lucide-react'
import type {
  DesktopPluginCenterApi,
  PluginCenterMcpSnapshot,
  PluginCenterMutationResult,
  PluginCenterPluginDetail,
  PluginCenterRequestContext
} from '../../../../shared/pluginCenterApi'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { createPluginCenterRequestId } from './pluginCenterDataResource'

export type Server = PluginCenterMcpSnapshot['userServers' | 'pluginServers'][number]
type Authorize = (server: Server, pluginId?: string) => Promise<boolean>
type Attempt = {
  server: Server
  pluginId?: string
  requestId?: string
  trigger: Element | null
  resolve: (connected: boolean) => void
}
type Options = {
  api?: DesktopPluginCenterApi | null
  requestContext: PluginCenterRequestContext
  scopeKey: string
  onApplied?: (result: PluginCenterMutationResult) => void | Promise<void>
}
type Authorization = {
  authorize: Authorize
  authorizePlugin: (detail: PluginCenterPluginDetail) => Promise<boolean | null>
  dialog: React.ReactNode
}

export const McpAuthorizationContext = React.createContext<Authorize | null>(null)

export function canAuthorize(server: Server): boolean {
  return (
    server.enabled &&
    server.transport !== 'stdio' &&
    server.id !== 'codex_apps' &&
    server.id !== 'daswork_app' &&
    (server.authStatus === 'notLoggedIn' || server.authStatus === 'oAuth')
  )
}

// Only an exact native server declaration can stand in for a hosted connector.
// Similar display names (including user-configured servers) are not identities.
export function directPluginServer(
  snapshot: PluginCenterMcpSnapshot,
  pluginId: string,
  name: string
): Server | undefined {
  return snapshot.pluginServers.find(
    (server) =>
      (server.id === name || (server.pluginId === pluginId && server.name === name)) &&
      (!server.pluginId || server.pluginId === pluginId) &&
      server.id !== 'codex_apps' &&
      server.id !== 'daswork_app'
  )
}

export function appAliases(app: { id: string; name: string }): string[] {
  const aliases = [app.id, app.name]
  if ('pluginDisplayNames' in app && Array.isArray(app.pluginDisplayNames)) {
    aliases.push(...app.pluginDisplayNames)
  }
  if ('labels' in app && app.labels && typeof app.labels === 'object') {
    aliases.push(...Object.keys(app.labels), ...Object.values(app.labels))
  }
  return aliases.map(normalizeMcpIdentity)
}

export function normalizeMcpIdentity(value: string | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^connector[_-]/, '')
    .replace(/^mcp[_-]/, '')
    .replace(/[\s_-]+/g, '')
}

export function requiredPluginApps(
  detail: PluginCenterPluginDetail,
  snapshot: PluginCenterMcpSnapshot
): PluginCenterPluginDetail['apps'] {
  const direct = new Set(
    detail.mcpServers
      .filter((name) => directPluginServer(snapshot, detail.plugin.id, name)?.enabled)
      .map(normalizeMcpIdentity)
  )
  return detail.apps.filter(
    (app) => !!app.managed || app.accessible || !appAliases(app).some((alias) => direct.has(alias))
  )
}

export async function checkPluginConnections(
  detail: PluginCenterPluginDetail,
  snapshot: PluginCenterMcpSnapshot,
  authorize: Authorize
): Promise<boolean | null> {
  if (!detail.plugin.installed || !detail.plugin.enabled) return false
  const apps = requiredPluginApps(detail, snapshot)
  if (apps.some((app) => !app.enabled || !app.accessible)) return false
  for (const name of detail.mcpServers) {
    const server = directPluginServer(snapshot, detail.plugin.id, name)
    if (!server) {
      // Some plugin manifests also list their hosted app as an MCP dependency.
      const alias = normalizeMcpIdentity(name)
      if (!apps.some((app) => appAliases(app).some((id) => id === alias || id === alias + 'app')))
        return false
      continue
    }
    if (!server.enabled) return false
    if (server.connected && server.authStatus !== 'notLoggedIn') continue
    if (!canAuthorize(server) || !(await authorize(server, detail.plugin.id))) return false
  }
  return apps.length || detail.mcpServers.length ? true : null
}

export function useMcpAuthorization({
  api,
  requestContext,
  scopeKey,
  onApplied
}: Options): Authorization {
  const [prompt, setPrompt] = React.useState<{
    attempt: Attempt
    waiting: boolean
    error?: string
  } | null>(null)
  const current = React.useRef<Attempt | null>(null)
  const { cwd, threadId } = requestContext
  const scope = React.useMemo(
    () => ({ api, cwd, threadId, scopeKey }),
    [api, cwd, threadId, scopeKey]
  )

  const activeScope = React.useRef<typeof scope | null>(null)
  const settle = React.useCallback(
    (connected: boolean): void => {
      const attempt = current.current
      if (!attempt) return
      current.current = null
      if (attempt.requestId && !connected) api?.cancelRequest(attempt.requestId)
      setPrompt(null)
      attempt.resolve(connected)
    },
    [api]
  )

  React.useLayoutEffect(() => {
    activeScope.current = scope
    return () => {
      activeScope.current = null
      settle(false)
    }
  }, [scope, settle])

  const authorize = React.useCallback<Authorize>(
    (server, pluginId) => {
      if (activeScope.current !== scope || !api || current.current || !canAuthorize(server))
        return Promise.resolve(false)
      return new Promise<boolean>((resolve) => {
        const attempt = {
          trigger: document.activeElement,
          server,
          pluginId: pluginId ?? ('pluginId' in server ? server.pluginId : undefined),
          resolve
        }
        current.current = attempt
        setPrompt({ attempt, waiting: false })
      })
    },
    [api, scope]
  )

  const authorizePlugin = React.useCallback(
    async (detail: PluginCenterPluginDetail): Promise<boolean | null> => {
      if (!api || activeScope.current !== scope) return false
      const mcp = detail.mcpServers.length
        ? (
            await api.getSnapshot({
              ...requestContext,
              sections: ['mcp'],
              forceRefresh: true,
              includePluginDetails: false
            })
          ).snapshot.mcp
        : { pluginServers: [], userServers: [] }
      if (activeScope.current !== scope) return false
      const result = await checkPluginConnections(detail, mcp, authorize)
      return activeScope.current === scope ? result : false
    },
    [api, authorize, requestContext, scope]
  )

  const start = async (attempt: Attempt): Promise<void> => {
    if (!api || attempt !== current.current || attempt.requestId) return
    const { server, pluginId } = attempt
    const requestId = createPluginCenterRequestId()
    attempt.requestId = requestId
    setPrompt({ attempt, waiting: true })
    try {
      const result = await api.loginMcpServer(
        {
          ...requestContext,
          server: { id: server.id },
          ...(pluginId ? { pluginId } : {}),
          ...(server.httpOrigin ? { httpOrigin: server.httpOrigin } : {})
        },
        { requestId }
      )
      if (attempt !== current.current) return
      if (result.status === 'applied') {
        await onApplied?.(result)
        if (attempt === current.current) settle(true)
        return
      }
      setPrompt({ attempt, waiting: false, error: result.message ?? '连接未完成，请重试。' })
    } catch {
      if (attempt === current.current)
        setPrompt({ attempt, waiting: false, error: '服务连接失败，请检查服务后重试。' })
    } finally {
      delete attempt.requestId
    }
  }

  const server = prompt?.attempt.server
  const dialog =
    prompt && server ? (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) settle(false)
        }}
      >
        <DialogContent
          className="sm:max-w-sm"
          onCloseAutoFocus={(event) => {
            const target = prompt.attempt.trigger
            if (target instanceof HTMLElement && target.isConnected) {
              event.preventDefault()
              target.focus()
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="break-words pe-5">
              {server.authStatus === 'oAuth' ? '重新授权' : '连接'}{' '}
              {server.displayName ?? server.name}
            </DialogTitle>
            <DialogDescription className="break-words">
              {prompt.waiting
                ? '请在浏览器中完成授权。停止等待后不会继续当前任务，如需取消授权，请同时关闭浏览器中的授权页面。'
                : '请在浏览器中登录。可在服务网站撤销授权。'}
              {server.httpOrigin && (
                <span className="mt-2 block break-all font-mono text-xs">{server.httpOrigin}</span>
              )}
            </DialogDescription>
          </DialogHeader>
          {prompt.error && (
            <p role="alert" className="text-sm text-destructive">
              {prompt.error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => settle(false)}>
              {prompt.waiting ? '停止等待' : '取消'}
            </Button>
            <Button
              type="button"
              disabled={prompt.waiting}
              onClick={() => void start(prompt.attempt)}
            >
              {prompt.waiting ? <Loader2Icon className="animate-spin" /> : <ExternalLinkIcon />}
              {prompt.waiting ? '等待授权' : prompt.error ? '重试' : '在浏览器中授权'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ) : null
  return { authorize, authorizePlugin, dialog }
}
