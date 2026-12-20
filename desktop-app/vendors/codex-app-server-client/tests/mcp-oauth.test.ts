import { afterEach, expect, it, vi } from 'vitest'
import { createCodexContextCatalogClient } from '../src'

function fixture() {
  let notify!: (params: unknown) => void
  const remove = vi.fn()
  const release = vi.fn().mockResolvedValue(undefined)
  const request = vi
    .fn()
    .mockResolvedValue({ authorizationUrl: 'https://oauth.example/authorize?state=opaque' })
  const onNotification = vi.fn((method: string, handler: (params: unknown) => void) => {
    expect(method).toBe('mcpServer/oauthLogin/completed')
    notify = handler
    return remove
  })
  const catalog = createCodexContextCatalogClient({
    acquireClient: vi.fn().mockResolvedValue({ client: { request, onNotification }, release })
  })
  return {
    request,
    release,
    remove,
    onNotification,
    catalog,
    input: { name: 'figma', openAuthorization: vi.fn(() => Promise.resolve()) },
    notify: (params: unknown) => notify(params)
  }
}

afterEach(() => {
  vi.useRealTimers()
})

it('subscribes before opening a direct OAuth URL and reloads only the matching workbench service', async () => {
  const f = fixture()
  const login = f.catalog.loginMcpServer(f.input)
  await vi.waitFor(() =>
    expect(f.input.openAuthorization).toHaveBeenCalledWith(
      'https://oauth.example/authorize?state=opaque'
    )
  )
  expect(f.onNotification).toHaveBeenCalledBefore(f.request)
  expect(f.request).toHaveBeenCalledWith('mcpServer/oauth/login', { name: 'figma' })
  f.notify({ name: 'github', threadId: null, success: true })
  f.notify({ name: 'figma', threadId: 'chat', success: true })
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('pending')
  expect(f.release).not.toHaveBeenCalled()
  f.notify({ name: 'figma', threadId: null, success: true })
  await expect(login).resolves.toBe('connected')
  expect(f.request).toHaveBeenLastCalledWith('config/mcpServer/reload')
  expect(f.release).toHaveBeenCalledOnce()
  expect(f.remove).toHaveBeenCalledOnce()
})

it('retains the reservation after UI cancellation and sanitizes native authorization errors', async () => {
  const f = fixture()
  const controller = new AbortController()
  const login = f.catalog.loginMcpServer(f.input, { signal: controller.signal })
  await vi.waitFor(() => expect(f.input.openAuthorization).toHaveBeenCalledOnce())
  controller.abort()
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('pending')
  f.notify({ name: 'figma', threadId: null, success: false, error: 'secret' })
  await expect(login).resolves.toBe('failed')
  expect(f.request).toHaveBeenCalledOnce()
  expect(f.remove).toHaveBeenCalledOnce()
  f.request.mockRejectedValueOnce(new Error('secret'))
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('unavailable')
  expect(f.remove).toHaveBeenCalledTimes(2)
})

it('reports a failed browser launch immediately but drains the old callback before a retry', async () => {
  const f = fixture()
  f.input.openAuthorization.mockRejectedValueOnce(new Error('private browser error'))
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('unavailable')
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('pending')
  expect(f.request).toHaveBeenCalledOnce()
  expect(f.release).not.toHaveBeenCalled()
  expect(f.remove).not.toHaveBeenCalled()

  f.notify({ name: 'figma', threadId: null, success: false })
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledOnce())
  expect(f.remove).toHaveBeenCalledOnce()
  const retry = f.catalog.loginMcpServer(f.input)
  await vi.waitFor(() => expect(f.input.openAuthorization).toHaveBeenCalledTimes(2))
  f.notify({ name: 'figma', threadId: null, success: true })
  await expect(retry).resolves.toBe('connected')
})

it('expires a reservation even when opening the browser fails and no callback arrives', async () => {
  vi.useFakeTimers()
  const f = fixture()
  f.input.openAuthorization.mockRejectedValueOnce(new Error('browser unavailable'))
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('unavailable')
  await vi.advanceTimersByTimeAsync(300_000)
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('pending')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(f.remove).toHaveBeenCalledOnce()
  expect(f.release).toHaveBeenCalledOnce()
  f.request.mockRejectedValueOnce(new Error('offline'))
  await expect(f.catalog.loginMcpServer(f.input)).resolves.toBe('unavailable')
})

it('releases the shared connection when the native login deadline passes', async () => {
  vi.useFakeTimers()
  const f = fixture()
  const login = f.catalog.loginMcpServer(f.input)
  await vi.advanceTimersByTimeAsync(320_000)
  await expect(login).resolves.toBe('timeout')
  expect(f.remove).toHaveBeenCalledOnce()
  expect(f.release).toHaveBeenCalledOnce()
})
