import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  ManagedGitCommitMessageService,
  normalizeCommitSubject
} from './ManagedGitCommitMessageService'
import type { TaskService } from '../taskExecution/TaskService'
import type { LocalGitService } from './LocalGitService'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Keep the isolated fixture's mock signatures inferred. */

function fixture() {
  const selection = {
    modelId: '1',
    revision: '1',
    priceRevision: '1',
    policyEpoch: '1',
    catalogVersion: '1',
    capabilityDigest: 'a'.repeat(64)
  }
  const tasks = {
    startGitCommitMessage: vi
      .fn<TaskService['startGitCommitMessage']>()
      .mockImplementation(async (raw, _binding, chunk, reserved) => {
        const snapshot = { requestId: raw.requestId, phase: 'COMPLETED', stop: null } as never
        reserved(snapshot, true)
        chunk({ type: 'text-delta', id: 'subject', delta: 'Update commit generation' })
        return snapshot
      }),
    finishGitCommitMessage: vi.fn().mockResolvedValue(undefined),
    stopGitCommitMessage: vi.fn().mockResolvedValue({}),
    readGitCommitMessage: vi.fn().mockResolvedValue({
      snapshot: { phase: 'COMPLETED', stop: null },
      text: 'Update commit generation',
      archived: true,
      credentialCleanupState: 'CONFIRMED'
    }),
    listGitCommitMessages: vi.fn().mockResolvedValue([])
  }
  const catalog = {
    currentGenerationSelection: vi
      .fn<() => Promise<typeof selection | null>>()
      .mockResolvedValue(selection)
  }
  const git = {
    resolveTrustedRepository: vi.fn().mockResolvedValue({ repository: { root: '/trusted/repo' } })
  }
  const service = new ManagedGitCommitMessageService(
    tasks as unknown as TaskService,
    catalog,
    git as unknown as LocalGitService
  )
  const controller = new AbortController()
  const input = {
    requestId: randomUUID(),
    target: {
      conversationId: 'git-conversation',
      hostId: 'local',
      cwd: '/trusted/repo',
      gitRoot: '/trusted/repo'
    },
    repositoryRoot: '/trusted/repo',
    changeSummary: 'file.ts | 2 +-',
    signal: controller.signal
  }
  return { service, tasks, catalog, git, controller, input }
}

describe('managed Git commit message adapter', () => {
  it('binds the authorized model and bounded summary to one existing workflow and finishes before returning', async () => {
    const f = fixture()
    f.input.changeSummary = 'x'.repeat(20_000)
    expect(await f.service.generate(f.input)).toBe('Update commit generation')
    const [request, binding] = f.tasks.startGitCommitMessage.mock.calls[0]
    expect(request.requestId).toBe(f.input.requestId)
    expect(request.text).not.toContain('x'.repeat(12_001))
    expect(binding).toEqual({
      repositoryHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      selection: await f.catalog.currentGenerationSelection()
    })
    expect(f.tasks.finishGitCommitMessage).toHaveBeenCalledWith(
      f.input.requestId,
      binding.repositoryHash
    )
  })
  it('never starts an unqualified or already cancelled generation', async () => {
    const f = fixture()
    f.catalog.currentGenerationSelection.mockResolvedValueOnce(null)
    await expect(f.service.generate(f.input)).rejects.toThrow('获准')
    f.controller.abort()
    await expect(f.service.generate(f.input)).rejects.toThrow('取消')
    expect(f.tasks.startGitCommitMessage).not.toHaveBeenCalled()
  })
  it('does not treat an original replay as permission to commit again', async () => {
    const f = fixture()
    f.tasks.startGitCommitMessage.mockImplementationOnce(
      async (raw, _binding, _chunk, reserved) => {
        const snapshot = { requestId: raw.requestId, phase: 'COMPLETED', stop: null } as never
        reserved(snapshot, false)
        return snapshot
      }
    )
    await expect(f.service.generate(f.input)).rejects.toThrow('不会重复生成或提交')
    expect(f.tasks.finishGitCommitMessage).not.toHaveBeenCalled()
  })
  it('does not return a usable subject when cancellation races finalization', async () => {
    const f = fixture()
    let release!: () => void
    const finalization = new Promise<void>((resolve) => {
      release = resolve
    })
    f.tasks.finishGitCommitMessage.mockReturnValueOnce(finalization)
    const generating = f.service.generate(f.input)
    await vi.waitFor(() => expect(f.tasks.finishGitCommitMessage).toHaveBeenCalled())
    f.controller.abort()
    release()
    await expect(generating).rejects.toThrow('取消')
    expect(f.tasks.stopGitCommitMessage).toHaveBeenCalled()
  })
  it('returns UNKNOWN rather than using partial output after loss', async () => {
    const f = fixture()
    f.tasks.startGitCommitMessage.mockImplementationOnce(async (raw, _binding, chunk, reserved) => {
      const snapshot = { requestId: raw.requestId, phase: 'UNKNOWN', stop: null } as never
      reserved(snapshot, true)
      chunk({ type: 'text-delta', id: 'subject', delta: 'Partial subject' })
      return snapshot
    })
    await expect(f.service.generate(f.input)).rejects.toThrow('查询原任务')
    expect(f.tasks.startGitCommitMessage).toHaveBeenCalledTimes(1)
  })
  it('reads and lists original results without a generation or finalization effect', async () => {
    const f = fixture()
    const query = { requestId: f.input.requestId, target: f.input.target }
    expect(await f.service.read(query)).toEqual({
      requestId: query.requestId,
      status: 'generated',
      message: 'Update commit generation',
      archived: true,
      credentialCleanupState: 'CONFIRMED'
    })
    await f.service.read(query)
    await f.service.list(query.target)
    expect(f.tasks.startGitCommitMessage).not.toHaveBeenCalled()
    expect(f.tasks.finishGitCommitMessage).not.toHaveBeenCalled()
  })
  it('rejects empty and oversized results at the output boundary', () => {
    expect(() => normalizeCommitSubject(' ')).toThrow()
    expect(() => normalizeCommitSubject('x'.repeat(73))).toThrow()
    expect(normalizeCommitSubject('`Update feature`\nExtra explanation')).toBe('Update feature')
  })
})
