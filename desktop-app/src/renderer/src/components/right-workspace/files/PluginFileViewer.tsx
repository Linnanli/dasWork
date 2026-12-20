import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { pluginFileExtension } from '../../../../../shared/fileWorkspaceApi'
import type { PluginEntry } from '../../../../../shared/pluginPages'
import { PluginPanel } from '../../plugin-pages/PluginPages'
import type { WorkspaceTabRuntime } from '../../workspace-container/workspaceTypes'

type Viewer = { entry: PluginEntry; extension: string }
type Presentation = { menu?: ReactElement; panel?: ReactElement }
export type FileViewerSelection = { fileViewerPath: string; fileViewerId: string }

function preferenceKey(extension: string): string {
  // Only local workspaces currently support plugin file views. This stores a choice, never a grant.
  return 'plugin-file-viewer:local:' + extension
}

function preferredViewer(path: string, viewers: Viewer[]): string | undefined {
  if (!viewers.length) return
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  try {
    for (let dot = name.indexOf('.'); dot !== -1; dot = name.indexOf('.', dot + 1)) {
      const id = window.localStorage.getItem(preferenceKey(name.slice(dot + 1)))
      if (id && (id === 'default' || viewers.some(({ entry }) => entry.id === id))) return id
    }
  } catch {
    // Browsing still works with storage disabled.
  }
  return undefined
}

function renderViewerMenu({
  viewers,
  value,
  select
}: {
  viewers: Viewer[]
  value?: Viewer
  select(id: string): void
}): ReactElement {
  const extension = viewers[0].extension
  const remember = (id?: string): void => {
    try {
      if (id) window.localStorage.setItem(preferenceKey(extension), id)
      else window.localStorage.removeItem(preferenceKey(extension))
    } catch {
      // The current tab keeps its selection even if the preference cannot be persisted.
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label="选择文件查看器"
          className="h-8 gap-1 px-2 text-xs"
        >
          <span className="max-w-24 truncate">{value?.entry.title ?? '内置查看器'}</span>
          <ChevronDownIcon className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 max-w-72 overflow-y-auto">
        <DropdownMenuLabel>打开方式</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => select('default')}>
          内置查看器{!value && <CheckIcon className="ml-auto" />}
        </DropdownMenuItem>
        {viewers.map(({ entry }) => (
          <DropdownMenuItem key={entry.id} onSelect={() => select(entry.id)}>
            <span className="truncate">{entry.title}</span>
            {value?.entry.id === entry.id && <CheckIcon className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => remember(value?.entry.id ?? 'default')}>
          <span className="truncate">设为 .{extension} 的默认查看器</span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => remember()}>恢复自动选择</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function usePluginFileViewer({
  threadId,
  relativePath,
  preferBuiltIn,
  runtime,
  onRuntimeChange
}: {
  threadId?: string
  relativePath: string
  preferBuiltIn: boolean
  runtime?: WorkspaceTabRuntime
  onRuntimeChange(selection: FileViewerSelection): void
}): Presentation {
  const [catalog, setCatalog] = useState<{ threadId: string; entries: PluginEntry[] }>()
  const enabled = !!relativePath
  useEffect(() => {
    const api = window.desktopApp?.pluginPages
    if (!api || !threadId || !enabled) return
    let revision = 0
    const list = (): void => {
      const request = ++revision
      void api.list({ threadId, kind: 'file' }).then(
        (entries) => {
          if (request === revision) setCatalog({ threadId, entries })
        },
        () => {
          if (request === revision) setCatalog(undefined)
        }
      )
    }
    list()
    const stop = api.onInvalidate(list)
    return () => {
      revision++
      stop()
    }
  }, [threadId, enabled])

  const viewers = useMemo(() => {
    if (!catalog || catalog.threadId !== threadId) return []
    return catalog.entries
      .map((entry) => ({ entry, extension: pluginFileExtension(relativePath, entry.extensions) }))
      .filter(({ extension }) => extension)
      .sort((a, b) => b.extension.length - a.extension.length)
  }, [threadId, relativePath, catalog])
  const select = useCallback(
    (id: string) => onRuntimeChange({ fileViewerPath: relativePath, fileViewerId: id }),
    [onRuntimeChange, relativePath]
  )
  const fallback = useCallback(() => select('default'), [select])
  const preference = useMemo(() => preferredViewer(relativePath, viewers), [relativePath, viewers])
  if (!viewers.length) return {}
  const selectedId =
    runtime?.fileViewerPath === relativePath && typeof runtime.fileViewerId === 'string'
      ? runtime.fileViewerId
      : preference
  const value = selectedId
    ? viewers.find(({ entry }) => entry.id === selectedId)
    : preferBuiltIn
      ? undefined
      : viewers[0]
  return {
    menu: renderViewerMenu({ viewers, value, select }),
    panel: value && (
      <PluginPanel
        key={JSON.stringify([threadId, value.entry.id, relativePath])}
        reference={{ kind: 'file', id: value.entry.id, relativePath }}
        title={value.entry.title}
        onClose={fallback}
        onUnavailable={fallback}
      />
    )
  }
}
