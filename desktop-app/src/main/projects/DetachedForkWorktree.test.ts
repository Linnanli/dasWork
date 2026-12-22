import { randomUUID } from 'node:crypto'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ManagedWorktreeMetadata, ProjectState } from '../../shared/projects/projectTypes'
import type { ForkWorktreeRequest } from './DetachedForkWorktree'
import { runGit } from '../localGit/gitCli'
import { ProjectService } from './ProjectService'
import { ProjectStore } from './ProjectStore'
import { validateLocalRoot } from './projectSources'
import { WorkspaceRecoveryService } from './WorkspaceRecoveryService'

const folders: string[] = []
afterEach(async () => {
  for (const directory of folders.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function git(root: string, ...args: string[]): Promise<string> {
  return (
    await runGit(root, [
      '-c',
      'user.name=Local Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=',
      ...args
    ])
  ).stdout.trim()
}

async function fixture(): Promise<{
  root: string
  request: ForkWorktreeRequest
  controller: AbortController
  service: WorkspaceRecoveryService
  store: ProjectStore
  assign: (metadata: ManagedWorktreeMetadata) => Promise<ProjectState>
  input: { conversationId: string }
}> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'daswork-detached-')))
  folders.push(root)
  const gitRoot = join(root, 'repository')
  const accountRoot = join(root, 'account')
  await mkdir(gitRoot)
  await mkdir(accountRoot)
  await git(gitRoot, 'init', '-q')
  await writeFile(join(gitRoot, 'tracked.txt'), 'original')
  await writeFile(join(gitRoot, 'removed.txt'), 'remove this')
  await writeFile(join(gitRoot, '.gitignore'), '*.ignored\nAGENTS.override.md\n')
  await git(gitRoot, 'add', '.')
  await git(gitRoot, 'commit', '-qm', 'source')
  const store = ProjectStore.inMemory()
  const service = new WorkspaceRecoveryService({ store, accountRoot })
  const controller = new AbortController()
  const request = {
    accountRoot,
    gitRoot,
    operationId: randomUUID(),
    recovering: false,
    signal: controller.signal
  }
  const input = { conversationId: 'fork' }
  const assign = (metadata: ManagedWorktreeMetadata): Promise<ProjectState> =>
    store.update((state) => {
      state.threadProjectAssignments.fork = {
        projectKind: 'local',
        projectId: 'project',
        cwd: metadata.worktreePath,
        managedWorktree: metadata
      }
      return state
    })
  return { root, request, controller, service, store, assign, input }
}

describe('detached conversation forks using local Git', { timeout: 45_000 }, () => {
  it('carries working files into a detached checkout without changing the source index, files or branch', async () => {
    const { request, service, assign, input } = await fixture()
    const src = request.gitRoot
    await writeFile(join(src, 'tracked.txt'), 'staged')
    await git(src, 'add', 'tracked.txt')
    await writeFile(join(src, 'tracked.txt'), 'final version')
    const binary = Buffer.from([1, 0, 255, 42])
    await writeFile(join(src, 'data.bin'), binary)
    await git(src, 'add', 'data.bin')
    await unlink(join(src, 'removed.txt'))
    await mkdir(join(src, '资料'))
    await writeFile(join(src, '资料', 'new file.txt'), 'untracked')
    await writeFile(join(src, 'AGENTS.override.md'), 'override')
    await writeFile(join(src, '.worktreeinclude'), 'selected.ignored\n')
    await writeFile(join(src, 'selected.ignored'), 'included')
    await writeFile(join(src, 'private.ignored'), 'not included')
    const originalBranch = await git(src, 'branch', '--show-current')
    const originalHead = await git(src, 'rev-parse', 'HEAD')
    const index = await readFile(join(src, '.git', 'index'))
    const metadata = await service.prepareForkWorktree(request)
    expect(metadata).toMatchObject({ branch: null, ref: originalHead, repositoryRoot: src })
    const target = metadata.worktreePath
    expect(await git(target, 'branch', '--show-current')).toBe('')
    expect(await git(target, 'rev-parse', 'HEAD')).toBe(originalHead)
    expect(await git(target, 'diff', '--cached', '--name-only')).toBe('')
    expect(await readFile(join(target, 'tracked.txt'), 'utf8')).toBe('final version')
    expect(await readFile(join(target, 'data.bin'))).toEqual(binary)
    await expect(lstat(join(target, 'removed.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(join(target, '资料', 'new file.txt'), 'utf8')).toBe('untracked')
    expect(await readFile(join(target, 'AGENTS.override.md'), 'utf8')).toBe('override')
    expect(await readFile(join(target, 'selected.ignored'), 'utf8')).toBe('included')
    await expect(lstat(join(target, 'private.ignored'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(join(src, '.git', 'index'))).toEqual(index)
    expect(await git(src, 'branch', '--show-current')).toBe(originalBranch)
    expect(await git(src, 'show', ':tracked.txt')).toBe('staged')
    expect(await readFile(join(src, 'tracked.txt'), 'utf8')).toBe('final version')

    await assign(metadata)
    await expect(service.inspect(input)).resolves.toMatchObject({ state: 'available' })
    await writeFile(join(target, 'tracked.txt'), 'independent edit')
    await expect(service.prepareForkWorktree(request)).rejects.toThrow()
    await expect(service.prepareForkWorktree({ ...request, recovering: true })).resolves.toEqual(
      metadata
    )
    expect(await readFile(join(target, 'tracked.txt'), 'utf8')).toBe('independent edit')
    const next = await service.prepareForkWorktree({
      ...request,
      gitRoot: target,
      operationId: randomUUID()
    })
    expect(await readFile(join(next.worktreePath, 'tracked.txt'), 'utf8')).toBe('independent edit')
  })

  it('preserves a registered path identity and the private writable root through restoration', async () => {
    const { request, service, store, input } = await fixture()
    const path = request.gitRoot
    await store.update((state) => {
      state.workspaceRootOptions.push({
        root: path,
        hostId: 'local',
        addedAt: '',
        lastOpenedAt: '',
        writableRoots: [path]
      })
      return state
    })
    const projects = new ProjectService({
      store,
      validateLocalRoot,
      validateRemoteRoot: async () => {
        throw new Error('Unexpected remote root')
      },
      createProjectlessWorkspace: async () => {
        throw new Error('Unexpected projectless root')
      }
    })
    const source = await projects.resolveNewThreadTarget({
      selection: { projectKind: 'path', path },
      prompt: 'fork'
    })
    if (source.projectAssignment?.projectKind !== 'local')
      throw new Error('Missing path assignment')
    const metadata = await service.prepareForkWorktree(request)
    const cwd = metadata.worktreePath
    const assignment = { ...source.projectAssignment, cwd, managedWorktree: metadata }
    await store.update((state) => {
      state.threadProjectAssignments.fork = assignment
      state.threadWritableRoots.fork = [cwd]
      return state
    })
    const target = {
      cwd,
      workspaceRoots: [cwd],
      projectAssignment: {
        projectKind: 'local',
        projectId: path,
        path,
        cwd,
        managedWorktree: metadata
      }
    }
    await expect(projects.resolveExistingThreadTarget(input)).resolves.toMatchObject(target)
    await rm(cwd, { recursive: true })
    await expect(service.restore(input)).resolves.toMatchObject({ state: 'available' })
    await expect(projects.resolveExistingThreadTarget(input)).resolves.toMatchObject(target)
  })

  it('uses the verified registered detached commit on restore, even after the source moved', async () => {
    const { request, service, assign, input } = await fixture()
    const metadata = await service.prepareForkWorktree(request)
    await assign(metadata)
    const target = metadata.worktreePath
    await writeFile(join(target, 'tracked.txt'), 'committed in fork')
    await git(target, 'commit', '-qam', 'only in fork')
    const forkHead = await git(target, 'rev-parse', 'HEAD')
    await writeFile(join(request.gitRoot, 'tracked.txt'), 'new source')
    await git(request.gitRoot, 'commit', '-qam', 'source advanced')
    await rm(target, { recursive: true })
    await expect(service.inspect(input)).resolves.toMatchObject({ state: 'restorable' })
    await expect(service.restore(input)).resolves.toMatchObject({ state: 'available' })
    expect(await git(target, 'rev-parse', 'HEAD')).toBe(forkHead)
    expect(await git(target, 'branch', '--show-current')).toBe('')
    expect(await readFile(join(target, 'tracked.txt'), 'utf8')).toBe('committed in fork')
  })

  it('rejects a different account and restores the pinned commit after Git removed the registration', async () => {
    const { root, request, service, assign, input } = await fixture()
    const metadata = await service.prepareForkWorktree(request)
    await git(request.gitRoot, 'worktree', 'remove', '--', metadata.worktreePath)
    await writeFile(join(request.gitRoot, 'tracked.txt'), 'later edit')
    await git(request.gitRoot, 'commit', '-qam', 'source moved')
    const otherAccount = join(root, 'other-account')
    const other = join(otherAccount, 'worktrees', request.operationId)
    await mkdir(join(otherAccount, 'worktrees'), { recursive: true })
    await assign({ ...metadata, worktreePath: other })
    await expect(service.restore(input)).resolves.toMatchObject({ state: 'checking-failed' })
    await expect(
      service.prepareForkWorktree({ ...request, accountRoot: otherAccount })
    ).rejects.toThrow()
    await expect(lstat(other)).rejects.toMatchObject({ code: 'ENOENT' })
    await assign(metadata)
    await expect(service.restore(input)).resolves.toMatchObject({ state: 'available' })
    expect(await git(metadata.worktreePath, 'rev-parse', 'HEAD')).toBe(metadata.ref)
    expect(await readFile(join(metadata.worktreePath, 'tracked.txt'), 'utf8')).toBe('original')
    await git(metadata.worktreePath, 'checkout', '-qb', 'user-branch')
    await expect(service.inspect(input)).resolves.toMatchObject({ state: 'checking-failed' })
    await expect(service.prepareForkWorktree({ ...request, recovering: true })).rejects.toThrow()
    expect(await git(metadata.worktreePath, 'branch', '--show-current')).toBe('user-branch')
  })

  it('cleans partial copies and their Git registrations before retrying the same operation', async () => {
    const { request, root, service } = await fixture()
    const target = join(request.accountRoot, 'worktrees', request.operationId)
    const registration = join(request.gitRoot, '.git', 'worktrees', request.operationId)
    const outside = join(root, 'other.txt')
    const link = join(request.gitRoot, 'z-untracked-link')
    await writeFile(outside, 'outside')
    await writeFile(join(request.gitRoot, 'a-regular.txt'), 'first')
    await symlink(outside, link)
    const original = await git(request.gitRoot, 'worktree', 'list', '--porcelain')
    await expect(service.prepareForkWorktree(request)).rejects.toThrow()
    await expect(lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(lstat(registration)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await git(request.gitRoot, 'worktree', 'list', '--porcelain')).toBe(original)
    expect(await readFile(outside, 'utf8')).toBe('outside')
    await unlink(link)
    await expect(service.prepareForkWorktree(request)).resolves.toMatchObject({
      worktreePath: target
    })
    expect(await readFile(join(target, 'a-regular.txt'), 'utf8')).toBe('first')
  })

  it('refuses a redirected parent, reused paths and an aborted operation', async () => {
    const { request, root, service, controller } = await fixture()
    const outside = join(root, 'outside')
    await mkdir(outside)
    const parent = join(request.accountRoot, 'worktrees')
    const target = join(parent, request.operationId)
    await symlink(outside, parent, 'dir')
    await expect(service.prepareForkWorktree(request)).rejects.toThrow()
    await expect(lstat(join(outside, request.operationId))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    await unlink(parent)
    const registrations = join(request.gitRoot, '.git', 'worktrees')
    await symlink(outside, registrations, 'dir')
    await expect(service.prepareForkWorktree(request)).rejects.toThrow()
    await expect(lstat(join(outside, request.operationId))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    await unlink(registrations)
    await mkdir(target)
    await writeFile(join(target, 'untouched.txt'), 'owned by another process')
    await expect(service.prepareForkWorktree(request)).rejects.toThrow()
    await expect(service.prepareForkWorktree({ ...request, recovering: true })).rejects.toThrow()
    expect(await readFile(join(target, 'untouched.txt'), 'utf8')).toBe('owned by another process')
    controller.abort()
    await expect(service.prepareForkWorktree(request)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
