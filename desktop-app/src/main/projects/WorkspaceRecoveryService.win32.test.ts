import { win32 } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createDefaultProjectState, ProjectStore } from './ProjectStore'
import { WorkspaceRecoveryService } from './WorkspaceRecoveryService'

vi.mock('node:path', async (original) => {
  const paths = await original<typeof import('node:path')>()
  return { ...paths, ...paths.win32, default: paths.win32 }
})

it.each([
  [true, 'C:/trees/fix', 'available'],
  [false, 'C:/repo', 'restorable'],
  [true, 'C:/trees/other', 'checking-failed'],
  [false, 'D:/repo', 'checking-failed']
] as const)('checks Windows worktree presence %s with Git root %s', async (exists, root, state) => {
  const cwd = 'C:\\trees\\fix'
  const store = ProjectStore.inMemory({
    ...createDefaultProjectState(),
    threadProjectAssignments: {
      task: {
        projectId: 'project',
        projectKind: 'local',
        cwd,
        managedWorktree: {
          workspaceKind: 'managed-worktree',
          managedByApp: true,
          repositoryRoot: 'C:\\repo',
          worktreePath: cwd,
          branch: 'fix',
          ref: 'main',
          createdFrom: 'conversation-fork',
          recoverable: true
        }
      }
    }
  })
  const service = new WorkspaceRecoveryService({
    store,
    realpath: (async (path: string) => win32.normalize(path)) as never,
    lstat: (async () => {
      if (!exists) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      return { isDirectory: () => true }
    }) as never,
    runGit: async (_cwd, args) => ({
      stdout: args.includes('--show-toplevel')
        ? root
        : args.includes('--git-common-dir')
          ? 'C:/repo/.git'
          : 'fix',
      stderr: ''
    })
  })
  await expect(service.inspect({ conversationId: 'task' })).resolves.toMatchObject({ state })
})
