import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Ellipsis, FolderClosed, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  conversationCandidates,
  conversationProjectLabels,
  type ConversationCandidate
} from '@/sidebar/conversationSearch'
import type { ConversationStateController } from '@/sidebar/useConversationState'
import type { SidebarConversation } from '../../../shared/codexIpcApi'
import type { ProjectState } from '../../../shared/projects/projectTypes'
import { ArchiveFilters } from './ArchiveFilters'
import { ArchiveHistory, Retry } from './ArchiveHistory'
import {
  archiveGroups,
  chatTime,
  chatTitle,
  isLocalChat,
  type ArchiveKind,
  type ArchiveSort
} from './archiveModel'
import { ArchiveDeleteDialog, type ArchiveDeletion } from './ArchiveDeleteDialog'

export type ArchivedChatsProps = {
  conversationState: ConversationStateController
  projectState: ProjectState | null
  onViewConversation(id: string): void
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long' })
const archiveToaster = 'archived-chats'
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

function chatDate(row: ConversationCandidate, includeFolder: boolean): string {
  const time = chatTime(row)
  if (!Number.isFinite(time)) return ''
  const date = dateFormat.format(time) + '，' + timeFormat.format(time)
  const folder = includeFolder && row.conversation.cwd?.split(/[\\/]/).filter(Boolean).at(-1)
  return folder ? date + ' • ' + folder : date
}

export function ArchivedChatsPage({
  conversationState: { state, unarchiveConversation },
  projectState,
  onViewConversation
}: ArchivedChatsProps): React.JSX.Element {
  const [archive, setArchive] = useState<{
    conversations: SidebarConversation[]
    error?: string
    revision?: number
    retry: number
  }>()
  const [retry, setRetry] = useState(0)
  const { conversations, error } = archive ?? {}
  const revision = state.archiveReloadRevision
  const loading = archive?.revision !== revision || archive?.retry !== retry
  const [project, setProject] = useState('all')
  const [kind, setKind] = useState<ArchiveKind>('all')
  const [sort, setSort] = useState<ArchiveSort>('updated')
  const [search, setSearch] = useState('')
  const query = useDeferredValue(search)
  const [selected, setSelected] = useState<string>()
  const [restoring, setRestoring] = useState<string>()
  const [deletion, setDeletion] = useState<ArchiveDeletion>()
  const list = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | undefined>(undefined)

  useEffect(() => {
    return () => {
      toast.dismiss(archiveToaster)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.desktopApp.conversations.getArchivedConversations().then(
      ({ conversations, error }) => {
        if (!cancelled) setArchive({ conversations, error, revision, retry })
      },
      () => {
        if (cancelled) return
        setArchive((previous) => ({
          conversations: previous?.conversations ?? [],
          error: '无法加载已归档的聊天',
          revision,
          retry
        }))
      }
    )
    return () => {
      cancelled = true
    }
  }, [retry, revision])

  const rows = useMemo(() => {
    const active = new Set(state.conversations.map((row) => row.threadId ?? row.id))
    return conversationCandidates(conversations ?? [], projectState).filter(
      (row) => !active.has(row.id)
    )
  }, [conversations, projectState, state.conversations])
  const projects = useMemo(() => conversationProjectLabels(projectState), [projectState])
  const currentProject =
    projects.has(project) || project === 'automations' || project === 'projectless'
      ? project
      : 'all'
  const groups = useMemo(
    () => archiveGroups(rows, { kind, project: currentProject, sort, query }),
    [rows, kind, currentProject, sort, query]
  )
  const detail = rows.find((row) => row.id === selected)
  const localRows = useMemo(() => rows.filter(isLocalChat), [rows])
  const busy = !!restoring || !!deletion
  const batchDisabled = busy || loading || !!error || search !== query

  useEffect(() => {
    const id = pendingFocus.current
    if (!id || busy) return
    pendingFocus.current = undefined
    const targets = list.current?.querySelectorAll<HTMLButtonElement>('[data-archive-title]')
    const next = Array.from(targets ?? []).find((button) => button.dataset.archiveTitle === id)
    ;(next ?? targets?.[0] ?? list.current)?.focus({ preventScroll: true })
  }, [busy, groups])

  function remove(ids: string[]): void {
    const ordered = groups.flatMap((group) => group.entries)
    const index = ordered.findIndex((row) => row.id === ids[0])
    pendingFocus.current = ordered[index + 1]?.id ?? ordered[index - 1]?.id ?? ids[0]
    const removed = new Set(ids)
    setArchive(
      (current) =>
        current && {
          ...current,
          conversations: current.conversations.filter((row) => !removed.has(row.threadId ?? row.id))
        }
    )
  }

  async function restore(id: string): Promise<void> {
    if (busy) return
    setRestoring(id)
    try {
      await unarchiveConversation({ conversationId: id })
      remove([id])
      setSelected(undefined)
      toast.success('聊天已取消归档', {
        id: archiveToaster,
        toasterId: archiveToaster,
        action: { label: '查看', onClick: () => onViewConversation(id) }
      })
    } catch {
      toast.error('无法取消归档聊天，请重试')
    } finally {
      setRestoring(undefined)
    }
  }

  const restoreProps = { busy, restoring, onRestore: restore }
  return (
    <>
      {/* The settings dialog traps focus and blocks clicks on the app-level toaster. */}
      <Toaster id={archiveToaster} position="top-center" offset={48} duration={6000} />
      <div className="group flex min-w-0 items-center justify-between gap-2">
        <DialogTitle className="text-heading-lg leading-8">已归档的聊天</DialogTitle>
        {!!localRows.length && !error && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="删除所有已归档本地聊天"
            title="全部删除"
            className="rounded-lg text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
            disabled={batchDisabled}
            onClick={() => setDeletion({ kind: 'all', rows: localRows })}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <DialogDescription className="mt-2 text-base leading-5 dark:text-white/70">
        查找已归档的聊天，并恢复你想继续使用的聊天
      </DialogDescription>
      <ArchiveFilters
        query={search}
        onQuery={setSearch}
        kind={kind}
        onKind={setKind}
        sort={sort}
        onSort={setSort}
        project={currentProject}
        projects={projects}
        onProject={setProject}
      />
      <div
        ref={list}
        tabIndex={-1}
        className="space-y-8 outline-none dark:[--muted-foreground:#b3b3b3]"
      >
        {error && !loading && (
          <Retry message={error} onRetry={() => setRetry((value) => value + 1)} />
        )}
        {(loading || !error) && !groups.length && (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            {loading
              ? '正在加载已归档的聊天…'
              : rows.length
                ? '未找到匹配的归档聊天'
                : '暂无已归档的聊天'}
          </p>
        )}
        {groups.map(({ key, label, entries }) => (
          <section key={key} aria-label={currentProject === 'all' ? label : undefined}>
            {currentProject === 'all' && (
              <header className="flex h-[53px] items-center gap-2 border-b">
                <FolderClosed className="size-4 shrink-0" strokeWidth={1.6} />
                <h3 className="truncate text-base" title={label}>
                  {label}
                </h3>
                <span className="ml-auto shrink-0 text-sm text-muted-foreground">
                  {entries.length} 个聊天
                </span>
                {key !== 'projectless' && isLocalChat(entries[0]) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-7 text-muted-foreground"
                        aria-label="项目操作"
                        disabled={batchDisabled}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        className="text-destructive"
                        onSelect={() => setDeletion({ kind: 'project', label, rows: entries })}
                      >
                        <Trash2 />
                        {query.trim() ? '删除项目中匹配的聊天' : '删除项目中的全部归档聊天'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </header>
            )}
            <div className="divide-y">
              {entries.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-2 py-3 text-sm [contain-intrinsic-size:auto_68px] [content-visibility:auto]"
                >
                  <button
                    type="button"
                    data-archive-title={row.id}
                    title={chatTitle(row)}
                    className="min-w-0 flex-1 rounded-sm text-left leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setSelected(row.id)}
                  >
                    <span className="block truncate">{chatTitle(row)}</span>
                    <span className="mt-1 block truncate text-muted-foreground">
                      {chatDate(row, currentProject !== 'all')}
                    </span>
                  </button>
                  <RestoreButton id={row.id} {...restoreProps} />
                  {isLocalChat(row) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      className="h-7 rounded-[10px] bg-destructive/10 px-[9px] text-destructive hover:bg-destructive/20 hover:text-destructive dark:bg-[#ff453a]/15 dark:text-[#ff544b] dark:hover:bg-[#ff453a]/25"
                      aria-label={'删除已归档的聊天 ' + chatTitle(row)}
                      onClick={() => setDeletion({ kind: 'single', rows: [row] })}
                    >
                      删除
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {detail && (
        <ArchiveHistory
          key={detail.id}
          row={detail}
          restore={<RestoreButton id={detail.id} {...restoreProps} />}
          onClose={() => setSelected(undefined)}
        />
      )}
      {deletion && (
        <ArchiveDeleteDialog
          deletion={deletion}
          onClose={() => setDeletion(undefined)}
          onDeleted={remove}
        />
      )}
    </>
  )
}

function RestoreButton({
  id,
  busy,
  restoring,
  onRestore
}: {
  id: string
  busy: boolean
  restoring?: string
  onRestore(id: string): Promise<void>
}): React.JSX.Element {
  return (
    <Button
      size="sm"
      variant="secondary"
      className="h-7 rounded-[10px] px-[9px] dark:bg-white/[0.055] dark:hover:bg-white/10"
      disabled={busy}
      onClick={() => void onRestore(id)}
    >
      {restoring === id ? '正在取消归档…' : '取消归档'}
    </Button>
  )
}
