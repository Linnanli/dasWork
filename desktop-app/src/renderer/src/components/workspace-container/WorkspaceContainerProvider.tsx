/* eslint-disable react-refresh/only-export-components -- context and hooks are one state boundary. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  type ReactNode
} from 'react'

import {
  createWorkspaceContainerState,
  panelTabs,
  workspaceContainerReducer
} from './workspaceReducer'
import { loadWorkspaceContainerState, persistWorkspaceContainerState } from './workspacePersistence'
import type { BrowserWorkspaceEvent } from '../../../../shared/browserWorkspaceApi'
import { browserActivityFor, syncBrowserTab, type BrowserActivity } from './workspaceBrowser'
import { WorkspaceTabDragProvider } from './WorkspaceTabDragProvider'
import type {
  WorkspaceContainerAction,
  WorkspaceContainerState,
  WorkspacePanelId,
  WorkspaceTabRecord,
  WorkspaceTabRuntime
} from './workspaceTypes'

type WorkspaceContainerContextValue = {
  state: WorkspaceContainerState
  liveScope: string
  storageScope: string
  browserActivity?: BrowserActivity
  dispatch(action: WorkspaceContainerAction): void
  panelTabs(panelId: WorkspacePanelId): readonly WorkspaceTabRecord[]
  activeTab(panelId: WorkspacePanelId): WorkspaceTabRecord | undefined
  tabRuntime(tabId: string): WorkspaceTabRuntime | undefined
}

const WorkspaceContainerContext = createContext<WorkspaceContainerContextValue | null>(null)

type ScopedWorkspaceState = {
  projectScope: string
  liveScope: string
  workspace: WorkspaceContainerState
  browserActivity?: BrowserActivity
}

type ScopedWorkspaceAction =
  | { type: 'dispatch'; action: WorkspaceContainerAction }
  | { type: 'browser'; event: BrowserWorkspaceEvent }
  | { type: 'switch-scope'; next: ScopedWorkspaceState }

function scopedWorkspaceReducer(
  state: ScopedWorkspaceState,
  action: ScopedWorkspaceAction
): ScopedWorkspaceState {
  if (action.type === 'switch-scope') {
    return action.next
  }
  if (action.type === 'browser') {
    if (action.event.view.workspaceId !== 'conversation:' + state.projectScope) return state
    const workspace = syncBrowserTab(state.workspace, action.event)
    const browserActivity = browserActivityFor(state.browserActivity, action.event)
    if (workspace === state.workspace && browserActivity === state.browserActivity) return state
    return { ...state, workspace, browserActivity }
  }
  return { ...state, workspace: workspaceContainerReducer(state.workspace, action.action) }
}

export function WorkspaceContainerProvider({
  children,
  fallbackProjectScopes = [],
  projectScope
}: {
  children: ReactNode
  fallbackProjectScopes?: readonly string[]
  projectScope: string
}): React.JSX.Element {
  const [scopedState, dispatchScoped] = useReducer(
    scopedWorkspaceReducer,
    { projectScope, fallbackProjectScopes },
    ({
      projectScope: initialProjectScope,
      fallbackProjectScopes: initialFallbackProjectScopes
    }): ScopedWorkspaceState => ({
      projectScope: initialProjectScope,
      liveScope: initialProjectScope,
      workspace: loadWorkspaceContainerState(
        browserStorage(),
        initialProjectScope,
        initialFallbackProjectScopes
      )
    })
  )
  const state = scopedState.workspace
  const dispatch = useCallback(
    (action: WorkspaceContainerAction): void => dispatchScoped({ type: 'dispatch', action }),
    []
  )

  useLayoutEffect(() => {
    if (scopedState.projectScope === projectScope) return
    // A draft scope becomes an alias when Codex assigns the permanent thread id.
    const sameWorkspace = fallbackProjectScopes.includes(scopedState.projectScope)
    dispatchScoped({
      type: 'switch-scope',
      next: {
        projectScope,
        liveScope: sameWorkspace ? scopedState.liveScope : projectScope,
        workspace: sameWorkspace
          ? scopedState.workspace
          : loadWorkspaceContainerState(browserStorage(), projectScope, fallbackProjectScopes),
        browserActivity: sameWorkspace ? scopedState.browserActivity : undefined
      }
    })
  }, [fallbackProjectScopes, projectScope, scopedState])

  useEffect(() => {
    persistWorkspaceContainerState(browserStorage(), scopedState.projectScope, state)
  }, [scopedState.projectScope, state])

  useEffect(() => {
    const browser = window.desktopApp?.workspace?.browser
    if (!browser) return
    const workspaceId = 'conversation:' + scopedState.projectScope
    let active = true
    // A newer event can beat the initial list response, including a close.
    let pending: Map<string, BrowserWorkspaceEvent> | undefined = new Map()
    const unsubscribe = browser.onEvent?.((event) => {
      if (event.view.workspaceId !== workspaceId) {
        // A background turn may close an existing tab after the user leaves.
        // Drop its saved descriptor before returning can reload the initial URL.
        if (
          (event.type === 'destroyed' || event.type === 'suspended') &&
          event.view.tabId &&
          event.view.workspaceId.startsWith('conversation:')
        ) {
          const scope = event.view.workspaceId.slice('conversation:'.length)
          const saved = loadWorkspaceContainerState(browserStorage(), scope)
          const next = syncBrowserTab(saved, event)
          if (next !== saved) persistWorkspaceContainerState(browserStorage(), scope, next)
        }
        return
      }
      pending?.set(event.view.viewId, event)
      dispatchScoped({ type: 'browser', event })
    })
    // The renderer drops native handles when switching conversations. Reuse
    // only the owning window's live records, without reopening the panel.
    void browser
      .list?.({ version: 1, workspaceId })
      .then(({ views }) => {
        if (!active) return
        for (const listed of views) {
          const latest = pending?.get(listed.viewId)
          const view = latest?.view ?? listed
          if (latest?.type === 'destroyed' || view.state === 'destroyed') continue
          dispatchScoped({ type: 'browser', event: { version: 1, type: 'retained', view } })
        }
      })
      .catch(() => undefined)
      .finally(() => {
        pending = undefined
      })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [scopedState.projectScope])

  const value = useMemo<WorkspaceContainerContextValue>(
    () => ({
      state,
      liveScope: scopedState.liveScope,
      storageScope: scopedState.projectScope,
      browserActivity: scopedState.browserActivity,
      dispatch,
      panelTabs: (panelId) => panelTabs(state, panelId),
      activeTab: (panelId) => {
        const activeTabId = state.panels[panelId].activeTabId
        return activeTabId ? state.tabs[activeTabId] : undefined
      },
      tabRuntime: (tabId) => state.runtime[tabId]
    }),
    [dispatch, scopedState.liveScope, scopedState.projectScope, scopedState.browserActivity, state]
  )

  return (
    <WorkspaceTabDragProvider>
      <WorkspaceContainerContext.Provider value={value}>
        {children}
      </WorkspaceContainerContext.Provider>
    </WorkspaceTabDragProvider>
  )
}

export function useWorkspaceContainer(): WorkspaceContainerContextValue {
  const context = useContext(WorkspaceContainerContext)
  if (!context) {
    throw new Error('useWorkspaceContainer must be used within WorkspaceContainerProvider')
  }
  return context
}

export function useOptionalWorkspaceContainer(): WorkspaceContainerContextValue | null {
  return useContext(WorkspaceContainerContext)
}

export function useWorkspacePanel(panelId: WorkspacePanelId): {
  panel: WorkspaceContainerState['panels'][WorkspacePanelId]
  tabs: readonly WorkspaceTabRecord[]
  activeTab: WorkspaceTabRecord | undefined
} {
  const container = useWorkspaceContainer()
  return {
    panel: container.state.panels[panelId],
    tabs: container.panelTabs(panelId),
    activeTab: container.activeTab(panelId)
  }
}

function browserStorage(): Storage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage
}

/** Exported for provider test harnesses that need a non-persistent initial state. */
export { createWorkspaceContainerState }
