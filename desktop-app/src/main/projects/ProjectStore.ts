import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type {
  LocalProjectSelection,
  ProjectState,
  ThreadProjectAssignment
} from '../../shared/projects/projectTypes'
import { belongsToLocalProject, localProjectSources } from './projectSources'

export type {
  WorkspaceRootOption,
  LocalProject,
  RemoteProject,
  ProjectState
} from '../../shared/projects/projectTypes'

type ProjectStateWriter = (filePath: string, state: ProjectState) => Promise<void>

type ProjectStoreDiskOptions = {
  initialState?: ProjectState
  writeJsonAtomically?: ProjectStateWriter
}

export function createDefaultProjectState(): ProjectState {
  return {
    workspaceRootOptions: [],
    localProjects: {},
    remoteProjects: [],
    projectOrder: [],
    pinnedProjectIds: [],
    projectWritableRoots: {},
    threadProjectAssignments: {},
    threadWritableRoots: {},
    threadWorkspaceRootHints: {},
    threadProjectlessOutputDirectories: {},
    projectlessThreadIds: [],
    projectlessHints: {}
  }
}

function cloneState(state: ProjectState): ProjectState {
  return JSON.parse(JSON.stringify(state)) as ProjectState
}

export class ProjectStore {
  private state: ProjectState
  private writeQueue = Promise.resolve()
  private readonly startingProjects = new Set<ThreadProjectAssignment>()

  private constructor(
    private readonly filePath?: string,
    initialState = createDefaultProjectState(),
    private readonly writeProjectState: ProjectStateWriter = writeJsonAtomically
  ) {
    this.state = cloneState(initialState)
  }

  static inMemory(initialState?: ProjectState): ProjectStore {
    return new ProjectStore(undefined, initialState)
  }

  static onDisk(filePath: string, options?: ProjectState | ProjectStoreDiskOptions): ProjectStore {
    const diskOptions = toDiskOptions(options)

    return new ProjectStore(filePath, diskOptions.initialState, diskOptions.writeJsonAtomically)
  }

  async getState(): Promise<ProjectState> {
    if (!this.filePath) {
      return cloneState(this.state)
    }

    // A slow disk read must not replace a newer commit in the same account.
    const previous = this.state
    try {
      const contents = await readFile(this.filePath, 'utf8')
      if (this.state === previous) this.state = JSON.parse(contents) as ProjectState
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error
      }
    }

    return cloneState(this.state)
  }

  async setState(state: ProjectState): Promise<void> {
    const snapshot = cloneState(state)
    await this.enqueue(() => {
      // Older conversation startup callers replace a snapshot. A stale snapshot
      // must never undo a sidebar edit committed while the thread was starting.
      if (this.state.sidebarPreferences) snapshot.sidebarPreferences = this.state.sidebarPreferences
      return this.commit(snapshot)
    })
  }

  /** Protect the resolved roots until the new thread has an id, without queuing writes behind thread/start. */
  holdProjectSources(
    assignment: Extract<ThreadProjectAssignment, { projectKind: 'local' }>,
    roots: string[]
  ): Promise<() => void> {
    return this.enqueue(async () => {
      const selection: LocalProjectSelection = assignment.path
        ? { projectKind: 'path', path: assignment.path }
        : { projectKind: 'local', projectId: assignment.projectId }
      if (!isDeepStrictEqual(localProjectSources(this.state, selection).roots, roots))
        throw new Error('项目来源已更改，请重新发送。')
      const start = { ...assignment }
      this.startingProjects.add(start)
      return () => this.startingProjects.delete(start)
    })
  }

  requireSourcesEditable(selection: LocalProjectSelection): void {
    for (const assignment of this.startingProjects) {
      if (belongsToLocalProject(assignment, selection))
        throw new Error('该项目有会话正在启动，请稍后重试。')
    }
  }

  /** Keep the whole read/modify/commit operation in the same per-account queue. */
  update(
    mutator: (state: ProjectState) => ProjectState | Promise<ProjectState>
  ): Promise<ProjectState> {
    return this.enqueue(async () => {
      const next = await mutator(await this.getState())
      await this.commit(next)
      return cloneState(next)
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(operation)
    // A failed write rejects its caller without poisoning subsequent transactions.
    this.writeQueue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  private async commit(state: ProjectState): Promise<void> {
    if (this.filePath) await this.writeProjectState(this.filePath, state)
    this.state = cloneState(state)
  }
}

function toDiskOptions(options?: ProjectState | ProjectStoreDiskOptions): ProjectStoreDiskOptions {
  if (!options) {
    return {}
  }

  if (isProjectStoreDiskOptions(options)) {
    return options
  }

  return { initialState: options }
}

function isProjectStoreDiskOptions(
  options: ProjectState | ProjectStoreDiskOptions
): options is ProjectStoreDiskOptions {
  return 'writeJsonAtomically' in options || 'initialState' in options
}

async function writeJsonAtomically(filePath: string, state: ProjectState): Promise<void> {
  const directory = dirname(filePath)
  const tempPath = join(
    directory,
    `.${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2)}.tmp`
  )

  try {
    await mkdir(directory, { recursive: true })
    await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await rename(tempPath, filePath)
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined)
    throw error
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}
