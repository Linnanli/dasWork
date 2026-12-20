import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { PuzzleIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PluginPageContext } from '../plugin-pages/useOpenPluginPage'
import type { AssistantRenderUnit } from '@/lib/assistantRenderUnits'
import { pluginConversationRequest } from '@/composer/pluginConversation'
import type { PluginRecommendation } from '../../../../shared/pluginConversation'
import { PLUGIN_CENTER_API_VERSION } from '../../../../shared/pluginCenterApi'
import { useMcpAuthorization } from '../plugin-center/McpAuthorization'
import {
  getPluginCenterCatalogResource,
  getPluginCenterInstalledResource,
  getPluginCenterPluginDetailResource
} from '../plugin-center/pluginCenterDataResource'

function suggestionCalls(unit: AssistantRenderUnit): string[] {
  if (unit.type === 'reasoning-group') return unit.children.flatMap(suggestionCalls)
  if (unit.type === 'tool-group')
    return unit.children.flatMap((child) =>
      child.status === 'complete' &&
      child.source?.server === 'codex_apps' &&
      child.source.appKey === 'connector_openai_plugin_management'
        ? [...child.source.callIds]
        : []
    )
  if (
    unit.type === 'entry' &&
    unit.item?.status === 'completed' &&
    unit.mcpSource?.server === 'codex_apps' &&
    unit.mcpSource.appKey === 'connector_openai_plugin_management'
  )
    return [...unit.mcpSource.callIds]
  return []
}

// Transcript text is not proof of a suggestion. Main resolves the original
// call and verifies the connector and resource identity before returning data.
export function PluginRecommendations({
  unit,
  cwd
}: {
  unit: AssistantRenderUnit
  cwd?: string
}): React.JSX.Element | null {
  const page = useContext(PluginPageContext)
  const calls = suggestionCalls(unit)
  if (!page?.threadId || !calls.length) return null
  return (
    <>
      {[...new Set(calls)].map((callId) => (
        <RecommendationList
          key={page.threadId + ':' + callId}
          threadId={page.threadId}
          callId={callId}
          cwd={cwd}
        />
      ))}
    </>
  )
}

function RecommendationList({
  threadId,
  callId,
  cwd
}: {
  threadId: string
  callId: string
  cwd?: string
}): React.JSX.Element | null {
  const [items, setItems] = useState<PluginRecommendation[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    void window.desktopApp.pluginPages?.recommendations?.({ threadId, callId }).then(
      (results) => {
        if (active) setItems(results)
      },
      () => {
        if (active) setFailed(true)
      }
    )
    return () => {
      active = false
    }
  }, [threadId, callId, attempt])
  if (failed)
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setFailed(false)
          retry((v) => v + 1)
        }}
      >
        重新获取插件建议
      </Button>
    )
  if (!items.length) return null
  return (
    <div className="my-3 grid gap-2">
      {items.map((item) => (
        <RecommendationCard
          key={item.pluginId}
          item={item}
          threadId={threadId}
          callId={callId}
          cwd={cwd}
        />
      ))}
    </div>
  )
}

function RecommendationCard({
  item,
  threadId,
  callId,
  cwd
}: {
  item: PluginRecommendation
  threadId: string
  callId: string
  cwd?: string
}): React.JSX.Element {
  const api = window.desktopApp.plugins
  const context = useMemo(
    () => ({ version: PLUGIN_CENTER_API_VERSION, threadId, cwd }) as const,
    [threadId, cwd]
  )
  const { authorizePlugin, dialog } = useMcpAuthorization({
    api,
    requestContext: context,
    scopeKey: threadId + ':' + item.pluginId
  })
  const [feedback, setFeedback] = useState('')
  const [state, setState] = useState<'available' | 'busy' | 'installed' | 'connected' | 'declined'>(
    'available'
  )
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    return () => controller.abort()
  }, [])
  const handle = async (install: boolean): Promise<void> => {
    const signal = active.current?.signal
    if (!signal || signal.aborted || state === 'busy') return
    setState('busy')
    let installed = state === 'installed'
    try {
      if (install) {
        setFeedback('正在核对插件…')
        const detail = await api.getPluginDetail({
          ...context,
          plugin: { id: item.pluginId, marketplaceId: item.marketplaceId },
          forceRefresh: true
        })
        if (detail.status !== 'ready' || detail.detail.plugin.marketplaceId !== item.marketplaceId)
          throw Error('该插件在当前市场不可用。')
        const entry = detail.detail.plugin
        const plugin = { id: entry.id, marketplaceId: item.marketplaceId }
        let latest = detail.detail
        let requiresApp = false
        if (!entry.installed) {
          if (!entry.canInstall || installed) throw Error('无法确认安装状态，请在插件中心核对。')
          signal.throwIfAborted()
          setFeedback('正在安装…')
          const result = await api.installPlugin({ ...context, plugin })
          if (result.status === 'cancelled') throw Error('已取消安装。')
          if (result.status !== 'applied' && result.status !== 'unchanged')
            throw Error('安装未完成，请在插件中心检查。')
          installed = true
          requiresApp = !!result.needsAppConnection
          getPluginCenterCatalogResource(api, cwd).invalidate()
          getPluginCenterInstalledResource(api, cwd).invalidate()
          getPluginCenterPluginDetailResource(api, plugin, cwd).invalidate()
          const refreshed = await api.getPluginDetail({ ...context, plugin, forceRefresh: true })
          if (refreshed.status !== 'ready') throw Error('请在插件中心核对安装状态。')
          latest = refreshed.detail
        }
        if (
          !latest.plugin.installed ||
          !latest.plugin.enabled ||
          latest.plugin.id !== plugin.id ||
          latest.plugin.marketplaceId !== plugin.marketplaceId
        )
          throw Error('请在插件中心检查插件是否已启用。')
        installed = true
        signal.throwIfAborted()
        setFeedback('正在检查连接…')
        const connected = await authorizePlugin(latest)
        if (connected === false) throw Error('尚未完成插件授权。')
        if (connected === null && (requiresApp || latest.apps.length || latest.mcpServers.length))
          throw Error('当前账号没有可用连接，请在插件中心检查。')
      }
      signal.throwIfAborted()
      setFeedback('等待确认继续任务…')
      await pluginConversationRequest({
        threadId,
        pageId: callId,
        signal,
        method: 'ui/message',
        params: {
          role: 'user',
          content: [
            {
              type: 'text',
              text: install
                ? '推荐的插件已就绪，请继续原任务。'
                : '本次跳过该插件，请使用其他方式继续原任务。'
            }
          ]
        }
      })
      setState(install ? 'connected' : 'declined')
      setFeedback(install ? '已连接，已提交后续消息。' : '已跳过，已提交后续消息。')
    } catch (error) {
      if (signal.aborted) return
      setState(installed ? 'installed' : 'available')
      const message = error instanceof Error ? error.message : ''
      setFeedback(
        message.startsWith('PLUGIN_')
          ? '尚未继续任务，请检查对话状态。'
          : message || '操作失败，请在插件中心核对。'
      )
    }
  }
  return (
    <section
      data-slot="plugin-recommendation"
      className="rounded-xl border bg-background p-3 text-sm"
    >
      <div className="flex items-center gap-2">
        <PuzzleIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{item.title}</span>
      </div>
      {item.description && (
        <p className="mt-1 text-xs break-words text-muted-foreground">{item.description}</p>
      )}
      {feedback && (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          {feedback}
        </p>
      )}
      {state !== 'connected' && state !== 'declined' && (
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={state === 'busy'}
            onClick={() => void handle(false)}
          >
            跳过
          </Button>
          <Button size="sm" disabled={state === 'busy'} onClick={() => void handle(true)}>
            {state === 'installed' ? '连接并继续' : '安装并继续'}
          </Button>
        </div>
      )}
      {dialog}
    </section>
  )
}
