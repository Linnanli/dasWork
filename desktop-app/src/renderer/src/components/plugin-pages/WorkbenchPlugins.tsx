import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode
} from 'react'
import { ArrowLeftIcon, PlusIcon, PuzzleIcon } from 'lucide-react'
import { workbenchPluginThread, type PluginEntry } from '../../../../shared/pluginPages'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'
import { PluginPageProvider, PluginPanel } from './PluginPages'

export type GlobalPluginPage = { kind: 'globalPlugin'; entry: PluginEntry; quick: boolean }
const Catalog = createContext<{
  entries: PluginEntry[]
  active?: GlobalPluginPage
  open: (page: GlobalPluginPage) => void
} | null>(null)

/** A single workbench catalog feeds both the sidebar and plugin details. */
export function WorkbenchPlugins({
  active,
  onOpen,
  onClose,
  headerActions,
  pendingRequests,
  children
}: {
  active?: GlobalPluginPage
  onOpen: (page: GlobalPluginPage) => void
  onClose: () => void
  headerActions?: ReactNode
  pendingRequests?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  const [entries, setEntries] = useState<PluginEntry[]>([])
  const [opened, setOpened] = useState<PluginEntry[]>([])
  useEffect(() => {
    const api = window.desktopApp.pluginPages
    if (!api) return
    let revision = 0
    const refresh = (): void => {
      const current = ++revision
      void api
        .list({ threadId: workbenchPluginThread })
        .then((items) => {
          if (current !== revision) return
          setEntries(items)
          setOpened((previous) =>
            previous.filter((entry) => items.some((item) => item.id === entry.id))
          )
        })
        .catch(() => {
          if (current === revision) setEntries([])
        })
    }
    const unsubscribe = api.onInvalidate(refresh)
    refresh()
    return () => {
      revision++
      unsubscribe()
    }
  }, [])

  const open = (page: GlobalPluginPage): void => {
    if (!page.quick)
      setOpened((pages) =>
        pages.some((entry) => entry.id === page.entry.id) ? pages : [...pages, page.entry]
      )
    onOpen(page)
  }
  const pages: GlobalPluginPage[] = opened.map((entry) => ({
    kind: 'globalPlugin',
    entry,
    quick: false
  }))
  if (active?.quick && entries.some((entry) => entry.id === active.entry.id && entry.quickAction))
    pages.push(active)
  const unavailable =
    active &&
    !pages.some((page) => page.entry.id === active.entry.id && page.quick === active.quick)
  return (
    <Catalog.Provider value={{ entries, active, open }}>
      {children}
      {pages.map(({ entry, quick }) => {
        const visible = active?.entry.id === entry.id && active.quick === quick
        const title = (quick && entry.quickAction?.title) || entry.title
        const close = (): void => {
          if (!quick) setOpened((items) => items.filter((item) => item.id !== entry.id))
          if (visible) onClose()
        }
        return (
          <section
            key={(quick ? 'quick:' : 'entry:') + entry.id}
            hidden={!visible}
            data-slot={visible ? 'app-main-section' : 'hidden-global-plugin'}
            style={visible ? undefined : { display: 'none' }}
            className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background"
          >
            <header className="flex h-14 shrink-0 items-center gap-2 px-5">
              <Button onClick={close} aria-label="关闭插件页面" variant="ghost" size="icon-sm">
                <ArrowLeftIcon />
              </Button>
              <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h1>
              {visible && headerActions}
            </header>
            <div className="min-h-0 flex-1">
              <WorkbenchActivation visible={visible}>
                {(enabled) => (
                  <WorkbenchPluginFrame
                    entry={entry}
                    quick={quick}
                    visible={enabled}
                    onClose={close}
                  />
                )}
              </WorkbenchActivation>
            </div>
            {visible && pendingRequests}
          </section>
        )
      })}
      {unavailable && (
        <section
          data-slot="app-main-section"
          className="flex flex-1 items-center justify-center gap-3 text-sm"
        >
          此插件已不可用。
          <Button variant="outline" size="sm" onClick={onClose}>
            返回对话
          </Button>
        </section>
      )}
    </Catalog.Provider>
  )
}

export function WorkbenchSidebarActions(): React.JSX.Element | null {
  const catalog = useContext(Catalog)
  const apps = catalog?.entries.filter((entry) => entry.kind === 'global')
  if (!catalog || !apps?.length) return null
  return (
    <nav aria-label="插件应用" className="max-h-[30vh] space-y-1 overflow-y-auto">
      {apps.map((entry) => {
        const current = entry.id === catalog.active?.entry.id
        return (
          <div
            key={entry.id}
            className={cn('flex items-center rounded-md hover:bg-muted', current && 'bg-muted')}
          >
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start gap-2"
              aria-current={current && !catalog.active?.quick ? 'page' : undefined}
              title={entry.title}
              onClick={() => catalog.open({ kind: 'globalPlugin', entry, quick: false })}
            >
              <PuzzleIcon className="size-4" />
              <span className="min-w-0 truncate">{entry.title}</span>
            </Button>
            {entry.quickAction && (
              <Button
                variant="ghost"
                size="icon-sm"
                title={entry.quickAction.title}
                aria-label={entry.quickAction.title}
                disabled={current && catalog.active?.quick}
                onClick={() => catalog.open({ kind: 'globalPlugin', entry, quick: true })}
              >
                <PlusIcon />
              </Button>
            )}
          </div>
        )
      })}
    </nav>
  )
}

export function WorkbenchSettingsEntries({
  pluginId,
  children
}: {
  pluginId: string
  children: (entries: PluginEntry[]) => ReactNode
}): React.JSX.Element | null {
  const entries = useContext(Catalog)?.entries.filter(
    (entry) => entry.kind === 'settings' && entry.pluginId === pluginId
  )
  return entries?.length ? <>{children(entries)}</> : null
}

/** Wait for Main to activate the owner before mounting the iframe. Keep hidden
 * application frames mounted to retain their drafts, without an active lease. */
export function WorkbenchActivation({
  visible,
  children
}: {
  visible: boolean
  children: (enabled: boolean) => ReactNode
}): React.JSX.Element | null {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'hidden' | 'error'>('loading')
  if (!visible && phase === 'ready') setPhase('hidden')
  useLayoutEffect(() => {
    if (!visible) return
    const api = window.desktopApp.pluginPages
    let cancelled = false
    void Promise.resolve(api?.setWorkbenchActive?.({ active: true })).then(
      () => {
        if (!cancelled) setPhase('ready')
      },
      () => {
        if (!cancelled) setPhase('error')
      }
    )
    return () => {
      cancelled = true
      void api?.setWorkbenchActive?.({ active: false }).catch(() => undefined)
    }
  }, [visible])
  if (phase === 'loading')
    return (
      <p className="p-3 text-sm text-muted-foreground" role="status">
        正在打开插件…
      </p>
    )
  if (phase === 'error')
    return (
      <p className="p-3 text-sm text-muted-foreground" role="alert">
        无法打开此插件，请重新连接。
      </p>
    )
  return <>{children(visible && phase === 'ready')}</>
}

export function WorkbenchPluginFrame({
  entry,
  quick = false,
  visible,
  onClose
}: {
  entry: PluginEntry
  quick?: boolean
  visible: boolean
  onClose: () => void
}): React.JSX.Element {
  return (
    <PluginPageProvider
      threadId={workbenchPluginThread}
      visible={visible}
      open={() => undefined}
      onClose={onClose}
    >
      <PluginPanel
        reference={{ kind: quick ? 'quick' : 'entry', id: entry.id }}
        title={entry.title}
      />
    </PluginPageProvider>
  )
}
