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
    const service = new LocalCommitService(localGit, generate)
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
    expect(await service.cancelMessage({ target, requestId: generationRequestId })).toEqual({
      accepted: true
    })
    expect(generate.mock.calls[0][0].signal.aborted).toBe(true)
    release()
    expect((await generating).status).toBe('generation-cancelled')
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
    const service = new LocalCommitService(localGit, generate)
    const target = gitTarget(repo),
      requestId = randomUUID()
    const committing = service.commit({
      target,
      generationRequestId: requestId,
      message: '',
      includeUnstaged: true
    })
    expect(await service.cancelMessage({ target, requestId })).toEqual({ accepted: true })
    release()
    expect((await committing).status).toBe('generation-cancelled')
    expect(generate).not.toHaveBeenCalled()
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(beforeHead)
    expect(git(repo, ['diff', '--cached', '--name-only']).trim()).toBe('')
  })
  it('binds cancellation to the original sender and treats a completed generation as uncancellable', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'sender scoped change\n')
    let release!: (value: string) => void, started!: () => void
    const ready = new Promise<void>((resolve) => {
      started = resolve
    })
    const generate = vi.fn<CommitMessageGenerator>(async () => {
      started()
      return new Promise<string>((resolve) => {
        release = resolve
      })
    })
    const service = new LocalCommitService(new LocalGitService({ projectService }), generate)
    const owner = {},
      other = {},
      target = gitTarget(repo),
      requestId = randomUUID()
    const operation = service.commit(
      { target, message: '', includeUnstaged: true, generationRequestId: requestId },
      { owner }
    )
    await ready
    expect(service.cancelMessage({ target, requestId }, other)).toEqual({ accepted: false })
    expect(
      service.cancelMessage({ target: { ...target, cwd: '/other' }, requestId }, owner)
    ).toEqual({ accepted: false })
    release('Update sender change')
    expect((await operation).status).toBe('success')
    expect(service.cancelMessage({ target, requestId }, owner)).toEqual({ accepted: false })
  })
  it('times out before admission and never stages or commits after the late repository result', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'timeout change\n')
    const localGit = new LocalGitService({ projectService })
    const resolved = await localGit.resolveTrustedRepository(gitTarget(repo))
    const before = git(repo, ['rev-parse', 'HEAD'])
    let release!: () => void
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.spyOn(localGit, 'resolveTrustedRepository').mockImplementation(async () => {
      await waiting
      return resolved
    })
    const generate = vi.fn().mockResolvedValue('Late result')
    const service = new LocalCommitService(localGit, generate)
    vi.useFakeTimers()
    try {
      const operation = service.commit({
        target: gitTarget(repo),
        message: '',
        includeUnstaged: true
      })
      await vi.advanceTimersByTimeAsync(30_001)
      release()
      expect((await operation).status).toBe('generation-timeout')
      expect(generate).not.toHaveBeenCalled()
      expect(git(repo, ['rev-parse', 'HEAD'])).toBe(before)
      expect(git(repo, ['diff', '--cached', '--name-only']).trim()).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })
  it.each(['request', 'scope'] as const)(
    'keeps the first %s cancellation when cleanup crosses the generation deadline',
    async (source) => {
      const { repo, projectService } = await createGitFixture()
      await writeFile(join(repo, 'tracked.txt'), 'cancel before deadline\n')
      const localGit = new LocalGitService({ projectService })
      const resolved = await localGit.resolveTrustedRepository(gitTarget(repo))
      const before = git(repo, ['rev-parse', 'HEAD'])
      let release!: () => void
      const waiting = new Promise<void>((resolve) => {
        release = resolve
      })
      vi.spyOn(localGit, 'resolveTrustedRepository').mockImplementation(async () => {
        await waiting
        return resolved
      })
      const controller = new AbortController()
      const generate = vi.fn().mockResolvedValue('Late subject')
      const service = new LocalCommitService(localGit, generate)
      const target = gitTarget(repo),
        requestId = randomUUID()
      vi.useFakeTimers()
      try {
        const operation = service.commit(
          { target, generationRequestId: requestId, message: '', includeUnstaged: true },
          { signal: controller.signal }
        )
        await vi.advanceTimersByTimeAsync(29_000)
        if (source === 'request')
          expect(service.cancelMessage({ target, requestId })).toEqual({ accepted: true })
        else controller.abort()
        await vi.advanceTimersByTimeAsync(2_000)
        release()
        expect((await operation).status).toBe('generation-cancelled')
        expect(generate).not.toHaveBeenCalled()
        expect(git(repo, ['rev-parse', 'HEAD'])).toBe(before)
        expect(git(repo, ['diff', '--cached', '--name-only']).trim()).toBe('')
      } finally {
        vi.useRealTimers()
      }
    }
  )
  it('rejects a late subject after the owning account or window scope is aborted', async () => {
    const { repo, projectService } = await createGitFixture()
    await writeFile(join(repo, 'tracked.txt'), 'scope changed\n')
    const before = git(repo, ['rev-parse', 'HEAD'])
    const controller = new AbortController()
    const generate = vi.fn(async () => {
      controller.abort()
      return 'Late subject'
    })
    const result = await new LocalCommitService(
      new LocalGitService({ projectService }),
      generate
    ).commit(
      { target: gitTarget(repo), message: '', includeUnstaged: true },
      { signal: controller.signal }
    )
    expect(result.status).toBe('generation-cancelled')
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(before)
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
