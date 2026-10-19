import { randomUUID } from 'node:crypto'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { enterpriseTaskChannels } from '../../shared/enterpriseTaskApi'
import type { EnterpriseTaskService } from './EnterpriseTaskService'
import { registerEnterpriseTaskIpc } from './registerEnterpriseTaskIpc'

function setup(): {
  handlers: Map<string, (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>>
  event: IpcMainInvokeEvent
  execute: ReturnType<typeof vi.fn>
  dispose(): void
} {
  const handlers = new Map<
    string,
    (event: IpcMainInvokeEvent, payload: unknown) => Promise<unknown>
  >()
  const frame = { url: 'app://-/index.html' },
    sender = { mainFrame: frame, isDestroyed: () => false }
  const event = { sender, senderFrame: frame } as unknown as IpcMainInvokeEvent
  const execute = vi.fn().mockResolvedValue({ ok: true, tasks: [] })
  const registration = registerEnterpriseTaskIpc({
    ipcMain: {
      handle: (channel, handler) => {
        handlers.set(channel, handler)
      },
      removeHandler: (channel) => {
        handlers.delete(channel)
      }
    },
    service: { execute } as unknown as EnterpriseTaskService,
    windowForSender: () =>
      ({ webContents: sender, isDestroyed: () => false }) as unknown as BrowserWindow
  })
  return { handlers, event, execute, dispose: registration.dispose }
}
describe('task IPC whitelist', () => {
  it('whitelists only local original cleanup metadata from the main frame', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.cleanupCredential)!
    const input = {
      requestId: randomUUID(),
      clientTaskId: randomUUID(),
      credentialRequestId: randomUUID()
    }
    for (const extra of [
      { credentialId: randomUUID() },
      { executionInstanceId: randomUUID() },
      { key: 'private' }
    ])
      expect(await invoke(f.event, { ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(f.execute).not.toHaveBeenCalled()
    await invoke(f.event, input)
    expect(f.execute).toHaveBeenLastCalledWith('cleanupCredential', input)
    await expect(
      invoke(
        { ...f.event, senderFrame: { url: 'app://-/index.html' } } as unknown as IpcMainInvokeEvent,
        input
      )
    ).rejects.toThrow()
    const status = f.handlers.get(enterpriseTaskChannels.credentialCleanupStatus)!
    await status(f.event, { requestId: input.requestId, clientTaskId: input.clientTaskId })
    expect(f.execute).toHaveBeenLastCalledWith('credentialCleanupStatus', {
      requestId: input.requestId,
      clientTaskId: input.clientTaskId
    })
    f.dispose()
    expect(f.handlers.size).toBe(0)
  })
  it('recovers only original credential metadata and has no material claim handler', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.credentialStatus)!,
      input = { requestId: randomUUID(), clientTaskId: randomUUID() }
    expect([...f.handlers.keys()].some((channel) => channel.includes('claim'))).toBe(false)
    for (const extra of [
      { key: 'private' },
      { action: 'CLAIM' },
      { executionInstanceId: randomUUID() }
    ])
      expect(await invoke(f.event, { ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(f.execute).not.toHaveBeenCalled()
    await invoke(f.event, input)
    expect(f.execute).toHaveBeenCalledWith('credentialStatus', input)
    f.execute.mockResolvedValueOnce({
      ok: true,
      tasks: [],
      credentialControl: {
        operationId: input.requestId,
        state: 'ACCEPTED',
        materialState: 'CONSUMED',
        key: 'private',
        executionAuthorized: false
      }
    })
    await expect(invoke(f.event, input)).rejects.toThrow()
  })
  it('accepts only credential request and local task ids, then strips no secrets from a malformed result', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.issueCredential)!,
      input = { requestId: randomUUID(), clientTaskId: randomUUID() }
    for (const extra of [
      { preparationOperationId: randomUUID() },
      { action: 'CLAIM' },
      { key: 'private' },
      { expectedVersion: '2' }
    ])
      expect(await invoke(f.event, { ...input, ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(f.execute).not.toHaveBeenCalled()
    f.execute.mockResolvedValueOnce({
      ok: true,
      tasks: [],
      credentialControl: {
        operationId: input.requestId,
        state: 'ACCEPTED',
        executionAuthorized: false
      }
    })
    expect(await invoke(f.event, input)).toMatchObject({
      ok: true,
      credentialControl: { executionAuthorized: false }
    })
    expect(f.execute).toHaveBeenCalledWith('issueCredential', input)
    f.execute.mockResolvedValueOnce({
      ok: true,
      tasks: [],
      credentialControl: {
        operationId: input.requestId,
        state: 'ACCEPTED',
        key: 'private',
        executionAuthorized: false
      }
    })
    await expect(invoke(f.event, input)).rejects.toThrow()
  })
  it('registers and disposes only metadata routes', () => {
    const f = setup()
    expect([...f.handlers.keys()]).toEqual(Object.values(enterpriseTaskChannels))
    f.dispose()
    expect(f.handlers.size).toBe(0)
  })
  it('rejects external frames, subframes and other window senders before authority calls', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.list)!
    for (const event of [
      { ...f.event, senderFrame: { url: 'https://external.test' } },
      { ...f.event, senderFrame: { url: 'app://-/index.html' } },
      { ...f.event, sender: { ...f.event.sender } }
    ])
      await expect(invoke(event as IpcMainInvokeEvent, {})).rejects.toThrow('主窗口')
    expect(f.execute).not.toHaveBeenCalled()
  })
  it('rejects credentials, paths and native ids before any task is started', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.create)!
    for (const extra of [
      { token: 'private' },
      { cwd: '/private' },
      { nativeThreadId: randomUUID() }
    ])
      expect(await invoke(f.event, { requestId: randomUUID(), ...extra })).toEqual({
        ok: false,
        code: 'INVALID_REQUEST'
      })
    expect(f.execute).not.toHaveBeenCalled()
  })
  it('rejects an unexpected secret in a Main result', async () => {
    const f = setup()
    f.execute.mockResolvedValueOnce({ ok: true, tasks: [], key: 'private' })
    await expect(f.handlers.get(enterpriseTaskChannels.list)!(f.event, {})).rejects.toThrow()
  })
  it('rejects renderer supplied preparation authority before calling Main', async () => {
    const f = setup(),
      invoke = f.handlers.get(enterpriseTaskChannels.prepare)!
    for (const extra of [
      { modelId: '1' },
      { expectedVersion: '1' },
      { executionInstanceId: randomUUID() },
      { signature: 'private' }
    ])
      expect(
        await invoke(f.event, { requestId: randomUUID(), clientTaskId: randomUUID(), ...extra })
      ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(f.execute).not.toHaveBeenCalled()
  })
})
