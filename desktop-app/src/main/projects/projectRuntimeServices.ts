import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { ProjectApiService, type ProjectApiServiceDependencies } from './ProjectApiService'
import { validateLocalRoot } from './projectSources'
import { ProjectService, type ThreadReader } from './ProjectService'
import { ProjectStore } from './ProjectStore'
import { WorkspaceRecoveryService } from './WorkspaceRecoveryService'

export type ProjectRuntimeServices = {
  projectStore: ProjectStore
  projectService: ProjectService
  projectApi: ProjectApiService
  workspaceRecovery: WorkspaceRecoveryService
}

export function createProjectRuntimeServices({
  userDataPath,
  documentsPath = join(userDataPath, 'Documents'),
  readThread,
  pickWorkspaceRoot,
  confirmProjectSources,
  withProjectEnvironmentChange,
  validateRemoteRoot = async () => undefined
}: {
  userDataPath: string
  documentsPath?: string
  readThread?: ThreadReader
  pickWorkspaceRoot?: () => Promise<string | null>
  confirmProjectSources?: ProjectApiServiceDependencies['confirmProjectSources']
  withProjectEnvironmentChange?: ProjectApiServiceDependencies['withProjectEnvironmentChange']
  validateRemoteRoot?: (hostId: string, path: string) => Promise<void>
}): ProjectRuntimeServices {
  const projectStore = ProjectStore.onDisk(join(userDataPath, 'projects', 'state.json'))
  const projectService = new ProjectService({
    store: projectStore,
    validateLocalRoot,
    validateRemoteRoot,
    createProjectlessWorkspace: ({ prompt }) =>
      createProjectlessWorkspace({ userDataPath, prompt }),
    readThread
  })
  const projectApi = new ProjectApiService({
    store: projectStore,
    validateLocalRoot,
    validateRemoteRoot,
    pickWorkspaceRoot: pickWorkspaceRoot ?? (async () => null),
    confirmProjectSources,
    withProjectEnvironmentChange,
    createBlankProjectRoot: (name) => createBlankProjectRoot({ documentsPath, name })
  })
  const workspaceRecovery = new WorkspaceRecoveryService({
    store: projectStore,
    accountRoot: userDataPath
  })
  return { projectStore, projectService, projectApi, workspaceRecovery }
}

export async function createBlankProjectRoot({
  documentsPath,
  name
}: {
  documentsPath: string
  name: string
}): Promise<string> {
  for (let suffix = 1; ; suffix += 1) {
    const directoryName = suffix === 1 ? name : `${name} ${suffix}`
    const candidate = join(documentsPath, directoryName)
    try {
      await mkdir(candidate)
      return candidate
    } catch (error) {
      if (isFileSystemError(error) && error.code === 'EEXIST') continue
      throw error
    }
  }
}

function isFileSystemError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}

async function createProjectlessWorkspace({
  userDataPath,
  prompt
}: {
  userDataPath: string
  prompt: string
}): Promise<{ cwd: string; workspaceRoot: string; outputDirectory: string }> {
  const workspaceRoot = join(userDataPath, 'projectless', projectlessWorkspaceName(prompt))
  const outputDirectory = join(workspaceRoot, 'out')

  await mkdir(outputDirectory, { recursive: true })

  return {
    cwd: workspaceRoot,
    workspaceRoot,
    outputDirectory
  }
}

function projectlessWorkspaceName(prompt: string): string {
  const normalizedPrompt = prompt.trim() || 'untitled'
  const slug = normalizedPrompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32)
  const hash = createHash('sha256').update(normalizedPrompt).digest('hex').slice(0, 12)

  return `${slug || 'untitled'}-${hash}`
}
