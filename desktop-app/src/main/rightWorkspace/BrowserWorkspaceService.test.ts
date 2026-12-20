import {
  BrowserSitePolicy,
  browserPolicyReader,
  type BrowserPolicyReader
} from '../browserUse/BrowserSitePolicy'
import { EventEmitter } from 'node:events'
import { BrowserSiteStatus, configuredSiteStatus } from '../browserUse/BrowserSiteStatus'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'

import {
  BROWSER_WORKSPACE_API_VERSION,
  browserSiteRulesSchema,
  type BrowserReference,
  type BrowserWorkspaceBounds
} from '../../shared/browserWorkspaceApi'
import {
  BrowserWorkspaceService,
  type BrowserWorkspaceHostAdapter,
  type BrowserWorkspaceViewAdapter
} from './BrowserWorkspaceService'

class FakeBrowserView implements BrowserWorkspaceViewAdapter {
  readonly contents = Object.assign(new EventEmitter(), {
    getURL: () => 'https://example.com/draft',
    isDestroyed: () => this.destroyed,
    mainFrame: {
      executeJavaScript: async (script: string) =>
        script.includes('?.next(') ? new Promise(() => {}) : true
    },
    debugger: Object.assign(new EventEmitter(), {
      attach: vi.fn(),
      detach: vi.fn(),
      isAttached: () => false,
      sendCommand: async () => ({ frameTree: { frame: { id: 'main' } } })
    })
  }) as unknown as WebContents
  readonly mountHiddenSurface = vi.fn<() => (() => void) | undefined>()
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

type Policy = Awaited<ReturnType<BrowserPolicyReader>>

function rules(lifetime: 'turn' | 'thread', access: 'allow' | 'deny' = 'allow'): Policy {
  const policy = {
    access,
    accessApprovalLifetime: lifetime,
    uploads: null,
    downloads: null,
    fullCdpAccess: null,
    autoReview: null,
    persistentApproval: null
  }
  return {
    configured: null,
    managed: {
      allowBrowserAndComputerUse: true,
      network: null,
      featureRequirements: null,
      browserUse: {
        extension: null,
        allowHistoryAccess: false,
        allowWebmcp: false,
        allowGlobalPersistentApproval: null,
        disableAutoReview: null,
        defaultOriginPolicy: null,
        origins: { 'https://**.example.com': policy }
      }
    }
  }
}

const makeRules = (): ReturnType<typeof browserSiteRulesSchema.parse> =>
  browserSiteRulesSchema.parse({
    defaults: { notifications: 'ask', geolocation: 'ask' },
    exceptions: []
  })

describe('local browser policy', () => {
  it('keeps new accounts independent when creating the default AI rules', () => {
    const first = makeRules()
    first.ai.defaults.downloads = 'block'
    first.ai.restricted.push('example.com')
    const second = makeRules()
    expect(second.ai.defaults.downloads).toBe('ask')
    expect(second.ai.restricted).toEqual([])
  })
  it.each(['access', 'uploads', 'downloads'] as const)(
    'revokes a %s exception even when a saved global approval is suppressed',
    async (permission) => {
      const current = makeRules()
      const origin = 'https://example.com'
      current.ai.defaults[permission] = 'allow'
      current.ai.exceptions.push({ origin, permission, decision: 'allow' })
      const managed = rules('thread')
      managed.managed!.browserUse!.allowGlobalPersistentApproval = false
      const permissions = { current, canAsk: () => true }
      const service = new BrowserWorkspaceService({
        host: createHost(new FakeBrowserView()),
        permissions,
        readBrowserPolicy: async () => managed
      })
      const start = async (id: string): Promise<ReturnType<typeof service.beginTurn>> => {
        const turn = service.beginTurn(id)
        await turn.execute({ action: 'list' }, turn.stop.signal, id)
        return turn
      }
      const turn = await start('affected')
      const other = await start('unrelated')
      expect(turn.policy.site(origin).saved[permission]).toBe('allow')
      expect(other.policy.site('https://elsewhere.test').saved[permission]).toBe('ask')
      permissions.current = structuredClone(current)
      permissions.current.ai.exceptions = []
      service.applyPermissionRules(current)
      expect(turn.stop.signal.aborted).toBe(true)
      expect(turn.allows(origin)).toBe(false)
      expect(turn.policy.site(origin).saved[permission]).toBe('ask')
      expect(other.stop.signal.aborted).toBe(false)
      expect((await start('fresh')).policy.site(origin).saved[permission]).toBe('ask')
      service.dispose()
    }
  )

  it('does not revive an old thread grant when an explicit site approval is removed', async () => {
    const current = makeRules()
    current.ai.defaults.access = 'allow'
    const managed = rules('thread')
    managed.managed!.browserUse!.allowGlobalPersistentApproval = false
    const origin = 'https://example.com'
    const permissions = { current, canAsk: () => true }
    const service = new BrowserWorkspaceService({
      host: createHost(new FakeBrowserView()),
      permissions,
      readBrowserPolicy: async () => managed
    })
    const turn = service.beginTurn('thread')
    await turn.execute({ action: 'list' }, turn.stop.signal, 'list')
    await turn.authorize(origin, turn.stop.signal)
    expect(turn.allows(origin)).toBe(true)
    turn.stop.abort()
    const explicitlyAllowed = structuredClone(current)
    explicitlyAllowed.ai.exceptions.push({ origin, permission: 'access', decision: 'allow' })
    permissions.current = explicitlyAllowed
    service.applyPermissionRules(current)
    permissions.current = current
    service.applyPermissionRules(explicitlyAllowed)
    const next = service.beginTurn('thread')
    await next.execute({ action: 'list' }, next.stop.signal, 'list')
    expect(next.allows(origin)).toBe(false)
    service.dispose()
  })

  it('projects and enforces only the locked fields without exposing the full configuration', async () => {
    const current = makeRules()
    const origin = 'https://example.com'
    const other = 'https://offline.test'
    const mandatory = new Set(['managed.test'])
    current.ai.defaults.access = 'allow'
    current.ai.exceptions.push(
      ...[origin, other].map(
        (site) => ({ origin: site, permission: 'access', decision: 'allow' }) as const
      )
    )
    const input = rules('thread')
    input.managed!.browserUse!.allowGlobalPersistentApproval = false
    input.managed!.browserUse!.origins!['https://**.example.com']!.downloads = 'deny'
    input.profile = { denied: ['offline.test', 'unrelated.private'] }
    const policy = new BrowserSitePolicy(
      async () => input,
      () => current
    )
    await policy.load(new AbortController().signal)
    const view = policy.settings(current, mandatory)
    expect(view.history).toBe('managed')
    expect(view.control).toBeUndefined()
    expect(view.defaults.access).toEqual({ value: 'ask', noPersistent: true })
    expect(view.mandatoryHosts).toEqual(['managed.test'])
    const site = view.sites.find((entry) => entry.origin === origin)!.fields
    expect(site.access).toEqual({ value: 'allow', noPersistent: false })
    expect(site.downloads).toMatchObject({ value: 'block', lock: 'managed' })
    expect(site.uploads.value).toBe('ask')
    expect(policy.site(origin).downloads).toBe(false)
    expect(view.sites.find((entry) => entry.origin === other)?.fields).toMatchObject({
      access: { value: 'block', lock: 'network' },
      uploads: { lock: 'access' },
      downloads: { lock: 'access' }
    })
    expect(JSON.stringify(view)).not.toContain('unrelated.private')
    const change = { action: 'aiDefault', permission: 'access', decision: 'allow' } as const
    expect(policy.changeLock(change, current)).toBe('managed')
    expect(policy.changeLock({ ...change, decision: 'ask' }, current)).toBeUndefined()
    expect(policy.changeLock({ ...change, action: 'aiException', origin }, current)).toBeUndefined()
    expect(
      policy.changeLock(
        {
          ...change,
          action: 'aiException',
          origin: 'https://new.example.com',
          permission: 'downloads'
        },
        current
      )
    ).toBe('managed')
    expect(
      policy.changeLock(
        { action: 'restricted', host: 'managed.test', remove: true },
        current,
        mandatory
      )
    ).toBe('managed')
    expect(policy.changeLock({ action: 'historyAccess', enabled: true }, current)).toBe('managed')
    input.managed!.allowBrowserAndComputerUse = false
    await policy.load(new AbortController().signal)
    expect(policy.settings(current).control).toBe('managed')
    expect(policy.changeLock({ action: 'preference', patch: { enabled: true } }, current)).toBe(
      'managed'
    )
    expect(current.ai.defaults.access).toBe('allow')
  })

  it('filters restricted visits before pagination while keeping them visible to the user', async () => {
    const current = makeRules()
    current.ai.restricted.push('private.test')
    const host = { ...createHost(new FakeBrowserView()), confirmHistory: async () => true }
    const service = new BrowserWorkspaceService({
      host,
      permissions: { current, canAsk: () => true },
      siteStatus: configuredSiteStatus('managed.test')
    })
    service.activity.visit('https://public.test/page')
    service.activity.visit('https://private.test/page', 'Private')
    service.activity.visit('https://managed.test/page', 'Hidden')
    const list = service.activity.manage({
      version: 1,
      command: { action: 'historyAccess', enabled: true }
    })
    expect(list.history).toHaveLength(3)
    const turn = service.beginTurn('thread')
    const history = await turn.execute({ action: 'history', limit: 1 }, turn.stop.signal, 'read')
    expect(JSON.parse(String(history))).toEqual([
      expect.objectContaining({ url: 'https://public.test/page' })
    ])
    service.dispose()
  })

  it('keeps overlapping denials ahead of exact approvals across aliases', () => {
    const current = makeRules()
    current.ai.exceptions.push(
      { origin: 'https://a.example.com', permission: 'access', decision: 'allow' },
      { origin: 'https://*.example.com.', permission: 'access', decision: 'block' }
    )
    const policy = new BrowserSitePolicy(undefined, () => current)
    expect(policy.permits('https://a.example.com..')).toBe(false)
    expect(policy.permits('https://example.com')).toBe(true)
    expect(policy.permits('https://a.example.com:8000')).toBe(true)
  })

  it('shares only persistent approval with independent children and stops affected routes on revocation', async () => {
    const current = makeRules()
    current.ai.exceptions.push(
      { permission: 'access', origin: 'https://*.example.com:8443', decision: 'allow' },
      { permission: 'access', origin: 'https://no.example.com:8443', decision: 'block' }
    )
    const permissions = { current, canAsk: () => true }
    const host = createHost(new FakeBrowserView())
    const service = new BrowserWorkspaceService({ host, permissions })
    const turn = service.beginTurn('left')
    const saved = 'https://a.example.com:8443'
    const origin = 'https://example.com'
    const signal = new AbortController().signal
    expect(turn.allows(saved)).toBe(true)
    expect(turn.allows('http://a.example.com:8443')).toBe(false)
    expect(turn.allows('https://a.example.com')).toBe(false)
    expect(turn.allows('https://example.com:8443')).toBe(false)
    expect(turn.policy.permits('https://no.example.com:8443')).toBe(false)
    await turn.authorize(origin, signal)
    const children = [1, 2].map(() => service.childTurn(new AbortController().signal, signal))
    for (const child of children) {
      expect(child.allows(origin)).toBe(false)
      expect(child.allows(saved)).toBe(true)
    }
    const other = service.beginTurn('other')
    expect(other.allows('https://other.test')).toBe(false)
    permissions.current = structuredClone(current)
    permissions.current.ai.restricted.push('a.example.com')
    service.applyPermissionRules(current)
    for (const route of [turn, ...children]) expect(route.stop.signal.aborted).toBe(true)
    expect(other.stop.signal.aborted).toBe(false)
    expect(service.beginTurn('left').allows(saved)).toBe(false)
    service.dispose()
  })
  it('ends a pending prompt when control is disabled and keeps manual browsing available', async () => {
    const current = makeRules()
    const permissions = { current, canAsk: () => true }
    const host = createHost(new FakeBrowserView())
    const reply = Promise.withResolvers<boolean>()
    vi.mocked(host.confirmSite!).mockReturnValueOnce(reply.promise)
    const service = new BrowserWorkspaceService({ host, permissions })
    const turn = service.beginTurn('left')
    const signal = new AbortController().signal
    const url = 'https://example.com'
    const pending = turn.authorize(url, signal)
    permissions.current = structuredClone(current)
    permissions.current.preferences.enabled = false
    service.applyPermissionRules(current)
    reply.resolve(true)
    await expect(pending).rejects.toBeDefined()
    expect(turn.stop.signal.aborted).toBe(true)
    const ordinary = service.beginTurn('ordinary')
    await expect(ordinary.execute({ action: 'list' }, signal, 'list')).rejects.toThrow(
      'browser_disabled'
    )
    expect(service.create({ version: 1, workspaceId: 'conversation:left', url, bounds }).url).toBe(
      url
    )
    const old = permissions.current
    permissions.current = current
    service.applyPermissionRules(old)
    expect(service.beginTurn('left').allows(url)).toBe(false)
    service.dispose()
  })
  it('keeps file transfer approval independent and never overrides managed restrictions', async () => {
    const current = makeRules()
    current.ai.defaults = { access: 'allow', downloads: 'allow', uploads: 'block' }
    const url = 'https://example.com'
    const managed = rules('thread')
    managed.managed!.browserUse!.allowGlobalPersistentApproval = false
    const policy = new BrowserSitePolicy(
      async () => managed,
      () => current
    )
    await policy.refresh(new AbortController().signal)
    expect(policy.site(url).saved.access).toBe('ask')
    current.ai.exceptions.push({ origin: url, permission: 'access', decision: 'allow' })
    await policy.refresh(new AbortController().signal)
    expect(policy.site(url).saved.access).toBe('allow')
    expect(policy.site(url).uploads).toBe(false)
    const blocked = new BrowserSitePolicy(
      async () => rules('thread', 'deny'),
      () => current
    )
    await blocked.refresh(new AbortController().signal)
    expect(blocked.permits(url)).toBe(false)
    const temporary = new BrowserSitePolicy(
      async () => rules('turn'),
      () => current
    )
    await temporary.refresh(new AbortController().signal)
    expect(temporary.site(url).saved.access).toBe('ask')
  })
})

describe('browser site policy', () => {
  const url = 'https://example.com/draft'
  const active = new AbortController().signal
  it.each(['turn', 'thread'] as const)('keeps a %s grant only for its scope', async (lifetime) => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    const readBrowserPolicy = vi.fn(async () => rules(lifetime))
    const workspace = new BrowserWorkspaceService({ host, readBrowserPolicy })
    workspace.create({ version: 1, workspaceId: 'conversation:left', url, bounds })
    for (const i of [1, 2]) {
      const turn = workspace.beginTurn('left')
      if (i === 1) expect(readBrowserPolicy).not.toHaveBeenCalled()
      const { tabId } = JSON.parse(
        String(await turn.execute({ action: 'selected' }, active, 'tab'))
      )
      await turn.execute({ action: 'selectTab', tabId }, active, 'select')
      await turn.execute({ action: 'logs' }, active, 'read')
      await turn.execute({ action: 'logs' }, active, 'read-again')
      expect(host.confirmSite).toHaveBeenLastCalledWith(
        'https://example.com',
        expect.any(AbortSignal),
        lifetime === 'turn'
      )
      expect(workspace.list({ version: 1 }).views[0].siteAllowed).toBe(true)
      await expect(turn.execute({ action: 'history' }, active, 'history')).rejects.toThrow(
        'permission_denied'
      )
      turn.stop.abort()
      expect(!!workspace.list({ version: 1 }).views[0].siteAllowed).toBe(lifetime === 'thread')
    }
    expect(host.confirmSite).toHaveBeenCalledTimes(lifetime === 'thread' ? 1 : 2)
    const other = workspace.beginTurn('other')
    await other.execute({ action: 'list' }, active, 'list')
    expect(other.allows(url)).toBe(false)
    other.stop.abort()
  })
  it('revokes the original grant when policy changes during login and notifies the visible tab', async () => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    let input = rules('thread')
    const workspace = new BrowserWorkspaceService({ host, readBrowserPolicy: async () => input })
    const { viewId, documentId, title } = workspace.create({
      version: 1,
      workspaceId: 'conversation:left',
      url,
      bounds
    })
    const states: boolean[] = []
    workspace.onEvent((event) => {
      if (event.type === 'updated') states.push(!!event.view.siteAllowed)
    })
    const turn = workspace.beginTurn('left', { viewId, documentId: documentId!, title, url })
    await turn.execute({ action: 'list' }, active, 'start')
    expect(states.at(-1)).toBe(true)
    const login = turn.execute({ action: 'handoff' }, active, 'login')
    const id = workspace.list({ version: 1 }).views[0].handoffId!
    input = rules('thread', 'deny')
    const refused = expect(login).rejects.toThrow('navigation_denied')
    await workspace.control({
      version: 1,
      viewId,
      documentId: documentId!,
      command: { action: 'resume', id }
    })
    await refused
    expect(states.at(-1)).toBe(false)
    await expect(turn.execute({ action: 'logs' }, active, 'later')).rejects.toThrow(
      'navigation_denied'
    )
    expect(host.confirmSite).not.toHaveBeenCalled()
    turn.stop.abort()
  })
  it('blocks a background address before loading, even with an explicit reference', async () => {
    const view = new FakeBrowserView()
    const host = createHost(view)
    const policy = rules('thread', 'deny')
    const workspace = new BrowserWorkspaceService({ host, readBrowserPolicy: async () => policy })
    const turn = workspace.beginTurn('left', { background: true, url })
    await expect(turn.execute({ action: 'snapshot' }, active, 'read')).rejects.toThrow(
      'navigation_denied'
    )
    expect(view.loadURL).not.toHaveBeenCalled()
    expect(host.confirmSite).not.toHaveBeenCalled()
    turn.stop.abort()
  })
  it('rejects stale approvals, unavailable policy, and a global disable without opening a page', async () => {
    const host = createHost(new FakeBrowserView())
    const reply = Promise.withResolvers<boolean>()
    vi.mocked(host.confirmSite!).mockReturnValueOnce(reply.promise)
    const readBrowserPolicy = vi
      .fn<BrowserPolicyReader>()
      .mockResolvedValueOnce(rules('thread'))
      .mockResolvedValueOnce(rules('thread', 'deny'))
      .mockRejectedValueOnce(new Error('private configuration'))
    const disabled = rules('thread')
    disabled.managed!.allowBrowserAndComputerUse = false
    readBrowserPolicy.mockResolvedValue(disabled)
    const workspace = new BrowserWorkspaceService({ host, readBrowserPolicy })
    for (const [i, error] of [
      'navigation_denied',
      'policy_unavailable',
      'navigation_denied'
    ].entries()) {
      const turn = workspace.beginTurn('left')
      const pending = turn.execute({ action: 'new', url }, active, 'open')
      if (!i) {
        await vi.waitFor(() => expect(host.confirmSite).toHaveBeenCalledOnce())
        reply.resolve(true)
      }
      await expect(pending).rejects.toThrow(error)
      expect(turn.allows(url)).toBe(false)
      turn.stop.abort()
    }
    expect(host.createView).not.toHaveBeenCalled()
    expect(host.confirmSite).toHaveBeenCalledOnce()
  })
  it('normalizes managed domains, keeps browser ports distinct and applies local denials', async () => {
    const input = rules('thread')
    const policy = input.managed!.browserUse!.origins!['https://**.example.com']!
    Object.assign(input.managed!.browserUse!.origins!, {
      'https://*.example.com': { ...policy, uploads: 'deny' },
      'https://store-*.example.com': { ...policy, fullCdpAccess: 'deny' }
    })
    input.managed!.browserUse!.defaultOriginPolicy = { ...policy, access: 'deny' }
    input.configured = {
      allow_history_access: null,
      default_origin_policy: null,
      origins: {
        'https://example.com:443': {
          access: null,
          downloads: 'deny',
          uploads: null,
          full_cdp_access: null
        }
      }
    }
    const site = new BrowserSitePolicy(async () => input)
    await site.refresh(active)
    expect(site.site('https://example.com')).toMatchObject({
      denied: false,
      uploads: true,
      downloads: false
    })
    expect(site.site('https://store-a.example.com')).toMatchObject({
      denied: false,
      uploads: false,
      cdp: false
    })
    expect(site.permits('https://example.com:8443')).toBe(false)
    expect(site.permits('http://example.com')).toBe(false)
    expect(site.permits('https://fakeexample.com')).toBe(false)
    expect(() => site.assert(url, { action: 'downloadPath', downloadId: 'id' })).toThrow(
      'permission_denied'
    )
    expect(() =>
      site.assert('https://a.example.com', { action: 'setFiles', chooserId: 'id' })
    ).toThrow('permission_denied')
    expect(site.enabled('webmcp')).toBe(false)
    input.managed!.network = {
      domains: { '**.example.com': 'allow', 'b.example.com': 'deny' },
      managedAllowedDomainsOnly: true,
      enabled: true,
      httpPort: null,
      socksPort: null,
      allowUpstreamProxy: null,
      dangerouslyAllowNonLoopbackProxy: null,
      dangerouslyAllowAllUnixSockets: null,
      allowedDomains: null,
      deniedDomains: null,
      unixSockets: null,
      allowUnixSockets: null,
      allowLocalBinding: null
    }
    input.managed!.browserUse!.defaultOriginPolicy = null
    await site.refresh(active)
    expect(site.permits('https://a.example.com')).toBe(true)
    expect(site.permits('https://b.example.com')).toBe(false)
    expect(site.permits('https://another.test')).toBe(false)
  })
  it('projects only restrictions of the selected network profile', async () => {
    const read = browserPolicyReader({
      readConfigRequirements: async () => ({ requirements: null }),
      readConfigForManagement: async () => ({
        config: {
          model: 'private-model',
          default_permissions: 'work',
          permissions: {
            work: { network: { domains: { '*.example.com': 'deny' } } },
            other: { network: { enabled: false } }
          }
        }
      })
    } as unknown as Parameters<typeof browserPolicyReader>[0])
    expect(JSON.stringify(await read(active))).not.toContain('private-model')
    const site = new BrowserSitePolicy(read)
    await site.refresh(active)
    expect(site.permits('https://a.example.com')).toBe(false)
    expect(site.permits(url)).toBe(true)
  })
})

describe('BrowserWorkspaceService', () => {
  function openDraft(
    options: Omit<ConstructorParameters<typeof BrowserWorkspaceService>[0], 'host'> = {}
  ): {
    workspace: BrowserWorkspaceService
    view: FakeBrowserView
    reference: BrowserReference
  } {
    const view = new FakeBrowserView()
    const workspace = new BrowserWorkspaceService({ host: createHost(view), ...options })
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
    await expect(left.execute({ action: 'clipboardRead' }, signal, 'read')).resolves.toBe(
      'first tab'
    )
    await expect(
      other.execute({ action: 'clipboardRead' }, other.stop.signal, 'read')
    ).resolves.toBe('')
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

  it.each(['release', 'interrupt', 'stop', 'revokeSite', 'complete'] as const)(
    'keeps the correct user, temporary and handoff pages after %s',
    async (action) => {
      const { service, pages } = openPair()
      const turn = service.beginTurn('left')
      const signal = turn.stop.signal
      const { tabId } = JSON.parse(
        String(await turn.execute({ action: 'selected' }, signal, 'first'))
      )
      await turn.execute({ action: 'selectTab', tabId }, signal, 'choose')
      for (const status of ['temporary', 'handoff'] as const) {
        await turn.execute(
          { action: 'new', url: 'https://example.com/' + status },
          signal,
          'new-' + status
        )
        await turn.execute({ action: 'retain', status }, signal, 'keep-' + status)
      }
      const user = service.list({ version: 1 }).views[0]
      expect(user).toMatchObject({ controlled: true, siteAllowed: true })
      if (action === 'release' || action === 'revokeSite') {
        await service.control({
          version: 1,
          viewId: user.viewId,
          documentId: user.documentId!,
          command: { action }
        })
      } else {
        if (action === 'stop') {
          expect(service.stop({ version: 1, viewId: user.viewId })).toMatchObject({
            controlled: true,
            documentId: user.documentId
          })
          expect(pages[0].stop).toHaveBeenCalledOnce()
          await expect(turn.execute({ action: 'info' }, signal, 'continue')).resolves.toContain(
            '/handoff'
          )
        }
        turn.stop.abort(action === 'interrupt' ? 'interrupted' : undefined)
      }
      await expect(turn.execute({ action: 'list' }, signal, 'late')).rejects.toThrow()
      const after = service.list({ version: 1 }).views
      expect(after.every((tab) => !tab.controlled)).toBe(true)
      expect(after[0].documentId).toBe(user.documentId)
      expect(!!after[0].siteAllowed).toBe(action !== 'revokeSite')
      const completed = action === 'stop' || action === 'complete'
      expect(pages.map((page) => page.isDestroyed())).toEqual([
        false,
        false,
        false,
        completed,
        false
      ])
      const next = service.beginTurn('left')
      const tabs = String(await next.execute({ action: 'list' }, next.stop.signal, 'list'))
      expect(tabs).toContain(tabId)
      expect(tabs).toContain('/handoff')
      expect(tabs.includes('/temporary')).toBe(!completed)
      next.stop.abort()
      expect(pages.map((page) => page.isDestroyed())).toEqual([false, false, false, true, true])
    }
  )

  it('prefers a focused detached page without retargeting an existing selection', async () => {
    const { service, pages } = openPair()
    const turn = service.beginTurn('left')
    const signal = turn.stop.signal
    const { tabs } = JSON.parse(String(await turn.execute({ action: 'list' }, signal, 'list')))
    await turn.execute({ action: 'selectTab', tabId: tabs[0].tabId }, signal, 'choose')
    Object.assign(pages[1], { detached: { visible: true, focused: true } })
    const selected = await turn.execute({ action: 'selected' }, signal, 'active')
    expect(JSON.parse(String(selected))).toMatchObject({ tabId: tabs[1].tabId, selected: false })
    const actual = await turn.execute({ action: 'info' }, signal, 'actual')
    expect(JSON.parse(String(actual)).tabId).toBe(tabs[0].tabId)
    turn.stop.abort()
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

  it.each(['archive', 'window'] as const)(
    'expires pending child consent without any selected tab after closing the %s',
    async (target) => {
      const parent = new FakeBrowserView()
      const host = createHost(parent)
      const reply = Promise.withResolvers<boolean>()
      vi.mocked(host.confirmSite!).mockReturnValueOnce(reply.promise)
      const service = new BrowserWorkspaceService({ host })
      service.create({
        version: 1,
        workspaceId: 'conversation:parent',
        bounds,
        url: 'https://example.com'
      })
      parent.emitFinishLoad()
      const owner = service.beginTurn('parent')
      const child = service.beginTurn('draft')
      const pending = child.execute(
        { action: 'new', url: 'https://example.com/task' },
        child.stop.signal,
        'new'
      )
      expect(host.confirmSite).toHaveBeenCalledOnce()
      service.bindConversation('draft', 'child')
      service.disposeWorkspace('conversation:draft')
      expect(child.stop.signal.aborted).toBe(false)
      expect(() => service.beginTurn('child')).toThrow('browser_busy')
      if (target === 'window') service.dispose()
      else service.disposeWorkspace('conversation:child')
      expect(child.stop.signal.aborted).toBe(true)
      reply.resolve(true)
      await expect(pending).rejects.toThrow()
      expect(host.createView).toHaveBeenCalledOnce()
      expect(parent.isDestroyed()).toBe(target === 'window')
      expect(owner.stop.signal.aborted).toBe(target === 'window')
      if (target === 'window')
        expect(() => service.beginTurn('child')).toThrow('browser_unavailable')
      else {
        const replacement = service.beginTurn('child')
        child.stop.abort()
        expect(replacement.stop.signal.aborted).toBe(false)
        await expect(
          owner.execute({ action: 'list' }, owner.stop.signal, 'parent')
        ).resolves.toContain('example.com')
        service.dispose()
      }
    }
  )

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

  it('isolates child site consent and blocks early or deferred panel control even on interruption', async () => {
    const view = new FakeBrowserView()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    const host = createHost(view)
    host.confirmSite = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const workspace = new BrowserWorkspaceService({ host })
    const parent = new AbortController(),
      a = new AbortController(),
      b = new AbortController()
    const first = workspace.childTurn(a.signal, parent.signal)
    const second = workspace.childTurn(b.signal, parent.signal)
    const create = { action: 'new' as const, url: 'https://example.com/' }
    await expect(first.execute(create, a.signal, 'deny')).rejects.toThrow('navigation_denied')
    await expect(second.execute({ action: 'show' }, b.signal, 'early')).rejects.toThrow(
      'permission_denied'
    )
    await second.execute(create, b.signal, 'open')
    expect(host.confirmSite).toHaveBeenCalledTimes(2)
    expect(host.confirmSite).toHaveBeenLastCalledWith(
      'https://example.com',
      expect.any(AbortSignal),
      true
    )
    expect(workspace.childTurn(b.signal, parent.signal)).toBe(second)
    expect(await second.execute({ action: 'capabilities' }, b.signal, 'cap')).not.toMatch(
      /visibility|history/
    )
    for (const action of ['show', 'hide', 'handoff', 'history'] as const)
      await expect(second.execute({ action }, b.signal, action)).rejects.toThrow(
        'permission_denied'
      )
    await expect(
      second.execute({ action: 'retain', status: 'deliverable' }, b.signal, 'deliver')
    ).rejects.toThrow('permission_denied')
    a.abort()
    expect(first.stop.signal.aborted).toBe(true)
    expect(second.stop.signal.aborted).toBe(false)
    parent.abort('interrupted')
    expect(view.destroy).toHaveBeenCalledOnce()
    expect(workspace.list({ version: 1 }).views).toEqual([])
    await expect(second.execute({ action: 'list' }, b.signal, 'late')).rejects.toThrow()
  })

  it('removes one interrupted child page while its sibling and parent continue on same-name tabs', async () => {
    const host = createHost(new FakeBrowserView())
    const pages: FakeBrowserView[] = []
    vi.mocked(host.createView).mockImplementation(() => {
      const view = new FakeBrowserView()
      pages.push(view)
      view.loadURL.mockImplementation(() => view.emitFinishLoad())
      return view
    })
    const workspace = new BrowserWorkspaceService({ host })
    workspace.setWorkspaceVisibility('conversation:parent', true)
    const parent = workspace.beginTurn('parent')
    const lifetime = new AbortController()
    const first = workspace.childTurn(lifetime.signal, parent.stop.signal)
    const second = workspace.childTurn(new AbortController().signal, parent.stop.signal)
    const create = { action: 'new' as const, url: 'https://example.com/draft' }
    const tabs = await Promise.all(
      [parent, first, second].map(async (turn) =>
        JSON.parse(String(await turn.execute(create, turn.stop.signal, 'open')))
      )
    )
    expect(host.confirmSite).toHaveBeenCalledTimes(3)
    expect(new Set(tabs.map((tab) => tab.tabId)).size).toBe(3)
    expect(tabs.map((tab) => tab.title)).toEqual(['Example', 'Example', 'Example'])
    for (const [turn, target] of [
      [parent, 1],
      [first, 2],
      [second, 0]
    ] as const) {
      await expect(
        turn.execute({ action: 'selectTab', tabId: tabs[target].tabId }, turn.stop.signal, 'pick')
      ).rejects.toThrow('tab_not_found')
    }
    lifetime.abort('interrupted')
    expect(pages.filter((page) => page.isDestroyed())).toHaveLength(1)
    expect(workspace.list({ version: 1 }).views).toHaveLength(2)
    await expect(first.execute({ action: 'list' }, parent.stop.signal, 'late')).rejects.toThrow()
    for (const [turn, index] of [
      [parent, 0],
      [second, 2]
    ] as const) {
      const selected = await turn.execute({ action: 'info' }, turn.stop.signal, 'read')
      expect(JSON.parse(String(selected)).tabId).toBe(tabs[index].tabId)
    }
    parent.stop.abort()
    expect(workspace.list({ version: 1 }).views).toHaveLength(0)
    expect(pages.every((page) => page.isDestroyed())).toBe(true)
    workspace.dispose()
  })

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

  it('mounts hidden surfaces only for capture and native input, with cleanup on failure', async () => {
    const view = new FakeBrowserView()
    const unmount = vi.fn()
    view.loadURL.mockImplementation(() => view.emitFinishLoad())
    view.mountHiddenSurface.mockReturnValue(unmount)
    vi.spyOn(view.contents.debugger, 'isAttached').mockReturnValue(true)
    const workspace = new BrowserWorkspaceService({ host: createHost(view) })
    const turn = workspace.beginTurn('draft', { background: true, url: 'https://example.com' })
    await expect(turn.execute({ action: 'snapshot' }, turn.stop.signal, 'read')).rejects.toThrow(
      'browser_unavailable'
    )
    await expect(
      turn.execute({ action: 'append', ref: '@e1', text: 'draft' }, turn.stop.signal, 'append')
    ).rejects.toThrow('browser_unavailable')
    await expect(
      turn.execute({ action: 'scroll', ref: '@e1' }, turn.stop.signal, 'scroll')
    ).rejects.toThrow('browser_unavailable')
    expect(view.mountHiddenSurface).not.toHaveBeenCalled()
    await expect(turn.execute({ action: 'screenshot' }, turn.stop.signal, 'shot')).rejects.toThrow(
      'browser_unavailable'
    )
    await expect(
      turn.execute({ action: 'click', ref: '@e1' }, turn.stop.signal, 'press')
    ).rejects.toThrow('browser_unavailable')
    await expect(
      turn.execute({ action: 'scroll', x: 20, y: 20, deltaY: 10 }, turn.stop.signal, 'wheel')
    ).rejects.toThrow('browser_unavailable')
    expect(view.mountHiddenSurface).toHaveBeenCalledTimes(3)
    expect(unmount).toHaveBeenCalledTimes(3)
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

  it('only serves a captured crop to the explicitly selected note in its original turn', async () => {
    const current = makeRules()
    current.preferences.screenshots = 'drag'
    const { workspace, view, reference } = openDraft({
      permissions: { current, canAsk: () => true }
    })
    const clip = { x: 12, y: 30, width: 48, height: 38 }
    let captured: unknown
    const picked = vi
      .fn()
      .mockResolvedValueOnce({ label: 'button', dragged: false })
      .mockResolvedValueOnce({ label: '区域 (12, 30, 48, 38)', dragged: true })
      .mockResolvedValue(clip)
    Object.assign(view.contents, {
      executeJavaScriptInIsolatedWorld: picked,
      getBackgroundThrottling: () => true,
      setBackgroundThrottling: vi.fn(),
      isDestroyed: () => false,
      invalidate: vi.fn(),
      debugger: {
        attach: vi.fn(),
        detach: vi.fn(),
        isAttached: () => false,
        sendCommand: async (method: string, args: unknown) => {
          if (method === 'Page.getFrameTree')
            return { frameTree: { frame: { id: 'main', loaderId: '1' } } }
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 12 }
          if (method === 'Runtime.evaluate')
            return {
              result:
                (args as { expression: string }).expression === 'document'
                  ? { objectId: 'doc' }
                  : { value: true }
            }
          if (method === 'DOM.describeNode') return { node: { backendNodeId: 1 } }
          if (method === 'Page.getLayoutMetrics')
            return { cssContentSize: bounds, cssVisualViewport: { zoom: 1.25 } }
          if (method === 'Page.captureScreenshot') {
            captured = args
            return { data: 'AAAA' }
          }
          throw new Error('unexpected command')
        }
      }
    })
    const input = {
      version: 1 as const,
      viewId: reference.viewId,
      documentId: reference.documentId
    }
    const command = { action: 'annotate', screenshot: true } as const
    const clicked = await workspace.control({ ...input, command })
    expect(clicked?.label).toBe('button')
    expect(clicked?.previewUrl).toBeUndefined()
    expect(picked).toHaveBeenCalledTimes(1)
    const selection = await workspace.control({ ...input, command })
    expect(selection?.previewUrl).toBe('data:image/jpeg;base64,AAAA')
    expect(captured).toMatchObject({ clip: { x: 15, y: 37.5, width: 60, height: 47.5, scale: 1 } })
    expect(JSON.stringify(workspace.list({ version: 1 }))).not.toContain('image/jpeg')
    const { id, label } = selection!
    const note = { id, label, comment: 'check', screenshot: true as const }
    const annotated = { ...reference, annotation: note }
    const shot = { action: 'screenshot' as const, annotationId: id }
    expect(() => workspace.beginTurn('other', annotated)).toThrow('失效')
    const turn = workspace.beginTurn('draft', annotated)
    await expect(turn.execute(shot, turn.stop.signal, 'crop')).resolves.toEqual({
      imageUrl: selection?.previewUrl
    })
    await expect(
      turn.execute({ ...shot, annotationId: crypto.randomUUID() }, turn.stop.signal, 'other')
    ).rejects.toThrow('stale_annotation')
    turn.stop.abort()
    const later = workspace.beginTurn('draft', reference)
    await expect(later.execute(shot, later.stop.signal, 'late')).rejects.toThrow('stale_annotation')
    later.stop.abort()
    await workspace.control({ ...input, command: { action: 'discardScreenshot', id } })
    expect(() => workspace.beginTurn('draft', annotated)).toThrow('失效')
    const text = workspace.beginTurn('draft', {
      ...reference,
      annotation: { id, label, comment: 'text' }
    })
    text.stop.abort()
    view.emitFinishLoad()
    await expect(
      workspace.control({ ...input, command: { action: 'reopen', id } })
    ).rejects.toThrow('失效')
  })

  it('hides restricted metadata in every tab response and rejects a pre-approved restricted frame', async () => {
    const current = makeRules()
    current.ai.defaults.access = 'allow'
    const { workspace, reference } = openDraft({
      siteStatus: configuredSiteStatus('EXAMPLE.COM.,restricted.test'),
      permissions: { current, canAsk: () => true }
    })
    const turn = workspace.beginTurn('draft')
    const signal = turn.stop.signal
    const { tabs } = JSON.parse(String(await turn.execute({ action: 'list' }, signal, 'list')))
    const tabId = tabs[0].tabId
    expect(tabId).toBeTruthy()
    expect(tabs).toEqual([{ tabId, active: true }])
    expect(
      JSON.parse(String(await turn.execute({ action: 'selected' }, signal, 'selected')))
    ).toEqual({ tabId })
    expect(
      JSON.parse(String(await turn.execute({ action: 'selectTab', tabId }, signal, 'select')))
    ).toEqual({ tabId })
    expect(turn.allows('https://restricted.test../frame')).toBe(false)
    await expect(turn.authorize('https://restricted.test/frame', signal)).rejects.toThrow(
      'site_status_blocked'
    )
    expect(turn.allows('https://allowed.test/frame')).toBe(true)
    expect(workspace.list({ version: 1 }).views[0].url).toBe(reference.url)
    workspace.dispose()
  })

  it('rejects restricted pages before a tool write or annotation, without bypassing local denial', async () => {
    const lookup = vi.fn(() => Promise.resolve(true))
    const { workspace, view, reference } = openDraft({ siteStatus: new BrowserSiteStatus(lookup) })
    const pick = vi.fn()
    Object.assign(view.contents, { executeJavaScriptInIsolatedWorld: pick })
    const input = {
      version: 1,
      viewId: reference.viewId,
      documentId: reference.documentId,
      command: { action: 'annotate' }
    } as const
    await expect(workspace.control(input)).rejects.toThrow('site_status_blocked')
    expect(pick).not.toHaveBeenCalled()
    const turn = workspace.beginTurn('draft', reference)
    await expect(turn.execute({ action: 'reload' }, turn.stop.signal, 'write')).rejects.toThrow(
      'site_status_blocked'
    )
    expect(view.reload).not.toHaveBeenCalled()
    expect(lookup).toHaveBeenCalledTimes(2)
    workspace.dispose()
    const local = openDraft({
      siteStatus: new BrowserSiteStatus(() => Promise.resolve(false)),
      readBrowserPolicy: () => Promise.resolve(rules('thread', 'deny'))
    })
    await expect(
      local.workspace.control({
        ...input,
        viewId: local.reference.viewId,
        documentId: local.reference.documentId
      })
    ).rejects.toThrow('navigation_denied')
    local.workspace.dispose()
  })

  it('cancels an open picker when a refreshed site decision restricts the document', async () => {
    const lookup = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const { workspace, view, reference } = openDraft({ siteStatus: new BrowserSiteStatus(lookup) })
    const pending = Promise.withResolvers<null>()
    const run = vi.fn((_world: number, [{ code }]: [{ code: string }]) => {
      if (code === 'globalThis.cancelPick?.()') pending.resolve(null)
      return pending.promise
    })
    Object.assign(view.contents, { executeJavaScriptInIsolatedWorld: run })
    const input = {
      version: 1,
      viewId: reference.viewId,
      documentId: reference.documentId,
      command: { action: 'annotate' }
    } as const
    const selecting = expect(workspace.control(input)).rejects.toThrow('site_status_blocked')
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86400001)
    try {
      await expect(workspace.control(input)).rejects.toThrow('site_status_blocked')
      await selecting
      expect(run).toHaveBeenCalledTimes(2)
      expect(workspace.list({ version: 1 }).views[0].annotationBlocked).toBe(true)
    } finally {
      clock.mockRestore()
      workspace.dispose()
    }
  })

  it('does not apply stale annotation or action decisions to another document', async () => {
    const response = Promise.withResolvers<boolean>()
    const { workspace, view, reference } = openDraft({
      siteStatus: new BrowserSiteStatus((host) =>
        host === 'example.com' ? response.promise : Promise.resolve(false)
      )
    })
    const pick = vi.fn()
    Object.assign(view.contents, { executeJavaScriptInIsolatedWorld: pick })
    const request = workspace.control({
      version: 1,
      viewId: reference.viewId,
      documentId: reference.documentId,
      command: { action: 'annotate' }
    })
    const turn = workspace.beginTurn('draft', reference)
    const writing = turn.execute({ action: 'reload' }, turn.stop.signal, 'write')
    Object.assign(view, { getURL: () => 'https://other.test/' })
    view.emitFinishLoad()
    response.resolve(false)
    await expect(request).rejects.toThrow(/已切换|失效/)
    await expect(writing).rejects.toThrow('document_changed')
    expect(view.reload).not.toHaveBeenCalled()
    expect(pick).not.toHaveBeenCalled()
    expect(workspace.list({ version: 1 }).views[0].annotationBlocked).toBeFalsy()
    workspace.dispose()
  })

  it('rejects an annotation if the owner or tab control changes while selecting', async () => {
    for (const change of ['bind', 'agent', 'navigate']) {
      const { workspace, view, reference } = openDraft()
      const pending = Promise.withResolvers<string>()
      Object.assign(view.contents, { executeJavaScriptInIsolatedWorld: () => pending.promise })
      const request = workspace.control({
        version: 1,
        viewId: reference.viewId,
        documentId: reference.documentId,
        command: { action: 'annotate' }
      })
      if (change === 'bind') workspace.bindConversation('draft', 'thread')
      if (change === 'agent') workspace.beginTurn('draft', reference)
      if (change === 'navigate') view.emitFinishLoad()
      pending.resolve('image')
      await expect(request).rejects.toThrow(/已切换|失效/)
      workspace.dispose()
    }
  })

  it('revokes grants and resolves pending prompts in every window when a rule changes', async () => {
    let allow = true
    const permissions = { canAsk: () => allow }
    const a = openDraft({ permissions })
    const b = openDraft({ permissions })
    const origin = new URL(a.reference.url).origin
    const done = vi.fn()
    for (const { workspace, view } of [a, b])
      expect(workspace.requestPermission(view.contents, origin, 'geolocation', done)).toBe(true)
    await a.workspace.control({
      version: 1,
      viewId: a.reference.viewId,
      documentId: a.reference.documentId,
      command: {
        action: 'permission',
        id: a.workspace.list({ version: 1 }).views[0].prompt!.id,
        allow: true
      }
    })
    expect(done).toHaveBeenCalledWith(true)
    allow = false
    for (const { workspace } of [a, b]) workspace.applyPermissionRules()
    expect(done).toHaveBeenLastCalledWith(false)
    b.workspace.requestPermission(b.view.contents, origin, 'geolocation', done)
    expect(done.mock.calls).toEqual([[true], [false], [false]])
    allow = true
    expect(a.workspace.checkPermission(a.view.contents, origin, 'geolocation')).toBe(false)
    for (const { workspace } of [a, b]) workspace.dispose()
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

describe('background browser tabs', () => {
  function setup(): {
    service: BrowserWorkspaceService
    views: FakeBrowserView[]
    suspended: string[]
    open: (workspaceId: string) => string
    advance: (ms: number) => void
  } {
    let now = 1
    const views: FakeBrowserView[] = []
    const suspended: string[] = []
    const service = new BrowserWorkspaceService({
      host: {
        ...createHost(new FakeBrowserView()),
        createView: () => {
          const view = new FakeBrowserView()
          views.push(view)
          return view
        }
      },
      now: () => new Date(now++)
    })
    service.onEvent((e) => {
      if (e.type === 'suspended') suspended.push(e.view.tabId!)
    })
    const open = (workspaceId: string): string => {
      service.setWorkspaceVisibility(workspaceId, true)
      const tabId = 'browser:' + views.length
      const { viewId } = service.create({
        version: 1,
        tabId,
        workspaceId,
        bounds,
        url: 'https://example.com/'
      })
      views.at(-1)!.emitFinishLoad()
      return viewId
    }
    return {
      service,
      views,
      suspended,
      open,
      advance: (ms: number) => {
        now += ms
      }
    }
  }

  it('conceals a workspace without discarding the document and refuses late reveals', () => {
    const { service, views, open } = setup()
    const id = open('conversation:a')
    service.setWorkspaceVisibility('conversation:a', false)
    expect(service.show({ version: 1, viewId: id }).visible).toBe(false)
    expect(service.beginTurn('a').stop.signal.aborted).toBe(true)
    service.setWorkspaceVisibility('conversation:a', true)
    expect(service.show({ version: 1, viewId: id }).visible).toBe(true)
    service.setWorkspaceVisibility('conversation:b', true)
    expect(service.show({ version: 1, viewId: id }).visible).toBe(false)
    service.setWorkspaceVisibility('conversation:a', true)
    expect(
      service.create({ version: 1, tabId: 'browser:0', workspaceId: 'conversation:a', bounds })
        .viewId
    ).toBe(id)
    expect(views).toHaveLength(1)
    expect(views[0].loadURL).toHaveBeenCalledTimes(1)
  })
  it('evicts an older secondary tab before an expired selection or the current conversation', () => {
    const { service, views, suspended, open, advance } = setup()
    open('conversation:expired')
    open('conversation:other')
    open('conversation:other')
    open('conversation:other')
    views[1].contents.isCurrentlyAudible = () => true
    advance(31 * 60000)
    for (let i = 0; i < 29; i++) open('conversation:' + i)
    service.setWorkspaceVisibility('conversation:current', true)
    expect(suspended).toEqual(['browser:2'])
    expect(views[1].destroy).not.toHaveBeenCalled()
    expect(views[2].destroy).toHaveBeenCalledOnce()
    open('conversation:current')
    service.setWorkspaceVisibility('conversation:last', true)
    expect(suspended).toEqual(['browser:2', 'browser:0'])
  })
  it('allows more than 32 protected selections until 30 minutes elapse', () => {
    const { service, suspended, open, advance } = setup()
    for (let i = 0; i < 34; i++) open('conversation:' + i)
    service.setWorkspaceVisibility('conversation:last', true)
    advance(29 * 60000)
    service.setWorkspaceVisibility('conversation:last', true)
    expect(suspended).toEqual([])
    advance(60000)
    service.setWorkspaceVisibility('conversation:last', true)
    expect(suspended).toEqual(['browser:0', 'browser:1'])
  })
})
