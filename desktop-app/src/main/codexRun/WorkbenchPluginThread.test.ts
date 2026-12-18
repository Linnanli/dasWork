import { describe, expect, it, vi } from 'vitest'
import { workbenchPluginThread } from '../../shared/pluginPages'
import type { HostCodexConnection } from './HostCodexConnection'
import type { NativePluginConnection } from './NativePluginPolicy'
import { WorkbenchPluginThread } from './WorkbenchPluginThread'

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Keep mock signatures inferred.
function harness(start?: () => Promise<unknown>) {
  const authority = new AbortController()
  const release = vi.fn(async () => undefined)
  const diagnostics = { physicalConnectionActive: true, generation: 1 }
  const listeners = new Set<() => void>()
  const request = vi.fn(async (method: string) => {
    if (method === 'config/read') return { config: {} }
    if (method === 'thread/start')
      return start ? start() : { thread: { id: 'host-' + diagnostics.generation, ephemeral: true } }
    if (method === 'thread/unsubscribe') return {}
    throw Error('unexpected method ' + method)
  })
  const client = {
    request,
    onTransportTermination: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  const acquireLease = vi.fn(async () => ({ client, release }))
  const host = { acquireLease, diagnostics: () => diagnostics } as unknown as HostCodexConnection
  const thread = new WorkbenchPluginThread(host, authority.signal)
  const acquire = (id: string = workbenchPluginThread): Promise<NativePluginConnection> =>
    thread.withPluginThread(id, async (connection) => connection)
  return { thread, acquire, acquireLease, authority, diagnostics, listeners, release, request }
}

describe('workbench plugin thread', () => {
  it('reuses a single account-owned MCP thread before the first conversation, without any turns', async () => {
    const { thread, acquire, acquireLease, request, release } = harness()
    await expect(acquire('chat')).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
    const [first, second] = await Promise.all([acquire(), acquire()])
    expect(first).toBe(second)
    expect(first.client.threadId).toBe('host-1')
    expect(first.allowFileWrite).toBe(false)
    expect(acquireLease).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('thread/start', {
      threadSource: 'mcp_extension_host',
      permissions: ':read-only',
      ephemeral: true
    })
    thread.dispose()
    thread.dispose()
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    expect(request).toHaveBeenCalledWith('thread/unsubscribe', { threadId: 'host-1' }, 2000)
    expect(request.mock.calls.map(([method]) => method)).toEqual([
      'config/read',
      'thread/start',
      'thread/unsubscribe'
    ])
  })

  it('retires a late thread/start after the account is revoked', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { acquire, authority, release, request } = harness(() => pending.promise)
    const running = acquire()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    authority.abort()
    pending.resolve({ thread: { id: 'late', ephemeral: true } })
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(request).toHaveBeenLastCalledWith('thread/unsubscribe', { threadId: 'late' }, 2000)
    expect(release).toHaveBeenCalledOnce()
    await expect(acquire()).rejects.toThrow('PLUGIN_THREAD_UNAVAILABLE')
  })

  it('drops pending results on disconnection and never unsubscribes on a replacement transport', async () => {
    const { thread, acquire, diagnostics, listeners, release, request } = harness()
    await acquire()
    const result = Promise.withResolvers<string>()
    const operation = vi.fn(() => result.promise)
    const running = thread.withPluginThread(workbenchPluginThread, operation)
    await vi.waitFor(() => expect(operation).toHaveBeenCalledOnce())
    diagnostics.generation++
    for (const listener of listeners) listener()
    result.resolve('stale')
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
    expect(listeners.size).toBe(0)
    expect(release).toHaveBeenCalledOnce()
    expect((await acquire()).client.threadId).toBe('host-2')
    expect(request.mock.calls.some(([method]) => method === 'thread/unsubscribe')).toBe(false)
    thread.dispose()
  })

  it('allows explicit retry after launch failure', async () => {
    const start = vi
      .fn()
      .mockRejectedValueOnce(Error('failed'))
      .mockResolvedValueOnce({
        thread: { id: 'retry', ephemeral: true }
      })
    const { thread, acquire, release } = harness(start)
    await expect(acquire()).rejects.toThrow('failed')
    expect(release).toHaveBeenCalledTimes(1)
    expect((await acquire()).client.threadId).toBe('retry')
    thread.dispose()
  })
})
