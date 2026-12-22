import { realpath, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { localProjectDetails } from '../../shared/projects/projectDetails'
import type {
  LocalProjectSelection,
  ProjectState,
  ThreadProjectAssignment,
  WorkspaceRootOption
} from '../../shared/projects/projectTypes'

export async function validateLocalRoot(path: string): Promise<{ realPath: string }> {
  if (!isAbsolute(path)) throw new Error('请选择绝对路径对应的本地文件夹')
  const realPath = await realpath(path)
  if (!(await stat(realPath)).isDirectory())
    throw new Error(`Local root is not a directory: ${path}`)
  return { realPath }
}

export async function validateProjectSources(
  paths: string[],
  validate: (path: string) => Promise<{ realPath: string }> = validateLocalRoot
): Promise<string[]> {
  if (!paths.length) throw new Error('Local project requires at least one source root')
  const roots = new Set<string>()
  for (const path of new Set(paths)) roots.add((await validate(path)).realPath)
  return [...roots]
}

export async function resolvePathProject(
  state: ProjectState,
  path: string,
  validate: (path: string) => Promise<{ realPath: string }>,
  error: string
): Promise<{ option: WorkspaceRootOption; roots: string[]; cwd: string }> {
  const pathOption = (value: string): WorkspaceRootOption | undefined =>
    state.workspaceRootOptions.find((item) => item.hostId === 'local' && item.root === value)
  const direct = pathOption(path)
  const option = direct ?? pathOption((await validate(path)).realPath)
  if (!option) throw new Error(error)
  const sources = option.writableRoots ?? [option.root]
  const roots =
    !direct && !option.writableRoots
      ? [option.root]
      : await validateRegisteredSources(sources, validate)
  const cwd = option.defaultCwd ?? option.root
  if (!roots.includes(cwd)) throw new Error('项目默认目录已变化，请检查项目来源。')
  return { option, roots, cwd }
}

/** A stored source must not silently follow a symlink to a different directory. */
export async function validateRegisteredSources(
  paths: string[],
  validate: (path: string) => Promise<{ realPath: string }> = validateLocalRoot
): Promise<string[]> {
  const current = await validateProjectSources(paths, validate)
  if (current.length !== paths.length || current.some((item, index) => item !== paths[index])) {
    throw new Error('文件夹位置已变化，请重新选择。')
  }
  return current
}

export function localProjectSources(
  state: ProjectState,
  selection: LocalProjectSelection
): { roots: string[]; defaultCwd: string } {
  const details = localProjectDetails(state, selection)
  if (!details) throw new Error('未找到该本地项目，请刷新后重试。')
  return { roots: details.sourceRoots, defaultCwd: details.defaultCwd }
}

export function belongsToLocalProject(
  assignment: ThreadProjectAssignment,
  selection: LocalProjectSelection
): boolean {
  if (assignment.projectKind !== 'local' || assignment.managedWorktree) return false
  return selection.projectKind === 'local'
    ? assignment.projectId === selection.projectId
    : assignment.projectId === selection.path ||
        (assignment.path === selection.path && assignment.projectId === 'path:' + selection.path)
}

/** Preserve project and thread identity. The default directory applies to future conversations. */
export function setLocalProjectSources(
  state: ProjectState,
  selection: LocalProjectSelection,
  roots: string[],
  defaultCwd: string
): ProjectState {
  if (!roots.includes(defaultCwd)) throw new Error('请从项目来源中选择默认工作目录。')
  const next = { ...state }
  let previousRoots: string[]
  const active = state.activeProjectSelection
  if (selection.projectKind === 'local') {
    const id = selection.projectId
    const project = state.localProjects[id]
    if (!project || project.kind !== 'local') throw new Error('本地项目已被移除。')
    previousRoots = project.writableRoots
    next.localProjects = {
      ...state.localProjects,
      [id]: { ...project, writableRoots: roots, defaultCwd, updatedAt: new Date().toISOString() }
    }
    next.projectWritableRoots = { ...state.projectWritableRoots, [id]: roots }
    if (
      (active?.projectKind === 'local' && active.projectId === id) ||
      (!active && state.activeLocalProjectId === id)
    )
      next.activeWorkspaceRoots = roots
  } else {
    const index = state.workspaceRootOptions.findIndex(
      (candidate) => candidate.hostId === 'local' && candidate.root === selection.path
    )
    if (index < 0) throw new Error('本地文件夹项目已被移除。')
    previousRoots = state.workspaceRootOptions[index].writableRoots ?? [selection.path]
    next.workspaceRootOptions = [...state.workspaceRootOptions]
    next.workspaceRootOptions[index] = {
      ...state.workspaceRootOptions[index],
      writableRoots: roots,
      defaultCwd,
      missing: false
    }
    if (active?.projectKind === 'path' && active.path === selection.path)
      next.activeWorkspaceRoots = roots
  }
  if (isDeepStrictEqual(previousRoots, roots)) return next
  next.threadProjectAssignments = { ...state.threadProjectAssignments }
  next.threadWritableRoots = { ...state.threadWritableRoots }
  for (const [id, assignment] of Object.entries(state.threadProjectAssignments)) {
    if (assignment.projectKind !== 'local' || !belongsToLocalProject(assignment, selection))
      continue
    if (assignment.cwd && !roots.includes(assignment.cwd)) {
      throw new Error(`会话仍在使用 ${assignment.cwd}。请先将相关会话移出项目，再移除该文件夹。`)
    }
    next.threadProjectAssignments[id] = { ...assignment }
    next.threadWritableRoots[id] = roots
  }
  return next
}
