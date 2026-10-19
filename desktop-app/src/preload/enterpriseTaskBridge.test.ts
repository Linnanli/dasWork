import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createEnterpriseTaskBridge } from './enterpriseTaskBridge'

describe('enterprise task bridge', () => {
  it('permits fixed original cleanup and metadata status while rejecting material and execution inputs', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, tasks: [] }),
      bridge = createEnterpriseTaskBridge(invoke)
    const input = {
      requestId: randomUUID(),
      clientTaskId: randomUUID(),
      credentialRequestId: randomUUID()
    }
    for (const extra of [
      { credentialId: randomUUID() },
      { deliveryId: randomUUID() },
      { key: 'private' },
      { sessionRef: randomUUID() },
      { action: 'CLAIM' }
    ])
      expect(await bridge.cleanupCredential({ ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(invoke).not.toHaveBeenCalled()
    await bridge.cleanupCredential(input)
    expect(invoke).toHaveBeenLastCalledWith('enterprise-task:cleanup-credential', input)
    const status = { requestId: input.requestId, clientTaskId: input.clientTaskId }
    await bridge.credentialCleanupStatus(status)
    expect(invoke).toHaveBeenLastCalledWith('enterprise-task:credential-cleanup-status', status)
    for (const changed of [
      { gatewayCleanupState: 'ADOPTED' },
      { executionAuthorized: true },
      { key: 'private' }
    ]) {
      invoke.mockResolvedValueOnce({
        ok: true,
        tasks: [],
        credentialCleanupControl: {
          operationId: input.requestId,
          state: 'ACCEPTED',
          gatewayCleanupState: 'PENDING',
          executionAuthorized: false,
          ...changed
        }
      })
      expect(await bridge.credentialCleanupStatus(status)).toEqual({
        ok: false,
        code: 'NATIVE_UNAVAILABLE'
      })
    }
  })
  it('only sends whitelisted task metadata operations', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, tasks: [] })
    const bridge = createEnterpriseTaskBridge(invoke),
      requestId = randomUUID(),
      clientTaskId = randomUUID()
    expect(await bridge.create({ requestId })).toEqual({ ok: true, tasks: [] })
    await bridge.list()
    await bridge.read({ clientTaskId })
    await bridge.prepare({ requestId, clientTaskId })
    await bridge.issueCredential({ requestId, clientTaskId })
    await bridge.credentialStatus({ requestId, clientTaskId })
    expect(invoke.mock.calls).toEqual([
      ['enterprise-task:create', { requestId }],
      ['enterprise-task:list', {}],
      ['enterprise-task:read', { clientTaskId }],
      ['enterprise-task:prepare', { requestId, clientTaskId }],
      ['enterprise-task:issue-credential', { requestId, clientTaskId }],
      ['enterprise-task:credential-status', { requestId, clientTaskId }]
    ])
  })
  it('permits only finite credential metadata recovery and never exposes a claim route', async () => {
    const input = { requestId: randomUUID(), clientTaskId: randomUUID() },
      invoke = vi.fn(),
      bridge = createEnterpriseTaskBridge(invoke)
    expect(Object.keys(bridge)).not.toContain('claimCredential')
    for (const extra of [
      { action: 'CLAIM' },
      { sessionRef: randomUUID() },
      { key: 'private' },
      { nativeThreadId: randomUUID() }
    ])
      expect(await bridge.credentialStatus({ ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(invoke).not.toHaveBeenCalled()
    invoke.mockResolvedValue({
      ok: true,
      tasks: [],
      credentialControl: {
        operationId: input.requestId,
        state: 'ACCEPTED',
        materialState: 'CLEANUP_REQUIRED',
        executionAuthorized: false
      }
    })
    expect(await bridge.credentialStatus(input)).toMatchObject({
      ok: true,
      credentialControl: { materialState: 'CLEANUP_REQUIRED', executionAuthorized: false }
    })
    expect(invoke).toHaveBeenCalledWith('enterprise-task:credential-status', input)
    for (const extra of [
      { key: 'private' },
      { materialState: 'ADOPTED' },
      { executionAuthorized: true }
    ]) {
      invoke.mockResolvedValueOnce({
        ok: true,
        tasks: [],
        credentialControl: {
          operationId: input.requestId,
          state: 'ACCEPTED',
          materialState: 'CONSUMED',
          executionAuthorized: false,
          ...extra
        }
      })
      expect(await bridge.credentialStatus(input)).toEqual({
        ok: false,
        code: 'NATIVE_UNAVAILABLE'
      })
    }
  })
  it('rejects issue authority injection and Key material while permitting only finite sanitized credential control', async () => {
    const input = { requestId: randomUUID(), clientTaskId: randomUUID() },
      invoke = vi.fn(),
      bridge = createEnterpriseTaskBridge(invoke),
      control = { operationId: input.requestId, state: 'ACCEPTED', executionAuthorized: false }
    for (const extra of [
      { preparationOperationId: randomUUID() },
      { action: 'CLAIM' },
      { expectedVersion: '2' },
      { signature: 'private' },
      { key: 'private' }
    ])
      expect(await bridge.issueCredential({ ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(invoke).not.toHaveBeenCalled()
    invoke.mockResolvedValue({ ok: true, tasks: [], credentialControl: control })
    expect(await bridge.issueCredential(input)).toEqual({
      ok: true,
      tasks: [],
      credentialControl: control
    })
    for (const extra of [
      { key: 'private' },
      { credential: { state: 'ACTIVE' } },
      { executionAuthorized: true }
    ]) {
      invoke.mockResolvedValueOnce({
        ok: true,
        tasks: [],
        credentialControl: { ...control, ...extra }
      })
      expect(await bridge.issueCredential(input)).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    }
  })
  it('rejects injected native ids, credentials, raw RPC and paths before IPC', async () => {
    const invoke = vi.fn(),
      bridge = createEnterpriseTaskBridge(invoke)
    for (const extra of [
      { nativeThreadId: randomUUID() },
      { token: 'must-not-cross' },
      { method: 'turn/start' },
      { cwd: '/private' }
    ]) {
      expect(await bridge.create({ requestId: randomUUID(), ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    }
    expect(invoke).not.toHaveBeenCalled()
  })
  it('rejects privileged response fields and execution permission', async () => {
    const task = {
      clientTaskId: randomUUID(),
      taskId: randomUUID(),
      nativeThreadId: randomUUID(),
      registration: 'REGISTERED',
      nativeHistory: 'UNCHECKED',
      runtimeQualified: false
    }
    const invoke = vi.fn(),
      bridge = createEnterpriseTaskBridge(invoke)
    for (const entry of [
      { ...task, token: 'must-not-cross' },
      { ...task, runtimeQualified: true }
    ]) {
      invoke.mockResolvedValueOnce({ ok: true, tasks: [entry] })
      expect(await bridge.list()).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    }
  })
  it('permits only a sanitized refusal and denies privileged preparation input or result', async () => {
    const requestId = randomUUID(),
      clientTaskId = randomUUID()
    const control = {
      operationId: requestId,
      state: 'REJECTED',
      reasonCode: 'RUNTIME_NOT_QUALIFIED',
      executionAuthorized: false
    }
    const invoke = vi.fn().mockResolvedValue({ ok: true, tasks: [], generationControl: control }),
      bridge = createEnterpriseTaskBridge(invoke)
    expect(await bridge.prepare({ requestId, clientTaskId })).toEqual({
      ok: true,
      tasks: [],
      generationControl: control
    })
    for (const extra of [
      { modelId: '1' },
      { expectedVersion: '1' },
      { nativeThreadId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { signature: 'private' }
    ])
      expect(await bridge.prepare({ requestId, clientTaskId, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    for (const extra of [
      { executionAuthorized: true },
      { sessionRef: randomUUID() },
      { credential: 'private' }
    ]) {
      invoke.mockResolvedValueOnce({
        ok: true,
        tasks: [],
        generationControl: { ...control, ...extra }
      })
      expect(await bridge.prepare({ requestId, clientTaskId })).toEqual({
        ok: false,
        code: 'NATIVE_UNAVAILABLE'
      })
    }
  })
})
