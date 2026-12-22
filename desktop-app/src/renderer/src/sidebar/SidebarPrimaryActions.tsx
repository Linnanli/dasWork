import { desktopModules } from '../modules/desktopModules'
import { SquarePen } from 'lucide-react'

import { Button } from '../components/ui/button'
import { WorkbenchSidebarActions } from '../components/plugin-pages/WorkbenchPlugins'
import { cn } from '../lib/utils'

export function SidebarPrimaryActions({
  nativeBackdrop,
  onNewChat,
  onOpenPlugins,
  pluginsActive = false
}: {
  nativeBackdrop: boolean
  onNewChat: () => void
  onOpenPlugins?: () => void
  pluginsActive?: boolean
}): React.JSX.Element {
  const plugin = desktopModules.navigation.get('pluginCenter')
  const hoverClass = nativeBackdrop
    ? 'hover:bg-background/40 dark:hover:bg-foreground/8'
    : 'hover:bg-muted'
  return (
    <div className="min-w-0 shrink-0 space-y-1 px-2">
      <Button
        aria-label="新对话"
        className={cn(
          'w-full min-w-0 justify-start gap-2 text-[14px] font-normal text-foreground/80',
          hoverClass
        )}
        size="sm"
        title="新对话"
        type="button"
        variant="ghost"
        onClick={onNewChat}
      >
        <SquarePen className="size-4 shrink-0" />
        <span className="min-w-0 truncate">新对话</span>
      </Button>
      {onOpenPlugins && plugin && (
        <Button
          aria-current={pluginsActive ? 'page' : undefined}
          aria-label={plugin.label}
          className={cn(
            'w-full min-w-0 justify-start gap-2 text-[14px] font-normal text-foreground/80',
            pluginsActive ? 'bg-muted' : hoverClass
          )}
          size="sm"
          title={plugin.label}
          type="button"
          variant="ghost"
          onClick={onOpenPlugins}
        >
          <plugin.icon className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{plugin.label}</span>
        </Button>
      )}
      <WorkbenchSidebarActions />
    </div>
  )
}
