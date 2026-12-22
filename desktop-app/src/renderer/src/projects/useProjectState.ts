import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ProjectCreateLocalPayload, ProjectRenamePayload } from '../../../shared/codexIpcApi'
import type { ProjectEditLocalPayload } from '../../../shared/projects/projectSchemas'
import { localProjectDetails } from '../../../shared/projects/projectDetails'
import type {
  LocalProject,
  ProjectIconStyle,
  ProjectSelection,
  ProjectState,
  WorkspaceRootOption
} from '../../../shared/projects/projectTypes'

export type ProjectStateController = {
  state: ProjectState | null
  hasSelection: boolean
  currentLabel: string
  currentDetail: string | null
  pickWorkspaceRoot: () => Promise<WorkspaceRootOption | null>
  pickProjectSources: () => Promise<string[]>
  createBlankProject: (
    name: string,
    operationId: string,
    icon?: ProjectIconStyle
  ) => Promise<WorkspaceRootOption>
  createLocalProject: (input: ProjectCreateLocalPayload) => Promise<LocalProject>
  editLocalProject: (input: ProjectEditLocalPayload) => Promise<void>
  revealProject: (selection: ProjectSelection, source?: string) => Promise<void>
  selectProject: (selection: ProjectSelection) => Promise<void>
  renameProject: (input: ProjectRenamePayload) => Promise<void>
  removeProject: (selection: ProjectSelection) => Promise<void>
}

export function useProjectState(): ProjectStateController {
  const [state, setState] = useState<ProjectState | null>(null)
  const stateRef = useRef<ProjectState | null>(null)
  const applyState = useCallback((nextState: ProjectState) => {
    stateRef.current = nextState
    setState(nextState)
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.desktopApp.projects.getState().then((nextState) => {
      if (!cancelled && !stateRef.current) applyState(nextState)
    })
    const removeStateListener = window.desktopApp.projects.onStateChange((nextState) => {
      applyState(nextState)
    })

    return () => {
      cancelled = true
      removeStateListener()
    }
  }, [applyState])

  const pickWorkspaceRoot = useCallback(async () => {
    const option = await window.desktopApp.projects.pickWorkspaceRoot()
    if (!option) return null
    const nextState = await window.desktopApp.projects.getState()
    applyState(nextState)
    return option
  }, [applyState])

  const pickProjectSources = useCallback(() => window.desktopApp.projects.pickProjectSources(), [])
  const createBlankProject = useCallback(
    async (name: string, operationId: string, icon?: ProjectIconStyle) => {
      const result = await window.desktopApp.projects.createBlankProject({
        name,
        operationId,
        ...(icon && { icon })
      })
      applyState(result.state)
      return result.option
    },
    [applyState]
  )

  const createLocalProject = useCallback(
    async (input: ProjectCreateLocalPayload) => {
      const result = await window.desktopApp.projects.createLocalProject(input)
      applyState(result.state)
      return result.project
    },
    [applyState]
  )

  const editLocalProject = useCallback(
    async (input: ProjectEditLocalPayload) => {
      applyState(await window.desktopApp.projects.editLocalProject(input))
    },
    [applyState]
  )

  const revealProject = useCallback(async (selection: ProjectSelection, source?: string) => {
    if (selection.projectKind !== 'path' && selection.projectKind !== 'local') {
      throw new Error('仅支持打开本地项目目录。')
    }
    await window.desktopApp.projects.revealProject({ selection, source })
  }, [])

  const selectProject = useCallback(
    async (selection: ProjectSelection) => {
      const previousState = stateRef.current
      if (previousState) applyState(applyProjectSelection(previousState, selection))

      try {
        const nextState = await window.desktopApp.projects.selectProject(selection)
        applyState(nextState)
      } catch (error) {
        const currentState = stateRef.current
        if (
          previousState &&
          currentState &&
          sameProjectSelection(currentState.activeProjectSelection, selection)
        ) {
          applyState(restoreActiveProjectSelection(currentState, previousState))
        }
        throw error
      }
    },
    [applyState]
  )

  const renameProject = useCallback(
    async (input: ProjectRenamePayload) => {
      const nextState = await window.desktopApp.projects.renameProject(input)
      applyState(nextState)
    },
    [applyState]
  )

  const removeProject = useCallback(
    async (selection: ProjectSelection) => {
      const nextState = await window.desktopApp.projects.removeProject(selection)
      applyState(nextState)
    },
    [applyState]
  )

  const summary = useMemo(() => describeProjectState(state), [state])

  return useMemo(
    () => ({
      state,
      hasSelection: summary.hasSelection,
      currentLabel: summary.label,
      currentDetail: summary.detail,
      pickWorkspaceRoot,
      pickProjectSources,
      editLocalProject,
      revealProject,
      createBlankProject,
      createLocalProject,
      selectProject,
      renameProject,
      removeProject
    }),
    [
      createBlankProject,
      createLocalProject,
      pickWorkspaceRoot,
      pickProjectSources,
      editLocalProject,
      revealProject,
      removeProject,
      renameProject,
      selectProject,
      state,
      summary
    ]
  )
}

/** A draft may inherit a thread's project without changing the account default. */
export function projectView(
  controller: ProjectStateController,
  selection?: ProjectSelection
): ProjectStateController {
  if (
    !controller.state ||
    !selection ||
    sameProjectSelection(controller.state.activeProjectSelection, selection)
  )
    return controller
  const state = applyProjectSelection(controller.state, selection)
  const summary = describeProjectState(state)
  return {
    ...controller,
    state,
    hasSelection: summary.hasSelection,
    currentLabel: summary.label,
    currentDetail: summary.detail
  }
}

function applyProjectSelection(state: ProjectState, selection: ProjectSelection): ProjectState {
  if (selection.projectKind === 'local') {
    return {
      ...state,
      activeLocalProjectId: selection.projectId,
      activeRemoteProjectId: undefined,
      activeProjectSelection: selection,
      activeWorkspaceRoots: state.localProjects[selection.projectId]?.writableRoots ?? []
    }
  }

  if (selection.projectKind === 'remote') {
    const project = state.remoteProjects.find((candidate) => candidate.id === selection.projectId)
    return {
      ...state,
      activeLocalProjectId: undefined,
      activeRemoteProjectId: selection.projectId,
      activeProjectSelection: selection,
      activeWorkspaceRoots: project ? [project.remotePath] : []
    }
  }

  if (selection.projectKind === 'path') {
    return {
      ...state,
      activeLocalProjectId: undefined,
      activeRemoteProjectId: undefined,
      activeProjectSelection: selection,
      activeWorkspaceRoots: localProjectDetails(state, selection)?.sourceRoots ?? [selection.path]
    }
  }

  return {
    ...state,
    activeLocalProjectId: undefined,
    activeRemoteProjectId: undefined,
    activeProjectSelection: selection,
    activeWorkspaceRoots: []
  }
}

function restoreActiveProjectSelection(
  currentState: ProjectState,
  previousState: ProjectState
): ProjectState {
  return {
    ...currentState,
    activeLocalProjectId: previousState.activeLocalProjectId,
    activeRemoteProjectId: previousState.activeRemoteProjectId,
    activeProjectSelection: previousState.activeProjectSelection,
    activeWorkspaceRoots: previousState.activeWorkspaceRoots
  }
}

function sameProjectSelection(
  left: ProjectSelection | undefined,
  right: ProjectSelection | undefined
): boolean {
  if (!left || !right) return left === right
  if (left.projectKind !== right.projectKind) return false

  if (left.projectKind === 'local' && right.projectKind === 'local') {
    return left.projectId === right.projectId
  }
  if (left.projectKind === 'remote' && right.projectKind === 'remote') {
    return left.projectId === right.projectId && left.hostId === right.hostId
  }
  if (left.projectKind === 'path' && right.projectKind === 'path') {
    return left.path === right.path
  }
  return left.projectKind === 'projectless' && right.projectKind === 'projectless'
}

function describeProjectState(state: ProjectState | null): {
  hasSelection: boolean
  label: string
  detail: string | null
} {
  if (!state) return { hasSelection: false, label: 'Loading project', detail: null }

  const selection = state.activeProjectSelection
  if (selection?.projectKind === 'projectless') {
    return { hasSelection: true, label: 'Projectless', detail: 'Working without a project' }
  }

  if (selection?.projectKind === 'local') {
    const project = state.localProjects[selection.projectId]
    if (project) {
      return {
        hasSelection: true,
        label: project.name,
        detail:
          project.writableRoots.length === 1
            ? project.writableRoots[0]
            : `${project.writableRoots.length} roots`
      }
    }
  }

  if (selection?.projectKind === 'remote') {
    const project = state.remoteProjects.find((candidate) => candidate.id === selection.projectId)
    if (project) {
      return {
        hasSelection: true,
        label: project.label,
        detail: `${project.hostId}:${project.remotePath}`
      }
    }
  }

  if (selection?.projectKind === 'path') {
    const details = localProjectDetails(state, selection)
    return {
      hasSelection: true,
      label:
        details?.name ?? selection.path.split(/[\\/]/).filter(Boolean).at(-1) ?? selection.path,
      detail: details?.defaultCwd ?? selection.path
    }
  }

  const activeRoots = state.activeWorkspaceRoots ?? []
  if (activeRoots.length > 0) {
    const root = activeRoots[0] ?? ''
    return {
      hasSelection: true,
      label: root.split(/[\\/]/).filter(Boolean).at(-1) ?? root,
      detail: activeRoots.length === 1 ? root : `${activeRoots.length} roots`
    }
  }

  return { hasSelection: false, label: 'Choose project', detail: null }
}
