import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { BrowserDiagnostics } from './BrowserDiagnostics'

const read = { action: 'cdp', method: 'readEvents' } as const

function fixture(): {
  diagnostics: BrowserDiagnostics
  events: EventEmitter & { detach: ReturnType<typeof vi.fn> }
  controller: AbortController
} {
  const events = Object.assign(new EventEmitter(), {
    isAttached: () => true,
    detach: vi.fn()
  })
  const contents = { debugger: events, isDestroyed: () => false } as unknown as WebContents
  const diagnostics = new BrowserDiagnostics()
  diagnostics.listen(contents)
  diagnostics.listen(contents)
  return { diagnostics, events, controller: new AbortController() }
}

describe('controlled debugger event stream', () => {
  it('filters before paging, marks cursor loss and discards unapproved fields and sessions', async () => {
    const { diagnostics, events, controller } = fixture()
    const { signal } = controller
    events.emit('message', {}, 'Network.requestWillBeSent', { url: 'private' })
    events.emit('message', {}, 'Page.loadEventFired', {}, 'child')
    for (let i = 0; i < 1002; ++i)
      events.emit('message', {}, i % 2 ? 'Page.loadEventFired' : 'Page.frameResized', {
        timestamp: i,
        title: 'private'
      })
    const first = JSON.parse(
      await diagnostics.read(
        {
          ...read,
          limit: 1,
          afterSequence: 0,
          methods: ['Page.loadEventFired']
        },
        signal
      )
    )
    expect(first).toEqual({
      events: [{ method: 'Page.loadEventFired', params: { timestamp: 3 }, sequence: 4 }],
      cursor: 4,
      hasMore: true,
      truncated: true
    })
    const rest = JSON.parse(
      await diagnostics.read({ ...read, afterSequence: first.cursor }, signal)
    )
    expect(rest).toMatchObject({ cursor: 1002, truncated: false, hasMore: false })
    expect(rest.events).toHaveLength(998)
    diagnostics.reset()
    expect(events.detach).toHaveBeenCalledOnce()
    expect(events.listenerCount('message')).toBe(0)
    expect(events.listenerCount('detach')).toBe(0)
    expect(JSON.parse(await diagnostics.read(read, signal))).toMatchObject({
      cursor: 0,
      events: []
    })
  })

  it('wakes on cancellation and does not detach a new debugger after losing the original one', async () => {
    const { diagnostics, events, controller } = fixture()
    const waiting = diagnostics.read({ ...read, timeoutMs: 25000 }, controller.signal)
    controller.abort(new Error('caller stopped'))
    await expect(waiting).rejects.toThrow('caller stopped')
    events.emit('detach')
    diagnostics.release()
    expect(events.detach).not.toHaveBeenCalled()
    expect(events.listenerCount('message')).toBe(0)
  })
})
