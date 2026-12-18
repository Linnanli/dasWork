import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { ChevronDownIcon, Maximize2Icon, Minimize2Icon, PuzzleIcon } from 'lucide-react'
import {
  pageReference,
  validPluginUri,
  type PageReference,
  type PluginEntry,
  type PluginResultUi
} from '../../../../shared/pluginPages'
import type { AssistantRenderUnit, McpSourceMetadata } from '../../lib/assistantRenderUnits'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import type { Mode, PageHeader, PageStatus } from './PageFrame'
import { PluginFrames, referenceKey } from './PluginFrames'
import { PluginPageContext, type OpenPage, type PageContext } from './useOpenPluginPage'

export function PluginPageProvider({
  threadId,
  open,
  onClose,
  openReferences,
  openFilePaths,
  visible,
  children
}: {
  threadId?: string
  open: OpenPage
  onClose?: (ref: PageReference) => void
  openReferences?: readonly unknown[]
  openFilePaths?: readonly string[]
  visible: boolean
  children: ReactNode
}): React.JSX.Element {
  const api = window.desktopApp?.pluginPages
  const frames = useMemo(
    () => (threadId && api ? new PluginFrames(api, threadId) : undefined),
    [api, threadId]
  )
  const parking = useRef<HTMLDivElement>(null)
  const [revision, refresh] = useState(0)
  const latest = useRef({ open, onClose, visible, frames })
  useLayoutEffect(() => {
    latest.current = { open, onClose, visible, frames }
    frames?.update(visible, openReferences, parking.current, openFilePaths)
  }, [frames, visible, openReferences, openFilePaths, open, onClose])
  useLayoutEffect(
    () => () => {
      latest.current.visible = false
      frames?.dispose()
    },
    [frames]
  )
  useEffect(() => {
    if (!frames) return
    return api?.onInvalidate((ids) => {
      frames.invalidate(ids)
      refresh((value) => value + 1)
    })
  }, [frames, api])
  const openPanel = useCallback<OpenPage>(
    (ref, title) => {
      if (!latest.current.visible || latest.current.frames !== frames) return
      frames?.allow(ref)
      latest.current.open(ref, title)
    },
    [frames]
  )
  const closePanel = useCallback((ref: PageReference) => latest.current.onClose?.(ref), [])
  const canClose = Boolean(onClose)
  const value = useMemo<PageContext | null>(
    () =>
      threadId && frames
        ? {
            threadId,
            frames,
            visible,
            open: openPanel,
            close: canClose ? closePanel : undefined,
            revision
          }
        : null,
    [threadId, frames, visible, openPanel, closePanel, canClose, revision]
  )
  return (
    <PluginPageContext.Provider value={value}>
      {children}
      {frames && <div ref={parking} hidden inert />}
    </PluginPageContext.Provider>
  )
}

export function PluginEntries({
  onSelect,
  menu = false
}: {
  onSelect?: () => void
  menu?: boolean
}): React.JSX.Element | null {
  const context = useContext(PluginPageContext)
  const [entries, setEntries] = useState<{ owner: PageContext; items: PluginEntry[] }>()
  useEffect(() => {
    if (!context?.visible) return
    let active = true
    void window.desktopApp.pluginPages
      ?.list({ threadId: context.threadId, kind: 'thread' })
      .then((items) => {
        if (active)
          setEntries({
            owner: context,
            items: items.filter((item) => !item.kind || item.kind === 'thread')
          })
      })
      .catch(() => {
        if (active) setEntries(undefined)
      })
    return () => {
      active = false
    }
  }, [context])
  if (!context?.visible || entries?.owner !== context || !entries.items.length) return null
  const navigate = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    ]
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next].focus()
  }
  return (
    <Collapsible className="mt-2 max-h-60 overflow-auto border-t pt-2 text-sm" onKeyDown={navigate}>
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          role={menu ? 'menuitem' : undefined}
          className="w-full justify-between [&[data-state=open]>svg]:rotate-180"
        >
          更多工具 <ChevronDownIcon />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="px-3 pb-1 pt-2 text-xs text-muted-foreground">插件和 MCP</div>
        {entries.items.map(({ id, title }) => (
          <Button
            key={id}
            type="button"
            variant="ghost"
            role={menu ? 'menuitem' : undefined}
            className="w-full justify-start gap-3"
            onClick={() => {
              context.open({ kind: 'entry', id }, title)
              onSelect?.()
            }}
          >
            <PuzzleIcon />
            <span className="truncate">{title}</span>
          </Button>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

type PanelActions = { onClose?: () => void; onUnavailable?: () => void }
const feedback: Partial<Record<PageStatus, string>> = {
  resume: '请先恢复此对话。',
  revoked: '插件状态已变更，页面已关闭。',
  unavailable: '暂时无法加载插件页面。',
  expanded: '已在工作区打开',
  updated: '已在后续消息更新',
  reopen: '重新打开将再次调用插件。'
}

function PluginSurface({
  reference,
  title,
  mode,
  onClose,
  onUnavailable,
  onHeader
}: {
  reference: PageReference
  title: string
  mode: Mode
  onHeader?: (header: PageHeader) => void
} & PanelActions): React.JSX.Element {
  const context = useContext(PluginPageContext)
  const [status, setStatus] = useState<PageStatus>('loading')
  const node = useRef<HTMLDivElement>(null)
  const { frames, open, close } = context ?? {}
  const key = referenceKey(reference)
  const latest = useRef({ reference, title, onClose, onUnavailable })
  useLayoutEffect(() => {
    latest.current = { reference, title, onClose, onUnavailable }
  })
  const canClose = mode === 'fullscreen' && Boolean(close || onClose)
  useLayoutEffect(() => {
    const element = node.current
    if (!frames || !element || !open) return
    const { reference: ref, title: name } = latest.current
    const closeSlot = (): void => {
      if (latest.current.onClose) latest.current.onClose()
      else close?.(ref)
    }
    let detach: (() => void) | undefined
    let active = true
    const attach = (): void => {
      if (!active) return
      detach ??= frames.attach(ref, {
        mode,
        title: name,
        node: element,
        status: setStatus,
        header: onHeader,
        expand: () => open(ref, latest.current.title),
        open,
        close: canClose ? closeSlot : undefined
      })
    }
    let observer: IntersectionObserver | undefined
    if (mode === 'inline' && typeof IntersectionObserver === 'function' && !frames.has(key)) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting) && element.isConnected) {
          observer?.disconnect()
          attach()
        }
      })
      observer.observe(element)
    } else attach()
    return () => {
      active = false
      observer?.disconnect()
      detach?.()
    }
  }, [frames, key, mode, open, canClose, close, onHeader])
  useEffect(() => {
    if (status === 'unavailable' || status === 'revoked') latest.current.onUnavailable?.()
  }, [status])
  const message = context ? feedback[status] : feedback.resume
  return (
    <div className={mode === 'fullscreen' ? 'relative h-full min-h-0' : 'relative min-h-10'}>
      <div
        ref={node}
        className={mode === 'fullscreen' && !message ? 'h-full min-h-0' : 'min-h-px'}
      />
      {message ? (
        <div
          className="flex flex-wrap items-center gap-3 p-3 text-sm text-muted-foreground"
          role="status"
        >
          {message}
          {context && status !== 'expanded' && status !== 'updated' && (
            <Button type="button" size="sm" variant="outline" onClick={() => frames?.retry(key)}>
              {status === 'resume'
                ? '恢复并打开'
                : reference.kind === 'result'
                  ? '重新加载'
                  : '重新打开'}
            </Button>
          )}
        </div>
      ) : (
        status === 'loading' && (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground"
            role="status"
          >
            正在加载插件…
          </div>
        )
      )}
    </div>
  )
}

export function PluginPanel({
  reference,
  title,
  ...actions
}: {
  reference: unknown
  title: string
} & PanelActions): React.JSX.Element {
  const result = pageReference.safeParse(reference, { jitless: true })
  return result.success ? (
    <PluginSurface
      key={referenceKey(result.data)}
      reference={result.data}
      title={title}
      mode="fullscreen"
      {...actions}
    />
  ) : (
    <p className="p-4">无法恢复插件页面。</p>
  )
}

function sources(unit: AssistantRenderUnit): McpSourceMetadata[] {
  if (unit.type === 'reasoning-group') return unit.children.flatMap(sources)
  if (unit.type === 'entry' && unit.mcpSource && unit.item?.status === 'completed')
    return [unit.mcpSource]
  if (unit.type === 'tool-group')
    return unit.children.flatMap((item) =>
      item.status === 'complete' && item.source ? [item.source] : []
    )
  return []
}

function PluginCard({
  context,
  id,
  source
}: {
  context: PageContext
  id: string
  source: McpSourceMetadata
}): React.JSX.Element | null {
  const [hint, setHint] = useState<PluginResultUi[string]>()
  const [header, setHeader] = useState<PageHeader>({})
  const { frames, revision, visible } = context
  useEffect(() => {
    if (!visible || validPluginUri(source.resourceUri)) return
    let active = true
    void frames.resultUi(id).then((item) => {
      if (active) setHint(item)
    })
    return () => {
      active = false
    }
  }, [id, frames, visible, revision, source.resourceUri])
  if (!validPluginUri(source.resourceUri) && !validPluginUri(hint?.resourceUri)) return null
  const reference = { kind: 'result', id } as const
  const title = header.title ?? source.label
  const inline =
    (source.preferredModelDisplayMode ?? hint?.preferredModelDisplayMode) !== 'fullscreen'
  return (
    <section
      data-slot="plugin-result"
      className="my-3 overflow-hidden rounded-xl border bg-background"
    >
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <PuzzleIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex-1 truncate font-medium">{title}</span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={header.collapse ?? (() => context.open(reference, title))}
        >
          {header.collapse ? <Minimize2Icon /> : <Maximize2Icon />}{' '}
          {header.collapse ? '收回到对话' : inline ? '展开到右侧' : '在右侧打开'}
        </Button>
      </div>
      {inline && (
        <PluginSurface reference={reference} title={title} mode="inline" onHeader={setHeader} />
      )}
    </section>
  )
}

export function PluginResultCards({
  unit
}: {
  unit: AssistantRenderUnit
}): React.JSX.Element | null {
  const context = useContext(PluginPageContext)
  if (!context) return null
  const distinct = new Map<string, McpSourceMetadata>()
  for (const source of sources(unit)) {
    if (!source.resourceUri && source.sourceType !== 'app' && source.sourceType !== 'server')
      continue
    for (const id of source.callIds) if (id) distinct.set(id, source)
  }
  if (!distinct.size) return null
  return (
    <>
      {Array.from(distinct, ([id, source]) => (
        <PluginCard key={context.threadId + ':' + id} id={id} source={source} context={context} />
      ))}
    </>
  )
}
