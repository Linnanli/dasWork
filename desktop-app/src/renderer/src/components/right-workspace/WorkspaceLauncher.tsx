import { PluginEntries } from '../plugin-pages/PluginPages'
import { desktopModules } from '../../modules/desktopModules'
import { Button } from '@/components/ui/button'

import type { WorkspaceOpenTarget } from '../workspace-container'
import { useRightWorkspace } from './RightWorkspaceProvider'

export function WorkspaceLauncher({
  onOpen
}: {
  onOpen?(target: WorkspaceOpenTarget): void
} = {}): React.JSX.Element {
  const actions = useRightWorkspace()
  const open = onOpen ?? ((target: WorkspaceOpenTarget) => openWithRightWorkspace(actions, target))
  return (
    <div className="flex h-full min-h-80 items-center justify-center px-6 pb-[4%]">
      <div className="w-full max-w-115 space-y-2">
        {desktopModules.actions.map((entry) => {
          const Icon = entry.icon
          return (
            <Button
              key={entry.label}
              type="button"
              variant="secondary"
              size="sm"
              aria-label={entry.ariaLabel}
              className="w-full justify-start text-left active:bg-secondary/70"
              onClick={() => open(entry.target)}
            >
              <Icon className="size-[18px] text-muted-foreground" />
              <span className="flex-1 text-base font-medium">{entry.label}</span>
              {entry.shortcut ? (
                <kbd className="text-xs text-muted-foreground">
                  {entry.shortcut.startsWith('Ctrl+')
                    ? entry.shortcut
                    : (window.desktopApp?.environment?.platform === 'darwin' ? '⌘ ' : 'Ctrl+') +
                      entry.shortcut}
                </kbd>
              ) : null}
            </Button>
          )
        })}
        <PluginEntries />
      </div>
    </div>
  )
}

function openWithRightWorkspace(
  actions: ReturnType<typeof useRightWorkspace>,
  target: WorkspaceOpenTarget
): void {
  if (target.type === 'review') return actions.openReview(target.source)
  if (target.type === 'file') return actions.openFile(target.relativePath, target.title)
  if (target.type === 'artifact') return actions.openArtifact(target)
  if (target.type !== 'plugin') actions.openTab(target.type)
}
