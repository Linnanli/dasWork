import { LOCAL_GIT_COMMIT_MESSAGE_MAX_CHARACTERS } from '../../shared/localGitApi'
import { runGit, isGitCliError } from './gitCli'
import type { WorktreeRepository } from './GitManager'
import type { LocalGitService } from './LocalGitService'
import type { LocalCommitRequest, LocalCommitResult, LocalGitTarget } from './types'
import { randomUUID } from 'node:crypto'
import type { LocalCommitMessageRequest, LocalCommitMessageState } from '../../shared/localGitApi'

export type CommitMessageGenerator = (input: {
  target: LocalGitTarget
  changeSummary: string
  requestId: string
  repositoryRoot: string
  signal: AbortSignal
}) => Promise<string>

export class LocalCommitService {
  private readonly pendingGenerations = new Map<
    string,
    { target: string; controller: AbortController }
  >()
  constructor(
    private readonly localGit: LocalGitService,
    private readonly generateMessage?: CommitMessageGenerator,
    private readonly generation?: {
      read(input: LocalCommitMessageRequest): Promise<LocalCommitMessageState>
      list(target: LocalGitTarget): Promise<LocalCommitMessageState[]>
      cancel(input: LocalCommitMessageRequest): Promise<LocalCommitMessageState>
    }
  ) {}

  async readMessage(input: LocalCommitMessageRequest): Promise<LocalCommitMessageState> {
    if (!this.generation) throw new Error('提交信息生成不可用。')
    return this.generation.read(input)
  }
  async listMessages(target: LocalGitTarget): Promise<LocalCommitMessageState[]> {
    if (!this.generation) return []
    return this.generation.list(target)
  }
  async cancelMessage(input: LocalCommitMessageRequest): Promise<LocalCommitMessageState> {
    if (!this.generation) throw new Error('提交信息生成不可用。')
    const pending = this.pendingGenerations.get(input.requestId)
    const original = pending?.target === JSON.stringify(input.target) ? pending : undefined
    original?.controller.abort()
    try {
      if (original) return { ...(await this.generation.read(input)), status: 'cancel-requested' }
      return await this.generation.cancel(input)
    } catch (error) {
      // Cancellation can precede summary collection/reservation. The original call retains the abort signal.
      if (!original) throw error
      return {
        requestId: input.requestId,
        status: 'cancel-requested',
        archived: null,
        credentialCleanupState: 'UNCONFIRMED'
      }
    }
  }

  async commit(input: LocalCommitRequest): Promise<LocalCommitResult> {
    const requestId = input.generationRequestId ?? randomUUID()
    const pending = !input.message.trim()
      ? { target: JSON.stringify(input.target), controller: new AbortController() }
      : undefined
    if (pending) {
      if (this.pendingGenerations.has(requestId))
        return { status: 'generation-failed', message: '本次生成已在执行，请查询原结果。' }
      this.pendingGenerations.set(requestId, pending)
    }
    try {
      return await this.performCommit(input, requestId, pending?.controller.signal)
    } finally {
      if (this.pendingGenerations.get(requestId) === pending)
        this.pendingGenerations.delete(requestId)
    }
  }

  private async performCommit(
    input: LocalCommitRequest,
    requestId: string,
    signal?: AbortSignal
  ): Promise<LocalCommitResult> {
    const { repository } = await this.localGit.resolveTrustedRepository(input.target)

    let message = input.message.trim()
    if (!message) {
      if (!this.generateMessage) {
        return {
          status: 'generation-failed',
          message: 'Commit message generation is unavailable.'
        }
      }

      try {
        if (signal?.aborted) throw new Error('已取消提交信息生成。')
        message = normalizeGeneratedCommitMessage(
          await this.generateMessage({
            target: input.target,
            requestId,
            repositoryRoot: repository.root,
            signal: signal!,
            changeSummary: await this.commitMessageSummary(repository)
          })
        )
      } catch (error) {
        return {
          status: 'generation-failed',
          message: error instanceof Error ? error.message : 'Unable to generate a commit message.'
        }
      }
    }

    if (signal?.aborted)
      return { status: 'generation-failed', message: '已取消提交信息生成，未执行提交。' }
    if (signal && this.pendingGenerations.get(requestId)?.controller.signal === signal)
      this.pendingGenerations.delete(requestId)

    if (input.includeUnstaged) {
      try {
        await runGit(repository, ['add', '--all'])
        repository.invalidateGitReadCachesForMutation()
        repository.invalidateUntrackedPathsCache()
      } catch (error) {
        return commitFailureResult(error)
      }
    }

    const stagedFiles = (
      await runGit(repository, ['diff', '--cached', '--name-only'])
    ).stdout.trim()
    if (!stagedFiles) return { status: 'nothing-to-commit' }

    try {
      await runGit(repository, ['commit', '-m', message])
      const commitSha = (await runGit(repository, ['rev-parse', 'HEAD'])).stdout.trim()
      repository.invalidateGitReadCachesForRepoChange('head')
      repository.invalidateGitReadCachesForRepoChange('index')
      repository.invalidateGitReadCachesForRepoChange('working-tree')
      repository.invalidateUntrackedPathsCache()
      return { status: 'success', commitSha }
    } catch (error) {
      return commitFailureResult(error)
    }
  }

  private async commitMessageSummary(repository: WorktreeRepository): Promise<string> {
    const [staged, unstaged, untracked] = await Promise.all([
      runGit(repository, ['diff', '--cached', '--stat']),
      runGit(repository, ['diff', '--stat']),
      runGit(repository, ['ls-files', '--others', '--exclude-standard'])
    ])
    const summary = [
      'Staged changes:',
      staged.stdout.trim() || '(none)',
      'Unstaged changes:',
      unstaged.stdout.trim() || '(none)',
      'Untracked files:',
      untracked.stdout.trim() || '(none)'
    ].join('\n')

    return summary.slice(0, 12_000)
  }
}

function commitFailureResult(error: unknown): LocalCommitResult {
  return {
    status: 'commit-failed',
    message: isGitCliError(error) ? `${error.stderr}\n${error.stdout}`.trim() : String(error)
  }
}

function normalizeGeneratedCommitMessage(value: string): string {
  const firstLine = value
    .trim()
    .replace(/^`+|`+$/gu, '')
    .split(/\r?\n/u, 1)[0]
    ?.trim()

  if (!firstLine) throw new Error('Commit message generation returned an empty response.')
  if (firstLine.length > LOCAL_GIT_COMMIT_MESSAGE_MAX_CHARACTERS) {
    throw new Error('Generated commit message is too long.')
  }
  return firstLine
}
