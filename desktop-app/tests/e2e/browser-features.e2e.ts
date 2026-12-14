import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserHost } from './support/browserOperationsHost'

test.use({ trace: 'off', screenshot: 'off' })

test('BROWSER-P1-FEATURES restores dimensions, bundles cached assets and exports local document and video fixtures', async () => {
  const css =
    'body {background-image:url("/art.svg?code=fixture-secret")} @media(max-width:480px){#wide{display:none}}'
  const art =
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>'
  let imageRequests = 0
  const server = createServer((request, response) => {
    if (request.url === '/theme.css') {
      response.writeHead(200, { 'Content-Type': 'text/css' })
      response.end(css)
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
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'
      ],
      env: { ...env, DASWORK_LOCAL_OPERATIONS_URL: url }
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
  } finally {
    await application?.close()
    server.close()
    for (const artifact of artifacts)
      await rm(artifact, { recursive: true, force: true, maxRetries: 3 })
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})
