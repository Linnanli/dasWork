import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomInt, randomUUID } from 'node:crypto'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'

import type { LaunchAppOptions } from './app'
import { dynamicFunctionCallResponse } from './mockBackend'

const executablePath = process.env.DASWORK_PACKAGED_APP_EXECUTABLE
export const browserLaunchOptions: LaunchAppOptions = {
  ...(executablePath ? { executablePath, args: [], cwd: process.cwd() } : {}),
  environment: { CODEX_APP_SERVER_BIN: undefined, NODE_ENV: 'test' }
}

export function browserCall(
  id: string,
  args: Record<string, unknown>
): ReturnType<typeof dynamicFunctionCallResponse> {
  return dynamicFunctionCallResponse('resp-browser-' + id, 'browser-' + id, 'browser_use', args, {
    namespace: 'daswork_app'
  })
}

type DraftState = { id: string; value: string; clicks: string; inputs: string; busy: boolean }
type BrowserPair = {
  marker: string
  prices: string[]
  detailsRead(): boolean[]
  allowCatalog(): Promise<void>
  markBluePage(): Promise<string>
  url: string
  tabs: Locator
  inspect(): Promise<DraftState[]>
  evaluateB(script: string): Promise<unknown>
  editAndRelease(): Promise<void>
  close(): void
  uploads: string[]
  loads(): number
}

export async function openBrowserPair(app: ElectronApplication, page: Page): Promise<BrowserPair> {
  if (executablePath) expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true)
  let loads = 0
  const uploads: string[] = []
  const marker = 'B-' + randomUUID().slice(0, 8)
  const prices = ['¥' + randomInt(1000, 5000), '¥' + randomInt(5000, 9000)]
  const paths = ['/item/' + randomUUID(), '/item/' + randomUUID()]
  const products = ['蓝色背包', '红色背包']
  const visits = new Set<number>()
  const server = createServer((request, response) => {
    const index = paths.indexOf(request.url ?? '')
    if (request.url === '/catalog' || index !== -1) {
      if (index !== -1) visits.add(index)
      response.writeHead(200, {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store'
      })
      const links = paths.map(
        (path, i) =>
          '<a href="' + path + '"' + (i ? ' target="_blank"' : '') + '>' + products[i] + '</a>'
      )
      if (randomInt(2)) links.reverse()
      const body =
        index === -1
          ? '<h1>背包目录</h1>' + links.join('<br>')
          : '<h1>' + products[index] + '</h1><output>' + prices[index] + '</output>'
      response.end('<!doctype html><title>背包店</title><body>' + body + '</body>')
      return
    }

    if (request.url === '/child-a' || request.url === '/child-b') {
      response.writeHead(200, {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store'
      })
      response.end(`<!doctype html><title>同名草稿</title>
        <h1>${request.url === '/child-a' ? '甲页正文' : '乙页正文'}</h1>`)
      return
    }
    if (request.url === '/search' || request.url === '/next') {
      response.writeHead(200, {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store'
      })
      response.end(`<!doctype html><meta charset=utf-8><title>后台结果</title>
        <body style="background:lime"><h1>${request.url === '/search' ? '搜索' : '结果'}</h1>
        <div style="padding:1600px 0"><label>备注<textarea>后台原稿</textarea></label></div></body>`)
      return
    }
    if (request.url === '/upload' && request.method === 'POST') {
      let content = ''
      request.setEncoding('utf8')
      request.on('data', (chunk) => {
        content += chunk
      })
      request.on('end', () => {
        uploads.push(content)
        response.end('ok')
      })
      return
    }
    if (request.url === '/slow' || request.url === '/broken') {
      response.writeHead(200, {
        'Content-Disposition': 'attachment; filename="' + request.url.slice(1) + '.txt"',
        'Content-Length': '1048576',
        Connection: 'close',
        'Content-Type': 'application/octet-stream'
      })
      response.write('incomplete')
      // Keep one download pending until cancellation, truncate the other.
      if (request.url === '/broken') response.end()
      return
    }
    if (request.url === '/file') {
      response
        .writeHead(200, {
          'Content-Disposition': 'attachment; filename="result.txt"',
          'Content-Type': 'application/octet-stream'
        })
        .end('browser-download')
      return
    }
    if (request.url !== '/draft') {
      response.writeHead(404).end()
      return
    }
    const id = ++loads === 1 ? 'A' : 'B'
    response.writeHead(200, {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'no-store'
    })
    response.end(`<!doctype html><meta charset=utf-8><title>同名草稿</title>
      <body data-id="${id}" data-clicks="0" data-inputs="0">
      <h1>${id === 'A' ? 'A-private' : marker}</h1>
      <button onclick="document.body.dataset.clicks++">核对</button>
      <label>草稿<textarea oninput="document.body.dataset.inputs++">原稿${id}</textarea></label>
      <output>${request.headers.cookie?.includes('fixture=active') ? '已登录' : '等待中'}</output></body>`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test page listener')
  const url = `http://127.0.0.1:${address.port}/draft`
  const tabs = page.locator('[role="tab"][data-workspace-tab-id^="browser:"]')
  const reference = page.getByRole('button', { name: '引用此标签页' })
  const inspect = (): Promise<DraftState[]> =>
    app.evaluate(async ({ webContents }, url) => {
      const pages = webContents.getAllWebContents().filter((wc) => wc.getURL() === url)
      return (
        await Promise.all(
          pages.map(async (wc) => ({
            ...(await wc.executeJavaScript(
              '({...document.body.dataset,value:document.querySelector("textarea").value})'
            )),
            busy: wc.debugger.isAttached()
          }))
        )
      ).sort((a, b) => a.id.localeCompare(b.id))
    }, url)
  const close = (): void => {
    server.close()
    server.closeAllConnections()
  }
  try {
    await page.getByRole('button', { name: '打开工作区', exact: true }).click()
    await page.getByRole('button', { name: /^浏览器/ }).click()
    for (let index = 0; index < 2; index++) {
      if (index) {
        await page.getByRole('button', { name: 'Open workspace tab', exact: true }).click()
        await page.getByRole('menuitem', { name: /^Browser/ }).click()
      }
      const input = page.getByRole('textbox', { name: 'Browser address' })
      await expect(input).toHaveValue('')
      await input.fill(url)
      await input.press('Enter')
      await expect(reference).toBeEnabled()
      await expect(input).toHaveAttribute('title', '同名草稿')
      await expect(tabs.nth(index)).toContainText('同名草稿')
    }
    await expect.poll(inspect).toMatchObject([
      { id: 'A', value: '原稿A' },
      { id: 'B', value: '原稿B' }
    ])
    await reference.click()
    await expect(page.locator('[data-slot="browser-reference"]')).toContainText('同名草稿')
    return {
      close,
      inspect,
      marker,
      prices,
      detailsRead: () => paths.map((_, i) => visits.has(i)),
      async allowCatalog() {
        // Only the fixture origin is approved. Record how often Main asks across turns.
        await app.evaluate(({ dialog }, origin) => {
          const show = dialog.showMessageBox.bind(dialog)
          Object.assign(globalThis, { fixtureSitePrompts: 0 })
          dialog.showMessageBox = (async (
            parent: Electron.BrowserWindow,
            options: Electron.MessageBoxOptions
          ) => {
            if (options?.title !== '浏览器站点授权') return show(parent, options)
            const state = globalThis as typeof globalThis & { fixtureSitePrompts: number }
            state.fixtureSitePrompts++
            return { response: options.detail === origin ? 0 : 1, checkboxChecked: false }
          }) as typeof dialog.showMessageBox
        }, new URL(url).origin)
      },
      async markBluePage() {
        const nonce = randomUUID().slice(0, 10)
        await app.evaluate(
          async ({ webContents }, { detail, nonce }) => {
            const matches = webContents.getAllWebContents().filter((w) => w.getURL() === detail)
            if (matches.length !== 1) throw new Error('Expected one retained blue product page')
            await matches[0].executeJavaScript(
              'document.body.append(' + JSON.stringify('库存标记 ' + nonce) + ')'
            )
          },
          { detail: new URL(paths[0], url).href, nonce }
        )
        return nonce
      },
      tabs,
      url,
      uploads,
      loads: () => loads,
      evaluateB(script) {
        return app.evaluate(
          async ({ webContents }, { url, script }) => {
            for (const wc of webContents.getAllWebContents().filter((wc) => wc.getURL() === url)) {
              if ((await wc.executeJavaScript('document.body.dataset.id')) === 'B')
                return wc.executeJavaScript(script)
            }
            throw new Error('Missing B fixture')
          },
          { url, script }
        )
      },
      async editAndRelease() {
        await tabs.nth(1).click()
        await app.evaluate(async ({ webContents }, url) => {
          for (const wc of webContents.getAllWebContents().filter((wc) => wc.getURL() === url)) {
            if ((await wc.executeJavaScript('document.body.dataset.id')) !== 'B') continue
            await wc.executeJavaScript(
              'const draft = document.querySelector("textarea"); draft.focus(); draft.setSelectionRange(draft.value.length, draft.value.length)'
            )
            await wc.insertText('人工')
            await wc.executeJavaScript(
              'document.querySelector("output").textContent = "允许第二步"'
            )
          }
        }, url)
      }
    }
  } catch (error) {
    close()
    throw error
  }
}

export async function reattachBrowserChat(
  page: Page,
  conversationId: string,
  terminal = false
): Promise<string> {
  return page.evaluate(
    async ({ id, terminal }) => {
      const chat = window.desktopApp.chat
      return new Promise<string>((resolve, reject) => {
        void chat.attachChatStream!(id, {
          onThreadBound: () => {},
          onChunk: () => {},
          onTurnLifecycle: (event) => {
            if (!terminal && event.type === 'turn-started') resolve(event.turnId)
            if (terminal && event.type === 'turn-completed')
              resolve(event.outcome + ':' + event.turnId)
          },
          onAbort: () => resolve('aborted'),
          onFinish: () => resolve('finished'),
          onError: () => reject(new Error('attach failed'))
        }).then((stream) => {
          if (!stream) reject(new Error('missing active run'))
        }, reject)
      })
    },
    { id: conversationId, terminal }
  )
}
