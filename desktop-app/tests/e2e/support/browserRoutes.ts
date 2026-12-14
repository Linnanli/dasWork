import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserRoutes } from './browserRoutesHost'
import { checkClipboards } from './browserRoutesClipboard'
import { checkFeatureRouting } from './browserRoutesFeatures'
import type {
  BrowserControl,
  BrowserWorkspaceViewSnapshot
} from '../../../src/shared/browserWorkspaceApi'

type Tab = { tabId: string; url: string; state: string; title: string; visible: boolean }
type Role = 'parent' | 'other'

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No loopback server')
  return 'http://127.0.0.1:' + address.port
}

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test('BROWSER-P1-ROUTES isolates native tabs, popup references, release and handoff without chat', async () => {
  const popup = '/' + randomUUID()
  let arrivals = 0
  let loading = false
  let navigation = 'idle'
  let visits = 0
  const site = (): Server =>
    createServer((request, response) => {
      if (request.url === '/interrupt') {
        navigation = 'pending'
        response.once('close', () => {
          navigation = 'cancelled'
        })
        return
      }
      if (request.url === '/slow') {
        loading = true
        return
      }
      if (request.url === popup) visits++
      if (request.url === '/next-arrival') arrivals++
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      })
      if (request.url === '/next') {
        response.end(
          '<!doctype html><a href="/next-arrival">继续</a>' +
            '<script>onbeforeunload=e=>{e.preventDefault();e.returnValue=true}</script>'
        )
        return
      }
      response.end(
        '<!doctype html><title>同名草稿</title><body data-inputs="0"><label>草稿<textarea oninput="document.body.dataset.inputs++">稿件' +
          request.url +
          '</textarea></label><a target="_blank" href="' +
          popup +
          '">查看详情</a>' +
          (request.url === '/a'
            ? '<button id="login" onclick="this.textContent=\'已模拟登录\'">模拟登录</button>'
            : '') +
          '</body>'
      )
    })
  const first = site()
  const second = site()
  const dir = await mkdtemp(join(tmpdir(), 'dw-browser-routes-'))
  let application: ElectronApplication | undefined
  try {
    const origin = await listen(first)
    const a = origin + '/a',
      b = origin + '/b',
      c = (await listen(second)).replace('127.0.0.1', 'localhost') + '/c',
      d = origin + '/d'
    const entry = join(dir, 'main.cjs')
    await build({
      entryPoints: ['tests/e2e/support/browserRoutesHost.ts'],
      outfile: entry,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron']
    })
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (pair): pair is [string, string] =>
          pair[0] !== 'ELECTRON_RUN_AS_NODE' && typeof pair[1] === 'string'
      )
    )
    const app = await _electron.launch({
      args: [
        entry,
        '--user-data-dir=' + join(dir, 'profile'),
        '--no-proxy-server',
        '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
      ],
      env: {
        ...env,
        DASWORK_ROUTES_URLS: JSON.stringify([a, b, c, d]),
        DASWORK_BROWSER_ALLOWED_FEATURES: 'webmcp,cdp',
        DASWORK_BROWSER_WEBMCP_ENABLED: '1',
        DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED: '1'
      }
    })
    application = app
    await app.firstWindow()
    const run = (op: object, role: Role = 'parent'): Promise<string> =>
      app.evaluate(
        (_, input) => (globalThis as unknown as { routes: BrowserRoutes }).routes.run(input),
        { role, op }
      )
    const tabs = async (role: Role = 'parent'): Promise<Tab[]> =>
      JSON.parse(await run({ action: 'list' }, role)).tabs
    const select = (tab: Tab, role: Role = 'parent'): Promise<string> =>
      run({ action: 'selectTab', tabId: tab.tabId }, role)
    const views = (): Promise<BrowserWorkspaceViewSnapshot[]> =>
      app.evaluate(
        () =>
          (globalThis as unknown as { routes: BrowserRoutes }).routes.workspace.list({ version: 1 })
            .views
      )
    const page = async (url: string): Promise<BrowserWorkspaceViewSnapshot> =>
      (await views()).find((view) => view.url === url && view.state === 'ready')!
    const control = async (url: string, command: BrowserControl['command']): Promise<void> => {
      const { viewId, documentId } = await page(url)
      await app.evaluate(
        async (_, request) => {
          await (globalThis as unknown as { routes: BrowserRoutes }).routes.workspace.control(
            request
          )
        },
        { version: 1 as const, viewId, documentId: documentId!, command }
      )
    }
    await expect(run({ action: 'nameSession', name: '  ' })).rejects.toThrow('Invalid browser')
    await expect(run({ action: 'nameSession', name: '  对照页  ' })).resolves.toBe('accepted')
    await expect.poll(async () => (await tabs()).filter((t) => t.state === 'ready').length).toBe(3)
    // Main invalidates the old document as soon as navigation starts.
    // Enter may already have been delivered by the time keyUp runs.
    const source = JSON.parse(await run({ action: 'new', url: origin + '/next' }))
    const leaving: string[] = []
    app.context().once('dialog', (dialog) => leaving.push(dialog.type()))
    const destination = origin + '/next-arrival'
    expect(
      await run({
        action: 'keypress',
        locator: { css: 'a' },
        key: 'Enter',
        expectNavigation: { url: destination, waitUntil: 'load' }
      })
    ).toBe('pressed')
    expect(JSON.parse(await run({ action: 'info' }))).toMatchObject({
      tabId: source.tabId,
      url: destination
    })
    expect(leaving).toEqual(['beforeunload'])
    expect(arrivals).toBe(1)
    await run({ action: 'close' })
    await checkFeatureRouting(app, run, origin)
    await expect.poll(async () => (await tabs('other'))[0]?.state).toBe('ready')
    const [A, B, C] = await tabs()
    expect([A.url, B.url, C.url]).toEqual([a, b, c])
    expect(A.title).toBe(B.title)
    expect(A.tabId).not.toBe(B.tabId)
    const [D] = await tabs('other')
    expect(D.url).toBe(d)
    await expect(select(A, 'other')).rejects.toThrow('tab_not_found')
    await expect(select(D)).rejects.toThrow('tab_not_found')
    await select(A)
    const ref = (await run({ action: 'snapshot' }))
      .split('\n')
      .find((line) => line.includes('[textbox]') && line.includes('草稿'))
      ?.match(/@e\d+/)?.[0]
    expect(ref).toBeTruthy()
    await select(B)
    await expect(run({ action: 'append', ref, text: '不应生效' })).rejects.toThrow('stale_ref')
    const draft = { action: 'read', locator: { css: 'textarea' }, property: 'value' }
    expect(await run(draft)).toBe('稿件/b')
    await run({ action: 'click', locator: { role: 'link', name: '查看详情' } })
    await expect
      .poll(async () => (await tabs()).find((t) => t.url === origin + popup)?.state)
      .toBe('ready')
    expect(visits).toBe(1)
    const opened = (await tabs()).find((t) => t.url === origin + popup)!
    expect(JSON.parse(await run({ action: 'info' })).tabId).toBe(B.tabId)
    await select(opened)
    expect(await run(draft)).toBe('稿件' + popup)
    await run({ action: 'close' })
    await expect(select(opened)).rejects.toThrow('tab_not_found')
    await select(A)
    await run({ action: 'append', ref, text: '已核对' })
    expect(await run(draft)).toBe('稿件/a已核对')
    const retained: Tab = JSON.parse(await run({ action: 'new', url: origin + '/keep' }))
    await run({ action: 'retain', status: 'deliverable' })
    await run({ action: 'retain', status: 'handoff' })
    await run({ action: 'new', url: origin + '/discard' })
    const next = (): Promise<void> =>
      app.evaluate(() => {
        const { routes } = globalThis as unknown as { routes: BrowserRoutes }
        routes.end('parent')
        routes.begin('parent')
      })
    const interrupt = (): Promise<void> =>
      app.evaluate(() =>
        (globalThis as unknown as { routes: BrowserRoutes }).routes.end('parent', true)
      )
    await next()
    expect((await tabs()).map((t) => t.url)).toEqual([a, b, c, retained.url])
    await select(retained)
    expect(await run(draft)).toBe('稿件/keep')
    await next()
    await expect(select(retained)).rejects.toThrow('tab_not_found')
    await select(A)
    await expect(run({ action: 'append', ref, text: '迟到' })).rejects.toThrow('stale_ref')
    expect(await run(draft)).toBe('稿件/a已核对')
    const oldA = await page(a)
    // Drive the workspace permission callback with the real WebContents. No
    // platform permission is requested or granted by this fixture.
    const permission = (): Promise<boolean | 'hidden'> =>
      app.evaluate(
        ({ webContents }, url) =>
          new Promise<boolean | 'hidden'>((resolve) => {
            const { workspace } = (globalThis as unknown as { routes: BrowserRoutes }).routes
            const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)!
            if (!workspace.requestPermission(wc, new URL(url).origin, 'notifications', resolve))
              resolve('hidden')
          }),
        a
      )
    const beforeMove = permission()
    await expect.poll(async () => (await page(a)).prompt?.id).toBeTruthy()
    const prompt = (await page(a)).prompt!.id
    await control(a, { action: 'detach' })
    await expect.poll(async () => (await page(a)).prompt, { timeout: 1500 }).toBeUndefined()
    await expect(beforeMove).resolves.toBe(false)
    await expect(control(a, { action: 'permission', id: prompt, allow: true })).rejects.toThrow()
    expect(await page(a)).toMatchObject({ detached: true, documentId: oldA.documentId })
    const windows = (): Promise<string[]> =>
      app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().map((w) => w.getTitle()))
    await expect.poll(windows).toContain('DasWork · ' + origin)
    const beforeHide = permission()
    await expect.poll(async () => (await page(a)).prompt?.id).toBeTruthy()
    await run({ action: 'hide' })
    await expect.poll(async () => (await page(a)).prompt, { timeout: 1500 }).toBeUndefined()
    await expect(beforeHide).resolves.toBe(false)
    await expect(permission()).resolves.toBe('hidden')
    expect(JSON.parse(await run({ action: 'info' })).visible).toBe(false)
    await run({ action: 'show' })
    expect(JSON.parse(await run({ action: 'info' })).visible).toBe(true)
    const beforeDock = permission()
    await expect.poll(async () => (await page(a)).prompt?.id).toBeTruthy()
    await control(a, { action: 'dock' })
    await expect.poll(async () => (await page(a)).prompt, { timeout: 1500 }).toBeUndefined()
    await expect(beforeDock).resolves.toBe(false)
    await expect.poll(windows).toHaveLength(1)
    expect(await page(a)).toMatchObject({ detached: false, documentId: oldA.documentId })
    await control(a, { action: 'detach' })
    await app.evaluate(({ BaseWindow }, title) => {
      BaseWindow.getAllWindows()
        .find((w) => w.getTitle() === title)!
        .close()
    }, 'DasWork · ' + origin)
    await expect.poll(windows).toHaveLength(1)
    expect(await page(a)).toMatchObject({ detached: false, documentId: oldA.documentId })
    expect(await run(draft)).toBe('稿件/a已核对')

    // Handoff is a serialized action of one route. Another conversation may proceed.
    for (const target of [B, C, A]) {
      await select(target)
      expect(await run(draft)).toContain('稿件')
    }
    await select(D, 'other')
    const login = run({ action: 'handoff' })
    await expect.poll(async () => (await page(a)).handoffId).toBeTruthy()
    const id = (await page(a)).handoffId!
    for (const op of [
      { action: 'list' },
      { action: 'new', url: a },
      draft,
      { action: 'selectTab', tabId: B.tabId },
      { action: 'selectTab', tabId: C.tabId },
      { action: 'navigate', url: c },
      { action: 'wait', delayMs: 10 },
      { action: 'append', locator: draft.locator, text: '迟到' }
    ]) {
      await expect(run(op)).rejects.toThrow('browser_busy')
    }
    expect((await tabs('other')).map((t) => t.url)).toEqual([d])
    await run({ action: 'navigate', url: d }, 'other')
    await run({ action: 'wait', delayMs: 10 }, 'other')
    await run({ action: 'append', locator: draft.locator, text: '独立' }, 'other')
    expect(await run(draft, 'other')).toBe('稿件/d独立')
    // Simulate the human action outside the browser tool, with no credentials.
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      await wc.executeJavaScript('document.getElementById("login").click()')
    }, a)
    await control(a, { action: 'resume', id })
    await expect(login).resolves.toContain('returned')
    expect(await run({ action: 'snapshot' })).toContain('已模拟登录')
    expect(await run(draft)).toBe('稿件/a已核对')
    for (const target of [B, C]) {
      await select(target)
      expect(await run(draft)).toBe('稿件' + new URL(target.url).pathname)
    }
    await select(A)
    const stale = expect(run({ action: 'handoff' })).rejects.toThrow('cancelled')
    await expect.poll(async () => (await page(a)).handoffId).toBeTruthy()
    const later = (await page(a)).handoffId!
    await expect(control(a, { action: 'resume', id })).rejects.toThrow()
    await control(a, { action: 'release' })
    await stale
    await expect(control(a, { action: 'resume', id: later })).rejects.toThrow()
    await expect(tabs()).rejects.toThrow('cancelled')
    expect((await views()).map((t) => t.controlled)).toEqual([false, false, false, true])
    await next()
    await select(A)
    const loginInterrupted = expect(run({ action: 'handoff' })).rejects.toThrow('cancelled')
    await expect.poll(async () => (await page(a)).handoffId).toBeTruthy()
    const oldLogin = (await page(a)).handoffId!
    await interrupt()
    await loginInterrupted
    await expect(control(a, { action: 'resume', id: oldLogin })).rejects.toThrow()
    expect(await run(draft, 'other')).toBe('稿件/d独立')
    await next()
    await select(A)
    for (const action of ['release', 'revokeSite'] as const) {
      const waitFor = '放行输入' + action
      const pending = expect(
        run({ action: 'append', locator: draft.locator, text: '迟到', waitFor })
      ).rejects.toThrow('cancelled')
      await expect
        .poll(() =>
          app.evaluate(
            ({ webContents }, url) =>
              webContents
                .getAllWebContents()
                .find((w) => w.getURL() === url)
                ?.debugger.isAttached(),
            a
          )
        )
        .toBe(true)
      await expect(run({ action: 'handoff' })).rejects.toThrow('browser_busy')
      await control(a, { action })
      await pending
      expect(await page(a)).toMatchObject({ controlled: false, siteAllowed: action === 'release' })
      expect((await page(b)).siteAllowed).toBe(action === 'release')
      expect((await page(c)).siteAllowed).toBe(true)
      expect(await page(d)).toMatchObject({ controlled: true, siteAllowed: true })
      expect(
        await app.evaluate(
          async ({ webContents }, { url, text }) => {
            const wc = webContents.getAllWebContents().find((w) => w.getURL() === url)!
            return wc.executeJavaScript(
              'document.body.append(' + JSON.stringify(text) + '); document.body.dataset.inputs'
            )
          },
          { url: a, text: waitFor }
        )
      ).toBe('1')
      await next()
      await select(A)
      expect(await run(draft)).toBe('稿件/a已核对')
    }
    const stopped = expect(run({ action: 'navigate', url: origin + '/slow' })).rejects.toThrow(
      'navigation_failed'
    )
    await expect.poll(() => loading).toBe(true)
    await app.evaluate(
      (_, viewId) =>
        (globalThis as unknown as { routes: BrowserRoutes }).routes.workspace.stop({
          version: 1,
          viewId
        }),
      oldA.viewId
    )
    await stopped
    expect(await page(a)).toMatchObject({
      controlled: true,
      siteAllowed: true,
      documentId: expect.any(String)
    })
    expect((await page(a)).documentId).not.toBe(oldA.documentId)
    await expect(run({ action: 'append', locator: draft.locator, text: '迟到' })).rejects.toThrow(
      'document_changed'
    )
    await run({ action: 'snapshot' })
    expect(await run(draft)).toBe('稿件/a已核对')
    const interrupted = run({ action: 'navigate', url: origin + '/interrupt' }).catch(
      (e: Error) => e.message
    )
    await expect.poll(() => navigation).toBe('pending')
    await interrupt()
    await expect.poll(() => navigation).toBe('cancelled')
    await expect(interrupted).resolves.toContain('cancelled')
    expect(await page(a)).toMatchObject({ controlled: false, siteAllowed: true })
    await next()
    await select(A)
    expect(await run(draft)).toBe('稿件/a已核对')
    await checkClipboards(app, a, b, d, c)
    await control(a, { action: 'detach' })
    await app.evaluate(() =>
      (globalThis as unknown as { routes: BrowserRoutes }).routes.workspace.disposeWorkspace(
        'conversation:parent'
      )
    )
    await expect.poll(windows).toHaveLength(1)
    expect((await views()).filter((v) => v.state !== 'destroyed').map((v) => v.url)).toEqual([d])
  } finally {
    await application?.close()
    for (const server of [first, second]) {
      server.close()
      server.closeAllConnections()
    }
    await rm(dir, { recursive: true, force: true })
  }
})
