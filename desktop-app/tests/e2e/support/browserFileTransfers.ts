import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserRoutes } from './browserRoutesHost'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test('BROWSER-P1-FILES binds native selections and media receipts to a single document', async () => {
  const uploads: string[] = []
  const contents = [randomUUID(), randomUUID()]
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dw-browser-files-')))
  const paths = contents.map((_, index) => join(dir, String(index), 'same.txt'))
  const destination = join(dir, 'same.txt')
  let foreignRequests = 0
  let otherUrl = ''
  const other = createServer((request, response) => {
    if (request.url === '/frame') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end(
        '<a href="/file" id="regular">Download</a><iframe id="nested" srcdoc="<a href=\'/file\' id=\'regular\'>nested</a>"></iframe>'
      )
      return
    }
    foreignRequests++
    response.writeHead(200, { 'Content-Disposition': 'attachment; filename="other.txt"' })
    response.end('other')
  })
  let redirects = 0
  let simultaneous = 0
  const server = createServer((request, response) => {
    if (request.url === '/parallel') {
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="parallel.txt"',
        'Cache-Control': 'no-store'
      })
      // Keep the first native item alive until the second response arrives.
      if (++simultaneous === 1) response.write('manual'.repeat(4096))
      else response.end('controlled')
      return
    }
    if (request.url === '/inline') {
      response.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Disposition': 'inline; filename="preview.txt"'
      })
      response.end('inline')
      return
    }
    if (request.url === '/deny') {
      response.writeHead(302, { Location: otherUrl.replace('media.test', 'unapproved.test') })
      response.end()
      return
    }
    if (request.url === '/foreign') {
      response.writeHead(302, { Location: otherUrl })
      response.end()
      return
    }
    if (request.url === '/redirect') {
      redirects++
      response.writeHead(302, { Location: '/download' })
      response.end()
      return
    }
    if (request.url === '/upload' && request.method === 'POST') {
      let data = ''
      request.setEncoding('utf8')
      request.on('data', (text) => {
        data += text
      })
      request.on('end', () => {
        uploads.push(data)
        response.end('ok')
      })
      return
    }
    if (request.url === '/download') {
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="same.txt"'
      })
      response.end('fixture')
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(`<!doctype html><title>选择文件</title>
      <input type="file" multiple aria-label="多选测试" id="pick">
      <button onclick="document.getElementById('pick').click()">选择附件</button>
      <a href="/redirect" id="regular" onclick="document.body.dataset.clicked = 'yes'">普通下载</a>
      <a download="same.txt" id="blob">Blob 下载</a>
      <a href="${otherUrl}" id="other">其他站点</a>
      <a href="/deny" id="denied">禁止跳转</a>
      <a href="/inline" id="inline">预览</a>
      <a href="/parallel" id="parallel" download>同址下载</a>
      <a href="/foreign" id="via">跨站跳转</a>
      <iframe id="remote" src="${new URL('/frame', otherUrl).href}"></iframe>
      <iframe id="frame" srcdoc="<a href='/download' id='regular'>框架下载</a><a id='blob'>框架 Blob</a>"></iframe>
      <script>
        document.querySelector('#blob').href = URL.createObjectURL(new Blob(['fixture-blob']))
        document.querySelector('#frame').onload = event => {
          event.target.contentDocument.querySelector('#blob').href = URL.createObjectURL(new Blob(['frame-blob']))
        }
        document.querySelector('#pick').onchange = async (event) => {
          const files = await Promise.all([...event.target.files].map(async file => [file.name, file.size, await file.text()]))
          await fetch('/upload', {method: 'POST', body: JSON.stringify(files)})
        }
      </script>`)
  })
  let application: ElectronApplication | undefined
  try {
    for (const [i, text] of contents.entries()) {
      await mkdir(join(dir, String(i)))
      await writeFile(paths[i], text)
    }
    await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
    const remote = other.address()
    if (!remote || typeof remote === 'string') throw new Error('No secondary loopback server')
    otherUrl = 'http://media.test:' + remote.port + '/file'
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No loopback server')
    const url = 'http://127.0.0.1:' + address.port + '/'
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
        '--site-per-process',
        '--host-resolver-rules=MAP media.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
      ],
      env: {
        ...env,
        DASWORK_ROUTES_URLS: JSON.stringify([url]),
        DASWORK_MEDIA_ORIGIN: new URL(otherUrl).origin
      }
    })
    application = app
    await app.firstWindow()
    const run = (op: object): Promise<string> =>
      app.evaluate(
        (_, op) =>
          (globalThis as unknown as { routes: BrowserRoutes }).routes.run({ role: 'parent', op }),
        op
      )
    const tab = async (): Promise<{ state: string; tabId: string }> =>
      JSON.parse(await run({ action: 'list' })).tabs[0]
    await expect.poll(async () => (await tab())?.state).toBe('ready')
    await run({ action: 'selectTab', tabId: (await tab()).tabId })
    // Only OS choices are synthesized, with paths from the per-test temp dir.
    await app.evaluate(
      ({ app, BrowserWindow, dialog, webContents }, input) => {
        app.setPath('downloads', input.dir)
        const { workspace } = (globalThis as unknown as { routes: BrowserRoutes }).routes
        const view = workspace.list({ version: 1 }).views[0]
        const owner = BrowserWindow.getAllWindows()[0]
        owner.showInactive()
        workspace.show({ version: 1, viewId: view.viewId })
        const wc = webContents.getAllWebContents().find((page) => page.getURL() === input.url)!
        let prompts = 0
        dialog.showOpenDialog = (async (
          window: Electron.BrowserWindow,
          options: Electron.OpenDialogOptions
        ) => {
          if (window !== owner || !options.properties?.includes('multiSelections'))
            throw new Error('Wrong picker')
          return ++prompts === 1
            ? { canceled: true, filePaths: [] }
            : { canceled: false, filePaths: input.paths }
        }) as typeof dialog.showOpenDialog
        dialog.showMessageBox = (async (
          window: Electron.BrowserWindow,
          options: Electron.MessageBoxOptions
        ) => ({
          response:
            window === owner &&
            options.title === '分享下载路径' &&
            options.detail === input.destination
              ? 0
              : 1,
          checkboxChecked: false
        })) as typeof dialog.showMessageBox
        let manual: Electron.DownloadItem | undefined
        wc.session.on('will-download', (event, item, source) => {
          if (source === wc && item.getURL() === input.url + 'parallel') {
            if (!manual) {
              manual = item
              manual.setSavePath(input.manualPath)
              manual.pause()
              return
            }
            // Present the real pending manual item first, precisely when the
            // second download has a live grant. Both have the same URL chain.
            const sameChain =
              JSON.stringify(manual.getURLChain()) === JSON.stringify(item.getURLChain())
            const claimed = workspace.download(source, manual)
            manual.cancel()
            manual = undefined
            if (!sameChain || claimed) {
              event.preventDefault()
              return
            }
          }
          if (source !== wc || !workspace.download(source, item)) {
            event.preventDefault()
            return
          }
        })
      },
      { paths, url, destination, dir, manualPath: join(dir, 'manual.txt') }
    )
    const snapshot = await run({ action: 'snapshot' })
    const ref = snapshot
      .split('\n')
      .find((s) => s.includes('选择附件'))
      ?.match(/@e\d+/)?.[0]
    expect(ref).toBeTruthy()
    const choose = async (): Promise<object> => {
      const result = JSON.parse(
        await run({ action: 'waitForEvent', event: 'filechooser', ref, timeoutMs: 5000 })
      )
      expect(result.isMultiple).toBe(true)
      return { action: 'setFiles', chooserId: result.chooserId }
    }
    const cancel = await choose()
    await expect(run(cancel)).rejects.toThrow('upload_cancelled')
    await expect(run(cancel)).rejects.toThrow('stale_chooser')
    const selected = await choose()
    expect(JSON.parse(await run(selected))).toEqual({ state: 'selected', count: 2 })
    await expect
      .poll(() => uploads)
      .toEqual([JSON.stringify(contents.map((text) => ['same.txt', text.length, text]))])
    await expect(run(selected)).rejects.toThrow('stale_chooser')
    const download = (css: string): Promise<string> =>
      run({ action: 'downloadMedia', locator: { css }, timeoutMs: 5000 })
    await expect(
      run({
        action: 'downloadMedia',
        frame: ['#frame'],
        locator: { css: '#blob' },
        timeoutMs: 1500
      })
    ).rejects.toThrow('download_denied')
    const normal = JSON.parse(await download('#regular'))
    expect(redirects).toBe(1)
    expect(normal).toEqual({ event: 'download', state: 'completed', path: destination, bytes: 7 })
    expect(await readFile(destination, 'utf8')).toBe('fixture')
    const blob = JSON.parse(await download('#blob'))
    expect(blob.path).toBe(join(dir, 'same (1).txt'))
    expect(await readFile(blob.path, 'utf8')).toBe('fixture-blob')
    for (const frame of [['#frame'], ['#remote'], ['#remote', '#nested']]) {
      const receipt = JSON.parse(
        await run({ action: 'downloadMedia', frame, locator: { css: '#regular' }, timeoutMs: 5000 })
      )
      expect(await readFile(receipt.path, 'utf8')).toBe(frame[0] === '#frame' ? 'fixture' : 'other')
    }
    for (const css of ['#other', '#via']) {
      const receipt = JSON.parse(await download(css))
      expect(await readFile(receipt.path, 'utf8')).toBe('other')
    }
    const inline = JSON.parse(await download('#inline'))
    expect(inline.path).toBe(join(dir, 'preview.txt'))
    expect(await readFile(inline.path, 'utf8')).toBe('inline')
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find((page) => page.getURL() === url)!
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Manual download did not start')), 5000)
        wc.session.once('will-download', () => {
          clearTimeout(timer)
          resolve()
        })
        wc.downloadURL(url + 'parallel')
      })
    }, url)
    const parallel = JSON.parse(await download('#parallel'))
    expect(simultaneous).toBe(2)
    expect(parallel.path).toBe(join(dir, 'parallel.txt'))
    expect(await readFile(parallel.path, 'utf8')).toBe('controlled')
    await expect(download('#denied')).rejects.toThrow('navigation_denied')
    expect(foreignRequests).toBe(4)
    expect(await readFile(destination, 'utf8')).toBe('fixture')
    const stale = await choose()
    await run({ action: 'reload' })
    await expect(run(stale)).rejects.toThrow('stale_chooser')
    expect(uploads).toHaveLength(1)
  } finally {
    await application?.close()
    server.close()
    other.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
