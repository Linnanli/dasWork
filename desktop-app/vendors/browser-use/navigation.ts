import type { WebContents } from 'electron'
import { BrowserOperationError, type Operation } from './operation'

// No regular expressions supplied by the caller. Each wildcard walks the
// address once, including for globs with adjacent or repeated wildcards.
export function matchesURL(url: string, pattern: string): boolean {
  if (!pattern.includes('*')) return url === pattern
  if (url.length > 32768) return false
  const matched = new Uint8Array(url.length + 1)
  matched[0] = 1
  for (const token of pattern.split(/(\*\*?)/u)) {
    if (!token) continue
    if (token === '*' || token === '**') {
      for (let i = 1; i <= url.length; i++)
        if (matched[i - 1] && (token === '**' || url[i - 1] !== '/')) matched[i] = 1
    } else {
      for (let i = url.length; i >= 0; i--) {
        const start = i - token.length
        matched[i] = start >= 0 && matched[start] && url.startsWith(token, start) ? 1 : 0
      }
    }
  }
  return matched[url.length] === 1
}

type Frame = { id: string; loaderId: string; url: string; urlFragment?: string; parentId?: string }
type Event = { frame?: Frame; frameId?: string; loaderId?: string; url?: string; name?: string }

// Install before Page.setLifecycleEventsEnabled, which also reports milestones
// of the current document. Only the root loader can satisfy the wait.
export function observeNavigation(
  contents: WebContents,
  frame: Frame,
  expected: NonNullable<Operation['expectNavigation']>,
  deadline: number,
  signal: AbortSignal
): { wait(): Promise<void>; dispose(): void } {
  const cdp = contents.debugger
  const result = Promise.withResolvers<string>()
  const state = expected.waitUntil ?? (expected.url ? 'commit' : 'load')
  let url = contents.getURL()
  let ready = state === 'commit'
  const check = (): void => {
    if (ready && (!expected.url || matchesURL(url, expected.url))) result.resolve('')
  }
  const observe = (_event: unknown, method: string, data: Event, session?: string): void => {
    if (session) return
    if (method === 'Page.frameNavigated' && data.frame && !data.frame.parentId) {
      frame = data.frame
      url = frame.url + (frame.urlFragment ?? '')
      ready = state === 'commit'
    } else if (method === 'Page.navigatedWithinDocument' && data.frameId === frame.id && data.url) {
      url = data.url
    } else if (
      method === 'Page.lifecycleEvent' &&
      data.frameId === frame.id &&
      data.loaderId === frame.loaderId &&
      (data.name?.toLowerCase() === state || (state === 'domcontentloaded' && data.name === 'load'))
    )
      ready = true
    else return
    check()
  }
  const detach = (): void => result.resolve('browser_unavailable')
  const abort = (): void => result.resolve('cancelled')
  const timer = setTimeout(
    () => result.resolve('navigation_timeout'),
    Math.max(0, deadline - Date.now())
  )
  cdp.on('message', observe)
  cdp.once('detach', detach)
  signal.addEventListener('abort', abort, { once: true })
  check()
  return {
    async wait() {
      const reason = await result.promise
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (reason)
        throw new BrowserOperationError(reason + ': check the tab. Do not repeat the action.')
    },
    dispose() {
      clearTimeout(timer)
      cdp.off('message', observe)
      cdp.off('detach', detach)
      signal.removeEventListener('abort', abort)
    }
  }
}
