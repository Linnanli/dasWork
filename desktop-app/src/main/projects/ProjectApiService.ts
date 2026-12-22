import { randomUUID } from 'node:crypto'
import { basename, posix } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { localProjectDetails } from '../../shared/projects/projectDetails'
import type {
  ProjectEditLocalPayload,
  ProjectRevealPayload
} from '../../shared/projects/projectSchemas'
import {
  belongsToLocalProject,
  localProjectSources,
  setLocalProjectSources,
  resolvePathProject,
  validateRegisteredSources,
  validateProjectSources
} from './projectSources'
import { removeSidebarItems } from './sidebarItems'

import type {
  LocalProject,
  LocalProjectSelection,
  ProjectIconStyle,
  ProjectSelection,
  ProjectState,
  RemoteProject,
  WorkspaceRootOption
} from '../../shared/projects/projectTypes'
import type {
  ProjectCreateBlankResult,
  ProjectCreateLocalPayload,
  ProjectCreateLocalResult
} from '../../shared/codexIpcApi'
import type { ProjectStore } from './ProjectStore'

type LocalRootValidation = {
  realPath: string
}

export type ProjectApiServiceDependencies = {
  store: ProjectStore
  validateLocalRoot: (path: string) => Promise<LocalRootValidation>
  validateRemoteRoot?: (hostId: string, path: string) => Promise<void>
  pickWorkspaceRoot: () => Promise<string | null>
  confirmProjectSources?: (roots: string[]) => Promise<boolean>
  withProjectEnvironmentChange?<T>(
    work: (check: (before: ProjectState, next: ProjectState) => Promise<void>) => Promise<T>
  ): Promise<T>
  createBlankProjectRoot?: (name: string, operationId: string) => Promise<string>
}

export type ProjectRenameInput =
  | { projectKind: 'local'; projectId: string; label: string }
  | { projectKind: 'remote'; projectId: string; label: string }
  | { projectKind: 'path'; path: string; label: string }

type BlankProjectOperation = {
  name: string
  root: Promise<string>
  registration?: Promise<ProjectCreateBlankResult>
  registeredRoot?: string
}

export class ProjectApiService {
  private readonly blankProjectOperations = new Map<string, BlankProjectOperation>()

  constructor(private readonly dependencies: ProjectApiServiceDependencies) {}

  getState(): Promise<ProjectState> {
    return this.dependencies.store.getState()
  }

  async pickWorkspaceRoot(): Promise<WorkspaceRootOption | null> {
    const selectedPath = await this.dependencies.pickWorkspaceRoot()
    if (!selectedPath) return null

    const [root] = await validateProjectSources([selectedPath], this.dependencies.validateLocalRoot)
    const authorized = await this.confirmSources([root])
    if (!authorized) return null
    return (await this.registerWorkspaceRoot(root, undefined, undefined, authorized)).option
  }

  async createBlankProject(
    name: string,
    operationId: string,
    icon?: ProjectIconStyle
  ): Promise<ProjectCreateBlankResult> {
    const createBlankProjectRoot = this.dependencies.createBlankProjectRoot
    if (!createBlankProjectRoot) {
      throw new Error('Blank project creation is not configured')
    }
    let operation = this.blankProjectOperations.get(operationId)
    if (!operation) {
      const root = createBlankProjectRoot(name, operationId)
      operation = { name, root }
      this.blankProjectOperations.set(operationId, operation)
      void root.catch(() => this.blankProjectOperations.delete(operationId))
    } else if (operation.name !== name) {
      throw new Error('Blank project retry must use the original project name')
    }
    if (operation.registration) return operation.registration
    // A completed retry must not broadcast an old account-wide snapshot to other windows.
    if (operation.registeredRoot) {
      const state = await this.getState()
      const option = state.workspaceRootOptions.find(
        (item) => item.hostId === 'local' && item.root === operation.registeredRoot
      )
      if (!option) throw new Error('该项目已移除，请重新创建。')
      return { option, state }
    }
    operation.registration = this.registerBlankProject(operation.root, name, icon)
    try {
      const result = await operation.registration
      operation.registeredRoot = result.option.root
      return result
    } finally {
      delete operation.registration
    }
  }

  private async registerBlankProject(
    root: Promise<string>,
    name: string,
    icon?: ProjectIconStyle
  ): Promise<ProjectCreateBlankResult> {
    const createdPath = await root
    try {
      return await this.registerWorkspaceRoot(createdPath, name, icon)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(
        `Blank project directory was created at ${createdPath}, but registering it failed: ${message}`
      )
    }
  }

  private async registerWorkspaceRoot(
    path: string,
    requestedProjectName?: string,
    icon?: ProjectIconStyle,
    authorized?: Set<string>
  ): Promise<ProjectCreateBlankResult> {
    const now = new Date().toISOString()
    const state = await this.dependencies.store.update(async (before) => {
      const { realPath } = await this.dependencies.validateLocalRoot(path)
      if (authorized) this.assertSourcesTrusted(before, [realPath], authorized)
      const existing = before.workspaceRootOptions.find(
        (item) => item.hostId === 'local' && item.root === realPath
      )
      const label =
        existing?.label ??
        resolveWorkspaceRootLabel(before.workspaceRootOptions, realPath, requestedProjectName)
      const option = upsertWorkspaceRootOption(before.workspaceRootOptions, {
        ...existing,
        root: realPath,
        label,
        hostId: 'local',
        addedAt: now,
        lastOpenedAt: now,
        ...(icon && { icon })
      })
      return {
        ...before,
        workspaceRootOptions: option.options,
        activeLocalProjectId: undefined,
        activeRemoteProjectId: undefined,
        activeProjectSelection: { projectKind: 'path', path: realPath },
        activeWorkspaceRoots: option.current.writableRoots ?? [realPath]
      }
    })
    return { option: state.workspaceRootOptions[0], state }
  }

  /** A picker never registers a root. Ask only for unfamiliar canonical paths, outside the write queue. */
  private async confirmSources(roots: string[]): Promise<Set<string> | null> {
    if (!this.dependencies.confirmProjectSources) return new Set(roots)
    const registered = registeredSources(await this.getState())
    const unfamiliar = roots.filter((root) => !registered.has(root))
    if (unfamiliar.length && !(await this.dependencies.confirmProjectSources(unfamiliar)))
      return null
    return new Set(unfamiliar)
  }

  private assertSourcesTrusted(
    state: ProjectState,
    roots: string[],
    authorized: Set<string>
  ): void {
    const registered = registeredSources(state)
    if (roots.some((root) => !registered.has(root) && !authorized.has(root))) {
      throw new Error('项目来源已变化，请重新确认文件夹。')
    }
  }

  async createLocalProject(input: ProjectCreateLocalPayload): Promise<LocalProject> {
    return (await this.createLocalProjectWithState(input)).project
  }

  async createLocalProjectWithState(
    input: ProjectCreateLocalPayload
  ): Promise<ProjectCreateLocalResult> {
    const { validateLocalRoot, store, confirmProjectSources } = this.dependencies
    const roots = await validateProjectSources(input.sourceRoots, validateLocalRoot)
    const id = input.operationId ?? randomUUID()
    const name = input.name?.trim() || basename(roots[0]) || id
    const defaultCwd = input.defaultCwd ?? roots[0]
    if (!roots.includes(defaultCwd)) throw new Error('请从项目来源中选择默认工作目录。')
    const authorized = await this.confirmSources(roots)
    if (!authorized) throw new Error('已取消文件夹授权，项目未创建。')
    const state = await store.update(async (before) => {
      if (confirmProjectSources) {
        await this.recheckSources(before, roots, authorized)
      }
      const existing = before.localProjects[id]
      if (existing) {
        if (
          existing.name !== name ||
          !isDeepStrictEqual(existing.writableRoots, roots) ||
          existing.defaultCwd !== defaultCwd ||
          !isDeepStrictEqual(existing.icon, input.icon)
        ) {
          throw new Error('该项目已创建，请关闭后重新打开。')
        }
        return before
      }
      // A replayed creation must never attach a removed project's conversations to new roots.
      if (
        input.operationId &&
        (before.remoteProjects.some((project) => project.id === id) ||
          Object.values(before.threadProjectAssignments).some(
            (assignment) => assignment.projectKind !== 'projectless' && assignment.projectId === id
          ))
      )
        throw new Error('该项目标识已被使用，请重新新建项目。')
      const now = new Date().toISOString()
      const project: LocalProject = {
        id,
        kind: 'local',
        name,
        hostId: 'local',
        createdAt: now,
        updatedAt: now,
        writableRoots: roots,
        defaultCwd,
        ...(input.icon && { icon: input.icon })
      }
      return {
        ...before,
        localProjects: { ...before.localProjects, [id]: project },
        projectOrder: [...before.projectOrder, id],
        projectWritableRoots: { ...before.projectWritableRoots, [id]: roots },
        activeLocalProjectId: id,
        activeRemoteProjectId: undefined,
        activeProjectSelection: { projectKind: 'local', projectId: id },
        activeWorkspaceRoots: roots
      }
    })
    return { project: state.localProjects[id], state }
  }

  private async recheckSources(
    before: ProjectState,
    roots: string[],
    authorized: Set<string>
  ): Promise<void> {
    await validateRegisteredSources(roots, this.dependencies.validateLocalRoot)
    this.assertSourcesTrusted(before, roots, authorized)
  }

  async editLocalProject(input: ProjectEditLocalPayload): Promise<ProjectState> {
    const { selection, expected, name, icon, sourceRoots, defaultCwd } = input
    const sourcesChanged = !isDeepStrictEqual(expected.sourceRoots, sourceRoots)
    const authorized = sourcesChanged ? await this.confirmSources(sourceRoots) : new Set<string>()
    if (!authorized) throw new Error('已取消文件夹授权，项目未更改。')
    const commit = (
      check?: (before: ProjectState, next: ProjectState) => Promise<void>
    ): Promise<ProjectState> =>
      this.dependencies.store.update(async (before) => {
        if (!isDeepStrictEqual(localProjectDetails(before, selection), expected)) {
          throw new Error('项目已更改或移除，请关闭后重新打开。')
        }
        if (sourcesChanged) this.dependencies.store.requireSourcesEditable(selection)
        let next = before
        if (sourcesChanged || expected.defaultCwd !== defaultCwd) {
          await this.recheckSources(before, sourceRoots, authorized)
          next = setLocalProjectSources(before, selection, sourceRoots, defaultCwd)
        }
        next = updateProjectLabel(next, selection, name, icon)
        if (check) await check(before, next)
        return next
      })
    const change = this.dependencies.withProjectEnvironmentChange
    return sourcesChanged && change ? change(commit) : commit()
  }

  async resolveProjectDirectory(input: ProjectRevealPayload): Promise<string> {
    const { roots, defaultCwd } = localProjectSources(await this.getState(), input.selection)
    const path = input.source ?? defaultCwd
    if (!roots.includes(path)) throw new Error('目录不属于当前项目。')
    const { realPath } = await this.dependencies.validateLocalRoot(path)
    if (realPath !== path) throw new Error('文件夹位置已变化，请重新选择。')
    return realPath
  }

  async createRemoteProject(input: {
    hostId: string
    label: string
    remotePath: string
    terminalCommand?: string
  }): Promise<RemoteProject> {
    const remotePath = normalizeRemoteProjectPath(input.remotePath)
    await this.dependencies.validateRemoteRoot?.(input.hostId, remotePath)

    const now = new Date().toISOString()
    const project: RemoteProject = {
      id: randomUUID(),
      kind: 'remote',
      hostId: input.hostId,
      label: input.label.trim(),
      remotePath,
      ...(input.terminalCommand ? { terminalCommand: input.terminalCommand.trim() } : {}),
      createdAt: now,
      updatedAt: now
    }
    await this.dependencies.store.update((state) => ({
      ...state,
      remoteProjects: [...state.remoteProjects, project],
      projectOrder: [
        ...state.projectOrder.filter((projectId) => projectId !== project.id),
        project.id
      ],
      activeLocalProjectId: undefined,
      activeRemoteProjectId: project.id,
      activeProjectSelection: {
        projectKind: 'remote',
        projectId: project.id,
        hostId: project.hostId
      },
      activeWorkspaceRoots: [project.remotePath]
    }))

    return project
  }

  async selectProject(selection: ProjectSelection): Promise<ProjectState> {
    return this.dependencies.store.update(async (state) => {
      if (selection.projectKind === 'local') {
        const project = state.localProjects[selection.projectId]
        if (!project) throw new Error(`Local project not found: ${selection.projectId}`)
        const roots = await validateRegisteredSources(
          project.writableRoots,
          this.dependencies.validateLocalRoot
        )
        const nextState: ProjectState = {
          ...state,
          activeLocalProjectId: project.id,
          activeRemoteProjectId: undefined,
          activeProjectSelection: selection,
          activeWorkspaceRoots: roots
        }
        return nextState
      }

      if (selection.projectKind === 'remote') {
        const project = state.remoteProjects.find(
          (candidate) => candidate.id === selection.projectId
        )
        if (!project) throw new Error(`Remote project not found: ${selection.projectId}`)
        if (project.hostId !== selection.hostId) {
          throw new Error(`Remote project host mismatch: ${selection.projectId}`)
        }
        const nextState: ProjectState = {
          ...state,
          activeLocalProjectId: undefined,
          activeRemoteProjectId: project.id,
          activeProjectSelection: selection,
          activeWorkspaceRoots: [project.remotePath]
        }
        return nextState
      }

      if (selection.projectKind === 'path') {
        const { option: trustedRoot, roots } = await resolvePathProject(
          state,
          selection.path,
          this.dependencies.validateLocalRoot,
          `Workspace root is not registered: ${selection.path}`
        )
        const realPath = trustedRoot.root
        const now = new Date().toISOString()
        const option = upsertWorkspaceRootOption(state.workspaceRootOptions, {
          ...trustedRoot,
          root: realPath,
          label: trustedRoot.label ?? basename(realPath),
          hostId: 'local',
          addedAt: trustedRoot.addedAt,
          lastOpenedAt: now
        })
        const nextState: ProjectState = {
          ...state,
          workspaceRootOptions: option.options,
          activeLocalProjectId: undefined,
          activeRemoteProjectId: undefined,
          activeProjectSelection: { projectKind: 'path', path: realPath },
          activeWorkspaceRoots: roots
        }
        return nextState
      }

      const nextState: ProjectState = {
        ...state,
        activeLocalProjectId: undefined,
        activeRemoteProjectId: undefined,
        activeProjectSelection: { projectKind: 'projectless' },
        activeWorkspaceRoots: []
      }
      return nextState
    })
  }

  async removeProject(selection: ProjectSelection): Promise<ProjectState> {
    return this.dependencies.store.update((state) => {
      if (selection.projectKind === 'projectless') return clearActiveSelection(state, selection)
      if (selection.projectKind === 'remote') {
        const project = state.remoteProjects.find((item) => item.id === selection.projectId)
        if (!project || project.hostId !== selection.hostId) throw new Error('未找到该远程项目。')
        const next = {
          ...state,
          remoteProjects: state.remoteProjects.filter((item) => item.id !== project.id),
          projectOrder: state.projectOrder.filter((id) => id !== project.id),
          pinnedProjectIds: state.pinnedProjectIds.filter((id) => id !== project.id)
        }
        return removeSidebarItems(clearActiveSelection(next, selection), [
          'remote:' + project.hostId + ':' + project.id
        ])
      }
      this.dependencies.store.requireSourcesEditable(selection)
      const { roots } = localProjectSources(state, selection)
      // Removing the project only unlists it. Preserve the inputs needed to resume its conversations.
      const next = { ...state, threadWritableRoots: { ...state.threadWritableRoots } }
      for (const [id, assignment] of Object.entries(state.threadProjectAssignments)) {
        if (belongsToLocalProject(assignment, selection)) next.threadWritableRoots[id] = roots
      }
      let key: string
      if (selection.projectKind === 'local') {
        const id = selection.projectId
        next.localProjects = { ...state.localProjects }
        delete next.localProjects[id]
        next.projectWritableRoots = { ...state.projectWritableRoots }
        delete next.projectWritableRoots[id]
        next.projectOrder = state.projectOrder.filter((item) => item !== id)
        next.pinnedProjectIds = state.pinnedProjectIds.filter((item) => item !== id)
        key = 'local:' + id
      } else {
        next.workspaceRootOptions = state.workspaceRootOptions.filter(
          (item) => item.hostId !== 'local' || item.root !== selection.path
        )
        key = 'path:' + selection.path
      }
      return removeSidebarItems(clearActiveSelection(next, selection), [key])
    })
  }

  async renameProject(input: ProjectRenameInput): Promise<ProjectState> {
    return this.dependencies.store.update((state) => {
      const label = input.label.trim()
      if (input.projectKind === 'remote') {
        const project = state.remoteProjects.find((item) => item.id === input.projectId)
        if (!project) throw new Error('未找到该远程项目。')
        return {
          ...state,
          remoteProjects: state.remoteProjects.map((item) =>
            item === project ? { ...item, label, updatedAt: new Date().toISOString() } : item
          )
        }
      }
      return updateProjectLabel(state, input, label, localProjectDetails(state, input)?.icon)
    })
  }
}

function registeredSources(state: ProjectState): Set<string> {
  return new Set([
    ...Object.values(state.localProjects).flatMap((project) => project.writableRoots),
    ...state.workspaceRootOptions
      .filter((option) => option.hostId === 'local')
      .flatMap((option) => option.writableRoots ?? [option.root])
  ])
}

function updateProjectLabel(
  state: ProjectState,
  selection: LocalProjectSelection,
  name: string,
  icon?: ProjectIconStyle
): ProjectState {
  if (selection.projectKind === 'local') {
    const project = state.localProjects[selection.projectId]
    if (!project || project.kind !== 'local') throw new Error('未找到该本地项目。')
    return {
      ...state,
      localProjects: {
        ...state.localProjects,
        [project.id]: { ...project, name, icon, updatedAt: new Date().toISOString() }
      }
    }
  }
  const option = state.workspaceRootOptions.find(
    (item) => item.hostId === 'local' && item.root === selection.path
  )
  if (!option) throw new Error('未找到该文件夹项目。')
  return {
    ...state,
    workspaceRootOptions: state.workspaceRootOptions.map((item) =>
      item === option ? { ...item, label: name, icon } : item
    )
  }
}

function normalizeRemoteProjectPath(value: string): string {
  const trimmed = value.trim()
  if (!trimmed.startsWith('/') || trimmed.includes('\0') || /[\r\n]/u.test(trimmed)) {
    throw new Error('Remote project path must be an absolute POSIX path')
  }
  return posix.normalize(trimmed)
}

function clearActiveSelection(state: ProjectState, selection: ProjectSelection): ProjectState {
  const matchesLegacyId =
    !state.activeProjectSelection &&
    ((selection.projectKind === 'local' && selection.projectId === state.activeLocalProjectId) ||
      (selection.projectKind === 'remote' && selection.projectId === state.activeRemoteProjectId))
  if (!matchesLegacyId && !isActiveSelection(state.activeProjectSelection, selection)) {
    return state
  }

  return {
    ...state,
    activeLocalProjectId: undefined,
    activeRemoteProjectId: undefined,
    activeProjectSelection: undefined,
    activeWorkspaceRoots: []
  }
}

function isActiveSelection(
  activeSelection: ProjectSelection | undefined,
  selection: ProjectSelection
): boolean {
  if (!activeSelection) return false

  if (selection.projectKind === 'local') {
    return (
      activeSelection.projectKind === 'local' && activeSelection.projectId === selection.projectId
    )
  }

  if (selection.projectKind === 'remote') {
    return (
      activeSelection.projectKind === 'remote' &&
      activeSelection.projectId === selection.projectId &&
      activeSelection.hostId === selection.hostId
    )
  }

  if (selection.projectKind === 'path') {
    return activeSelection.projectKind === 'path' && activeSelection.path === selection.path
  }

  return activeSelection.projectKind === 'projectless'
}

function resolveWorkspaceRootLabel(
  options: WorkspaceRootOption[],
  root: string,
  requestedProjectName?: string
): string {
  const directoryName = basename(root).trim()
  const requestedName = requestedProjectName?.trim()
  if (!requestedName || requestedName === directoryName) return directoryName

  const requestedNameAlreadyExists = options.some(
    (option) => (option.label?.trim() || basename(option.root).trim()) === requestedName
  )
  return requestedNameAlreadyExists ? directoryName : requestedName
}

function upsertWorkspaceRootOption(
  options: WorkspaceRootOption[],
  next: WorkspaceRootOption
): { current: WorkspaceRootOption; options: WorkspaceRootOption[] } {
  const existing = options.find(
    (option) => option.root === next.root && option.hostId === next.hostId
  )
  const current = {
    ...next,
    addedAt: existing?.addedAt ?? next.addedAt
  }

  return {
    current,
    options: [
      current,
      ...options.filter((option) => option.root !== next.root || option.hostId !== next.hostId)
    ]
  }
}
