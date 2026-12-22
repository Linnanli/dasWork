export type WorkspaceKind = 'project' | 'projectless'

/**
 * Persisted only for a worktree that this desktop app created and owns.  The
 * renderer never supplies these values when asking main to inspect or restore
 * a workspace.
 */
export type ManagedWorktreeMetadata = {
  workspaceKind: 'managed-worktree'
  managedByApp: true
  repositoryRoot: string
  worktreePath: string
  /** Detached conversation forks store their starting commit in ref. */
  branch: string | null
  ref: string
  createdFrom: 'conversation-fork' | 'new-task'
  recoverable: true
}

export type WorkspaceRecoveryState =
  | 'available'
  | 'checking-failed'
  | 'restorable'
  | 'restoring'
  | 'gone'
  | 'init-failed'
  | 'restore-failed'
  | 'remote-unavailable'
  | 'not-applicable'

export type WorkspaceRecoveryStatus = {
  state: WorkspaceRecoveryState
  message?: string
}

export type ProjectSelection =
  | { projectKind: 'local'; projectId: string }
  | { projectKind: 'remote'; projectId: string; hostId: string }
  | { projectKind: 'path'; path: string; hostId?: 'local' }
  | { projectKind: 'projectless' }

export type LocalProjectSelection = Extract<ProjectSelection, { projectKind: 'local' | 'path' }>

export const projectIconNames = [
  'folder',
  'finance',
  'book',
  'education',
  'pencil',
  'pen',
  'code',
  'terminal',
  'music',
  'movie',
  'ruler',
  'palette',
  'health',
  'medicine',
  'lotus',
  'briefcase',
  'chart',
  'weight',
  'gym',
  'notes',
  'law',
  'earth',
  'plane',
  'globe',
  'wrench',
  'pet',
  'flask',
  'brain',
  'heart',
  'plant',
  'database',
  'file',
  'image',
  'layers',
  'lightbulb',
  'rocket',
  'star',
  'zap'
] as const
export const projectIconColors = [
  'default',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink'
] as const

export type ProjectIconStyle =
  | { name: (typeof projectIconNames)[number]; color: (typeof projectIconColors)[number] }
  | { emoji: string }

export type ThreadProjectAssignment =
  | {
      projectKind: 'local'
      projectId: string
      cwd: string | null
      path?: string
      pendingCoreUpdate?: boolean
      /** Main approved a directory transition from this specific previous request. */
      approvedForRequestId?: string
      managedWorktree?: ManagedWorktreeMetadata
    }
  | {
      projectKind: 'remote'
      projectId: string
      hostId: string
      cwd: string | null
      pendingCoreUpdate?: boolean
    }
  | {
      projectKind: 'projectless'
      cwd: string | null
      workspaceRoot: string | null
      outputDirectory: string | null
      pendingCoreUpdate?: boolean
      approvedForRequestId?: string
    }

export type ResolvedExecutionTarget = {
  hostId: string
  cwd: string | null
  /** Main-validated project/host shell override; never supplied by a terminal renderer request. */
  terminalCommand?: string
  workspaceRoots: string[]
  workspaceKind: WorkspaceKind
  projectAssignment?: ThreadProjectAssignment
}

export type WorkspaceRootOption = {
  root: string
  label?: string
  hostId: string
  addedAt: string
  lastOpenedAt: string
  missing?: boolean
  /** A path remains the project identity, even when its default source changes. */
  writableRoots?: string[]
  defaultCwd?: string
  icon?: ProjectIconStyle
}

export type LocalProject = {
  id: string
  kind: 'local'
  name: string
  hostId: 'local'
  createdAt: string
  updatedAt: string
  writableRoots: string[]
  defaultCwd?: string
  icon?: ProjectIconStyle
}

export type RemoteProject = {
  id: string
  kind: 'remote'
  hostId: string
  label: string
  remotePath: string
  terminalCommand?: string
  createdAt: string
  updatedAt: string
}

export type ProjectState = {
  activeWorkspaceRoots?: string[]
  activeProjectSelection?: ProjectSelection
  workspaceRootOptions: WorkspaceRootOption[]
  localProjects: Record<string, LocalProject>
  remoteProjects: RemoteProject[]
  activeLocalProjectId?: string
  activeRemoteProjectId?: string
  projectOrder: string[]
  pinnedProjectIds: string[]
  sidebarPreferences?: import('../codexIpcApi').SidebarPreferences
  projectWritableRoots: Record<string, string[]>
  threadProjectAssignments: Record<string, ThreadProjectAssignment>
  threadWritableRoots: Record<string, string[]>
  threadWorkspaceRootHints: Record<string, string[]>
  threadProjectlessOutputDirectories: Record<string, string | null>
  projectlessThreadIds: string[]
  projectlessHints: Record<string, { workspaceRoot: string | null; outputDirectory: string | null }>
}
