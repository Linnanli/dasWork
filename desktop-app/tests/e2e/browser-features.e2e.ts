import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserHost } from './support/browserOperationsHost'
import './support/browserRoutes'

test.use({ trace: 'off', screenshot: 'off' })

test('BROWSER-P1-FEATURES restores dimensions, bundles cached assets and exports local document and video fixtures', async () => {
  const css =
    'body {background-image:url("/art.svg?code=fixture-secret")} @media(max-width:480px){#wide{display:none}}'
  const art =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>'
  let imageRequests = 0
  const retries: string[] = []
  const server = createServer((request, response) => {
    if (request.url === '/theme.css') {
      response.writeHead(200, { 'Content-Type': 'text/css' })
      response.end(css)
    } else if (
      ['/retry.svg', '/wrong.svg', '/remote.svg', '/redirect.svg', '/never.svg'].includes(
        request.url ?? ''
      )
    ) {
      if (request.headers['sec-fetch-dest'] === 'image') {
        response.writeHead(204, { 'Cache-Control': 'no-store', 'Content-Type': 'image/svg+xml' })
        response.end()
        return
      }
      retries.push(request.url!)
      if (request.url === '/remote.svg' || request.url === '/redirect.svg') {
        const origin = 'http://127.0.0.1:' + request.socket.localPort
        response.setHeader('Access-Control-Allow-Origin', origin)
        response.setHeader('Access-Control-Allow-Credentials', 'true')
        if (request.url === '/redirect.svg') {
          response.writeHead(302, { Location: origin + '/never.svg' })
          response.end()
          return
        }
      }
      response.writeHead(200, {
        'Content-Type': request.url === '/wrong.svg' ? 'text/html' : 'image/svg+xml'
      })
      response.end(art)
    } else if (request.url?.startsWith('/art.svg')) {
      ++imageRequests
      response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
      response.end(art)
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(
        '<!doctype html><link rel="stylesheet" href="/theme.css"><body>' +
          '<h1 id="wide">wide screen</h1><img src="/art.svg?code=fixture-secret">' +
          '<svg aria-label="icon" width="8" height="8"><rect width="7" height="7"/></svg>' +
          '<svg onload="void 0"><title>unsafe SVG</title></svg>' +
          '<input type="password" value="fixture-secret" hidden>'
      )
    }
  })
  const directory = await mkdtemp(join(tmpdir(), 'dw-browser-features-'))
  let application: ElectronApplication | undefined
  const artifacts: string[] = []
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No loopback server')
    const url = 'http://127.0.0.1:' + address.port + '/'
    const assetOrigin = 'http://localhost:' + address.port
    const entry = join(directory, 'main.cjs')
    await build({
      entryPoints: ['tests/e2e/support/browserOperationsHost.ts'],
      outfile: entry,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron']
    })
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] =>
          entry[0] !== 'ELECTRON_RUN_AS_NODE' && typeof entry[1] === 'string'
      )
    )
    const app = await _electron.launch({
      args: [
        entry,
        '--user-data-dir=' + join(directory, 'profile'),
        '--no-proxy-server',
        '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
      ],
      env: {
        ...env,
        DASWORK_LOCAL_OPERATIONS_URL: url,
        DASWORK_LOCAL_ASSET_ORIGIN: assetOrigin,
        DASWORK_BROWSER_ALLOWED_FEATURES: 'webmcp,cdp',
        DASWORK_BROWSER_WEBMCP_ENABLED: '1',
        DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED: '1'
      }
    })
    application = app
    const view = await app.firstWindow()
    await view.waitForURL(url)
    const run = (operation: object): Promise<string> =>
      app.evaluate(
        (_, input) => (globalThis as unknown as BrowserHost).invokePageFeature(input),
        operation
      )
    const metrics = (): Promise<number[]> => view.evaluate(() => [innerWidth, innerHeight])
    const fetchTools = { action: 'webmcp', method: 'fetchTools' }
    const deny = async (action: string): Promise<void> => {
      await app.evaluate((_, value) => {
        process.env.DASWORK_FIXTURE_DENY = value
      }, action)
    }
    expect(JSON.parse(await run(fetchTools))).toEqual({ tools: [] })
    // The pinned Electron may lack native WebMCP. Exercise the real host and
    // document lifetime with a page-provided modelContext contract fixture.
    await view.evaluate(() => {
      let registered = true
      const context = Object.assign(new EventTarget(), {
        register(enabled: boolean) {
          registered = enabled
          context.dispatchEvent(new Event('toolchange'))
        },
        getTools: async () =>
          registered
            ? [
                {
                  window,
                  origin,
                  name: 'quote',
                  description: 'Calculate a quote',
                  annotations: { readOnlyHint: true },
                  inputSchema: JSON.stringify({ type: 'object' })
                },
                { window, origin: 'https://other.test', name: 'wrong-origin' }
              ]
            : [],
        executeTool: async (tool: { name: string }, input: string) => {
          document.body.dataset.calls = String(Number(document.body.dataset.calls ?? '0') + 1)
          return { name: tool.name, total: JSON.parse(input).quantity * 7 }
        }
      })
      Object.defineProperty(document, 'modelContext', { value: context })
    })
    const tools = JSON.parse(await run(fetchTools)).tools
    expect(tools).toMatchObject([{ name: 'quote', inputSchema: { type: 'object' } }])
    const handle = tools[0].handle
    expect(
      JSON.parse(await run({ action: 'webmcp', method: 'description', handle }))
    ).toMatchObject({
      description: 'Calculate a quote'
    })
    const call = { action: 'webmcp', method: 'call', handle, input: { quantity: 5 } }
    await deny('webmcp')
    await expect(run(call)).rejects.toThrow('permission_denied')
    expect(await view.locator('body').getAttribute('data-calls')).toBeNull()
    await deny('')
    expect(JSON.parse(await run(call))).toEqual({ name: 'quote', total: 35 })
    await view.evaluate(() => Reflect.get(document, 'modelContext').register(false))
    await expect(run(call)).rejects.toThrow('stale_tool')
    expect(JSON.parse(await run(fetchTools))).toEqual({ tools: [] })
    await view.evaluate(() => Reflect.get(document, 'modelContext').register(true))
    await expect(run(call)).rejects.toThrow('stale_tool')
    expect(await view.locator('body').getAttribute('data-calls')).toBe('1')
    const nextHandle = JSON.parse(await run(fetchTools)).tools[0].handle
    expect(nextHandle).not.toBe(handle)
    await view.evaluate(() => {
      const context = Reflect.get(document, 'modelContext')
      context.register(false)
      context.register(true)
    })
    await expect(run({ ...call, handle: nextHandle })).rejects.toThrow('stale_tool')
    expect(await view.locator('body').getAttribute('data-calls')).toBe('1')
    const reloadHandle = JSON.parse(await run(fetchTools)).tools[0].handle
    const readEvents = { action: 'cdp', method: 'readEvents' }
    const layout = { action: 'cdp', method: 'send', command: 'Page.getLayoutMetrics' }
    await deny('cdp')
    await expect(run(layout)).rejects.toThrow('permission_denied')
    await deny('')
    expect(JSON.parse(await run(layout)).cssLayoutViewport.clientWidth).toBe((await metrics())[0])
    const performance = JSON.parse(await run({ ...layout, command: 'Performance.getMetrics' }))
    expect(performance.metrics).toContainEqual(expect.objectContaining({ name: 'Nodes' }))
    const counters = JSON.parse(await run({ ...layout, command: 'Memory.getDOMCounters' }))
    expect(counters).toEqual({
      documents: expect.any(Number),
      nodes: expect.any(Number),
      jsEventListeners: expect.any(Number)
    })
    expect(counters.nodes).toBeGreaterThan(0)
    const { cursor } = JSON.parse(await run(readEvents))
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(830, 615)
    )
    const changes = JSON.parse(
      await run({
        ...readEvents,
        afterSequence: cursor,
        methods: ['Page.frameResized'],
        timeoutMs: 2000
      })
    )
    expect(changes.events[0]).toMatchObject({ method: 'Page.frameResized' })
    expect(changes.cursor).toBeGreaterThan(cursor)
    expect(JSON.parse(await run({ ...readEvents, afterSequence: changes.cursor })).events).toEqual(
      []
    )
    await view.reload()
    await expect(run({ ...call, handle: reloadHandle })).rejects.toThrow('stale_tool')
    expect(JSON.parse(await run(readEvents))).toMatchObject({ cursor: 0, events: [] })
    const normal = await metrics()
    await run({ action: 'viewport', method: 'set', width: 1, height: 1 })
    await expect.poll(metrics).toEqual([240, 160])
    await run({ action: 'viewport', method: 'set', width: 9999, height: 65535 })
    await expect.poll(metrics).toEqual([4096, 4096])
    await run({ action: 'viewport', method: 'set', width: 390, height: 844 })
    await expect.poll(metrics).toEqual([390, 844])
    await expect(view.locator('#wide')).toBeHidden()
    const list = { action: 'pageAssets', method: 'list' }
    const raw = await run(list)
    expect(raw).not.toContain('fixture-secret')
    expect(raw).not.toContain('unsafe SVG')
    const inventory = JSON.parse(raw)
    expect(inventory.inlineSvgs).toMatchObject([{ name: 'icon' }])
    expect(inventory.assets).toContainEqual(
      expect.objectContaining({
        kind: 'image',
        url: url + 'art.svg',
        sources: expect.arrayContaining([
          { kind: 'attribute', property: 'src' },
          { kind: 'computedStyle', property: 'background-image' }
        ])
      })
    )
    expect(await metrics()).toEqual([390, 844])
    await run({ action: 'viewport', method: 'reset' })
    await expect.poll(metrics).toEqual(normal)
    await expect(view.locator('#wide')).toBeVisible()
    await view.evaluate(() => {
      const extra = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      extra.setAttribute('aria-label', 'later')
      document.body.append(extra)
    })
    const refreshed = JSON.parse(await run(list))
    expect(refreshed.id).not.toEqual(inventory.id)
    expect(refreshed.inlineSvgs).toMatchObject([{ name: 'icon' }, { name: 'later' }])
    const count = imageRequests
    const bundle = {
      action: 'pageAssets',
      method: 'bundle',
      inventoryId: inventory.id,
      kinds: ['image']
    }
    const result = JSON.parse(await run(bundle))
    artifacts.push(result.directoryPath)
    expect(result.failures).toEqual([])
    expect(result.summary).toMatchObject({ requestedCount: 2, downloadedCount: 2, failedCount: 0 })
    expect(imageRequests).toBe(count)
    const manifest = await readFile(result.manifestPath, 'utf8')
    expect(manifest).not.toContain('fixture-secret')
    expect(JSON.parse(manifest).assets).toEqual(result.assets)
    expect(await readFile(result.assets[0].path, 'utf8')).toContain('<circle')
    expect(await readFile(result.assets[1].path, 'utf8')).toContain('<rect')
    const observeImages = (paths: string[]): Promise<void> =>
      view.evaluate(async (urls) => {
        for (const path of urls) {
          const image = new Image()
          document.body.append(image)
          image.src = path
          await image.decode().catch(() => undefined)
        }
      }, paths)
    await observeImages(['/retry.svg', '/wrong.svg'])
    const mixed = { ...bundle, inventoryId: JSON.parse(await run(list)).id }
    await deny('pageAssets')
    await expect(run(mixed)).rejects.toThrow('permission_denied')
    expect(retries).toEqual([])
    await deny('')
    const partial = JSON.parse(await run(mixed))
    artifacts.push(partial.directoryPath)
    expect(retries).toEqual(['/retry.svg', '/wrong.svg'])
    expect(partial.summary).toMatchObject({ requestedCount: 5, downloadedCount: 4, failedCount: 1 })
    expect(partial.failures).toMatchObject([{ name: 'wrong.svg', reason: 'content_type_mismatch' }])
    const retried = partial.assets.find((asset: { name: string }) => asset.name === 'retry.svg')
    expect(await readFile(retried.path, 'utf8')).toContain('<circle')
    expect(JSON.parse(await readFile(partial.manifestPath, 'utf8')).failures).toEqual(
      partial.failures
    )
    retries.length = 0
    await observeImages([assetOrigin + '/remote.svg', assetOrigin + '/redirect.svg'])
    const other = JSON.parse(await run(list))
    const assetIds = other.assets
      .filter((item: { url: string }) => item.url.startsWith(assetOrigin + '/'))
      .map((item: { id: string }) => item.id)
    expect(assetIds).toHaveLength(2)
    const remote = { ...bundle, inventoryId: other.id, assetIds }
    await deny('resource')
    await expect(run(remote)).rejects.toThrow('permission_denied')
    expect(retries).toEqual([])
    await deny('')
    const foreign = JSON.parse(await run(remote))
    artifacts.push(foreign.directoryPath)
    expect(retries).toEqual(['/remote.svg', '/redirect.svg'])
    expect(foreign.summary).toMatchObject({ downloadedCount: 1, failedCount: 1 })
    expect(foreign.failures).toMatchObject([
      { name: 'redirect.svg', reason: 'resource_unavailable' }
    ])
    expect(await readFile(foreign.assets[0].path, 'utf8')).toContain('<circle')
    await view.evaluate(() => {
      document.querySelector('input')!.hidden = false
    })
    await expect(run(list)).rejects.toThrow('user_required')
    await expect(run(bundle)).rejects.toThrow('user_required')
    await view.reload()
    await expect(run(bundle)).rejects.toThrow('stale_inventory')

    // Intercept the entire HTTPS scheme in this disposable profile. The two
    // provider pages and every subsequent export response are local fixtures.
    await app.evaluate(({ session }) => {
      session.defaultSession.protocol.handle('https', (request) => {
        const endpoint = new URL(request.url)
        const html = (body: string): Response =>
          new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        if (endpoint.pathname === '/document/d/demo/edit')
          return html('<title>Demo - Google Docs</title>')
        if (
          endpoint.pathname === '/document/d/demo/export' &&
          endpoint.searchParams.get('format') === 'md'
        ) {
          return new Response('Doc fixture\n[icon]: <data:image/png;base64,abc>\nEnd')
        }
        if (endpoint.pathname === '/watch')
          return html(
            '<div id="movie_player"></div><script>' +
              'let on=false; Object.assign(document.getElementById("movie_player"),{' +
              'getVideoData(){return {video_id:"a_b-c123456"}},isSubtitlesOn(){return on},' +
              'toggleSubtitles(){on=!on},toggleSubtitlesOn(){on=true;fetch("/api/timedtext?v=a_b-c123456&lang=en")}' +
              '});</script>'
          )
        if (endpoint.pathname === '/api/timedtext') {
          if (endpoint.searchParams.get('fmt') !== 'json3') return new Response('Track')
          return Response.json({
            events: [{ tStartMs: 61000, segs: [{ utf8: 'Transcript fixture' }] }]
          })
        }
        return new Response(null, { status: 404 })
      })
    })
    await view.goto('https://docs.google.com/document/d/demo/edit')
    const markdown = await run({ action: 'exportGsuite', format: 'md' })
    artifacts.push(dirname(markdown))
    expect(await readFile(markdown, 'utf8')).toBe('Doc fixture\nEnd')
    await view.goto('https://www.youtube.com/watch?v=a_b-c123456')
    const captions = await run({ action: 'exportYouTubeTranscript' })
    artifacts.push(dirname(captions))
    expect(await readFile(captions, 'utf8')).toContain('[1:01] Transcript fixture')
    expect(
      await view.evaluate(() =>
        (
          document.querySelector('#movie_player') as unknown as { isSubtitlesOn(): boolean }
        ).isSubtitlesOn()
      )
    ).toBe(false)
    await view.evaluate(() => {
      const player = document.getElementById('movie_player')!
      Object.assign(player, { getVideoData: () => ({ video_id: 'other' }) })
    })
    await expect(run({ action: 'exportYouTubeTranscript' })).rejects.toThrow(
      'transcript_unavailable'
    )
    await view.evaluate(() => {
      const player = document.getElementById('movie_player')!
      Object.assign(player, {
        getVideoData: () => ({ video_id: 'a_b-c123456' }),
        toggleSubtitlesOn: () => undefined
      })
    })
    await expect(run({ action: 'exportYouTubeTranscript' })).rejects.toThrow(
      'transcript_unavailable'
    )
  } finally {
    await application?.close()
    server.close()
    for (const artifact of artifacts)
      await rm(artifact, { recursive: true, force: true, maxRetries: 3 })
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
