import { ChevronRight, Plus, SquarePen, CircleAlert, Loader } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { MoreMenu, reveal } from './SidebarMenu'
import type { Actions } from './sidebarMenuActions'
import { itemChats, type Section } from './sidebarLayout'

import type { SidebarConversationView } from './sidebarTypes'

export function CollapsedStatus({
  chats
}: {
  chats: SidebarConversationView[]
}): React.JSX.Element | null {
  if (chats.some((c) => c.attention || c.problem))
    return <CircleAlert className="size-3.5 text-amber-600" aria-label="等待处理" />
  if (chats.some((c) => c.unread))
    return <i className="size-2 rounded-full bg-blue-500" aria-label="有未读会话" />
  if (chats.some((c) => c.running))
    return <Loader className="size-3.5 animate-spin" aria-label="运行中" />
  return null
}

export function SidebarChatsSection({
  section: s,
  toggle,
  actions,
  drag,
  children,
  addProject,
  addChat,
  expand,
  expanded,
  loading
}: {
  section: Section
  toggle: () => void
  actions: Actions
  drag: React.HTMLAttributes<HTMLDivElement>
  children: React.ReactNode
  addProject?: () => void
  addChat?: () => void
  expand: () => void
  expanded: boolean
  loading: boolean
}): React.JSX.Element {
  return (
    <Collapsible
      open={!s.collapsed}
      onOpenChange={toggle}
      aria-label={s.title}
      data-section={s.id}
      className="min-w-0"
      {...drag}
    >
      <div className="group flex h-8 min-w-0 items-center gap-0.5 pr-1 text-muted-foreground">
        <CollapsibleTrigger
          aria-label={s.title}
          className="flex h-full min-w-0 flex-1 items-center gap-1 rounded-md pl-2 text-[14px] font-medium outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="truncate">{s.title}</span>
          {s.collapsed && <CollapsedStatus chats={itemChats(s.all)} />}
          <ChevronRight className={cn('size-3', reveal, !s.collapsed && 'rotate-90')} />
        </CollapsibleTrigger>
        {!!actions.length && <MoreMenu label={s.title + ' 的更多操作'} actions={actions} />}
        {addProject && (
          <Button
            size="icon-xs"
            variant="ghost"
            className={reveal}
            title="新建项目"
            aria-label="新建项目"
            onClick={addProject}
          >
            <Plus className="size-4" />
          </Button>
        )}
        {addChat && (
          <Button
            size="icon-xs"
            variant="ghost"
            className={reveal}
            title={s.custom ? '在分区中新建会话' : '新建无项目会话'}
            aria-label={s.custom ? '在分区中新建会话' : '新建无项目会话'}
            onClick={addChat}
          >
            <SquarePen className="size-4" />
          </Button>
        )}
      </div>
      <CollapsibleContent>
        {!s.all.length ? (
          addProject ? (
            <p className="px-2 py-1.5 text-[14px] text-muted-foreground/70">
              {loading ? '正在载入…' : '暂无项目'}
            </p>
          ) : (
            <p className="px-2 py-1.5 text-[14px] text-muted-foreground/70">
              {loading ? '正在载入…' : s.custom ? '将项目或会话拖到这里' : '暂无会话'}
            </p>
          )
        ) : (
          children
        )}
        {s.more && <MoreRows expanded={expanded} toggle={expand} />}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function MoreRows({
  nested,
  expanded,
  toggle
}: {
  nested?: boolean
  expanded: boolean
  toggle: () => void
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        'h-[30px] w-full justify-start rounded-[10px] px-2 text-[14px] font-normal text-muted-foreground',
        nested && 'pl-8'
      )}
      onClick={toggle}
    >
      {expanded ? '收起' : '显示更多'}
    </Button>
  )
}
