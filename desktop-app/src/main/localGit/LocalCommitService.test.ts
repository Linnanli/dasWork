import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { LocalCommitService, type CommitMessageGenerator } from './LocalCommitService'
import { LocalGitService } from './LocalGitService'
import { createGitFixture, git, gitTarget } from './testHelpers'

describe('LocalCommitService', () => {
  it('keeps generation cancellation when a manual request reuses its supplied ID', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'pending generation\n')
    const beforeHead = git(repo, ['rev-parse', 'HEAD'])
    const localGit = new LocalGitService({ projectService })
    let release!: () => void, entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    const generate = vi.fn<CommitMessageGenerator>().mockImplementation(async () => {
      entered()
      await blocked
      return 'Must not commit'
    })
    const controls = {
      list: vi.fn().mockResolvedValue([]),
      read: vi.fn().mockRejectedValue(new Error('NOT_FOUND')),
      cancel: vi.fn().mockRejectedValue(new Error('NOT_FOUND'))
    }
    const service = new LocalCommitService(localGit, generate, controls)
    const target = gitTarget(repo),
      generationRequestId = randomUUID()
    const generating = service.commit({
      target,
      generationRequestId,
      message: '',
      includeUnstaged: true
    })
    await started
    expect(
      await service.commit({
        target,
        generationRequestId,
        message: 'manual',
        includeUnstaged: false
      })
    ).toEqual({ status: 'nothing-to-commit' })
    expect((await service.cancelMessage({ target, requestId: generationRequestId })).status).toBe(
      'cancel-requested'
    )
    expect(generate.mock.calls[0][0].signal.aborted).toBe(true)
    expect(controls.cancel).not.toHaveBeenCalled()
    release()
    expect((await generating).status).toBe('generation-failed')
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(beforeHead)
    expect(git(repo, ['diff', '--cached', '--name-only']).trim()).toBe('')
  })
  it('cancels before generation admission without staging or committing the worktree', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'cancelled work\n')
    const beforeHead = git(repo, ['rev-parse', 'HEAD'])
    const localGit = new LocalGitService({ projectService })
    const originalResolve = localGit.resolveTrustedRepository.bind(localGit)
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.spyOn(localGit, 'resolveTrustedRepository').mockImplementation(async (target) => {
      await blocked
      return originalResolve(target)
    })
    const generate = vi.fn().mockResolvedValue('Must not commit')
    const controls = {
      list: vi.fn().mockResolvedValue([]),
      read: vi.fn().mockRejectedValue(new Error('NOT_FOUND')),
      cancel: vi.fn().mockRejectedValue(new Error('NOT_FOUND'))
    }
    const service = new LocalCommitService(localGit, generate, controls)
    const target = gitTarget(repo),
      requestId = randomUUID()
    const committing = service.commit({
      target,
      generationRequestId: requestId,
      message: '',
      includeUnstaged: true
    })
    expect((await service.cancelMessage({ target, requestId })).status).toBe('cancel-requested')
    release()
    expect((await committing).status).toBe('generation-failed')
    expect(generate).not.toHaveBeenCalled()
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(beforeHead)
    expect(git(repo, ['diff', '--cached', '--name-only']).trim()).toBe('')
  })
  it('commits the current index without requiring a snapshot generation', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'one\ntwo\n')
    const localGit = new LocalGitService({ projectService })
    git(repo, ['add', 'tracked.txt'])

    const result = await new LocalCommitService(localGit).commit({
      target: gitTarget(repo),
      message: 'commit changes',
      includeUnstaged: false
    })

    expect(result.status).toBe('success')
    expect(git(repo, ['log', '-1', '--format=%s']).trim()).toBe('commit changes')
  })

  it('reports a generation failure when no commit message generator is available', async () => {
    const target = gitTarget('/repo')
    const localGit = {
      resolveTrustedRepository: vi.fn(async () => ({ target, repository: {} }))
    } as unknown as LocalGitService
    await expect(
      new LocalCommitService(localGit).commit({
        target,
        message: '',
        includeUnstaged: true
      })
    ).resolves.toMatchObject({ status: 'generation-failed' })
  })

  it('generates an empty commit message through the injected Codex generator', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'one\ntwo\n')
    const localGit = new LocalGitService({ projectService })
    const generateMessage = vi.fn(async () => 'Update tracked content')

    const result = await new LocalCommitService(localGit, generateMessage).commit({
      target: gitTarget(repo),
      message: '',
      includeUnstaged: true
    })

    expect(result.status).toBe('success')
    expect(generateMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        target: gitTarget(repo),
        changeSummary: expect.stringContaining('tracked.txt')
      })
    )
    expect(git(repo, ['log', '-1', '--format=%s']).trim()).toBe('Update tracked content')
  })

  it('stages the latest worktree after asynchronous message generation', async () => {
    const { repo, projectService } = await createGitFixture()
    const localGit = new LocalGitService({ projectService })
    let resolveMessage!: (message: string) => void
    let notifyGeneratorStarted!: () => void
    const generatorStarted = new Promise<void>((resolve) => {
      notifyGeneratorStarted = resolve
    })
    const generateMessage = vi.fn(() => {
      notifyGeneratorStarted()
      return new Promise<string>((resolve) => {
        resolveMessage = resolve
      })
    })

    const committing = new LocalCommitService(localGit, generateMessage).commit({
      target: gitTarget(repo),
      message: '',
      includeUnstaged: true
    })
    await generatorStarted
    expect(generateMessage).toHaveBeenCalledOnce()

    await writeFile(join(repo, 'tracked.txt'), 'latest tracked bytes\n')
    await writeFile(join(repo, 'added-during-generation.txt'), 'latest untracked bytes\n')
    resolveMessage('Commit latest changes')

    await expect(committing).resolves.toMatchObject({ status: 'success' })
    expect(git(repo, ['show', 'HEAD:tracked.txt'])).toBe('latest tracked bytes\n')
    expect(git(repo, ['show', 'HEAD:added-during-generation.txt'])).toBe('latest untracked bytes\n')
  })

  it('commits the index at execution time without staging later worktree changes', async () => {
    const { repo, projectService } = await createGitFixture()
    const localGit = new LocalGitService({ projectService })
    await writeFile(join(repo, 'tracked.txt'), 'staged version\n')
    git(repo, ['add', 'tracked.txt'])
    await writeFile(join(repo, 'tracked.txt'), 'unstaged version\n')

    await expect(
      new LocalCommitService(localGit).commit({
        target: gitTarget(repo),
        message: 'Commit staged version',
        includeUnstaged: false
      })
    ).resolves.toMatchObject({ status: 'success' })

    expect(git(repo, ['show', 'HEAD:tracked.txt'])).toBe('staged version\n')
    await expect(readFile(join(repo, 'tracked.txt'), 'utf8')).resolves.toBe('unstaged version\n')
  })

  it('uses index changes made while an asynchronous message is generated', async () => {
    const { repo, projectService } = await createGitFixture()
    const localGit = new LocalGitService({ projectService })
    let resolveMessage!: (message: string) => void
    let notifyGeneratorStarted!: () => void
    const generatorStarted = new Promise<void>((resolve) => {
      notifyGeneratorStarted = resolve
    })
    const generateMessage = vi.fn(() => {
      notifyGeneratorStarted()
      return new Promise<string>((resolve) => {
        resolveMessage = resolve
      })
    })

    const committing = new LocalCommitService(localGit, generateMessage).commit({
      target: gitTarget(repo),
      message: '',
      includeUnstaged: false
    })
    await generatorStarted
    expect(generateMessage).toHaveBeenCalledOnce()
    await writeFile(join(repo, 'tracked.txt'), 'staged during generation\n')
    git(repo, ['add', 'tracked.txt'])
    resolveMessage('Commit current index')

    await expect(committing).resolves.toMatchObject({ status: 'success' })
    expect(git(repo, ['show', 'HEAD:tracked.txt'])).toBe('staged during generation\n')
  })

  it('maps a git add failure to a structured commit failure', async () => {
    const { repo, projectService } = await createGitFixture()
    const localGit = new LocalGitService({ projectService })
    await writeFile(join(repo, 'tracked.txt'), 'change\n')
    await writeFile(join(repo, '.git', 'index.lock'), 'locked\n')

    await expect(
      new LocalCommitService(localGit).commit({
        target: gitTarget(repo),
        message: 'Commit change',
        includeUnstaged: true
      })
    ).resolves.toMatchObject({ status: 'commit-failed', message: expect.any(String) })
  })
})
