import type {
  BrowserWorkspaceEvent,
  BrowserWorkspaceViewSnapshot
} from '../../../../shared/browserWorkspaceApi'
import { createWorkspaceDescriptor } from './workspaceOpenTargets'
import { tabPanelId, workspaceContainerReducer } from './workspaceReducer'
import type { WorkspaceContainerState } from './workspaceTypes'

export type BrowserActivity = {
  viewId: string
  tabId?: string
  label: string
  handoff: boolean
}

// Only the operating page belongs in the activity indicator. Other tabs may
// still be controlled by this turn and continue emitting metadata updates.
export function browserActivityFor(
  current: BrowserActivity | undefined,
  { type, view }: BrowserWorkspaceEvent
): BrowserActivity | undefined {
  if (type === 'destroyed' || !view.operating) {
    return current?.viewId === view.viewId ? undefined : current
  }
  const { viewId, tabId } = view
  const handoff = Boolean(view.handoffId)
  const label = pageLabel(view)
  if (
    current?.viewId === viewId &&
    current.tabId === tabId &&
    current.handoff === handoff &&
    current.label === label
  ) {
    return current
  }
  return { viewId, tabId, handoff, label }
}

function pageLabel(view: BrowserWorkspaceViewSnapshot): string {
  const host = new URL(view.url).host
  const title = view.title?.trim()
  if (!title || title === view.url || title === host) return host || '新标签页'
  return host ? title + ' · ' + host : title
}

export function syncBrowserTab(
  state: WorkspaceContainerState,
  { type, view }: BrowserWorkspaceEvent
): WorkspaceContainerState {
  const { tabId, viewId } = view
  if (!tabId) return state
  const boundViewId = state.runtime[tabId]?.browserViewId
  if (boundViewId && boundViewId !== viewId) return state
  const panelId = tabPanelId(state, tabId)
  if (type === 'suspended') {
    const tab = state.tabs[tabId]
    if (!tab || tab.kind !== 'browser') return state
    const next = workspaceContainerReducer(state, { type: 'clear-tab-runtime', tabId })
    return {
      ...next,
      tabs: { ...next.tabs, [tabId]: { ...tab, props: { ...tab.props, url: view.url } } }
    }
  }
  if (type === 'destroyed') {
    return panelId ? workspaceContainerReducer(state, { type: 'close-tab', panelId, tabId }) : state
  }
  if (type === 'conceal') {
    if (!panelId || !state.panels[panelId].isOpen || state.panels[panelId].activeTabId !== tabId) {
      return state
    }
    return workspaceContainerReducer(state, { type: 'set-panel-open', panelId, isOpen: false })
  }

  let next = state
  if (type === 'present' || type === 'retained') {
    if (!panelId) {
      next = workspaceContainerReducer(next, {
        type: 'open-tab',
        panelId: 'right',
        tab: createWorkspaceDescriptor({ type: 'browser', id: tabId, title: view.title }),
        background: type === 'retained'
      })
    } else if (type === 'present') {
      next = workspaceContainerReducer(next, { type: 'activate-tab', panelId, tabId })
    }
    if (!boundViewId) {
      next = workspaceContainerReducer(next, {
        type: 'set-tab-runtime',
        tabId,
        runtime: { browserViewId: viewId }
      })
    }
  }
  // Inactive tabs have no BrowserWorkspace mounted to receive a title change.
  return view.title
    ? workspaceContainerReducer(next, { type: 'set-tab-title', tabId, title: view.title })
    : next
}
