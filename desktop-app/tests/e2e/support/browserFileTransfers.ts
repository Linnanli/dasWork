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
  const destination = join(dir, 'saved.txt')
  const blobDestination = join(dir, 'saved-again.txt')
  const server = createServer((request, response) => {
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
      <a href="/download" id="regular" onclick="document.body.dataset.clicked = 'yes'">普通下载</a>
      <a download="same.txt" id="blob">Blob 下载</a>
      <a href="https://unauthorized.invalid/file" id="other">其他站点</a>
      <script>
        document.querySelector('#blob').href = URL.createObjectURL(new Blob(['fixture-blob']))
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
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
      ],
      env: { ...env, DASWORK_ROUTES_URLS: JSON.stringify([url]) }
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
      ({ BrowserWindow, dialog, webContents }, input) => {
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
        const destinations = [input.destination, input.blobDestination]
        wc.session.on('will-download', (event, item, source) => {
          if (source !== wc || !destinations.length || !workspace.download(source, item)) {
            event.preventDefault()
            return
          }
          item.setSavePath(destinations.shift()!)
        })
      },
      { paths, url, destination, blobDestination }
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
    await expect(download('#other')).rejects.toThrow('download_denied')
    const normal = JSON.parse(await download('#regular'))
    expect(normal).toEqual({
      event: 'download',
      state: 'completed',
      downloadId: expect.any(String),
      bytes: 7
    })
    expect(await readFile(destination, 'utf8')).toBe('fixture')
    const path = { action: 'downloadPath', downloadId: normal.downloadId }
    expect(await run(path)).toBe(destination)
    const blob = JSON.parse(await download('#blob'))
    expect(blob).toMatchObject({ state: 'completed', bytes: 12 })
    expect(blob.downloadId).not.toBe(normal.downloadId)
    expect(await readFile(blobDestination, 'utf8')).toBe('fixture-blob')
    await expect(run({ ...path, downloadId: blob.downloadId })).rejects.toThrow('download_denied')
    const stale = await choose()
    await run({ action: 'reload' })
    await expect(run(stale)).rejects.toThrow('stale_chooser')
    expect(await run(path)).toBe('null')
    expect(uploads).toHaveLength(1)
  } finally {
    await application?.close()
    server.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
