import type {
  ProjectSelection,
  ResolvedExecutionTarget,
  ThreadProjectAssignment
} from '../../shared/projects/projectTypes'
import type { ProjectStore, ProjectState, LocalProject, RemoteProject } from './ProjectStore'
import {
  belongsToLocalProject,
  resolvePathProject,
  validateRegisteredSources
} from './projectSources'

type LocalRootValidation = {
  realPath: string
}

type ProjectlessWorkspace = {
  cwd: string
  workspaceRoot: string
  outputDirectory: string
}

type ThreadReadResult = {
  thread?: {
    cwd?: string | null
  }
}

export type ThreadReader = (threadId: string) => Promise<ThreadReadResult>

export type ProjectServiceDependencies = {
  store: ProjectStore
  validateLocalRoot: (path: string) => Promise<LocalRootValidation>
  validateLocalRoots?: (paths: string[]) => Promise<string[]>
  validateRemoteRoot: (hostId: string, path: string) => Promise<void>
  createProjectlessWorkspace: (input: { prompt: string }) => Promise<ProjectlessWorkspace>
  readThread?: ThreadReader
}

export type ResolveNewThreadTargetInput = {
  selection?: ProjectSelection | null
  prompt: string
}

export type ResolveExistingThreadTargetInput = {
  conversationId: string
  threadId?: string | null
  routeFallback?: ResolvedExecutionTarget | null
  allowActiveProjectFallback?: boolean
  /**
   * Workspace tools can opt in when they need a local root for the task that
   * is currently open. This remains separate from normal thread continuation:
   * sending another turn must never silently move a historical task to the
   * project selected elsewhere in the app.
   */
  allowActiveProjectFallbackForUnboundThread?: boolean
}

/** Resolve a draft in its own window. A bound thread always uses its stored assignment. */
export function resolveWorkspaceTarget(
  service: ProjectService,
  { draftProject, ...input }: ResolveExistingThreadTargetInput & { draftProject?: ProjectSelection }
): Promise<ResolvedExecutionTarget | null> {
  if (input.threadId || !draftProject) return service.resolveExistingThreadTarget(input)
  if (draftProject.projectKind === 'projectless') return Promise.resolve(null)
  return service.resolveNewThreadTarget({ selection: draftProject, prompt: '' })
}

export class ProjectService {
  constructor(private readonly dependencies: ProjectServiceDependencies) {}

  async resolveNewThreadTarget(
    input: ResolveNewThreadTargetInput
  ): Promise<ResolvedExecutionTarget> {
    const selection = input.selection

    if (!selection || selection.projectKind === 'projectless') {
      return this.resolveProjectlessTarget(input.prompt)
    }

    if (selection.projectKind === 'local') {
      const state = await this.dependencies.store.getState()
      const project = state.localProjects[selection.projectId]

      if (!project) {
        throw new Error(`Local project not found: ${selection.projectId}`)
      }

      return this.resolveLocalProject(project)
    }

    if (selection.projectKind === 'remote') {
      const state = await this.dependencies.store.getState()
      const project = state.remoteProjects.find((candidate) => candidate.id === selection.projectId)

      if (!project) {
        throw new Error(`Remote project not found: ${selection.projectId}`)
      }

      if (project.hostId !== selection.hostId) {
        throw new Error(
          `Remote project host mismatch: ${selection.projectId} is on ${project.hostId}, not ${selection.hostId}`
        )
      }

      return this.resolveRemoteProject(project)
    }

    const state = await this.dependencies.store.getState()
    const {
      option,
      roots: workspaceRoots,
      cwd
    } = await resolvePathProject(
      state,
      selection.path,
      this.dependencies.validateLocalRoot,
      `Workspace root is not a registered project: ${selection.path}`
    )
    const realPath = option.root
    return {
      hostId: 'local',
      cwd,
      workspaceRoots,
      workspaceKind: 'project',
      projectAssignment: {
        projectKind: 'local',
        projectId: realPath,
        path: realPath,
        cwd
      }
    }
  }

  async resolveExistingThreadTarget(
    input: ResolveExistingThreadTargetInput
  ): Promise<ResolvedExecutionTarget | null> {
    const state = await this.dependencies.store.getState()
    const key =
      input.threadId && state.threadProjectAssignments[input.threadId]
        ? input.threadId
        : input.conversationId
    const assignment = state.threadProjectAssignments[key]

    if (assignment) {
      return this.resolveAssignmentTarget(assignment, state, key)
    }

    const threadCwd = await this.readThreadCwd(input.threadId)
    if (threadCwd) {
      return {
        hostId: 'local',
        cwd: threadCwd,
        workspaceRoots: [threadCwd],
        workspaceKind: 'project'
      }
    }

    if (input.routeFallback) {
      return input.routeFallback
    }

    if (
      input.allowActiveProjectFallback &&
      (!input.threadId || input.allowActiveProjectFallbackForUnboundThread)
    ) {
      return this.resolveActiveProjectFallback(state)
    }

    return null
  }

  private async resolveProjectlessTarget(prompt: string): Promise<ResolvedExecutionTarget> {
    const generated = await this.dependencies.createProjectlessWorkspace({ prompt })

    return {
      hostId: 'local',
      cwd: generated.cwd,
      workspaceRoots: [generated.workspaceRoot],
      workspaceKind: 'projectless',
      projectAssignment: {
        projectKind: 'projectless',
        cwd: generated.cwd,
        workspaceRoot: generated.workspaceRoot,
        outputDirectory: generated.outputDirectory
      }
    }
  }

  private async resolveLocalProject(project: LocalProject): Promise<ResolvedExecutionTarget> {
    const roots = await this.validateLocalRoots(project.writableRoots)
    const cwd = await this.resolveLocalProjectCwd(project, roots)

    return {
      hostId: 'local',
      cwd,
      workspaceRoots: roots,
      workspaceKind: 'project',
      projectAssignment: {
        projectKind: 'local',
        projectId: project.id,
        cwd
      }
    }
  }

  private async resolveLocalProjectCwd(
    project: LocalProject,
    roots: string[]
  ): Promise<string | null> {
    if (!project.defaultCwd) {
      return roots[0] ?? null
    }

    if (roots.includes(project.defaultCwd)) return project.defaultCwd
    const { realPath } = await this.dependencies.validateLocalRoot(project.defaultCwd)

    if (!roots.includes(realPath)) {
      throw new Error(`Default cwd is not in writable roots: ${project.defaultCwd}`)
    }

    return realPath
  }

  private async resolveRemoteProject(project: RemoteProject): Promise<ResolvedExecutionTarget> {
    await this.dependencies.validateRemoteRoot(project.hostId, project.remotePath)

    return {
      hostId: project.hostId,
      cwd: project.remotePath,
      ...(project.terminalCommand ? { terminalCommand: project.terminalCommand } : {}),
      workspaceRoots: [project.remotePath],
      workspaceKind: 'project',
      projectAssignment: {
        projectKind: 'remote',
        projectId: project.id,
        hostId: project.hostId,
        cwd: project.remotePath
      }
    }
  }

  private async validateLocalRoots(paths: string[]): Promise<string[]> {
    if (this.dependencies.validateLocalRoots) {
      return this.dependencies.validateLocalRoots(paths)
    }

    return validateRegisteredSources(paths, this.dependencies.validateLocalRoot)
  }

  private async readThreadCwd(threadId?: string | null): Promise<string | null> {
    if (!threadId || !this.dependencies.readThread) {
      return null
    }

    const result = await this.dependencies.readThread(threadId)

    return result.thread?.cwd ?? null
  }

  private async resolveAssignmentTarget(
    assignment: ThreadProjectAssignment,
    state: ProjectState,
    key: string
  ): Promise<ResolvedExecutionTarget> {
    if (assignment.projectKind === 'remote') {
      if (assignment.cwd) {
        await this.dependencies.validateRemoteRoot(assignment.hostId, assignment.cwd)
      }

      return {
        hostId: assignment.hostId,
        cwd: assignment.cwd,
        workspaceRoots: assignment.cwd ? [assignment.cwd] : [],
        workspaceKind: 'project',
        projectAssignment: assignment
      }
    }

    if (assignment.projectKind === 'projectless') {
      return {
        hostId: 'local',
        cwd: assignment.cwd,
        workspaceRoots: assignment.workspaceRoot ? [assignment.workspaceRoot] : [],
        workspaceKind: 'projectless',
        projectAssignment: assignment
      }
    }

    return this.resolveLocalAssignmentTarget(assignment, state, key)
  }

  private async resolveLocalAssignmentTarget(
    assignment: Extract<ThreadProjectAssignment, { projectKind: 'local' }>,
    state: ProjectState,
    key: string
  ): Promise<ResolvedExecutionTarget> {
    const project = assignment.managedWorktree
      ? undefined
      : state.localProjects[assignment.projectId]
    const option =
      assignment.path &&
      belongsToLocalProject(assignment, { projectKind: 'path', path: assignment.path })
        ? state.workspaceRootOptions.find(
            (item) => item.hostId === 'local' && item.root === assignment.path
          )
        : undefined
    const roots =
      project?.writableRoots ??
      option?.writableRoots ??
      state.threadWritableRoots[key] ??
      (option ? [option.root] : undefined)
    if (roots?.length) {
      const workspaceRoots = await this.validateLocalRoots(roots)
      const cwd =
        assignment.cwd && !workspaceRoots.includes(assignment.cwd)
          ? (await this.dependencies.validateLocalRoot(assignment.cwd)).realPath
          : assignment.cwd

      if (cwd && !workspaceRoots.includes(cwd)) {
        throw new Error(`Assigned cwd is not in writable roots: ${assignment.cwd}`)
      }

      return {
        hostId: 'local',
        cwd,
        workspaceRoots,
        workspaceKind: 'project',
        projectAssignment: {
          ...assignment,
          cwd
        }
      }
    }

    const localRoot = assignment.cwd ?? assignment.path
    const resolvedRoot = localRoot
      ? (await this.dependencies.validateLocalRoot(localRoot)).realPath
      : null
    const projectAssignment = {
      ...assignment,
      cwd: resolvedRoot
    }

    if (assignment.path && resolvedRoot) {
      projectAssignment.path = resolvedRoot
    }

    return {
      hostId: 'local',
      cwd: resolvedRoot,
      workspaceRoots: resolvedRoot ? [resolvedRoot] : [],
      workspaceKind: 'project',
      projectAssignment
    }
  }

  private async resolveActiveProjectFallback(
    state: ProjectState
  ): Promise<ResolvedExecutionTarget | null> {
    const selection = state.activeProjectSelection
    if (selection && selection.projectKind !== 'projectless') {
      return this.resolveNewThreadTarget({ selection, prompt: '' })
    }

    // Retain the legacy IDs as a fallback for persisted states created before
    // activeProjectSelection became the source of truth.
    if (state.activeLocalProjectId) {
      const project = state.localProjects[state.activeLocalProjectId]

      if (!project) {
        throw new Error(`Active local project not found: ${state.activeLocalProjectId}`)
      }

      return this.resolveLocalProject(project)
    }

    if (state.activeRemoteProjectId) {
      const project = state.remoteProjects.find(
        (candidate) => candidate.id === state.activeRemoteProjectId
      )

      if (!project) {
        throw new Error(`Active remote project not found: ${state.activeRemoteProjectId}`)
      }

      return this.resolveRemoteProject(project)
    }

    return null
  }
}
