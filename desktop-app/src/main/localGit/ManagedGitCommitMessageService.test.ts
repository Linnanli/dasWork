import { randomUUID } from 'node:crypto'
import type { TaskService } from '../taskExecution/TaskService'
import { describe, expect, it, vi } from 'vitest'
import {
  ManagedGitCommitMessageService,
  normalizeCommitSubject
} from './ManagedGitCommitMessageService'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated fixture signatures stay inferred. */
function fixture() {
  const runtime = {
    generateTextOnce: vi
      .fn<TaskService['generateTextOnce']>()
      .mockResolvedValue('Update commit generation')
  }
  const service = new ManagedGitCommitMessageService(runtime)
  const controller = new AbortController()
  const input = {
    requestId: randomUUID(),
    target: { conversationId: 'git', hostId: 'local', cwd: '/repo', gitRoot: '/repo' },
    repositoryRoot: '/repo',
    changeSummary: 'file.ts | 2 +-',
    signal: controller.signal
  }
  return { service, runtime, controller, input }
}

describe('one-shot Git commit message adapter', () => {
  it('supplies a bounded prompt to one Main execution without history or recovery', async () => {
    const f = fixture()
    f.input.changeSummary = 'x'.repeat(20_000)
    expect(await f.service.generate(f.input)).toBe('Update commit generation')
    expect(f.runtime.generateTextOnce).toHaveBeenCalledOnce()
    expect(f.runtime.generateTextOnce).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: f.input.requestId,
        signal: f.input.signal
      })
    )
    expect(f.runtime.generateTextOnce.mock.calls[0][0].text).not.toContain('x'.repeat(12_001))
    for (const method of ['read', 'list', 'cancel']) expect(f.service).not.toHaveProperty(method)
  })
  it('does not send an already cancelled operation or accept a late result', async () => {
    const f = fixture()
    f.controller.abort()
    await expect(f.service.generate(f.input)).rejects.toThrow()
    expect(f.runtime.generateTextOnce).not.toHaveBeenCalled()
    const late = fixture()
    late.runtime.generateTextOnce.mockImplementation(async () => {
      late.controller.abort()
      return 'Late result'
    })
    await expect(late.service.generate(late.input)).rejects.toThrow()
  })
  it('does not retry a rejected runtime operation', async () => {
    const f = fixture()
    f.runtime.generateTextOnce.mockRejectedValue(new Error('rejected'))
    await expect(f.service.generate(f.input)).rejects.toThrow('rejected')
    expect(f.runtime.generateTextOnce).toHaveBeenCalledOnce()
  })
  it('rejects empty and oversized results at the output boundary', () => {
    expect(() => normalizeCommitSubject(' ')).toThrow()
    expect(() => normalizeCommitSubject('x'.repeat(73))).toThrow()
    expect(normalizeCommitSubject('`Update feature`\nExtra explanation')).toBe('Update feature')
  })
})
