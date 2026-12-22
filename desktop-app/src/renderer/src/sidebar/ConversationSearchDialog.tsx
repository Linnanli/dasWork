import { useEffect, useMemo, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { SidebarConversationSearchResult } from '../../../shared/codexIpcApi'
import type { ProjectState } from '../../../shared/projects/projectTypes'
import {
  conversationCandidates,
  searchCandidates,
  type ConversationCandidate
} from './conversationSearch'
import type { ConversationStateController } from './useConversationState'

type SearchProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  conversationState: ConversationStateController
  projectState: ProjectState | null
  pinnedConversationIds?: readonly string[]
  commands?: readonly { id: string; label: string; onSelect: () => void }[]
  conversationsFirst?: boolean
}

function highlight(value: string, query: string): React.ReactNode {
  if (!query) return value
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return value.split(new RegExp('(' + literal + ')', 'giu')).map((part, i) =>
    i % 2 ? (
      <mark key={i} className="bg-transparent font-medium text-foreground">
        {part}
      </mark>
    ) : (
      part
    )
  )
}

export function ConversationSearchDialog(props: SearchProps): React.JSX.Element {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <SearchContent {...props} />}
    </Dialog>
  )
}

function SearchContent({
  onOpenChange,
  conversationState,
  projectState,
  commands = [],
  conversationsFirst = true,
  pinnedConversationIds = []
}: SearchProps): React.JSX.Element {
  const [text, setText] = useState('')
  const [composing, setComposing] = useState(false)
  const [result, setResult] = useState<{
    query: string
    history: string
    retry: number
    hits?: SidebarConversationSearchResult
  }>()
  const [retry, setRetry] = useState(0)
  const query = text.trim()
  const rows = useMemo(
    () => conversationCandidates(conversationState.state.conversations, projectState),
    [conversationState.state.conversations, projectState]
  )
  // Refresh body hits when a running conversation changes in this or another
  // window. An unrelated preferences update should not repeat the native scan.
  const history = useMemo(
    () =>
      rows
        .filter((row) => !row.conversation.archived)
        .map(
          ({ id, conversation }) =>
            id + '/' + (conversation.updatedAt ?? '') + '/' + Boolean(conversation.running)
        )
        .join('|'),
    [rows]
  )

  useEffect(() => {
    if (!query || composing) return
    let cancelled = false
    let pending = false
    const api = window.desktopApp.conversations
    const timer = window.setTimeout(async () => {
      pending = true
      try {
        const hits = await api.searchConversations({ query })
        if (!cancelled) setResult({ query, history, retry, hits })
      } catch {
        if (!cancelled) setResult({ query, history, retry })
      } finally {
        pending = false
      }
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (pending) void api.searchConversations({ query: '' }).catch(() => undefined)
    }
  }, [query, composing, retry, history])

  const current = result?.query === query && result.history === history ? result : undefined
  const candidates = searchCandidates(rows, pinnedConversationIds, query, current?.hits)
  const actions = conversationsFirst
    ? []
    : commands.filter(({ label }) => label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const loading = Boolean(query && !composing && current?.retry !== retry)
  const listFailed = Boolean(conversationState.state.error)
  const failed = listFailed || (current && (!current.hits || current.hits.failedCount > 0))
  const mac = window.desktopApp.environment?.platform === 'darwin'
  const shortcut = mac ? '⌘' : 'Ctrl+'
  const open = (row: ConversationCandidate): void => {
    onOpenChange(false)
    void conversationState
      .openConversation({ conversationId: row.id })
      .catch(() => toast.error('无法打开会话，请重试'))
  }
  const commandGroup = actions.length > 0 && (
    <CommandGroup heading="命令">
      {actions.map((action) => (
        <CommandItem
          key={action.id}
          value={'action:' + action.id}
          onSelect={() => {
            onOpenChange(false)
            action.onSelect()
          }}
        >
          {action.label}
        </CommandItem>
      ))}
    </CommandGroup>
  )

  function group(label: string, items: ConversationCandidate[]): React.JSX.Element | null {
    if (!items.length) return null
    return (
      <CommandGroup heading={label}>
        {items.map((row) => {
          return (
            <CommandItem
              key={row.id}
              value={'chat:' + row.id}
              onSelect={() => open(row)}
              className={
                query
                  ? 'items-start gap-2 rounded-xl py-1.5 pl-8 text-muted-foreground data-[selected=true]:text-muted-foreground'
                  : 'items-center gap-2 rounded-xl py-1.5 pl-8'
              }
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  {highlight(row.conversation.title || '新会话', query)}
                </div>
                {row.snippet && (
                  <div className="mt-1 truncate text-xs text-muted-foreground">
                    {highlight(row.snippet, query)}
                  </div>
                )}
              </div>
              <span className="max-w-[30%] truncate text-xs text-muted-foreground">
                {highlight([row.project, row.branch].filter(Boolean).join(' · '), query)}
              </span>
              <CommandShortcut className="mt-px rounded-full bg-foreground/10 px-1.5 text-[11px] tracking-normal">
                {shortcut}
                {candidates.indexOf(row) + 1}
              </CommandShortcut>
            </CommandItem>
          )
        })}
      </CommandGroup>
    )
  }

  return (
    <DialogContent
      className="gap-0 overflow-hidden rounded-[20px] bg-sidebar-popover p-0 sm:max-w-[520px]"
      showCloseButton={false}
    >
      <DialogTitle className="sr-only">搜索会话和命令</DialogTitle>
      <DialogDescription className="sr-only">
        搜索标题、消息、项目、分支、工作目录或会话 ID 前缀
      </DialogDescription>
      <Command
        shouldFilter={false}
        label="搜索会话和命令"
        className="bg-transparent **:data-[slot=command-input-wrapper]:h-11 **:data-[slot=command-input-wrapper]:border-0 [&_[data-slot=command-input-wrapper]>svg]:hidden [&_[cmdk-group-heading]]:pb-1"
        onKeyDownCapture={(event) => {
          if (composing || event.nativeEvent.isComposing || event.keyCode === 229) {
            event.stopPropagation()
            return
          }
          if (
            (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) ||
            event.altKey ||
            event.shiftKey ||
            !/^[1-9]$/.test(event.key)
          )
            return
          event.preventDefault()
          event.stopPropagation()
          const row = candidates[Number(event.key) - 1]
          if (row) open(row)
        }}
      >
        <CommandInput
          value={text}
          maxLength={512}
          placeholder={conversationsFirst ? '搜索会话' : '搜索命令和会话'}
          onValueChange={(value) => {
            if (value.trim() !== query) setResult(undefined)
            setText(value)
          }}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
        />
        <CommandList className="max-h-[min(65vh,480px)] p-1">
          {commandGroup}
          {group('会话', candidates)}
          {!loading && !failed && !candidates.length && !actions.length && (
            <div className="py-6 text-center text-sm text-muted-foreground" role="status">
              {query
                ? conversationsFirst
                  ? '未找到匹配的会话'
                  : '未找到匹配的会话或命令'
                : '暂无最近会话'}
            </div>
          )}
        </CommandList>
        {(loading || failed) && (
          <div
            role="status"
            className="flex items-center gap-2 border-t px-4 py-2 text-xs text-muted-foreground"
          >
            {loading ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" />
                正在搜索消息…
              </>
            ) : (
              <>
                {listFailed
                  ? '部分会话暂时无法加载'
                  : current?.hits
                    ? current.hits.failedCount + ' 条会话的消息搜索失败'
                    : '消息搜索失败，仍可按标题和项目查找'}
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    // A recovered body hit is usable only after its current
                    // account-owned sidebar row is available for the join.
                    if (listFailed)
                      void conversationState
                        .refresh()
                        .catch(() => toast.error('会话刷新失败，请重试'))
                    setRetry((r) => r + 1)
                  }}
                >
                  重试
                </Button>
              </>
            )}
          </div>
        )}
      </Command>
    </DialogContent>
  )
}
