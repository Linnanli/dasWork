import { useEffect, useRef } from 'react'
import {
  Check,
  ChevronRight,
  ListFilter,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X
} from 'lucide-react'
import { DropdownMenu as Menu } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { activityDefaults, activityStatus } from './activityModel'
import { itemChats, type Section, type SidebarLayout } from './sidebarLayout'
import { run } from './sidebarMenuActions'
import { reveal } from './SidebarMenu'
import { CollapsedStatus } from './SidebarChatsSection'
import type { SidebarConversationView as Chat } from './sidebarTypes'
import type { ConversationStateController } from './useConversationState'
import type { useSidebarActions } from './useSidebarActions'
import type { useSidebarActivity } from './useSidebarActivity'

type Activity = ReturnType<typeof useSidebarActivity>

export function ActivityButton({
  activity,
  toggle
}: {
  activity: Activity
  toggle: () => void
}): React.JSX.Element {
  const { needsAttention, showHint, dismissHint } = activity
  const open = !!activity.view
  const label = open ? '关闭活动视图' : needsAttention ? '查看活动，需要关注' : '查看活动'
  const button = (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={label}
      aria-pressed={open}
      title={label}
      className={cn(
        'relative size-7 rounded-full text-muted-foreground',
        open &&
          'bg-blue-500/15 text-blue-600 hover:bg-blue-500/20 hover:text-blue-600 dark:text-sky-400 dark:hover:bg-blue-500/20 dark:hover:text-sky-400'
      )}
      onClick={toggle}
    >
      <ListFilter className="size-4" strokeWidth={1.6} />
      {needsAttention && (
        <span className="absolute top-1 right-1 size-1.5 rounded-full bg-blue-500" />
      )}
    </Button>
  )
  return (
    <Popover open={showHint}>
      <PopoverAnchor asChild>{button}</PopoverAnchor>
      {showHint && (
        <PopoverContent
          side="left"
          align="start"
          sideOffset={12}
          role="note"
          aria-label="查看活动"
          className="flex w-52 items-start gap-2 rounded-xl bg-sidebar-popover text-sm"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={dismissHint}
        >
          <div>
            <div className="font-medium">查看活动</div>
            <p className="mt-1 text-muted-foreground">查看未读、进行中或待回复的聊天</p>
          </div>
          <Button size="icon-xs" variant="ghost" aria-label="关闭提示" onClick={dismissHint}>
            <X className="size-3.5" />
          </Button>
        </PopoverContent>
      )}
    </Popover>
  )
}

const options = [
  ['activityShowPriority', '优先事项部分'],
  ['activityShowPinned', '置顶'],
  ['activityShowScheduled', '定时任务']
] as const
const itemClass = 'flex h-7 items-center justify-between rounded-lg px-2.5 py-0 text-sm font-medium'
type ListProps = {
  activity: Activity
  state: ConversationStateController
  actions: Pick<ReturnType<typeof useSidebarActions>, 'archive' | 'mark'>
  layout: SidebarLayout
}

function ActivityOptions({ activity, state, actions, layout }: ListProps): React.JSX.Element {
  const first = layout.rows[0].section
  const priority = first.id === 'priority' ? itemChats(first.all) : []
  const hasUnread = priority.some((chat) => activityStatus(chat) === 'unread')
  const showReset = options.some(
    ([key]) => (state.preferences[key] ?? activityDefaults[key]) !== activityDefaults[key]
  )
  return (
    <div className="flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="活动视图选项"
            title="活动视图选项"
            className="rounded-full data-[state=open]:bg-foreground/6 data-[state=open]:text-foreground/80"
          >
            <SlidersHorizontal className="size-3.5" strokeWidth={1.6} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={4}
          className="w-[174px] rounded-2xl bg-sidebar-popover p-1"
        >
          <div className="flex h-7 items-center justify-between pr-1">
            <DropdownMenuLabel className="text-sm text-muted-foreground">显示</DropdownMenuLabel>
            {showReset && (
              <DropdownMenuItem
                aria-label="恢复默认设置"
                title="恢复默认设置"
                className="size-6 justify-center rounded-full p-0 text-muted-foreground"
                onSelect={(event) => {
                  event.preventDefault()
                  run(() => activity.change(activityDefaults))
                }}
              >
                <RotateCcw className="size-3.5" />
              </DropdownMenuItem>
            )}
          </div>
          {options.map(([key, label]) => (
            <Menu.CheckboxItem
              key={key}
              checked={state.preferences[key] ?? activityDefaults[key]}
              className={cn(
                itemClass,
                'cursor-default outline-none select-none focus:bg-accent focus:text-accent-foreground'
              )}
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) => run(() => activity.change({ [key]: checked }))}
            >
              {label}
              <Menu.ItemIndicator>
                <Check className="size-3.5" />
              </Menu.ItemIndicator>
            </Menu.CheckboxItem>
          ))}
          <DropdownMenuSeparator className="mx-2.5" />
          <DropdownMenuItem
            className={itemClass}
            disabled={!hasUnread}
            onSelect={() =>
              run(() =>
                actions.mark(
                  priority.filter((chat) => chat.unread),
                  false
                )
              )
            }
          >
            全部标为已读
          </DropdownMenuItem>
          <DropdownMenuItem
            className={itemClass}
            disabled={!priority.length}
            onSelect={() => run(() => actions.archive(priority, 'priority'))}
          >
            归档聊天
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {priority.some((chat) => activityStatus(chat) === 'idle') && (
        <Button
          size="icon-xs"
          variant="ghost"
          title="清除已读聊天"
          aria-label="清除已读聊天"
          onClick={activity.clearRead}
        >
          <RefreshCw className="size-3.5" />
        </Button>
      )}
    </div>
  )
}

// A single page spans all groups, including priority and expanded pins.
function ActivityNextPage({ showMore }: Pick<Activity, 'showMore'>): React.JSX.Element {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!end.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        showMore()
      }
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [showMore])
  return <div ref={end} className="h-px" />
}

export function ActivityList({
  row,
  ...props
}: ListProps & { row: (chat: Chat, section: Section) => React.JSX.Element }): React.JSX.Element {
  const { state, layout, activity } = props
  const { error, loaded } = state.state
  return (
    <>
      {layout.rows.map(({ section }, index) => (
        // Keep the open menu mounted as its heading changes between priority, pins and dates.
        <section
          key={index === 0 ? 'activity-first' : section.id}
          data-section={section.id}
          aria-label={section.title}
        >
          <div className="group flex h-8 items-center justify-between pr-1.5 pl-2 text-base font-medium text-muted-foreground">
            {section.id === 'pinned' ? (
              <button
                className="flex flex-1 items-center gap-1 hover:text-foreground"
                aria-expanded={!section.collapsed}
                onClick={() =>
                  run(() =>
                    state.setPreferences({
                      collapse: { sectionId: section.id, collapsed: !section.collapsed }
                    })
                  )
                }
              >
                {section.title}
                {section.collapsed && <CollapsedStatus chats={itemChats(section.all)} />}
                <ChevronRight className={cn('size-3', reveal, !section.collapsed && 'rotate-90')} />
              </button>
            ) : (
              <h2>{section.title}</h2>
            )}
            {index === 0 && <ActivityOptions {...props} />}
          </div>
          {section.id === 'priority' && !section.all.length && (
            <div
              role="status"
              className="flex items-center justify-between px-2 py-1.5 text-base text-muted-foreground/60"
            >
              <span>
                {error
                  ? '部分未读聊天暂时不可用'
                  : !loaded
                    ? '正在检查未读聊天…'
                    : '暂无需要关注的任务'}
              </span>
              {error && (
                <Button size="xs" variant="ghost" onClick={() => run(state.refresh)}>
                  重试
                </Button>
              )}
            </div>
          )}
          {section.items.map((item) => item.chat && row(item.chat, section))}
        </section>
      ))}
      {layout.hasMoreActivity && (
        <ActivityNextPage key={activity.view?.limit} showMore={activity.showMore} />
      )}
    </>
  )
}
