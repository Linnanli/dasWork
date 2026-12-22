import { lazy } from 'react'
import { TerminalIcon } from 'lucide-react'
import type { DesktopModule } from '../../../modules/composeModules'
import { closeTerminalSession, terminalSessionIdFromTabId } from './terminalSessionStore'
import { refitTerminalWorkspace } from './terminalWorkspaceMove'
import type { WorkspaceTabRecord } from '../../workspace-container/workspaceTypes'
import type { RightWorkspaceTab } from '../workspaceState'

const TerminalWorkspace = lazy(async () => ({
  default: (await import('./TerminalWorkspace')).TerminalWorkspace
}))

export const terminalModule: DesktopModule = {
  id: 'terminal',
  tabIcon: TerminalIcon,
  action: {
    label: '终端',
    menuLabel: 'Terminal',
    icon: TerminalIcon,
    target: { type: 'terminal' },
    shortcut: 'Ctrl+`',
    shortcutPanel: 'bottom'
  },
  panel: {
    kind: 'terminal',
    render: (tab, context) => (
      <TerminalWorkspace
        tab={asTerminalTab(tab)}
        workspaceId={context.workspaceId}
        target={context.target}
        onTitleChange={(title) => context.setTabTitle(tab.id, title)}
        onOpenTerminal={() =>
          context.openTarget({ type: 'terminal' }, { panelId: context.panelId })
        }
      />
    ),
    onClose: (tab) => {
      const sessionId = terminalSessionIdFromTabId(tab.id)
      if (!sessionId) return
      return closeTerminalSession(sessionId)
    },
    onMove: (tab) => refitTerminalWorkspace(tab.id)
  }
}

function asTerminalTab(tab: WorkspaceTabRecord): Extract<RightWorkspaceTab, { type: 'terminal' }> {
  return {
    id: tab.id,
    type: 'terminal',
    title: tab.title
  }
}
