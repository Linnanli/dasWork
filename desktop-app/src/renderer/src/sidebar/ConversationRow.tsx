import { memo } from 'react'
import {
  Archive,
  CircleAlert,
  Clock3,
  AlarmClock,
  Folder,
  Loader,
  Monitor,
  Pencil,
  Pin,
  ShieldCheck,
  MessageCircleQuestion
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarHoverCard } from './SidebarMenu'
import { HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { cn } from '@/lib/utils'
import type { SidebarConversationView as Chat } from './sidebarTypes'
import { useConversationRuntimeIndicator } from './useConversationRuntimeIndicator'
import { isMenuKey, nativeMenu, run, type Actions } from './sidebarMenuActions'

function elapsed(updated?: string): string {
  if (!updated) return ''
  const seconds = Math.max(0, (Date.now() - Date.parse(updated)) / 1000)
  if (!Number.isFinite(seconds)) return ''
  if (seconds < 60) return '刚刚'
  if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟'
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时'
  if (seconds < 604800) return Math.floor(seconds / 86400) + ' 天'
  return new Date(updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
type Props = {
  conversation: Chat
  projectLabel?: string
  nativeBackdrop: boolean
  onOpenConversation: (id: string, event: React.MouseEvent) => void
  actions?: () => Actions | Promise<Actions>
  pinned?: boolean
  selected?: boolean
  nested?: boolean
  showProject?: boolean
  rename?: () => void
  archive?: () => Promise<void>
  pin?: () => Promise<void>
  drag?: React.HTMLAttributes<HTMLDivElement>
}
export const ConversationRow = memo(function ConversationRow({
  conversation: c,
  projectLabel,
  nativeBackdrop,
  onOpenConversation,
  actions,
  pinned,
  selected,
  nested,
  showProject,
  rename,
  archive,
  pin,
  drag
}: Props): React.JSX.Element {
  const live = useConversationRuntimeIndicator(c)
  const { active, running, attention, problem, needsInput } = live
  const unread = c.readOverride ?? live.unread
  const title = c.title || '新对话'
  const scheduled = c.schedule?.kind === 'run' ? '定时任务运行' : c.schedule ? '已关联定时任务' : ''
  const ScheduleIcon = c.schedule?.kind === 'run' ? AlarmClock : Clock3
  const states = [
    scheduled,
    running ? '运行中' : '',
    unread ? '未读' : '',
    attention ? (needsInput ? '需要输入' : '等待审批') : '',
    problem === 'failed' ? '失败' : problem ? '正在重连' : ''
  ].filter(Boolean)
  const toggle = pinned ? '取消置顶' : '置顶'
  const stamp = c.updatedAt ? new Date(c.updatedAt).toLocaleString() : ''
  const icon = <Pin className={cn('size-3.5', pinned && 'fill-current')} />
  return (
    <SidebarHoverCard>
      <HoverCardTrigger asChild>
        <div
          data-sidebar-thread={c.id}
          data-selected={selected || undefined}
          className={cn(
            'group relative mb-px flex h-[30px] min-w-0 items-center gap-1 rounded-[10px] pr-1.5 text-[14px] text-foreground/85 transition-colors dark:text-foreground/75',
            nativeBackdrop ? 'hover:bg-foreground/7' : 'hover:bg-muted',
            (active || selected) && 'bg-foreground/8 hover:bg-foreground/10'
          )}
          {...drag}
          onContextMenu={(event) => {
            if (actions) nativeMenu(event, actions())
          }}
        >
          <button
            type="button"
            aria-label={[title, ...states].join('，')}
            aria-current={active ? 'page' : undefined}
            aria-pressed={selected || undefined}
            className={cn(
              'flex h-full w-full min-w-0 flex-1 items-center gap-1.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
              nested ? 'pl-8' : 'pl-2'
            )}
            onKeyDown={(e) => {
              if (actions && isMenuKey(e)) nativeMenu(e, actions())
            }}
            onClick={(e) => {
              if (e.detail < 2) onOpenConversation(c.id, e)
            }}
            onDoubleClick={() => {
              if (active) rename?.()
            }}
          >
            {c.schedule && (
              <ScheduleIcon
                aria-label={scheduled}
                role="img"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <span className="block w-full min-w-0 truncate">{title}</span>
            {attention ? (
              needsInput ? (
                <MessageCircleQuestion className="size-4 shrink-0 text-amber-600" />
              ) : (
                <ShieldCheck className="size-4 shrink-0 text-amber-600" />
              )
            ) : null}
            {problem === 'failed' && <CircleAlert className="size-3.5 shrink-0 text-destructive" />}
            {(running || problem === 'reconnecting') && (
              <Loader className="size-3.5 shrink-0 animate-spin text-muted-foreground [animation-duration:1.4s]" />
            )}
            {unread && <i className="size-2 shrink-0 rounded-full bg-blue-500" />}
          </button>

          {showProject && projectLabel && (
            <span
              className="pointer-events-none max-w-20 truncate text-xs text-muted-foreground group-hover:hidden group-focus-within:hidden"
              title={projectLabel}
            >
              {projectLabel}
            </span>
          )}
          {!selected && pin && archive && (
            <div className="hidden shrink-0 items-center group-hover:flex group-focus-within:flex">
              <Button
                variant="ghost"
                size="icon-xs"
                title={toggle}
                aria-label={toggle + '「' + title + '」'}
                onClick={() => run(pin)}
              >
                {icon}
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                title="归档"
                aria-label={'归档「' + title + '」'}
                onClick={() => run(archive)}
              >
                <Archive className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      </HoverCardTrigger>
      <HoverCardContent
        side="right"
        align="start"
        className="group/card z-40 w-80 space-y-2 rounded-xl p-2 text-xs text-muted-foreground bg-sidebar-popover"
      >
        <div className="flex items-center gap-2">
          <strong className="min-w-0 truncate text-[14px] font-medium text-foreground">
            {title}
          </strong>
          <Monitor
            className="size-3.5 shrink-0"
            aria-label={c.projectAssignment?.projectKind === 'remote' ? '远程' : '本机'}
          />
          {stamp && (
            <time className="ml-auto shrink-0" title={stamp}>
              {elapsed(c.updatedAt)}
            </time>
          )}
        </div>
        <div className="flex min-h-5 items-center gap-2 text-sm text-foreground">
          <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="flex-1 truncate">{projectLabel ?? '无项目'}</span>
          <div className="flex opacity-0 group-hover/card:opacity-100 focus-within:opacity-100">
            {rename && (
              <Button aria-label="重命名会话" variant="ghost" size="icon-xs" onClick={rename}>
                <Pencil />
              </Button>
            )}
            {pin && (
              <Button aria-label={toggle} variant="ghost" size="icon-xs" onClick={() => run(pin)}>
                {icon}
              </Button>
            )}
          </div>
        </div>
        {states.length > 0 && <p>{[...states, c.schedule?.name].filter(Boolean).join(' · ')}</p>}
      </HoverCardContent>
    </SidebarHoverCard>
  )
})
