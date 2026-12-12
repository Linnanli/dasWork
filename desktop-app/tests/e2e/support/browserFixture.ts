import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'

type DraftState = { id: string; value: string; clicks: string; inputs: string; busy: boolean }
type BrowserPair = {
  marker: string
  url: string
  tabs: Locator
  inspect(): Promise<DraftState[]>
  evaluateB(script: string): Promise<unknown>
  editAndRelease(): Promise<void>
  close(): void
  loads(): number
}

export async function openBrowserPair(app: ElectronApplication, page: Page): Promise<BrowserPair> {
  let loads = 0
  const marker = 'B-' + randomUUID().slice(0, 8)
  const server = createServer((request, response) => {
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
      <output>等待中</output></body>`)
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
      tabs,
      url,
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
