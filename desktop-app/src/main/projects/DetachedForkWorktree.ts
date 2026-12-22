import { constants, createWriteStream, type Stats } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, rmdir } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { tmpdir } from 'node:os'
import type { ManagedWorktreeMetadata } from '../../shared/projects/projectTypes'
import { gitDiffOutputLimitBytes, runGit, runGitDiff } from '../localGit/gitCli'

export type ForkWorktreeRequest = {
  accountRoot: string
  gitRoot: string
  operationId: string
  recovering: boolean
  signal: AbortSignal
}

const operationIdPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const commitPattern = /^(?:[a-f\d]{40}|[a-f\d]{64})$/
const settings = [
  'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
  'core.fsmonitor=false'
]
const gitEnv = {
  GIT_OPTIONAL_LOCKS: '0',
  GIT_COMMON_DIR: undefined,
  GIT_DIR: undefined,
  GIT_INDEX_FILE: undefined,
  GIT_WORK_TREE: undefined
}

async function git(root: string, args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted()
  const result = await runGit(root, [...settings.flatMap((s) => ['-c', s]), ...args], {
    signal,
    env: gitEnv
  })
  return result.stdout.replace(/\r?\n$/, '')
}

async function existing(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function requireDirectory(path: string): Promise<void> {
  if ((await realpath(path)) !== path || !(await lstat(path)).isDirectory()) {
    throw new Error('Unexpected worktree directory')
  }
}

async function ensureDirectory(path: string): Promise<void> {
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  await requireDirectory(path)
}

function within(directory: string, path: string): boolean {
  const suffix = relative(directory, path)
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + sep)
}

export function isDetachedFork(metadata: ManagedWorktreeMetadata): boolean {
  return (
    metadata.branch === null &&
    metadata.createdFrom === 'conversation-fork' &&
    typeof metadata.ref === 'string' &&
    commitPattern.test(metadata.ref) &&
    operationIdPattern.test(basename(metadata.worktreePath)) &&
    basename(dirname(metadata.worktreePath)) === 'worktrees' &&
    !within(metadata.repositoryRoot, metadata.worktreePath) &&
    !within(metadata.worktreePath, metadata.repositoryRoot)
  )
}

async function copyPaths(root: string, signal: AbortSignal): Promise<string[]> {
  const files = async (...flags: string[]): Promise<string[]> => {
    const output = await git(root, ['ls-files', '--others', '-z', ...flags], signal)
    return output.split('\0').filter(Boolean)
  }
  const untracked = await files('--exclude-standard')
  const include = await existing(join(root, '.worktreeinclude'))
  if (include && !include.isFile()) throw new Error('Invalid worktree include file')
  const ignored = await files(
    '--ignored',
    '--exclude-standard',
    ...(include ? [] : ['--', ':(glob)**/AGENTS.override.md'])
  )
  const selected = new Set(
    include ? await files('--ignored', '--exclude-from=.worktreeinclude') : []
  )
  return [
    ...untracked,
    ...ignored.filter((path) => basename(path) === 'AGENTS.override.md' || selected.has(path))
  ]
}

async function copyRegularFile(
  root: string,
  target: string,
  name: string,
  signal: AbortSignal
): Promise<void> {
  signal.throwIfAborted()
  const parts = name.split('/')
  if (
    !name ||
    name.includes('\uFFFD') ||
    isAbsolute(name) ||
    parts.some((part) => !part || part === '.' || part === '..' || /^\.git$/i.test(part)) ||
    (process.platform === 'win32' && /[\\:]/.test(name))
  )
    throw new Error('Invalid worktree entry')
  const source = join(root, name)
  const destination = join(target, name)
  await requireDirectory(dirname(source))
  if (!(await lstat(source)).isFile()) throw new Error('Only regular files can be copied')
  let folder = target
  for (const part of parts.slice(0, -1)) {
    folder = join(folder, part)
    await ensureDirectory(folder)
  }
  const file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('Worktree source changed')
    await requireDirectory(dirname(destination))
    await pipeline(
      file.createReadStream({ autoClose: false }),
      createWriteStream(destination, { flags: 'wx', mode: stat.mode & 0o777 }),
      { signal }
    )
  } finally {
    await file.close()
  }
}

/** Confirm the private Git directory points back to this exact worktree before reusing its registration. */
async function savedHead(metadata: ManagedWorktreeMetadata): Promise<string | undefined> {
  const { repositoryRoot, worktreePath } = metadata
  if (!isDetachedFork(metadata)) throw new Error('Invalid detached worktree identity')
  await requireDirectory(dirname(worktreePath))
  await requireDirectory(join(repositoryRoot, '.git'))
  const registrations = join(repositoryRoot, '.git', 'worktrees')
  if (!(await existing(registrations))) return undefined
  await requireDirectory(registrations)
  const admin = join(registrations, basename(worktreePath))
  if (!(await existing(admin))) return undefined
  await requireDirectory(admin)
  const pointer = join(admin, 'gitdir')
  const head = join(admin, 'HEAD')
  if (!(await lstat(pointer)).isFile() || !(await lstat(head)).isFile())
    throw new Error('Invalid worktree registration')
  const location = (await readFile(pointer, 'utf8')).trimEnd()
  const commit = (await readFile(head, 'utf8')).trimEnd()
  if (resolve(admin, location) !== join(worktreePath, '.git') || !commitPattern.test(commit)) {
    throw new Error('Worktree is no longer detached or its location changed')
  }
  return commit
}

export async function verifyDetachedFork(metadata: ManagedWorktreeMetadata): Promise<void> {
  const { repositoryRoot, worktreePath } = metadata
  await requireDirectory(worktreePath)
  const head = await savedHead(metadata)
  if (!head || !(await lstat(join(worktreePath, '.git'))).isFile())
    throw new Error('Missing worktree registration')
  const actual = await git(worktreePath, ['rev-parse', '--absolute-git-dir'])
  if (normalize(actual) !== join(repositoryRoot, '.git', 'worktrees', basename(worktreePath))) {
    throw new Error('Mismatched worktree registration')
  }
}

/** A deleted checkout may still have a newer detached commit in Git's worktree registration. */
export async function detachedRestorePoint(
  metadata: ManagedWorktreeMetadata
): Promise<{ commit: string; registered: boolean }> {
  const head = await savedHead(metadata)
  const commit = head ?? metadata.ref
  if (
    (await git(metadata.repositoryRoot, ['rev-parse', '--verify', commit + '^{commit}'])) !== commit
  ) {
    throw new Error('Missing worktree commit')
  }
  return { commit, registered: head !== undefined }
}

export async function restoreDetachedFork(metadata: ManagedWorktreeMetadata): Promise<void> {
  const { commit, registered } = await detachedRestorePoint(metadata)
  const { repositoryRoot, worktreePath } = metadata
  if (await existing(worktreePath)) throw new Error('Refusing to overwrite a checkout')
  await git(repositoryRoot, [
    'worktree',
    'add',
    '--detach',
    ...(registered ? ['--force'] : []),
    '--',
    worktreePath,
    commit
  ])
  await verifyDetachedFork(metadata)
}

export async function prepareDetachedFork(
  input: ForkWorktreeRequest
): Promise<ManagedWorktreeMetadata> {
  const { accountRoot, gitRoot, operationId, recovering, signal } = input
  signal.throwIfAborted()
  if (!operationIdPattern.test(operationId)) throw new Error('Invalid worktree operation')
  await requireDirectory(gitRoot)
  const marker = await lstat(join(gitRoot, '.git'))
  if (!marker.isFile() && !marker.isDirectory()) throw new Error('Invalid source Git directory')
  const common = await realpath(
    resolve(gitRoot, await git(gitRoot, ['rev-parse', '--git-common-dir'], signal))
  )
  if (
    basename(common) !== '.git' ||
    normalize(await git(gitRoot, ['rev-parse', '--show-toplevel'], signal)) !== gitRoot
  ) {
    throw new Error('Invalid source worktree')
  }
  if (marker.isFile()) {
    const registration = normalize(await git(gitRoot, ['rev-parse', '--absolute-git-dir'], signal))
    await requireDirectory(registration)
    if (
      dirname(registration) !== join(common, 'worktrees') ||
      resolve(registration, (await readFile(join(registration, 'gitdir'), 'utf8')).trimEnd()) !==
        join(gitRoot, '.git')
    )
      throw new Error('Source worktree registration changed')
  }
  const repositoryRoot = dirname(common)
  const parent = join(await realpath(accountRoot), 'worktrees')
  const worktreePath = join(parent, operationId)
  if (
    within(gitRoot, worktreePath) ||
    within(repositoryRoot, worktreePath) ||
    within(worktreePath, gitRoot)
  ) {
    throw new Error('Worktree path overlaps its source')
  }
  await ensureDirectory(parent)
  if (recovering) {
    await requireDirectory(worktreePath)
    if (!(await lstat(join(worktreePath, '.git'))).isFile())
      throw new Error('Missing worktree metadata')
  }
  const ref = await git(
    recovering ? worktreePath : gitRoot,
    ['rev-parse', '--verify', 'HEAD^{commit}'],
    signal
  )
  const metadata: ManagedWorktreeMetadata = {
    workspaceKind: 'managed-worktree',
    managedByApp: true,
    createdFrom: 'conversation-fork',
    repositoryRoot,
    worktreePath,
    branch: null,
    recoverable: true,
    ref
  }
  if (!isDetachedFork(metadata)) throw new Error('Invalid detached worktree')
  if (recovering) {
    await verifyDetachedFork(metadata)
    return metadata
  }
  if ((await existing(worktreePath)) || (await savedHead(metadata)))
    throw new Error('Worktree already exists')
  const temporary = await mkdtemp(join(tmpdir(), 'daswork-fork-'))
  try {
    // Diff against the captured commit combines staged and unstaged edits without
    // touching the original index. Keep arbitrary patch bytes out of JS strings.
    const patch = join(temporary, 'changes.patch')
    await runGitDiff(gitRoot, ['--output=' + patch, ref, '--'], {
      binary: true,
      configOverrides: settings,
      env: gitEnv,
      signal
    })
    const { size } = await lstat(patch)
    if (size > gitDiffOutputLimitBytes) throw new Error('Worktree diff too large')
    const paths = await copyPaths(gitRoot, signal)
    signal.throwIfAborted()
    await requireDirectory(parent)
    await mkdir(worktreePath, { mode: 0o700 })
    const reserved = await lstat(worktreePath)
    try {
      await git(gitRoot, ['worktree', 'add', '--detach', '--', worktreePath, ref], signal)
      await verifyDetachedFork(metadata)
      if (size)
        await git(worktreePath, ['apply', '--whitespace=nowarn', '--binary', '--', patch], signal)
      for (const name of paths) await copyRegularFile(gitRoot, worktreePath, name, signal)
      signal.throwIfAborted()
      return metadata
    } catch (error) {
      // Clean only the newly reserved location, never a retried or replaced directory.
      try {
        const current = await existing(worktreePath)
        if (
          current?.isDirectory() &&
          current.dev === reserved.dev &&
          current.ino === reserved.ino
        ) {
          await requireDirectory(worktreePath)
          if (await existing(join(worktreePath, '.git'))) {
            await verifyDetachedFork(metadata)
            await git(repositoryRoot, ['worktree', 'remove', '--force', '--', worktreePath])
          } else await rmdir(worktreePath)
        }
      } catch {
        console.warn('[worktree] FORK_CLEANUP_INCOMPLETE', { operationId })
      }
      throw error
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}
