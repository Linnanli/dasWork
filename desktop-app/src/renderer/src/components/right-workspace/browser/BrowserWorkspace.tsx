import {
  ArrowLeftIcon,
  EllipsisIcon,
  ArrowRightIcon,
  CircleStopIcon,
  MessageSquarePlusIcon,
  Globe2Icon,
  RefreshCwIcon
} from 'lucide-react'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  BROWSER_WORKSPACE_API_VERSION,
  type BrowserControl,
  type BrowserSelection,
  type BrowserWorkspaceBounds,
  type BrowserWorkspaceEvent,
  type BrowserWorkspaceViewSnapshot
} from '../../../../../shared/browserWorkspaceApi'
import type { RightWorkspaceTab } from '../workspaceState'
import { BrowserSettingsPanel } from './BrowserSettingsPanel'
import { BrowserReferenceContext, permissionNames } from './browserReferenceContext'
import { browserWorkspaceBounds } from './browserWorkspaceMove'
import { normalizeBrowserUrl } from './browserWorkspaceUrl'

type Props = {
  tab: Extract<RightWorkspaceTab, { type: 'browser' }>
  workspaceId: string
  onRuntimeChange(runtime: { browserViewId?: string; title?: string }): void
}

export function BrowserWorkspace({ tab, workspaceId, onRuntimeChange }: Props): React.JSX.Element {
  const attachment = useContext(BrowserReferenceContext)
  const [view, setView] = useState<BrowserWorkspaceViewSnapshot>()
  const [managing, setManaging] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<{ documentId: string; selection: BrowserSelection }>()
  const selection = picked?.documentId === view?.documentId ? picked?.selection : undefined
  const [comment, setComment] = useState('')
  const [draftUrl, setDraftUrl] = useState<string>()
  const currentUrl = view?.url ?? tab.initialUrl ?? ''
  const address = draftUrl ?? (currentUrl === 'about:blank' ? '' : currentUrl)
  const [error, setError] = useState<string>()
  const surfaceRef = useRef<HTMLDivElement>(null)
  const openedInitialUrl = useRef<string | undefined>(undefined)

  const updateBounds = useCallback(async (): Promise<BrowserWorkspaceBounds | undefined> => {
    const viewId = tab.browserViewId
    const surface = surfaceRef.current
    if (!viewId || !surface) return undefined
    const bounds = browserWorkspaceBounds(surface)
    if (!bounds) return undefined
    await window.desktopApp.workspace.browser.setBounds({
      version: BROWSER_WORKSPACE_API_VERSION,
      viewId,
      bounds
    })
    return bounds
  }, [tab.browserViewId])

  useEffect(() => {
    const unsubscribe = window.desktopApp.workspace.browser.onEvent((event) => {
      if (!belongsToTab(event, tab.browserViewId)) return
      if (event.type === 'destroyed') {
        setView(undefined)
        return
      }
      setView(event.view)
      if (event.view.title) onRuntimeChange({ title: event.view.title })
    })
    return unsubscribe
  }, [onRuntimeChange, tab.browserViewId])

  useEffect(() => {
    const viewId = tab.browserViewId
    const surface = surfaceRef.current
    if (!viewId || !surface) return
    let active = true
    let revealGeneration = 0
    const reveal = async (): Promise<void> => {
      const generation = ++revealGeneration
      try {
        const bounds = await updateBounds()
        if (!active || generation !== revealGeneration || !bounds) return
        const next = await window.desktopApp.workspace.browser.show({
          version: BROWSER_WORKSPACE_API_VERSION,
          viewId
        })
        if (active && generation === revealGeneration) setView(next)
      } catch (cause) {
        if (active && generation === revealGeneration) {
          setError(cause instanceof Error ? cause.message : '浏览器视图无法显示。')
        }
      }
    }
    const observer = new ResizeObserver(() => void reveal())
    observer.observe(surface)
    const workspaceShell = surface.closest<HTMLElement>(
      '[data-workspace-panel-shell="true"], [data-slot="right-workspace-shell"]'
    )
    if (workspaceShell) observer.observe(workspaceShell)
    void reveal()
    return () => {
      active = false
      revealGeneration += 1
      observer.disconnect()
      void window.desktopApp.workspace.browser
        .hide({
          version: BROWSER_WORKSPACE_API_VERSION,
          viewId
        })
        .catch(() => undefined)
    }
  }, [tab.browserViewId, updateBounds])

  const createBrowserView = useCallback(
    (url: string): void => {
      const bounds = browserWorkspaceBounds(surfaceRef.current)
      if (!bounds) return
      void window.desktopApp.workspace.browser
        .create({ version: BROWSER_WORKSPACE_API_VERSION, workspaceId, tabId: tab.id, url, bounds })
        .then((next) => {
          setView(next)
          onRuntimeChange({ browserViewId: next.viewId, title: next.title ?? 'Browser' })
        })
        .catch((cause) => setError(cause instanceof Error ? cause.message : '页面无法打开。'))
    },
    [onRuntimeChange, workspaceId, tab.id]
  )

  useEffect(() => {
    const url = normalizeBrowserUrl(tab.initialUrl ?? '')
    if (!url || tab.browserViewId || openedInitialUrl.current === url) return
    openedInitialUrl.current = url
    createBrowserView(url)
  }, [createBrowserView, tab.browserViewId, tab.initialUrl])

  const navigate = (input = address): void => {
    setManaging(false)
    const url = normalizeBrowserUrl(input)
    if (!url) {
      setError('请输入有效的 HTTP 或 HTTPS 地址。')
      return
    }
    setError(undefined)
    const bounds = browserWorkspaceBounds(surfaceRef.current)
    if (!bounds) return
    setDraftUrl(undefined)
    if (!tab.browserViewId) {
      createBrowserView(url)
      return
    }
    void window.desktopApp.workspace.browser
      .navigate({ version: BROWSER_WORKSPACE_API_VERSION, viewId: tab.browserViewId, url })
      .then(setView)
      .catch((cause) => setError(cause instanceof Error ? cause.message : '页面无法打开。'))
  }

  const control = async (command: BrowserControl['command']): Promise<void> => {
    if (!view?.documentId || view.viewId !== tab.browserViewId) return
    setError(undefined)
    try {
      const result = await window.desktopApp.workspace.browser.control({
        version: 1,
        viewId: view.viewId,
        documentId: view.documentId,
        command
      })
      if (command.action === 'annotate') {
        setPicked(result && { documentId: view.documentId, selection: result })
        setComment('')
      }
    } catch {
      setError(
        command.action === 'resume' ? '请返回原站点再交还控制权。' : '页面或请求已失效，请重试。'
      )
    }
  }

  const invokeViewAction = (action: 'goBack' | 'goForward' | 'reload' | 'stop'): void => {
    if (!tab.browserViewId) return
    setDraftUrl(undefined)
    void window.desktopApp.workspace.browser[action]({
      version: BROWSER_WORKSPACE_API_VERSION,
      viewId: tab.browserViewId
    })
      .then(setView)
      .catch((cause) => setError(cause instanceof Error ? cause.message : '浏览器操作失败。'))
  }

  return (
    <div data-workspace-browser-tab-id={tab.id} className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border/70 px-3">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-8"
          disabled={!view?.canGoBack}
          aria-label="Back"
          onClick={() => invokeViewAction('goBack')}
        >
          <ArrowLeftIcon className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-8"
          disabled={!view?.canGoForward}
          aria-label="Forward"
          onClick={() => invokeViewAction('goForward')}
        >
          <ArrowRightIcon className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-8"
          disabled={!tab.browserViewId}
          aria-label={view?.loading ? 'Stop loading' : 'Refresh'}
          onClick={() => invokeViewAction(view?.loading ? 'stop' : 'reload')}
        >
          {view?.loading ? (
            <CircleStopIcon className="size-4" />
          ) : (
            <RefreshCwIcon className="size-4" />
          )}
        </Button>
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault()
            navigate()
          }}
        >
          <div className="relative">
            {view?.faviconUrl ? (
              <img
                src={view.faviconUrl}
                alt=""
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              />
            ) : (
              <Globe2Icon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            )}
            <Input
              value={address}
              onChange={(event) => setDraftUrl(event.target.value)}
              className="h-8 border-transparent bg-muted/70 pl-8 text-sm focus-visible:bg-background"
              placeholder="输入 HTTP 或 HTTPS 地址"
              aria-label="Browser address"
              title={view?.title}
            />
          </div>
        </form>
        {attachment ? (
          <Button
            type="button"
            size="icon-xs"
            className="size-8"
            variant={
              attachment.selected &&
              'viewId' in attachment.selected &&
              attachment.selected.documentId === view?.documentId
                ? 'secondary'
                : 'ghost'
            }
            aria-label="引用此标签页"
            title="引用此标签页，允许 AI 在下一条消息中读取和操作原页"
            disabled={
              attachment.disabled ||
              !view?.documentId ||
              view.viewId !== tab.browserViewId ||
              view.url === 'about:blank'
            }
            onClick={() => {
              if (!view?.documentId) return
              const { viewId, documentId, url, title } = view
              attachment.select({ viewId, documentId, url, title })
            }}
          >
            <MessageSquarePlusIcon className="size-4" />
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon-xs"
          className="size-8"
          variant="ghost"
          aria-label="浏览器设置、历史和下载"
          aria-expanded={managing}
          onClick={() => setManaging(!managing)}
        >
          <EllipsisIcon className="size-4" />
        </Button>
      </div>
      {view?.controlled && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-muted/50 px-3 py-1 text-xs">
          <span className="mr-auto">
            {view.handoffId ? '由你操作，AI 已暂停' : '本轮 AI 可操作此页'}
          </span>
          {view.handoffId && (
            <Button
              type="button"
              size="sm"
              disabled={!view.documentId}
              onClick={() => void control({ action: 'resume', id: view.handoffId! })}
            >
              交还给 AI
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!view.documentId}
            onClick={() => void control({ action: 'release' })}
          >
            结束授权
          </Button>
        </div>
      )}
      {view?.prompt && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1 text-xs">
          <span className="min-w-0 break-all">
            {view.prompt.origin} 请求使用{permissionNames[view.prompt.permission]}
          </span>
          {[false, true].map((allow) => (
            <Button
              key={String(allow)}
              type="button"
              variant={allow ? 'outline' : 'secondary'}
              size="sm"
              onClick={() => void control({ action: 'permission', allow, id: view.prompt!.id })}
            >
              {allow ? '允许此页' : '拒绝'}
            </Button>
          ))}
        </div>
      )}
      {managing && (
        <BrowserSettingsPanel
          view={view}
          canAttach={!!attachment && !attachment.disabled && !picking}
          onNavigate={navigate}
          onRevoke={(permission) => void control({ action: 'revoke', permission })}
          onBackground={() => {
            const url = normalizeBrowserUrl(address)
            if (!url) {
              setError('请先在地址栏输入 HTTP 或 HTTPS 地址。')
              return
            }
            setError(undefined)
            attachment?.select({ background: true, url })
            setManaging(false)
          }}
          onAnnotate={() => {
            setManaging(false)
            setPicking(true)
            void control({ action: 'annotate' }).finally(() => setPicking(false))
          }}
        />
      )}
      {picking && <p className="shrink-0 px-3 py-2 text-xs">点击元素或拖选区域，按 Esc 取消。</p>}
      {selection && view?.documentId && (
        <form
          className="shrink-0 space-y-1 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!view.documentId || !comment.trim() || attachment?.disabled) return
            attachment?.select({
              viewId: view.viewId,
              documentId: view.documentId,
              url: view.url,
              title: view.title,
              annotation: { ...selection, comment: comment.trim() }
            })
            setPicked(undefined)
          }}
        >
          <p className="text-xs">{selection.label}</p>
          <Input
            aria-label="网页批注"
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="输入批注"
          />
          <Button type="submit" size="sm" disabled={!comment.trim() || attachment?.disabled}>
            添加到聊天
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(undefined)}>
            取消
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="shrink-0 px-3 py-1 text-xs text-destructive">
          {error}
        </p>
      )}
      <div
        ref={surfaceRef}
        data-workspace-browser-surface="true"
        className="relative min-h-0 flex-1"
      >
        {!tab.browserViewId ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <Globe2Icon className="size-9 text-muted-foreground" />
            <div>
              <h2 className="text-lg font-semibold">开始浏览</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                输入一个 HTTP 或 HTTPS 地址以在隔离浏览器标签中打开。
              </p>
            </div>
          </div>
        ) : view?.error ? (
          <div role="alert" className="p-4 text-sm text-destructive">
            {view.error}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function belongsToTab(event: BrowserWorkspaceEvent, viewId: string | undefined): boolean {
  return Boolean(viewId && event.view.viewId === viewId)
}
