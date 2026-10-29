import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticLaunchInbox } from './NativeDiagnosticLaunchInbox'

describe('untrusted native diagnostic launch navigation', () => {
  it('retains one operation for a cold renderer without starting any diagnostic', () => {
    const notify = vi.fn(),
      inbox = new NativeDiagnosticLaunchInbox(notify),
      operationId = randomUUID()
    expect(inbox.offer(`daswork://model-diagnostics/${operationId}`)).toBe(true)
    expect(notify).toHaveBeenCalledOnce()
    expect(inbox.take()).toEqual({ operationId })
    expect(inbox.take()).toBeNull()
  })
  it('does not replace the original pending operation with another external request', () => {
    const inbox = new NativeDiagnosticLaunchInbox(() => {}),
      original = randomUUID()
    expect(inbox.offer(`daswork://model-diagnostics/${original}`)).toBe(true)
    expect(inbox.offer(`daswork://model-diagnostics/${randomUUID()}`)).toBe(false)
    expect(inbox.take()).toEqual({ operationId: original })
  })
  it('rejects alternative origins, encoded paths, credentials, query strings and extra arguments', () => {
    const notify = vi.fn(),
      inbox = new NativeDiagnosticLaunchInbox(notify),
      operationId = randomUUID()
    for (const input of [
      null,
      {},
      `https://model-diagnostics/${operationId}`,
      `DASWORK://model-diagnostics/${operationId}`,
      `daswork://MODEL-DIAGNOSTICS/${operationId}`,
      `daswork://model-diagnostics/${operationId.toUpperCase()}`,
      `daswork://model-diagnostics/${operationId}/`,
      `daswork://model-diagnostics/${operationId}?apiKey=secret`,
      `daswork://model-diagnostics/${operationId}#start`,
      `daswork://user@model-diagnostics/${operationId}`,
      `daswork://model-diagnostics:443/${operationId}`,
      `daswork://model-diagnostics/../${operationId}`,
      `daswork://model-diagnostics/%2f${operationId}`,
      `daswork://model-diagnostics/${operationId}\n`,
      '--start',
      'x'.repeat(100_000)
    ])
      expect(inbox.offer(input)).toBe(false)
    expect(notify).not.toHaveBeenCalled()
    expect(inbox.take()).toBeNull()
  })
})
