import {
  ArrowLeftIcon,
  EllipsisIcon,
  ArrowRightIcon,
  CircleStopIcon,
  MessageSquarePlusIcon,
  PictureInPicture2Icon,
  Globe2Icon,
  RefreshCwIcon
} from 'lucide-react'
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  BROWSER_WORKSPACE_API_VERSION,
  type BrowserControl,
  type BrowserAnnotation,
  type BrowserReference,
  browserAnnotations,
  maxBrowserAnnotations,
  type BrowserSelection,
  type BrowserWorkspaceBounds,
  type BrowserWorkspaceEvent,
  type BrowserWorkspaceViewSnapshot
} from '../../../../../shared/browserWorkspaceApi'
import type { RightWorkspaceTab } from '../workspaceState'
import { BrowserPreferencesContext } from './useBrowserSettings'
import { BrowserSettingsPanel } from './BrowserSettingsPanel'
import { BrowserReferenceContext, permissionNames } from './browserReferenceContext'
import { browserWorkspaceBounds } from './browserWorkspaceMove'
import { normalizeBrowserUrl } from './browserWorkspaceUrl'

export type BrowserWorkspaceDraft = {
  url?: string
  picked?: { documentId: string; selection: BrowserSelection }
  comment: string
}

const previewErrors = {
  protected: '为保护登录或支付信息，此页不提供截图。',
  stale: '选区已移动或不可见，请重新选择。',
  large: '截图过大，请缩小选区。',
  unavailable: '选区截图不可用。'
}

type Props = {
  tab: Extract<RightWorkspaceTab, { type: 'browser' }>
  workspaceId: string
  draft?: BrowserWorkspaceDraft
  onRuntimeChange(runtime: {
    browserViewId?: string
    title?: string
    browserDraft?: BrowserWorkspaceDraft
  }): void
}

export function BrowserWorkspace({
  tab,
  workspaceId,
  draft,
  onRuntimeChange
}: Props): React.JSX.Element {
  const { open: settingsOpen, preferences } = useContext(BrowserPreferencesContext)
  const [focused, setFocused] = useState(false)
  const attachment = useContext(BrowserReferenceContext)
  const [view, setView] = useState<BrowserWorkspaceViewSnapshot>()
  const [managing, setManaging] = useState(false)
  const [picking, setPicking] = useState(false)
  const [sending, setSending] = useState(false)
  const [picked, setPicked] = useState(draft?.picked)
  const selection = picked?.documentId === view?.documentId ? picked?.selection : undefined
  const [comment, setComment] = useState(draft?.comment ?? '')
  const selected =
    attachment?.selected && 'viewId' in attachment.selected ? attachment.selected : undefined
  const selectedHere =
    selected && selected.viewId === view?.viewId && selected.documentId === view.documentId
      ? selected
      : undefined
  const saved = view && attachment?.saved?.get(view.viewId)
  const notes = browserAnnotations(
    saved && saved.documentId === view?.documentId ? saved : selectedHere
  )
  const attached = new Set(browserAnnotations(selectedHere).map((note) => note.id))
  const editing = notes.find((note) => note.id === selection?.id)
  const canSubmit = !!comment.trim() && !attachment?.disabled && !view?.controlled && !sending
  const [draftUrl, setDraftUrl] = useState(draft?.url)
  const currentUrl = view?.url ?? tab.initialUrl ?? ''
  const address = draftUrl ?? (currentUrl === 'about:blank' ? '' : currentUrl)
  const [error, setError] = useState<string>()
  const surfaceRef = useRef<HTMLDivElement>(null)
  const openedInitialUrl = useRef<string | undefined>(undefined)

  // Concealing a tab unmounts its native surface. Keep edits only in that
  // tab's in-memory runtime, without writing every keystroke to the workspace.
  const rememberDraft = useEffectEvent(() => {
    const current = !view || selection ? picked : undefined
    if (draftUrl !== undefined || current) {
      onRuntimeChange({
        browserDraft: { url: draftUrl, picked: current, comment: current ? comment : '' }
      })
    } else if (draft) {
      onRuntimeChange({ browserDraft: undefined })
    }
  })
  useEffect(() => () => rememberDraft(), [])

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

  const receiveView = useEffectEvent((event: BrowserWorkspaceEvent) => {
    if (!belongsToTab(event, tab.browserViewId)) return
    const next = event.type === 'destroyed' ? undefined : event.view
    if (next?.annotationBlocked && selectedHere?.annotation) attachment?.select(undefined)
    if (picked && (next?.annotationBlocked || next?.documentId !== picked.documentId))
      setPicked(undefined)
    if (saved && (next?.annotationBlocked || next?.documentId !== saved.documentId))
      attachment?.save({ ...saved, annotation: undefined })
    setView(next)
  })
  useEffect(() => window.desktopApp.workspace.browser.onEvent((event) => receiveView(event)), [])

  useEffect(() => {
    const viewId = tab.browserViewId
    const surface = surfaceRef.current
    if (!viewId || !surface || settingsOpen) return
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
  }, [tab.browserViewId, updateBounds, settingsOpen])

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
        if (result && command.screenshot && !result.previewUrl)
          setError(previewErrors[result.previewError ?? 'unavailable'] + '可以继续发送文字批注。')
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

  const updateNotes = (next: BrowserAnnotation[], include = attached): void => {
    if (!view?.documentId || !attachment) return
    const { viewId, documentId, url, title } = view
    const reference = ([first, ...others]: BrowserAnnotation[]): BrowserReference => ({
      viewId,
      documentId,
      url,
      title,
      annotation: others.length ? { ...first, others } : first
    })
    attachment.save(reference(next))
    // Saving a crop is not permission to include it with another note.
    if (!include.size && !attached.size) return
    const pending = next.filter((note) => include.has(note.id))
    attachment.select(pending.length ? reference(pending) : undefined)
  }

  const submitAnnotation = async (action: 'save' | 'attach' | 'send'): Promise<void> => {
    if (!view?.documentId || !selection || !attachment || !canSubmit) return
    const annotation: BrowserAnnotation = {
      id: selection.id,
      label: selection.label,
      comment: comment.trim(),
      ...(editing?.screenshot || selection.previewUrl ? { screenshot: true } : {})
    }
    const reference = {
      viewId: view.viewId,
      documentId: view.documentId,
      url: view.url,
      title: view.title,
      annotation
    }
    setError(undefined)
    if (action === 'send') {
      setSending(true)
      try {
        await attachment.sendAnnotation(reference)
      } catch {
        setError('批注未能发送，请检查原页面和当前对话后重试。')
        return
      } finally {
        setSending(false)
      }
    } else {
      const next = reference.annotation
      if (!editing && notes.length >= maxBrowserAnnotations) {
        setError('一条消息最多可添加 ' + maxBrowserAnnotations + ' 处批注。')
        return
      }
      updateNotes(
        editing ? notes.map((note) => (note.id === next.id ? next : note)) : [...notes, next],
        action === 'attach' ? new Set(attached).add(next.id) : attached
      )
    }
    setPicked((pick) => (pick?.selection.id === selection.id ? undefined : pick))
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
              value={
                focused || preferences.fullUrl || draftUrl !== undefined
                  ? address
                  : (URL.parse(address)?.host ?? address)
              }
              onFocus={(event) => {
                const input = event.currentTarget
                setFocused(true)
                if (draftUrl === undefined) queueMicrotask(() => input.select())
              }}
              onBlur={() => setFocused(false)}
              onChange={(event) => setDraftUrl(event.target.value)}
              className="h-8 border-transparent bg-muted/70 pl-8 text-sm focus-visible:bg-background"
              placeholder="输入 HTTP 或 HTTPS 地址"
              aria-label="Browser address"
              title={view?.title}
            />
          </div>
        </form>
        {view?.documentId && !view.detached && (
          <Button
            type="button"
            size="icon-xs"
            className="size-8"
            variant="ghost"
            aria-label="移到独立窗口"
            title="移到独立窗口"
            onClick={() => void control({ action: 'detach' })}
          >
            <PictureInPicture2Icon className="size-4" />
          </Button>
        )}
        {attachment ? (
          <Button
            type="button"
            size="icon-xs"
            className="size-8"
            variant={selectedHere ? 'secondary' : 'ghost'}
            aria-label="引用此标签页"
            title="在下一条消息中指定此标签页"
            disabled={
              !preferences.enabled ||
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
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/50 px-3 py-1 text-xs">
          <span className="mr-auto">
            {view.handoffId
              ? '此页由你操作，完成后请交还给 AI'
              : view.operating
                ? 'AI 正在浏览此页'
                : 'AI 本轮已使用此页'}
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
            title="停止 AI 本轮对当前对话中所有标签页的控制"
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
          key={view?.documentId}
          view={view}
          canAttach={
            preferences.enabled && !!attachment && !attachment.disabled && !picking && !selection
          }
          onNavigate={navigate}
          onRevokeSite={() => void control({ action: 'revokeSite' })}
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
          onAnnotate={(screenshot) => {
            setManaging(false)
            setPicking(true)
            void control({
              action: 'annotate',
              ...(screenshot ? { screenshot: true } : {})
            }).finally(() => setPicking(false))
          }}
        />
      )}
      {picking && <p className="shrink-0 px-3 py-2 text-xs">点击元素或拖选区域，按 Esc 取消。</p>}
      {view?.documentId && notes.length > 0 && !selection && !picking && (
        <div className="max-h-40 shrink-0 overflow-auto">
          {attached.size < notes.length && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={attachment?.disabled || view.controlled}
              onClick={() => updateNotes(notes, new Set(notes.map((note) => note.id)))}
            >
              将本页 {notes.length} 处批注加入聊天
            </Button>
          )}
          {notes.map((note) => (
            <div key={note.id} className="flex items-center gap-2 border-b p-2 text-xs">
              <input
                type="checkbox"
                aria-label={'加入聊天 · ' + note.comment}
                checked={attached.has(note.id)}
                disabled={attachment?.disabled || view.controlled}
                onChange={(event) => {
                  const include = new Set(attached)
                  if (event.target.checked) include.add(note.id)
                  else include.delete(note.id)
                  updateNotes(notes, include)
                }}
              />
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left hover:underline"
                title={note.label}
                disabled={view.controlled}
                onClick={() => void control({ action: 'reopen', id: note.id })}
              >
                {note.screenshot && '附图 · '}
                {note.comment}
              </button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={attachment?.disabled}
                onClick={() => {
                  const { id, label, comment } = note
                  setPicked({ documentId: view.documentId!, selection: { id, label } })
                  setComment(comment)
                }}
              >
                编辑批注
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={attachment?.disabled}
                onClick={() => {
                  if (note.screenshot) void control({ action: 'discardScreenshot', id: note.id })
                  updateNotes(notes.filter((item) => item.id !== note.id))
                }}
              >
                删除批注
              </Button>
            </div>
          ))}
        </div>
      )}
      {selection && view?.documentId && (
        <form
          className="shrink-0 space-y-1 border-b p-2"
          onSubmit={(event) => {
            event.preventDefault()
            void submitAnnotation(editing ? 'save' : 'attach')
          }}
        >
          <p className="text-xs">{selection.label}</p>
          {selection.previewUrl && (
            <div className="flex items-center gap-2">
              <img
                alt="选区截图预览"
                className="max-h-24 min-w-0 object-contain"
                src={selection.previewUrl}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={sending}
                onClick={() => {
                  void control({ action: 'discardScreenshot', id: selection.id })
                  setPicked({
                    documentId: view.documentId!,
                    selection: { id: selection.id, label: selection.label }
                  })
                }}
              >
                移除截图
              </Button>
            </div>
          )}
          <Input
            aria-label="网页批注"
            maxLength={2000}
            disabled={sending}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="输入批注"
          />
          <Button type="submit" size="sm" disabled={!canSubmit}>
            {editing ? '保存批注' : '添加到聊天'}
          </Button>
          {!editing && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canSubmit}
              onClick={() => void submitAnnotation('save')}
            >
              保存到本页
            </Button>
          )}
          {!editing && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canSubmit}
              onClick={() => void submitAnnotation('send')}
            >
              直接发送
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => {
              if (selection.previewUrl)
                void control({ action: 'discardScreenshot', id: selection.id })
              setPicked(undefined)
              setError(undefined)
            }}
          >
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
                输入 HTTP 或 HTTPS 地址。AI 可以查找并操作当前对话中的标签页。
              </p>
            </div>
          </div>
        ) : view?.detached ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm">
            <p>此页已在独立窗口中打开</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!view.documentId}
              onClick={() => void control({ action: 'dock' })}
            >
              移回工作区
            </Button>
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
