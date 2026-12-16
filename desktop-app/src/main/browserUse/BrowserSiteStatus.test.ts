import { afterEach, expect, it, vi } from 'vitest'
import { BrowserSiteStatus, configuredSiteStatus } from './BrowserSiteStatus'
afterEach(() => {
  vi.useRealTimers()
})

it('keys a 24 hour cache by host and usage, without exposing path or account state', async () => {
  vi.useFakeTimers()
  const lookup = vi.fn(() => Promise.resolve(true))
  const service = new BrowserSiteStatus(lookup)
  const url = 'https://private:secret@EXAMPLE.test.:8431/some/path?key=sensitive#note'
  for (const usage of ['tool', 'annotation'] as const) {
    const first = service.check(url, usage)
    expect(service.check('http://example.test/other', usage)).toBe(first)
    expect(await first).toBe('restricted')
    expect(await service.check(url, usage)).toBe('restricted')
  }
  expect(lookup).toHaveBeenCalledTimes(2)
  expect(lookup).toHaveBeenCalledWith('example.test', expect.any(AbortSignal))
  lookup.mockResolvedValue(false)
  const other = new BrowserSiteStatus(lookup)
  expect(await other.check(url, 'tool')).toBe('clear')
  vi.advanceTimersByTime(86400000)
  for (const usage of ['tool', 'annotation'] as const)
    expect(await service.check(url, usage)).toBe('clear')
  expect(lookup).toHaveBeenCalledTimes(5)
})

it.each(['tool', 'annotation'] as const)(
  'never caches %s failures or invalid decisions',
  async (usage) => {
    vi.useFakeTimers()
    const read = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('false')
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(false)
    const service = new BrowserSiteStatus(read)
    const check = (): ReturnType<typeof service.check> =>
      service.check('https://example.test/', usage)
    expect(await check()).toBe('unavailable')
    expect(await check()).toBe('unavailable')
    const pending = check()
    await vi.advanceTimersByTimeAsync(2500)
    expect(await pending).toBe('unavailable')
    expect(await check()).toBe('clear')
    expect(read).toHaveBeenCalledTimes(4)
  }
)

it('updates user restrictions immediately without overriding the mandatory list or stale cache', async () => {
  const local = new Set<string>()
  const status = configuredSiteStatus('mandatory.test', (host) => local.has(host))!
  for (const use of ['tool', 'annotation'] as const) {
    const url = 'https://docs.test:8020/page'
    expect(await status.check(url, use)).toBe('clear')
    local.add('docs.test')
    expect(await status.check(url, use)).toBe('restricted')
    local.clear()
    expect(await status.check(url, use)).toBe('clear')
    expect(await status.check('http://mandatory.test', use)).toBe('restricted')
  }
})

it('enables an offline host list only when configured and matches exact hosts', async () => {
  expect(configuredSiteStatus()).toBeUndefined()
  const service = configuredSiteStatus('blocked.test, SECOND.test')!
  expect(await service.check('https://second.test/some', 'annotation')).toBe('restricted')
  expect(await service.check('https://unblocked.test/', 'tool')).toBe('clear')
})
