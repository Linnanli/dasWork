import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it } from 'vitest'
import { browserOperation } from '../../../vendors/browser-use'
import { matchesURL, observeNavigation } from '../../../vendors/browser-use/navigation'

describe('navigation attached to one browser action', () => {
  const root = { id: 'top', loaderId: 'initial', url: 'https://test.invalid/' }

  it('matches URL globs by segment and treats regular expression characters literally', () => {
    const detail = root.url + 'catalog/2/a.+?color=blue#new'
    expect(matchesURL(detail, '**/a.+?color=*#new')).toBe(true)
    expect(matchesURL(detail, root.url + '*/a.+?color=*#new')).toBe(false)
    expect(matchesURL(detail, root.url + 'catalog/*/a.+?color=*#new')).toBe(true)
    expect(matchesURL(detail, '**/a.+*#old')).toBe(false)
    expect(matchesURL(root.url, root.url + '*')).toBe(true)
    expect(matchesURL(root.url, 'test.invalid')).toBe(false)
  })

  it('rejects an inert or ambiguous navigation trigger and mixed wait conditions', () => {
    for (const op of [
      { action: 'read', locator: { css: 'a' }, expectNavigation: {} },
      { action: 'keypress', key: 'Enter', expectNavigation: { waitUntil: 'commit' } },
      { action: 'click', ref: 'e4', expectNavigation: { url: '*'.repeat(30) } },
      { action: 'wait', url: root.url, delayMs: 30 },
      { action: 'pressSequentially', text: 'no target' }
    ])
      expect(browserOperation.safeParse(op).success).toBe(false)
  })

  it.each(['cancel', 'detach', 'load'])(
    'isolates loaders, frames and sessions before %s',
    async (end) => {
      const stop = new AbortController()
      const cdp = new EventEmitter()
      const contents = { debugger: cdp, getURL: () => root.url } as WebContents
      const target = { ...root, url: root.url + 'new', loaderId: 'next' }
      const wait = observeNavigation(
        contents,
        root,
        { url: target.url, waitUntil: 'load' },
        Date.now() + 2_000,
        stop.signal
      )
      const emit = (loaderId: string, frameId = root.id, session?: string): void => {
        cdp.emit('message', {}, 'Page.lifecycleEvent', { frameId, loaderId, name: 'load' }, session)
      }
      try {
        cdp.emit('message', {}, 'Page.frameNavigated', {
          frame: { ...target, parentId: root.id, id: 'child' }
        })
        emit('next', 'child')
        cdp.emit('message', {}, 'Page.frameNavigated', { frame: target })
        emit('initial')
        emit('next', 'child')
        emit('next', root.id, 'another-session')
        if (end === 'cancel') {
          stop.abort()
          await expect(wait.wait()).rejects.toThrow('cancelled')
        } else if (end === 'detach') {
          cdp.emit('detach')
          await expect(wait.wait()).rejects.toThrow('browser_unavailable')
        } else {
          emit('next')
          await expect(wait.wait()).resolves.toBeUndefined()
        }
      } finally {
        wait.dispose()
      }
      expect(cdp.eventNames()).toHaveLength(0)
    }
  )
})
