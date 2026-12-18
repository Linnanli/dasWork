import type { ComponentType } from 'react'
import type { WorkspaceContentAdapter } from '../components/workspace-container/WorkspaceContentRegistry'
import type { WorkspaceOpenTarget } from '../components/workspace-container/workspaceOpenTargets'
import type { WorkspacePanelId } from '../components/workspace-container/workspaceTypes'
import type { PluginCenterPageProps } from '../components/plugin-center'
import type { ComposerCommandDescriptor } from '../composer/commands/composerCommandTypes'

export type ModuleIcon = ComponentType<{ className?: string }>
export type WorkspaceAction = {
  label: string
  menuLabel: string
  ariaLabel?: string
  icon: ModuleIcon
  target: WorkspaceOpenTarget
  shortcut?: string
  shortcutPanel?: WorkspacePanelId
  singleton?: boolean
}

export type DesktopModule = {
  id: string
  requires?: readonly string[]
  panel?: WorkspaceContentAdapter
  tabIcon?: ModuleIcon
  action?: WorkspaceAction
  command?: ComposerCommandDescriptor
  navigation?: {
    label: string
    icon: ModuleIcon
    Page: ComponentType<PluginCenterPageProps>
  }
}

type ModuleCatalog = {
  panels: ReadonlyMap<string, WorkspaceContentAdapter>
  icons: ReadonlyMap<string, ModuleIcon>
  shortcuts: ReadonlyMap<string, WorkspaceAction>
  actions: readonly WorkspaceAction[]
  commands: ReadonlyMap<string, ComposerCommandDescriptor>
  navigation: ReadonlyMap<string, NonNullable<DesktopModule['navigation']>>
}

// Only the build-time list of trusted modules can contribute to this catalog.
// Validate a complete contribution before making any part of it visible.
export function composeModules(
  modules: readonly DesktopModule[],
  unavailable: (id: string, reason: string) => void = (id, reason) =>
    console.warn('desktop_module_unavailable', id, reason)
): ModuleCatalog {
  const ids = new Set<string>()
  const panels = new Map<string, WorkspaceContentAdapter>()
  const icons = new Map<string, ModuleIcon>()
  const shortcuts = new Map<string, WorkspaceAction>()
  const actions: WorkspaceAction[] = []
  const commands = new Map<string, ComposerCommandDescriptor>()
  const navigation = new Map<string, NonNullable<DesktopModule['navigation']>>()
  for (const module of modules) {
    const { id, panel, action, command } = module
    const key = action?.shortcut?.toLowerCase()
    if (module.requires?.some((dependency) => !ids.has(dependency))) {
      unavailable(id, 'missing_dependency')
      continue
    }
    if (
      ids.has(id) ||
      (panel && panels.has(panel.kind)) ||
      (key && shortcuts.has(key)) ||
      (command && commands.has(command.id))
    ) {
      unavailable(id, 'duplicate_registration')
      continue
    }
    ids.add(id)
    if (panel) {
      panels.set(panel.kind, panel)
      if (module.tabIcon) icons.set(panel.kind, module.tabIcon)
    }
    if (action) {
      actions.push(action)
      if (key) shortcuts.set(key, action)
    }
    if (command) commands.set(command.id, command)
    if (module.navigation) navigation.set(id, module.navigation)
  }
  return { panels, icons, shortcuts, actions, commands, navigation }
}
