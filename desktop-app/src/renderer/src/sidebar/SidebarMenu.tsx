import { Fragment, useState } from 'react'
import { HoverCard } from '@/components/ui/hover-card'
import {
  Archive,
  ChevronRight,
  Eye,
  ArrowDownUp,
  FolderInput,
  List,
  PanelLeft,
  PinOff,
  Settings,
  X,
  Check,
  Copy,
  Folder,
  GitFork,
  Link,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  SquareArrowOutUpRight,
  Trash2
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent
} from '@/components/ui/dropdown-menu'
import { run, type Actions, type Child, type Action } from './sidebarMenuActions'
import { cn } from '@/lib/utils'

const icons = {
  archive: Archive,
  edit: Pencil,
  folder: Folder,
  fork: GitFork,
  pin: Pin,
  trash: Trash2,
  read: Eye,
  section: List,
  project: FolderInput,
  organize: PanelLeft,
  sort: ArrowDownUp,
  remove: X,
  settings: Settings,
  check: Check,
  unpin: PinOff,
  copy: Copy,
  link: Link,
  window: SquareArrowOutUpRight,
  new: Plus
}
function MenuIcon({ name }: { name: Action['icon'] }): React.JSX.Element | null {
  const Icon = name && icons[name]
  return Icon ? <Icon className="size-4" /> : null
}
// A pending pointer/focus timer can fire after a project menu or a modal opens.
export function SidebarHoverCard({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <HoverCard
      openDelay={680}
      closeDelay={130}
      open={open}
      onOpenChange={(next) =>
        setOpen(
          next &&
            !document.querySelector(
              '[role="dialog"][data-state="open"],[role="menu"][data-state="open"]'
            )
        )
      }
    >
      {children}
    </HoverCard>
  )
}
export function MoreMenu({
  label,
  actions,
  persistent = false
}: {
  label: string
  actions: Actions
  persistent?: boolean
}): React.JSX.Element {
  function render(item: Child, index: number): React.JSX.Element {
    if (!item) return <DropdownMenuSeparator key={index} />
    return (
      <Fragment key={index}>
        {item.groupLabel && (
          <DropdownMenuLabel className="text-sm font-normal text-muted-foreground">
            {item.groupLabel}
          </DropdownMenuLabel>
        )}
        <DropdownMenuItem
          disabled={item.disabled}
          onSelect={() => run(item.invoke)}
          className="gap-2 rounded-md py-1.5"
        >
          <MenuIcon name={item.icon} />
          <span className="flex-1 truncate">{item.label}</span>
          {item.checked && <Check className="ml-auto size-4" />}
        </DropdownMenuItem>
      </Fragment>
    )
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          title={label}
          className={cn(
            'shrink-0 text-muted-foreground hover:text-foreground data-[state=open]:opacity-100',
            !persistent && reveal
          )}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={5}
        className="min-w-[220px] rounded-2xl p-1 bg-sidebar-popover"
      >
        {actions.map((action, i) =>
          action && 'children' in action ? (
            <DropdownMenuSub key={i}>
              <DropdownMenuSubTrigger className="py-1.5">
                <MenuIcon name={action.icon} />
                {action.label}
                <ChevronRight className="ml-auto text-muted-foreground" />
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-96 min-w-48 overflow-auto rounded-xl bg-sidebar-popover">
                {action.children.map(render)}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : (
            render(action, i)
          )
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const reveal =
  'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity'
