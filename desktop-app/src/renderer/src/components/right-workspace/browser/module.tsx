import { lazy } from 'react'
import { GlobeIcon } from 'lucide-react'
import type { DesktopModule } from '../../../modules/composeModules'
import { repositionBrowserWorkspaceView } from './browserWorkspaceMove'
import type { BrowserWorkspaceDraft } from './BrowserWorkspace'
import type { WorkspaceTabRuntime } from '../../workspace-container/workspaceTypes'
import type { WorkspaceTabRecord } from '../../workspace-container/workspaceTypes'
import type { RightWorkspaceTab } from '../workspaceState'

const BrowserWorkspace = lazy(async () => ({
  default: (await import('./BrowserWorkspace')).BrowserWorkspace
}))

export const browserModule: DesktopModule = {
  id: 'browser',
  tabIcon: GlobeIcon,
  action: {
    label: '浏览器',
    menuLabel: 'Browser',
    icon: GlobeIcon,
    target: { type: 'browser' },
    shortcut: 'B'
  },
  panel: {
    kind: 'browser',
    // Detach the layout observer before the closing animation reduces the
    // native viewport to a sliver. Unmount hides the view without closing it.
    render: (tab, context) =>
      context.panel.isOpen ? (
        <BrowserWorkspace
          key={tab.id}
          tab={asBrowserTab(tab, context.runtime)}
          draft={context.runtime?.browserDraft as BrowserWorkspaceDraft | undefined}
          workspaceId={context.storageWorkspaceId ?? context.workspaceId}
          onRuntimeChange={({ title, ...runtime }) => {
            context.setRuntime(tab.id, runtime)
            if (title) context.setTabTitle(tab.id, title)
          }}
        />
      ) : null,
    onActivate: (_tab, context) => showBrowserView(context.runtime?.browserViewId),
    onDeactivate: (_tab, context) => hideBrowserView(context.runtime?.browserViewId),
    onClose: (_tab, context) => {
      const viewId = context.runtime?.browserViewId
      if (typeof viewId !== 'string') return
      return window.desktopApp.workspace.browser
        .destroy({ version: 1, viewId })
        .then(() => undefined)
    },
    onMove: (tab, context) => {
      const viewId = context.runtime?.browserViewId
      return typeof viewId === 'string' ? repositionBrowserWorkspaceView(tab.id, viewId) : undefined
    }
  }
}

function asBrowserTab(
  tab: WorkspaceTabRecord,
  runtime: WorkspaceTabRuntime | undefined
): Extract<RightWorkspaceTab, { type: 'browser' }> {
  return {
    id: tab.id,
    type: 'browser',
    title: tab.title,
    initialUrl: typeof tab.props.url === 'string' ? tab.props.url : undefined,
    browserViewId: typeof runtime?.browserViewId === 'string' ? runtime.browserViewId : undefined
  }
}

function showBrowserView(viewId: unknown): Promise<void> | void {
  if (typeof viewId !== 'string') return
  return window.desktopApp.workspace.browser
    .show({ version: 1, viewId })
    .then(() => undefined)
    .catch(() => undefined)
}

function hideBrowserView(viewId: unknown): Promise<void> | void {
  if (typeof viewId !== 'string') return
  return window.desktopApp.workspace.browser
    .hide({ version: 1, viewId })
    .then(() => undefined)
    .catch(() => undefined)
}
