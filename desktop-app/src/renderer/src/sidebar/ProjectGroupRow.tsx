import { CircleAlert, Folder, MessageCircle, Pin, Settings, SquarePen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { ProjectIcon } from '../projects/ProjectIcon'
import type { ProjectState } from '../../../shared/projects/projectTypes'
import { CollapsedStatus } from './SidebarChatsSection'
import { MoreMenu, reveal, SidebarHoverCard } from './SidebarMenu'
import { isMenuKey, nativeMenu, run, type Actions } from './sidebarMenuActions'
import type { SidebarProjectGroup as Group } from './sidebarTypes'

type Props = {
  group: Group
  state: ProjectState | null
  toggle: () => Promise<void>
  start: () => void
  actions: Actions
  children: React.ReactNode
  pinned: boolean
  drag: React.HTMLAttributes<HTMLDivElement>
}
export function ProjectGroupRow({
  group: g,
  state,
  toggle,
  start,
  actions,
  children,
  pinned,
  drag
}: Props): React.JSX.Element {
  const s = g.selection
  const roots =
    s.projectKind === 'local'
      ? state?.localProjects[s.projectId]?.writableRoots
      : s.projectKind === 'path'
        ? (state?.workspaceRootOptions.find((o) => o.root === s.path)?.writableRoots ?? [s.path])
        : []
  const pin = actions[0]
  const edit = actions.find((a) => a && 'icon' in a && a.icon === 'settings')
  return (
    <Collapsible open={!g.collapsed} onOpenChange={() => run(toggle)}>
      <SidebarHoverCard>
        <HoverCardTrigger asChild>
          <div
            className="group mb-px flex h-[30px] min-w-0 items-center rounded-[10px] pr-1 text-[14px] text-foreground/85 hover:bg-foreground/7 focus-within:bg-foreground/7 dark:text-foreground/75"
            {...drag}
            onContextMenu={(e) => nativeMenu(e, actions)}
          >
            <CollapsibleTrigger asChild>
              <button
                type="button"
                aria-label={g.label}
                onKeyDown={(e) => {
                  if (isMenuKey(e)) nativeMenu(e, actions)
                }}
                className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ProjectIcon
                  state={state}
                  selection={s}
                  expanded={!g.collapsed}
                  className="size-4 shrink-0"
                />
                <span className="truncate">{g.label}</span>
                {g.warning && (
                  <span title={g.warning}>
                    <CircleAlert className="size-3.5 text-amber-600" />
                  </span>
                )}
                {g.collapsed && <CollapsedStatus chats={g.conversations} />}
              </button>
            </CollapsibleTrigger>

            <MoreMenu label={g.label + ' 的更多操作'} actions={actions} />
            <Button
              variant="ghost"
              size="icon-xs"
              title="新建会话"
              aria-label={'在 ' + g.label + ' 中新对话'}
              className={cn('text-muted-foreground', reveal)}
              onClick={start}
            >
              <SquarePen className="size-4" />
            </Button>
          </div>
        </HoverCardTrigger>
        <HoverCardContent
          side="right"
          align="start"
          className="z-40 w-80 space-y-2 rounded-xl p-2.5 text-[13px] text-foreground/85 bg-sidebar-popover"
        >
          <div className="flex items-center gap-1">
            <ProjectIcon state={state} selection={s} className="mr-1 size-4 shrink-0" />
            <strong className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
              {g.label}
            </strong>
            {pin && 'invoke' in pin && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={pin.label}
                onClick={() => run(pin.invoke)}
              >
                <Pin className={cn(pinned && 'fill-current')} />
              </Button>
            )}
          </div>
          <p className="flex items-center gap-2">
            <MessageCircle className="size-3.5 text-muted-foreground" />
            {g.threadCount} 条会话
          </p>
          {roots?.length ? (
            <div className="space-y-1 border-t pt-2">
              {roots.map((path) => (
                <p key={path} title={path} className="flex items-center gap-2">
                  <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 wrap-anywhere">{path}</span>
                </p>
              ))}
            </div>
          ) : null}
          {edit && 'invoke' in edit && (
            <div className="border-t pt-1">
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start px-0"
                onClick={() => run(edit.invoke)}
              >
                <Settings className="text-muted-foreground" />
                编辑项目
              </Button>
            </div>
          )}
        </HoverCardContent>
      </SidebarHoverCard>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
