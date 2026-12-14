import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'

import {
  BROWSER_WORKSPACE_API_VERSION,
  type BrowserReference,
  type BrowserWorkspaceBounds
} from '../../shared/browserWorkspaceApi'
import {
  BrowserWorkspaceService,
  type BrowserWorkspaceHostAdapter,
  type BrowserWorkspaceViewAdapter
} from './BrowserWorkspaceService'

class FakeBrowserView implements BrowserWorkspaceViewAdapter {
  readonly contents = new EventEmitter() as WebContents
  readonly mountForCapture = vi.fn<() => (() => void) | undefined>()
  readonly loadURL = vi.fn()
  readonly setBounds = vi.fn()
  readonly goBack = vi.fn()
  readonly goForward = vi.fn()
  readonly reload = vi.fn()
  readonly stop = vi.fn()
  readonly destroy = vi.fn(() => {
    this.destroyed = true
  })
  private destroyed = false
  private finishLoad: (() => void) | null = null
  private failLoad: ((error?: string) => void) | null = null
  private faviconUpdated: ((faviconUrls: string[]) => void) | null = null

  onDidFinishLoad(listener: () => void): void {
    this.finishLoad = listener
  }

  emitFinishLoad(): void {
    this.finishLoad?.()
  }

  onDidFailLoad(listener: (error?: string) => void): void {
    this.failLoad = listener
  }

  emitFailLoad(error: string): void {
    this.failLoad?.(error)
  }

  onFaviconUpdated(listener: (faviconUrls: string[]) => void): void {
    this.faviconUpdated = listener
  }

  emitFavicon(urls: string[]): void {
    this.faviconUpdated?.(urls)
  }

  isDestroyed(): boolean {
    return this.destroyed
  }

  canGoBack(): boolean {
    if (this.destroyed) throw new Error('Object has been destroyed')
    return true
  }

  canGoForward(): boolean {
    if (this.destroyed) throw new Error('Object has been destroyed')
    return false
  }

  getTitle(): string {
    if (this.destroyed) throw new Error('Object has been destroyed')
    return 'Example'
  }
}

function createHost(view: FakeBrowserView): BrowserWorkspaceHostAdapter {
  return {
    confirmSite: vi.fn(async (origin: string) => origin === 'https://example.com'),
    createView: vi.fn(() => view),
    attachView: vi.fn(),
    detachView: vi.fn(),
    openExternal: vi.fn()
  }
}

const bounds: BrowserWorkspaceBounds = { x: 0, y: 0, width: 640, height: 480 }

describe('BrowserWorkspaceService', () => {
  function openDraft(): {
    workspace: BrowserWorkspaceService
    view: FakeBrowserView
    reference: BrowserReference
  } {
    const view = new FakeBrowserView()
    const workspace = new BrowserWorkspaceService({ host: createHost(view) })
    const url = 'https://example.com/draft'
    const { viewId } = workspace.create({
      version: 1,
      workspaceId: 'conversation:draft',
      url,
      bounds
    })
    view.emitFinishLoad()
    const { documentId, title } = workspace.list({ version: 1 }).views[0]
    return { workspace, view, reference: { viewId, documentId: documentId!, title, url } }
  }

  function openPair(): { service: BrowserWorkspaceService; pages: FakeBrowserView[] } {
    const pages: FakeBrowserView[] = []
    const host = createHost(new FakeBrowserView())
    vi.mocked(host.createView).mockImplementation(() => {
      const view = new FakeBrowserView()
      view.loadURL.mockImplementation(() => view.emitFinishLoad())
      pages.push(view)
      return view
    })
    const service = new BrowserWorkspaceService({ host })
    for (const chat of ['left', 'left', 'other']) {
      service.create({
        version: 1,
        workspaceId: 'conversation:' + chat,
        url: 'https://example.com/draft',
        bounds
      })
    }
    return { service, pages }
  }

  it('scopes opaque tab ids to one conversation and releases its whole turn without changing another', async () => {
    const { service, pages } = openPair()
    const left = service.beginTurn('left')
    const other = service.beginTurn('other')
    const signal = left.stop.signal
    const list = await left.execute({ action: 'list' }, signal, 'list')
    const {
      tabs: [first, second, ...rest]
    } = JSON.parse(String(list))
    expect(rest).toEqual([])
    expect(first.tabId).not.toBe(second.tabId)
    expect(first).not.toHaveProperty('viewId')
    expect(String(list)).not.toContain('conversation:')
    await expect(
      other.execute({ action: 'selectTab', tabId: second.tabId }, other.stop.signal, 'invalid')
    ).rejects.toThrow('tab_not_found')
    const {
      tabs: [third]
    } = JSON.parse(String(await other.execute({ action: 'list' }, other.stop.signal, 'list')))
    await other.execute({ action: 'selectTab', tabId: third.tabId }, other.stop.signal, 'choose')
    await left.execute({ action: 'selectTab', tabId: first.tabId }, signal, 'one')
    await left.execute({ action: 'clipboardWrite', text: 'first tab' }, signal, 'copy')
    await left.execute({ action: 'selectTab', tabId: second.tabId }, signal, 'two')
    await expect(left.execute({ action: 'clipboardRead' }, signal, 'read')).resolves.toBe('')
    await expect(
      left.execute({ action: 'clipboardWrite', text: 'wrong tab' }, signal, 'copy')
    ).rejects.toThrow('duplicate_call')
    const views = service.list({ version: 1 }).views
    expect(views.map((tab) => tab.operating)).toEqual([false, true, true])
    service.hide({ version: 1, viewId: views[1].viewId })
    expect(JSON.parse(String(await left.execute({ action: 'info' }, signal, 'info'))).tabId).toBe(
      second.tabId
    )
    await service.control({
      version: 1,
      viewId: views[0].viewId,
      documentId: views[0].documentId!,
      command: { action: 'release' }
    })
    expect(service.list({ version: 1 }).views.map((tab) => tab.controlled)).toEqual([
      false,
      false,
      true
    ])
    expect(pages.every((p) => !p.isDestroyed())).toBe(true)
    await expect(left.execute({ action: 'list' }, signal, 'late')).rejects.toThrow()
    await expect(other.execute({ action: 'info' }, other.stop.signal, 'ok')).resolves.toContain(
      third.tabId
    )
    other.stop.abort()
  })

  it('keeps a handoff exactly through the following normal turn and keeps a delivered page', async () => {
    const { service, pages } = openPair()
    const first = service.beginTurn('left')
    for (const status of ['handoff', 'deliverable', 'temporary'] as const) {
      await first.execute(
        { action: 'new', url: 'https://example.com/' + status },
        first.stop.signal,
        'create-' + status
      )
      await first.execute({ action: 'retain', status }, first.stop.signal, 'mark-' + status)
    }
    first.stop.abort()
    expect(pages.map((p) => p.isDestroyed())).toEqual([false, false, false, false, false, true])
    const interrupted = service.beginTurn('left')
    interrupted.stop.abort('interrupted')
    expect(pages[3].isDestroyed()).toBe(false)
    const next = service.beginTurn('left')
    const tabs = String(await next.execute({ action: 'list' }, next.stop.signal, 'list'))
    expect(tabs).toContain('/handoff')
    expect(tabs).not.toContain('/temporary')
    next.stop.abort()
    expect(pages.map((p) => p.isDestroyed())).toEqual([false, false, false, true, false, true])
  })

  it('does not change the target on closure, inherit old commands or expose blank user tabs', async () => {
    const { service, pages } = openPair()
    service.create({ version: 1, workspaceId: 'conversation:left', bounds })
    const turn = service.beginTurn('left')
    const signal = turn.stop.signal
    const created = JSON.parse(String(await turn.execute({ action: 'new' }, signal, 'new')))
    const { tabs } = JSON.parse(String(await turn.execute({ action: 'list' }, signal, 'list')))
    expect(tabs).toHaveLength(3)
    expect(tabs[2].tabId).toBe(created.tabId)
    await turn.execute({ action: 'close' }, signal, 'close')
    expect(pages[4].isDestroyed()).toBe(true)
    await expect(turn.execute({ action: 'info' }, signal, 'gone')).rejects.toThrow(
      'tab_not_selected'
    )
    await expect(
      turn.execute({ action: 'selectTab', tabId: created.tabId }, signal, 'stale')
    ).rejects.toThrow('tab_not_found')
    await turn.execute({ action: 'selectTab', tabId: tabs[0].tabId }, signal, 'first')
    await expect(turn.execute({ action: 'close' }, signal, 'close')).rejects.toThrow(
      'duplicate_call'
    )
    expect(pages[0].isDestroyed()).toBe(false)
    turn.stop.abort()
  })

  it('does not allow a stale handoff acknowledgement to release a later one', async () => {
    const { workspace, reference } = openDraft()
    const turn = workspace.beginTurn('draft', reference)
    const input = {
      version: 1 as const,
      viewId: reference.viewId,
      documentId: reference.documentId
    }
    const handoff = turn.execute({ action: 'handoff' }, turn.stop.signal, 'login')
    const id = workspace.list({ version: 1 }).views[0].handoffId!
    await workspace.control({ ...input, command: { action: 'resume', id } })
    await expect(handoff).resolves.toContain('returned')
    const later = turn.execute({ action: 'handoff' }, turn.stop.signal, 'again')
    await expect(
      workspace.control({ ...input, command: { action: 'resume', id } })
    ).rejects.toThrow()
    await expect(turn.execute({ action: 'list' }, turn.stop.signal, 'waiting')).rejects.toThrow(
      'busy'
    )
    turn.stop.abort('interrupted')
    await expect(later).rejects.toThrow()
  })

  it('asks once per site, distinguishes ports and immediately ends access on revocation', async () => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    const workspace = new BrowserWorkspaceService({ host })
    const { viewId, documentId } = workspace.create({
      version: 1,
      workspaceId: 'conversation:left',
      url: 'https://example.com',
      bounds
    })
    const first = workspace.beginTurn('left')
    const tab = JSON.parse(
      String(await first.execute({ action: 'selected' }, first.stop.signal, 'active'))
    )
    await first.execute({ action: 'selectTab', tabId: tab.tabId }, first.stop.signal, 'choose')
    expect(host.confirmSite).not.toHaveBeenCalled()
    await first.execute({ action: 'clipboardRead' }, first.stop.signal, 'read')
    expect(host.confirmSite).toHaveBeenCalledTimes(1)
    first.stop.abort()
    const second = workspace.beginTurn('left')
    await second.execute({ action: 'selectTab', tabId: tab.tabId }, second.stop.signal, 'choose')
    await second.execute({ action: 'logs' }, second.stop.signal, 'read')
    expect(host.confirmSite).toHaveBeenCalledTimes(1)
    for (const id of ['go', 'go-again']) {
      await expect(
        second.execute(
          { action: 'navigate', url: 'https://example.com:8443/path' },
          second.stop.signal,
          id
        )
      ).rejects.toThrow('navigation_denied')
    }
    expect(host.confirmSite).toHaveBeenCalledTimes(2)
    expect(view.loadURL).toHaveBeenCalledOnce()
    await workspace.control({
      version: 1,
      viewId,
      documentId: documentId!,
      command: { action: 'revokeSite' }
    })
    expect(second.stop.signal.aborted).toBe(true)
    expect(workspace.list({ version: 1 }).views[0]).toMatchObject({
      siteAllowed: false,
      controlled: false,
      state: 'ready'
    })
  })

  it('discards a pending site decision after a same-URL document replacement', async () => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    const reply = Promise.withResolvers<boolean>()
    vi.mocked(host.confirmSite!).mockReturnValueOnce(reply.promise)
    const workspace = new BrowserWorkspaceService({ host })
    workspace.create({
      version: 1,
      workspaceId: 'conversation:left',
      url: 'https://example.com',
      bounds
    })
    const first = workspace.beginTurn('left')
    const { tabId } = JSON.parse(
      String(await first.execute({ action: 'selected' }, first.stop.signal, 'active'))
    )
    await first.execute({ action: 'selectTab', tabId }, first.stop.signal, 'select')
    const pending = first.execute({ action: 'logs' }, first.stop.signal, 'read')
    expect(host.confirmSite).toHaveBeenCalledOnce()
    view.emitFinishLoad()
    reply.resolve(true)
    await expect(pending).rejects.toThrow('document_changed')
    expect(workspace.list({ version: 1 }).views[0].siteAllowed).toBeFalsy()
    first.stop.abort()
  })

  it('does not open or remember a site if the turn ends while confirmation is pending', async () => {
    const view = new FakeBrowserView()
    const host = createHost(view)
    const reply = Promise.withResolvers<boolean>()
    vi.mocked(host.confirmSite!).mockReturnValueOnce(reply.promise)
    const workspace = new BrowserWorkspaceService({ host })
    const first = workspace.beginTurn('left')
    const pending = first.execute(
      { action: 'new', url: 'https://denied.test/' },
      first.stop.signal,
      'new'
    )
    first.stop.abort('interrupted')
    reply.resolve(true)
    await expect(pending).rejects.toThrow()
    const next = workspace.beginTurn('left')
    await expect(
      next.execute({ action: 'new', url: 'https://denied.test/' }, next.stop.signal, 'second')
    ).rejects.toThrow('navigation_denied')
    expect(host.confirmSite).toHaveBeenCalledTimes(2)
    expect(host.createView).not.toHaveBeenCalled()
    next.stop.abort()
  })

  it('keeps native access on draft binding, rejects another window, chat, title or URL', async () => {
    const { workspace, reference } = openDraft()
    const other = openDraft()
    expect(other.reference.viewId).toBe(reference.viewId)
    expect(() => other.workspace.beginTurn('draft', reference)).toThrow(/引用已失效/)
    expect(() => workspace.beginTurn('wrong', reference)).toThrow(/引用已失效/)
    expect(() => workspace.beginTurn('draft', { ...reference, title: 'wrong' })).toThrow(
      /引用已失效/
    )
    expect(() =>
      workspace.beginTurn('draft', { ...reference, url: 'https://example.org' })
    ).toThrow(/引用已失效/)
    const current = workspace.beginTurn('draft', reference)
    workspace.bindConversation('draft', 'thread')
    workspace.disposeWorkspace('conversation:draft')
    await expect(
      current.execute({ action: 'show' }, current.stop.signal, 'show')
    ).resolves.toContain('original')
    expect(() => workspace.beginTurn('thread', reference)).toThrow(/另一轮/)
    current.stop.abort()
    expect(workspace.beginTurn('thread', reference).stop.signal.aborted).toBe(false)
    expect(() => workspace.beginTurn('draft', reference)).toThrow(/引用已失效/)
  })

  it('does not authorize an unexpected native URL under the last accepted address', async () => {
    const { workspace, view, reference } = openDraft()
    const current = workspace.beginTurn('draft', reference)
    Object.assign(view, { getURL: () => 'data:text/plain,unexpected' })
    expect(() => workspace.beginTurn('draft', reference)).toThrow(/引用已失效/)
    await expect(
      current.execute({ action: 'show' }, current.stop.signal, 'stale')
    ).rejects.toThrow()
  })

  it.each(['close', 'reload', 'navigate'] as const)(
    'refuses old references after %s, even at the same URL',
    async (action) => {
      const { workspace, view, reference } = openDraft()
      const current = workspace.beginTurn('draft', reference)
      const request = { version: BROWSER_WORKSPACE_API_VERSION, viewId: reference.viewId }
      if (action === 'close') workspace.destroy(request)
      if (action === 'reload') workspace.reload(request)
      if (action === 'navigate') workspace.navigate({ ...request, url: reference.url })
      await expect(
        current.execute({ action: 'show' }, current.stop.signal, 'stale')
      ).rejects.toThrow()
      view.emitFinishLoad()
      await expect(
        current.execute({ action: 'show' }, current.stop.signal, 'stale')
      ).rejects.toThrow()
      expect(() => workspace.beginTurn('draft', reference)).toThrow(/引用已失效/)
    }
  )

  it('releases only the ending task and invalidates the parent on archive', async () => {
    const parent = new FakeBrowserView()
    const child = new FakeBrowserView()
    const host = createHost(child)
    vi.mocked(host.createView).mockReturnValueOnce(parent)
    const service = new BrowserWorkspaceService({ host })
    const url = 'https://example.com'
    const first = service.create({ version: 1, workspaceId: 'conversation:parent', bounds, url })
    parent.emitFinishLoad()
    const reference = {
      viewId: first.viewId,
      documentId: service.list({ version: 1 }).views[0].documentId!,
      title: 'Example',
      url
    }
    const owner = service.beginTurn('parent', reference)
    const task = service.beginTurn('child', { background: true, url })
    task.stop.abort()
    expect(child.destroy).toHaveBeenCalledOnce()
    await expect(owner.execute({ action: 'show' }, owner.stop.signal, 'show')).resolves.toContain(
      'original'
    )
    owner.stop.abort()
    expect(parent.isDestroyed()).toBe(false)
    await expect(
      owner.execute({ action: 'show' }, owner.stop.signal, 'after-idle')
    ).rejects.toThrow()
    const next = service.beginTurn('parent', reference)
    service.disposeWorkspace('conversation:parent')
    expect(next.stop.signal.aborted).toBe(true)
    expect(() => service.beginTurn('parent', reference)).toThrow(/引用已失效/)
  })

  it.each(['deliverable', 'handoff', 'temporary'] as const)(
    'takes only the final %s mark without opening the panel',
    async (status) => {
      const view = new FakeBrowserView()
      view.loadURL.mockImplementation(() => view.emitFinishLoad())
      const host = createHost(view)
      const service = new BrowserWorkspaceService({ host })
      const types: string[] = []
      service.onEvent((event) => types.push(event.type))
      const target = { background: true as const, url: 'https://example.com/draft' }
      const task = service.beginTurn('draft', target)
      expect(view.loadURL).not.toHaveBeenCalled()
      await task.execute(
        { action: 'retain', status: status === 'temporary' ? 'deliverable' : 'temporary' },
        task.stop.signal,
        'first'
      )
      await expect(
        task.execute(
          { action: 'navigate', url: 'https://another.example/' },
          task.stop.signal,
          'wrong'
        )
      ).rejects.toThrow('navigation_denied')
      await task.execute({ action: 'retain', status }, task.stop.signal, 'final')
      task.stop.abort()
      expect(host.attachView).not.toHaveBeenCalled()
      expect(types).not.toContain('present')
      expect(types.at(-1)).toBe(status === 'temporary' ? 'destroyed' : 'updated')
      expect(types.includes('retained')).toBe(status !== 'temporary')
      expect(view.loadURL).toHaveBeenCalledOnce()
      expect(view.isDestroyed()).toBe(status === 'temporary')
      if (status !== 'temporary') {
        const snapshot = service.list({ version: 1 }).views[0]
        expect(snapshot).toMatchObject({ visible: false, controlled: false })
        expect(
          service.create({
            version: 1,
            workspaceId: 'conversation:draft',
            tabId: snapshot.tabId,
            bounds
          }).viewId
        ).toBe(snapshot.viewId)
        service.show({ version: 1, viewId: snapshot.viewId }, bounds)
        expect(host.attachView).toHaveBeenCalledExactlyOnceWith(view)
        expect(view.loadURL).toHaveBeenCalledOnce()
      }
    }
  )

  it('mounts only for a hidden capture and releases the surface even if the debugger is busy', async () => {
    const view = new FakeBrowserView()
    const unmount = vi.fn()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    view.mountForCapture.mockReturnValue(unmount)
    Object.assign(view.contents, { debugger: { isAttached: () => true } })
    const workspace = new BrowserWorkspaceService({ host: createHost(view) })
    const turn = workspace.beginTurn('draft', { background: true, url: 'https://example.com' })
    await expect(turn.execute({ action: 'snapshot' }, turn.stop.signal, 'read')).rejects.toThrow(
      'browser_unavailable'
    )
    expect(view.mountForCapture).not.toHaveBeenCalled()
    await expect(turn.execute({ action: 'screenshot' }, turn.stop.signal, 'shot')).rejects.toThrow(
      'browser_unavailable'
    )
    expect(view.mountForCapture).toHaveBeenCalledOnce()
    expect(unmount).toHaveBeenCalledOnce()
    expect(workspace.list({ version: 1 }).views[0].visible).toBe(false)
    turn.stop.abort()
  })

  it('restricts background redirects and preserves an explicit temporary mark on show', async () => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    const workspace = new BrowserWorkspaceService({ host })
    const turn = workspace.beginTurn('draft', { background: true, url: 'https://example.com' })
    const { canNavigate } = vi.mocked(host.createView).mock.calls[0][0]
    expect(canNavigate('https://elsewhere.test')).toBe(false)
    expect(canNavigate('https://example.com/page')).toBe(true)
    await turn.execute({ action: 'retain', status: 'temporary' }, turn.stop.signal, 'temp')
    await turn.execute({ action: 'show' }, turn.stop.signal, 'show')
    turn.stop.abort()
    expect(view.destroy).toHaveBeenCalledOnce()
    expect(workspace.list({ version: 1 }).views).toHaveLength(0)
  })

  it('blocks actions during handoff, refuses a cross-site return and expires waiting on release', async () => {
    const { workspace, view, reference } = openDraft()
    const turn = workspace.beginTurn('draft', reference)
    const paused = turn.execute({ action: 'handoff' }, turn.stop.signal, 'login')
    const id = workspace.list({ version: 1 }).views[0].handoffId!
    await expect(turn.execute({ action: 'snapshot' }, turn.stop.signal, 'blocked')).rejects.toThrow(
      'busy'
    )
    Object.assign(view, { getURL: () => 'https://other.example/' })
    view.emitFinishLoad()
    const current = workspace.list({ version: 1 }).views[0]
    const input = { version: 1 as const, viewId: reference.viewId, documentId: current.documentId! }
    await expect(
      workspace.control({ ...input, command: { action: 'resume', id } })
    ).rejects.toThrow('原站点')
    await workspace.control({ ...input, command: { action: 'release' } })
    await expect(paused).rejects.toThrow()
    await expect(
      workspace.control({ ...input, command: { action: 'resume', id } })
    ).rejects.toThrow('结束')
    expect(view.isDestroyed()).toBe(false)
  })

  it('rejects stale prompts, clears grants on navigation and denies unanswered prompts', async () => {
    const { workspace, view, reference } = openDraft()
    const origin = new URL(reference.url).origin
    const done = vi.fn()
    const request = (): boolean =>
      workspace.requestPermission(view.contents, origin, 'notifications', done)
    const respond = (id: string): ReturnType<BrowserWorkspaceService['control']> =>
      workspace.control({
        version: 1,
        viewId: reference.viewId,
        documentId: reference.documentId,
        command: { action: 'permission', id, allow: true }
      })
    expect(
      workspace.requestPermission(view.contents, 'https://wrong.example', 'notifications', done)
    ).toBe(false)
    expect(request()).toBe(true)
    const id = workspace.list({ version: 1 }).views[0].prompt!.id
    await respond(id)
    expect(workspace.checkPermission(view.contents, origin, 'notifications')).toBe(true)
    expect(workspace.checkPermission(view.contents, 'https://wrong.example', 'notifications')).toBe(
      false
    )
    view.emitFinishLoad()
    expect(workspace.checkPermission(view.contents, origin, 'notifications')).toBe(false)
    expect(request()).toBe(true)
    await expect(respond(id)).rejects.toThrow('失效')
    workspace.hide({ version: 1, viewId: reference.viewId })
    expect(request()).toBe(false)
    expect(done.mock.calls).toEqual([[true], [false]])
    vi.useFakeTimers()
    try {
      workspace.show({ version: 1, viewId: reference.viewId })
      expect(request()).toBe(true)
      vi.advanceTimersByTime(30_000)
      expect(done.mock.calls).toEqual([[true], [false], [false]])
      expect(request()).toBe(true)
      workspace.dismissPrompts()
      expect(done.mock.calls).toEqual([[true], [false], [false], [false]])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tracks view bounds and loading state through an injected host adapter', () => {
    const view = new FakeBrowserView()
    const host = createHost(view)
    const events: unknown[] = []
    const service = new BrowserWorkspaceService({
      host,
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    service.onEvent((event) => events.push(event))

    expect(
      service.create({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'https://example.com',
        bounds
      })
    ).toMatchObject({ viewId: 'browser-1', state: 'loading', bounds })
    expect(host.attachView).toHaveBeenCalledWith(view)
    expect(view.loadURL).toHaveBeenCalledWith('https://example.com')

    view.emitFinishLoad()
    expect(service.list({ version: BROWSER_WORKSPACE_API_VERSION })).toMatchObject({
      views: [
        {
          viewId: 'browser-1',
          title: 'Example',
          state: 'ready',
          loading: false,
          canGoBack: true,
          canGoForward: false
        }
      ]
    })

    service.setBounds({
      version: BROWSER_WORKSPACE_API_VERSION,
      viewId: 'browser-1',
      bounds: { x: 10, y: 20, width: 800, height: 600 }
    })
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 10, y: 20, width: 800, height: 600 })
    expect(events.map((event) => (event as { type: string }).type)).toEqual([
      'created',
      'updated',
      'updated'
    ])
  })

  it('blocks unsafe navigation, externalizes window opens, and denies permissions', () => {
    const view = new FakeBrowserView()
    const host = createHost(view)
    const service = new BrowserWorkspaceService({
      host,
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z'),
      allowedProtocols: ['https:']
    })

    expect(() =>
      service.create({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'http://example.com',
        bounds
      })
    ).toThrow('Blocked browser workspace URL: http://example.com')

    expect(service.handleWindowOpen('https://example.com/popup')).toEqual({ action: 'deny' })
    expect(host.openExternal).toHaveBeenCalledWith('https://example.com/popup')
    expect(service.handleWindowOpen('http://example.com/popup')).toEqual({ action: 'deny' })
    expect(service.handleWindowOpen('file:///etc/passwd')).toEqual({ action: 'deny' })
    expect(
      service.requestPermission(view.contents, 'https://example.com', 'notifications', vi.fn())
    ).toBe(false)
  })

  it('allows HTTP navigation by default while keeping non-web schemes blocked', () => {
    const view = new FakeBrowserView()
    const service = new BrowserWorkspaceService({
      host: createHost(view),
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    const created = service.create({
      version: BROWSER_WORKSPACE_API_VERSION,
      workspaceId: 'workspace-1',
      url: 'http://example.com',
      bounds
    })

    expect(created.url).toBe('http://example.com')
    expect(view.loadURL).toHaveBeenCalledWith('http://example.com')
    expect(() =>
      service.navigate({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: created.viewId,
        url: 'file:///etc/passwd'
      })
    ).toThrow()
  })

  it('preserves HTTP and HTTPS navigation while rejecting every non-web redirect target', () => {
    const view = new FakeBrowserView()
    const service = new BrowserWorkspaceService({
      host: createHost(view),
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    const created = service.create({
      version: BROWSER_WORKSPACE_API_VERSION,
      workspaceId: 'workspace-1',
      url: 'https://example.com/start',
      bounds
    })

    service.navigate({
      version: BROWSER_WORKSPACE_API_VERSION,
      viewId: created.viewId,
      url: 'http://example.com/redirect'
    })
    service.navigate({
      version: BROWSER_WORKSPACE_API_VERSION,
      viewId: created.viewId,
      url: 'https://example.com/recovered'
    })
    expect(view.loadURL).toHaveBeenLastCalledWith('https://example.com/recovered')

    for (const url of ['javascript:alert(1)', 'data:text/plain,blocked', 'file:///etc/passwd']) {
      expect(() =>
        service.navigate({
          version: BROWSER_WORKSPACE_API_VERSION,
          viewId: created.viewId,
          url
        })
      ).toThrow()
    }
    expect(view.loadURL).toHaveBeenCalledTimes(3)
  })

  it('supports hiding with zero-height bounds and restoring bounds on show', () => {
    const view = new FakeBrowserView()
    const service = new BrowserWorkspaceService({
      host: createHost(view),
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    service.create({
      version: BROWSER_WORKSPACE_API_VERSION,
      workspaceId: 'workspace-1',
      url: 'https://example.com',
      bounds
    })

    expect(
      service.hide({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1'
      })
    ).toMatchObject({ bounds, visible: false })
    expect(view.setBounds).toHaveBeenLastCalledWith({ ...bounds, height: 0 })

    expect(
      service.show(
        {
          version: BROWSER_WORKSPACE_API_VERSION,
          viewId: 'browser-1'
        },
        { x: 0, y: 0, width: 640, height: 480 }
      )
    ).toMatchObject({ bounds, visible: true })
  })

  it('surfaces loading failures and favicon updates without exposing unsafe favicon URLs', () => {
    const view = new FakeBrowserView()
    const service = new BrowserWorkspaceService({
      host: createHost(view),
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    const created = service.create({
      version: BROWSER_WORKSPACE_API_VERSION,
      workspaceId: 'workspace-1',
      url: 'https://example.com',
      bounds
    })

    view.emitFavicon(['http://insecure.test/favicon.ico', 'https://example.com/favicon.ico'])
    view.emitFailLoad('Connection refused')

    expect(service.list({ version: BROWSER_WORKSPACE_API_VERSION })).toMatchObject({
      views: [
        {
          viewId: created.viewId,
          state: 'failed',
          error: 'Connection refused',
          faviconUrl: 'https://example.com/favicon.ico'
        }
      ]
    })

    service.stop({ version: BROWSER_WORKSPACE_API_VERSION, viewId: created.viewId })
    expect(view.stop).toHaveBeenCalledOnce()
    expect(service.list({ version: BROWSER_WORKSPACE_API_VERSION }).views[0]).toMatchObject({
      state: 'ready',
      error: undefined
    })
  })

  it('detaches and destroys views without removing their final state', () => {
    const view = new FakeBrowserView()
    const host = createHost(view)
    const service = new BrowserWorkspaceService({
      host,
      createId: () => 'browser-1',
      now: () => new Date('2026-08-01T00:00:00.000Z')
    })
    service.create({
      version: BROWSER_WORKSPACE_API_VERSION,
      workspaceId: 'workspace-1',
      url: 'https://example.com',
      bounds
    })

    expect(
      service.destroy({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1'
      })
    ).toMatchObject({ state: 'destroyed' })
    expect(host.detachView).toHaveBeenCalledWith(view)
    expect(view.destroy).toHaveBeenCalled()
    expect(
      service.setBounds({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1',
        bounds: { x: 20, y: 30, width: 900, height: 700 }
      })
    ).toMatchObject({ state: 'destroyed', visible: false })
    expect(
      service.show({ version: BROWSER_WORKSPACE_API_VERSION, viewId: 'browser-1' })
    ).toMatchObject({ state: 'destroyed', visible: false })
    expect(
      service.hide({ version: BROWSER_WORKSPACE_API_VERSION, viewId: 'browser-1' })
    ).toMatchObject({ state: 'destroyed', visible: false })
    expect(
      service.destroy({ version: BROWSER_WORKSPACE_API_VERSION, viewId: 'browser-1' })
    ).toMatchObject({ state: 'destroyed', visible: false })
    expect(view.destroy).toHaveBeenCalledTimes(1)
    expect(view.setBounds).toHaveBeenCalledTimes(1)
    expect(() =>
      service.navigate({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1',
        url: 'https://example.com/next'
      })
    ).toThrow('Browser view has been destroyed')
  })
})
