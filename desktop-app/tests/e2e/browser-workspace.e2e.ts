import { execFile } from 'node:child_process'
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { test, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { conversationDraftStorageKey } from '../../src/renderer/src/runtime/ConversationDraftStore'
import { cleanupTempDirs, closeApp, launchApp } from './support/app'
import { browserCall, browserLaunchOptions, openBrowserPair } from './support/browserFixture'
import { ensureLocalProjectSelected, sendComposerMessage } from './support/chatActions'
import {
  assistantMessageResponse,
  functionCallOutputText,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

test.use({ trace: 'off', screenshot: 'off' })
async function choose(page: Page, trigger: Locator, label: string): Promise<void> {
  await trigger.click()
  await page.getByRole('option', { name: label, exact: true }).click()
}
const settings = (page: Page): Locator =>
  page.getByRole('button', { name: '浏览器设置、历史和下载' })
const button = (page: Page, name: string): Locator =>
  page.getByRole('button', { name, exact: true })
type Pair = Awaited<ReturnType<typeof openBrowserPair>>

test('BROWSER-SETTINGS opens from the account, applies preferences, and restores live tabs', async () => {
  const backend = await startMockBackend({ responses: [] })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dw-settings-')))
  try {
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    const trigger = page.getByRole('button', { name: /用户菜单/ })
    const open = async (): Promise<void> => {
      await trigger.click()
      await page.getByRole('menuitem', { name: '设置' }).click()
      await expect(page.getByRole('heading', { name: '浏览器', exact: true })).toBeVisible()
    }
    await trigger.focus()
    await trigger.press('Enter')
    await expect(page.getByRole('menuitem', { name: '设置' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
    await open()
    const ai = page.getByRole('switch', { name: '允许 AI 控制内置浏览器' })
    await expect(ai).toBeChecked()
    await expect(page.getByRole('combobox', { name: '批注截图' })).toHaveText('始终包含')
    await ai.click()
    await expect(ai).not.toBeChecked()
    await ai.click()
    await expect(ai).toBeChecked()
    const search = page.getByRole('textbox', { name: '搜索设置' })
    await search.fill('密码')
    await expect(page.getByText('没有匹配的设置')).toBeVisible()
    await search.fill('浏览器')
    await expect(page.getByRole('navigation', { name: '设置导航' })).toContainText('浏览器')
    const web = page.getByRole('combobox', { name: '网页 URL 和链接打开位置' })
    await expect(web).toHaveText('默认浏览器')
    await choose(page, web, 'DasWork')
    await expect(web).toHaveText('DasWork')
    const location = page.getByRole('combobox', { name: '默认位置' })
    await choose(page, location, '阻止')
    await expect(location).toHaveText('阻止')
    const full = page.getByRole('switch', { name: '显示完整 URL' })
    await full.click()
    await expect(full).toBeChecked()
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [folder]
      })) as typeof dialog.showOpenDialog
    }, dir)
    await button(page, '更改').click()
    await expect(button(page, '恢复默认')).toBeVisible()
    await button(page, '返回应用').click()
    pair = await openBrowserPair(app, page)
    await button(page, '移除标签页引用').click()
    const address = page.getByRole('textbox', { name: 'Browser address' })
    await expect(address).toHaveValue(pair.url)
    await settings(page).click()
    await expect(location).toHaveText('阻止')
    await settings(page).click()
    await pair.evaluateB(
      "Object.assign(document.createElement('a'),{href:'/file',download:'result.txt'}).click()"
    )
    await expect
      .poll(() => readFile(join(dir, 'result.txt'), 'utf8').catch(() => null))
      .toBe('browser-download')
    await open()
    await full.click()
    await expect(full).not.toBeChecked()
    await page.getByRole('textbox', { name: '受限主机名' }).fill('127.0.0.1')
    await button(page, '添加限制').click()
    await expect(button(page, '移除限制 127.0.0.1')).toBeVisible()
    await pair.evaluateB("document.cookie='preview=active; Path=/'")
    await button(page, '清除浏览数据').click()
    await page.getByRole('checkbox', { name: /网站数据与 Cookie/ }).check()
    await button(page, '取消').click()
    expect(await pair.evaluateB('document.cookie')).toContain('preview=active')
    await button(page, '清除浏览数据').click()
    await page.getByRole('checkbox', { name: /网站数据与 Cookie/ }).check()
    await page.getByRole('checkbox', { name: /本窗口的下载记录/ }).check()
    await button(page, '确认清除').click()
    await expect.poll(() => pair!.evaluateB('document.cookie')).not.toContain('preview=active')
    await button(page, '查看下载').click()
    await expect(page.getByText('暂无下载')).toBeVisible()
    expect(await readFile(join(dir, 'result.txt'), 'utf8')).toBe('browser-download')
    await button(page, '返回应用').click()
    await expect(address).toHaveValue(new URL(pair.url).host)
    await address.focus()
    await expect(address).toHaveValue(pair.url)
    await settings(page).click()
    await expect(button(page, '此站点不支持批注')).toBeDisabled()
    expect(pair.loads()).toBe(2)
  } finally {
    if (app) await closeApp(app)
    pair?.close()
    await backend.close()
    await cleanupTempDirs([dir])
  }
})

test('BROWSER-P2-06a blocks a restricted page before a write or annotation', async () => {
  const backend = await startMockBackend({
    responses: [
      browserCall('restricted-list', { action: 'list' }),
      browserCall('restricted-current', { action: 'selected' }),
      browserCall('blocked', { action: 'click', locator: { css: 'button' } }),
      assistantMessageResponse('resp-blocked', 'msg-blocked', '操作已拒绝')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], {
      ...browserLaunchOptions,
      environment: {
        ...browserLaunchOptions.environment,
        DASWORK_BROWSER_RESTRICTED_HOSTS: '127.0.0.1'
      }
    })
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await settings(page).click()
    await expect(button(page, '此站点不支持批注')).toBeDisabled()
    await settings(page).click()
    await sendComposerMessage(page, '核对按钮')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('操作已拒绝')
    const results = providerResponseBodies(backend)
    for (const [step, call] of [
      [1, 'restricted-list'],
      [2, 'restricted-current']
    ] as const) {
      const output = functionCallOutputText(results[step], 'browser-' + call)
      expect(output).toContain('tabId')
      expect(output).not.toContain('同名草稿')
      expect(output).not.toContain('127.0.0.1')
    }
    expect(functionCallOutputText(results[3], 'browser-blocked')).toContain('site_status_blocked')
    expect((await pair.inspect())[1].clicks).toBe('0')
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P2-06b locks mandatory hosts and blocks a cross-origin frame despite global approval', async () => {
  const backend = await startMockBackend({
    responses: [
      browserCall('blocked-frame', {
        action: 'read',
        frame: ['#blocked'],
        locator: { css: 'h1' },
        property: 'innerText'
      }),
      assistantMessageResponse('resp-frame', 'msg-frame', '框架访问已拒绝')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], {
      ...browserLaunchOptions,
      environment: {
        ...browserLaunchOptions.environment,
        DASWORK_BROWSER_RESTRICTED_HOSTS: 'LOCALHOST.'
      }
    })
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    await page.getByRole('button', { name: /用户菜单/ }).click()
    await page.getByRole('menuitem', { name: '设置' }).click()
    await expect(page.getByText('localhost', { exact: true })).toBeVisible()
    await expect(page.getByText('由你的组织管理', { exact: true }).first()).toBeVisible()
    await expect(button(page, '移除限制 localhost')).toHaveCount(0)
    const access = page.getByRole('combobox', { name: '浏览网站', exact: true })
    await choose(page, access, '始终允许')
    await expect(access).toHaveText('始终允许')
    await button(page, '返回应用').click()
    pair = await openBrowserPair(app, page)
    const frameUrl = new URL('/search', pair.url)
    frameUrl.hostname = 'localhost'
    await pair.evaluateB(`new Promise(resolve => {
      const frame = document.createElement('iframe')
      frame.id='blocked'
      frame.onload=()=>resolve(true)
      frame.src=${JSON.stringify(frameUrl.href)}
      document.body.append(frame)
    })`)
    await sendComposerMessage(page, '检查框架标题')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('框架访问已拒绝')
    const output = functionCallOutputText(
      providerResponseBodies(backend)[1],
      'browser-blocked-frame'
    )
    expect(output).toContain('site_status_blocked')
    expect(output).not.toContain('搜索')
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P3-LOGIN suspends access, resumes only after return, shares site data on new tabs and restart', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'dw-browser-user-'))
  const codexHomeDir = await mkdtemp(join(tmpdir(), 'dw-browser-home-'))
  const options = {
    userDataDir,
    codexHomeDir,
    preserveDataDirectories: true,
    ...browserLaunchOptions
  }
  const backend = await startMockBackend({
    responses: [
      browserCall('login', { action: 'handoff' }),
      browserCall('returned', { action: 'snapshot' }),
      assistantMessageResponse('resp-login', 'msg-login', '已继续原任务')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], options)
    let page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await sendComposerMessage(page, '交给我登录，再继续读取原页。')
    await expect(button(page, '交还给 AI')).toBeEnabled()
    await pair.evaluateB(`document.body.append(Object.assign(document.createElement('input'),{type:'password',value:'fixture-only'}));
      document.cookie='fixture=active; Max-Age=600; SameSite=Strict; Path=/'`)
    expect(providerResponseBodies(backend)).toHaveLength(1)
    expect((await pair.inspect())[1].busy).toBe(false)
    await button(page, 'Refresh').click()
    await expect.poll(pair.loads).toBe(3)
    await expect(button(page, '交还给 AI')).toBeEnabled()
    expect(providerResponseBodies(backend)).toHaveLength(1)
    await button(page, '交还给 AI').click()
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已继续原任务')
    const bodies = providerResponseBodies(backend)
    expect(functionCallOutputText(bodies[2], 'browser-returned')).toContain('已登录')
    expect(JSON.stringify(bodies)).not.toContain('fixture-only')
    const beforeHide = pair.loads()
    await pair.evaluateB(
      "document.body.append(Object.assign(document.createElement('input'), { id: 'unsent', value: 'still editing' }))"
    )
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    await sidebar.getByRole('button', { name: '插件', exact: true }).click()
    await expect(page.locator('[data-slot="plugin-center-page"]')).toBeVisible()
    await sidebar.getByText('交给我登录，再继续读取原页。', { exact: true }).first().click()
    await expect(settings(page)).toBeVisible()
    expect(await pair.evaluateB("document.getElementById('unsent')?.value")).toBe('still editing')
    expect(pair.loads()).toBe(beforeHide)
    const url = pair.url
    const verifyNewTab = async (): Promise<void> => {
      if (await button(page, '打开工作区').isVisible()) {
        await button(page, '打开工作区').click()
        await page.getByRole('button', { name: /^浏览器/ }).click()
      } else {
        await button(page, 'Open workspace tab').click()
        await page.getByRole('menuitem', { name: /^Browser/ }).click()
      }
      const input = page.getByRole('textbox', { name: 'Browser address' })
      await expect(input).toHaveValue('')
      await input.fill(url)
      await input.press('Enter')
      await expect(button(page, '引用此标签页')).toBeEnabled()
      const loggedIn = await app!.evaluate(async ({ webContents }, url) => {
        const target = webContents
          .getAllWebContents()
          .filter((w) => w.getURL() === url)
          .sort((a, b) => b.id - a.id)[0]
        if (!target) return false
        await target.session.cookies.flushStore()
        return target.executeJavaScript('document.cookie.includes("fixture=active")')
      }, url)
      expect(loggedIn).toBe(true)
    }
    await verifyNewTab()
    // Use a distinct path, then navigate away so a restored tab cannot
    // create that visit again. Consent and history belong to this window.
    const go = async (destination: string): Promise<void> => {
      const address = page.getByRole('textbox', { name: 'Browser address' })
      await address.focus()
      await address.fill(destination)
      await expect(address).toHaveValue(destination)
      await address.press('Enter')
      await expect
        .poll(() =>
          app!.evaluate(
            ({ webContents }, target) =>
              webContents.getAllWebContents().some((w) => w.getURL() === target && !w.isLoading()),
            destination
          )
        )
        .toBe(true)
    }
    await go(new URL('/search', url).href)
    await settings(page).click()
    const optIn = (): Locator => page.getByRole('checkbox', { name: /允许 AI 申请查询/ })
    const locationDefault = (): Locator => page.getByRole('combobox', { name: '默认位置' })
    const noticeRule = (): Locator => page.getByRole('combobox', { name: '此站点的通知' })
    await choose(page, locationDefault(), '阻止')
    await expect(locationDefault()).toHaveText('阻止')
    await choose(page, noticeRule(), '阻止')
    await expect(noticeRule()).toHaveText('阻止')
    await optIn().check()
    await expect(optIn()).toBeChecked()
    await button(page, '历史').click()
    await expect(page.getByRole('button', { name: /http.*\/search/ })).toBeVisible()
    await settings(page).click()
    await go(url)
    await expect.poll(pair.loads).toBe(5)
    await closeApp(app)
    app = undefined
    app = await launchApp(backend, [], options)
    page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    await verifyNewTab()
    await settings(page).click()
    await expect(optIn()).not.toBeChecked()
    await expect(locationDefault()).toHaveText('阻止')
    await expect(noticeRule()).toHaveText('阻止')
    await choose(page, noticeRule(), '使用默认设置')
    await expect(noticeRule()).toHaveText('使用默认设置')
    await button(page, '历史').click()
    await expect(page.getByRole('button', { name: /http.*\/draft/ })).toBeVisible()
    await page.getByRole('textbox', { name: '搜索历史' }).fill('/search')
    await expect(page.getByText('没有匹配的历史记录')).toBeVisible()
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([userDataDir, codexHomeDir])
  }
})

test('BROWSER-P3-HISTORY keeps history opt-in separate from site and tab access', async () => {
  const backend = await startMockBackend({
    responses: [
      browserCall('history-off', { action: 'history' }),
      assistantMessageResponse('resp-off', 'msg-off', '未启用历史查询'),
      browserCall('history-caps', { action: 'capabilities' }),
      browserCall('history-on', { action: 'history', queries: ['同名草稿'], limit: 1 }),
      assistantMessageResponse('resp-history', 'msg-history', '已检查历史')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await button(page, '移除标签页引用').click()
    await sendComposerMessage(page, '列出历史')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('未启用历史查询')
    expect(
      functionCallOutputText(providerResponseBodies(backend).at(-1), 'browser-history-off')
    ).toContain('history_unavailable')
    await settings(page).click()
    const optIn = page.getByRole('checkbox', { name: /允许 AI 申请查询/ })
    await expect(optIn).not.toBeChecked()
    await optIn.check()
    await settings(page).click()
    await app.evaluate(({ dialog }) => {
      const original = dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox = (async (
        win: Electron.BrowserWindow,
        options: Electron.MessageBoxOptions
      ) => {
        if (options.title === '浏览历史授权' && options.detail?.includes('同名草稿'))
          return { response: 0, checkboxChecked: false }
        return original(win, options)
      }) as typeof dialog.showMessageBox
    })
    await sendComposerMessage(page, '请查询同名草稿历史')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已检查历史')
    const bodies = providerResponseBodies(backend)
    expect(functionCallOutputText(bodies.at(-2), 'browser-history-caps')).toContain('history')
    const results = JSON.parse(functionCallOutputText(bodies.at(-1), 'browser-history-on') ?? '[]')
    expect(results).toEqual([
      { title: expect.stringContaining('同名草稿'), url: pair.url, dateVisited: expect.any(String) }
    ])
    await settings(page).click()
    await expect(button(page, '停止允许 AI 访问此站点')).toHaveCount(0)
    await optIn.uncheck()
    expect(pair.loads()).toBe(2)
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P3-CLIENT enforces site permissions, history settings and file transfer choices', async () => {
  const backend = await startMockBackend({ responses: [] })
  const folder = await mkdtemp(join(tmpdir(), 'dw-browser-transfer-'))
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await button(page, '移除标签页引用').click()
    const ask = (): Promise<unknown> =>
      pair!.evaluateB(
        'void Notification.requestPermission().then(v=>document.body.dataset.permission=v)'
      )
    await ask()
    await button(page, '拒绝').click()
    await expect.poll(() => pair!.evaluateB('document.body.dataset.permission')).toBe('denied')
    await ask()
    await button(page, '允许此页').click()
    await expect.poll(() => pair!.evaluateB('document.body.dataset.permission')).toBe('granted')
    await settings(page).click()
    await button(page, '撤销通知').click()
    await expect(button(page, '撤销通知')).toHaveCount(0)
    const notify = page.getByRole('combobox', { name: '默认通知' })
    await choose(page, notify, '阻止')
    await expect(notify).toHaveText('阻止')
    await ask()
    await expect.poll(() => pair!.evaluateB('document.body.dataset.permission')).toBe('denied')
    await expect(button(page, '允许此页')).toHaveCount(0)
    await choose(page, page.getByRole('combobox', { name: '此站点的通知' }), '询问')
    await expect(page.getByRole('combobox', { name: '此站点的通知' })).toHaveText('询问')
    await ask()
    await button(page, '拒绝').click()
    await expect.poll(() => pair!.evaluateB('document.body.dataset.permission')).toBe('denied')
    await page.getByRole('checkbox', { name: /记录浏览历史/ }).uncheck()
    await button(page, '历史').click()
    await page.getByRole('textbox', { name: '搜索历史' }).fill('草稿')
    await page.getByRole('button', { name: /同名草稿 http/ }).click()
    await expect.poll(pair.loads).toBe(3)
    await settings(page).click()
    await expect(page.getByRole('checkbox', { name: /记录浏览历史/ })).not.toBeChecked()
    await button(page, '历史').click()
    await button(page, '清除历史').click()
    await expect(page.getByText('没有匹配的历史记录')).toBeVisible()
    await settings(page).click()
    await ask()
    await expect(button(page, '允许此页')).toBeVisible()
    await button(page, 'Refresh').click()
    await expect(button(page, '允许此页')).toHaveCount(0)
    await expect(button(page, '引用此标签页')).toBeEnabled()
    const selected = join(folder, 'selected.txt')
    const saved = join(folder, 'saved.txt')
    await writeFile(selected, 'only this one')
    await writeFile(join(folder, 'other.txt'), 'do not upload')
    const uploaded = await app.evaluate(
      async ({ webContents }, { url, selected, saved }) => {
        const wc = webContents
          .getAllWebContents()
          .filter((w) => w.getURL() === url)
          .sort((a, b) => b.id - a.id)[0]
        await wc.executeJavaScript(`const upload = Object.assign(document.createElement('input'),{type:'file'});
        upload.onchange=()=>{if(upload.files.length) void fetch('/upload',{method:'POST',body:upload.files[0]})};
        document.body.append(upload)`)
        // Substitute only the OS choices in automation. Real Chromium owns the FileList and DownloadItem.
        wc.debugger.attach('1.3')
        try {
          const { root } = await wc.debugger.sendCommand('DOM.getDocument')
          const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', {
            nodeId: root.nodeId,
            selector: 'input[type=file]'
          })
          await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [] })
          await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: [selected] })
        } finally {
          wc.debugger.detach()
        }
        wc.session.once('will-download', (_event, item) => item.setSavePath(saved))
        await wc.executeJavaScript(
          `Object.assign(document.createElement('a'), {href:'/file',download:'result.txt'}).click()`,
          true
        )
        return wc.executeJavaScript(
          'Promise.all(Array.from(document.querySelector("input").files,f=>f.text()))'
        )
      },
      { url: pair.url, selected, saved }
    )
    expect(uploaded).toEqual(['only this one'])
    await expect.poll(() => pair!.uploads).toEqual(['only this one'])
    await expect.poll(() => readFile(saved, 'utf8').catch(() => undefined)).toBe('browser-download')
    await settings(page).click()
    await button(page, '下载').click()
    await expect(page.getByText('result.txt')).toBeVisible()
    await expect(page.getByText(/已完成 · 16 \/ 16/)).toBeVisible()
    for (const path of ['slow', 'broken']) {
      await app.evaluate(
        ({ webContents }, { url, path, dest }) => {
          const wc = webContents
            .getAllWebContents()
            .filter((w) => w.getURL() === url)
            .sort((a, b) => b.id - a.id)[0]
          wc.session.once('will-download', (_event, item) => item.setSavePath(dest))
          wc.downloadURL(new URL('/' + path, url).href)
        },
        { url: pair.url, path, dest: join(folder, path + '.txt') }
      )
      await expect
        .poll(async () => {
          await button(page, '刷新下载列表').click()
          return page.getByText(path + '.txt').isVisible()
        })
        .toBe(true)
      if (path === 'slow') await button(page, '取消下载').click()
      await expect
        .poll(async () => {
          await button(page, '刷新下载列表').click()
          return page
            .getByText(path + '.txt')
            .locator('..')
            .innerText()
        })
        .toMatch(path === 'slow' ? /已取消 ·/ : /传输中断/)
    }
    expect(providerResponseBodies(backend)).toHaveLength(0)
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([folder])
  }
})

test('BROWSER-P3-EVENT waits for a single authorized download and revokes the origin without closing tabs', async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'dw-browser-event-')))
  const destination = join(folder, 'download.txt')
  const backend = await startMockBackend({
    responses: [
      browserCall('files', { action: 'snapshot' }),
      (request) => {
        const snapshot = functionCallOutputText(JSON.parse(request.body), 'browser-files') ?? ''
        const ref = snapshot
          .split('\n')
          .find((line) => line.includes('下载样本'))
          ?.match(/@e\d+/)?.[0]
        return browserCall('save', {
          action: 'waitForEvent',
          event: 'download',
          ref,
          timeoutMs: 10000
        })
      },
      assistantMessageResponse('resp-saved', 'msg-saved', '已检查下载'),
      browserCall('list-again', { action: 'list' }),
      (request) => {
        const items = JSON.parse(
          functionCallOutputText(JSON.parse(request.body), 'browser-list-again') ?? '{}'
        )
        return browserCall('select-again', { action: 'selectTab', tabId: items.tabs[1].tabId })
      },
      browserCall('after-revoke', { action: 'snapshot' }),
      assistantMessageResponse('resp-after', 'msg-after', '已停止读取')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await pair.evaluateB(
      "document.body.append(Object.assign(document.createElement('a'),{textContent:'下载样本',href:'/file',download:'result.txt',onclick:()=>document.body.dataset.clicked=(Number(document.body.dataset.clicked || 0)+1)}))"
    )
    // Substitute the user's save choice only in this test. BROWSER-DIALOG uses real panels.
    await app.evaluate(
      ({ webContents, dialog }, { url, destination }) => {
        const tab = webContents.getAllWebContents().find((wc) => wc.getURL() === url)!
        tab.session.once('will-download', (_event, item) => item.setSavePath(destination))
        const original = dialog.showMessageBox.bind(dialog)
        dialog.showMessageBox = (async (
          window: Electron.BrowserWindow,
          options: Electron.MessageBoxOptions
        ) => {
          if (options?.title === '浏览器站点授权')
            return {
              response: options.message.includes('下载文件') ? 0 : 1,
              checkboxChecked: false
            }
          return original(window, options)
        }) as typeof dialog.showMessageBox
      },
      { url: pair.url, destination }
    )
    await sendComposerMessage(page, '允许下载此页上的样本，等待保存完成。')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已检查下载')
    const saved = functionCallOutputText(providerResponseBodies(backend).at(-1), 'browser-save')
    expect(saved).toContain('"state":"completed"')
    expect(saved).not.toContain(folder)
    expect(await readFile(destination, 'utf8')).toBe('browser-download')
    expect(await pair.evaluateB('document.body.dataset.clicked')).toBe('1')
    await settings(page).click()
    await button(page, '停止允许 AI 访问此站点').click()
    await expect(button(page, '停止允许 AI 访问此站点')).toHaveCount(0)
    await settings(page).click()
    await sendComposerMessage(page, '再次读取这一页。')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已停止读取')
    expect(
      functionCallOutputText(providerResponseBodies(backend).at(-1), 'browser-after-revoke')
    ).toContain('navigation_denied')
    expect(pair.loads()).toBe(2)
    await expect(pair.tabs).toHaveCount(2)
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([folder])
  }
})

async function pickNote(
  app: ElectronApplication,
  page: Page,
  pair: Pair,
  drag: boolean,
  screenshot = false
): Promise<void> {
  await settings(page).click()
  const optIn = page.getByRole('checkbox', { name: /这次批注附上选区截图/ })
  await expect(optIn).toBeChecked()
  if (!screenshot) await optIn.uncheck()
  await button(page, '批注网页').click()
  await expect
    .poll(() => pair.evaluateB('document.documentElement.lastElementChild.style.cursor'))
    .toBe('crosshair')
  await app.evaluate(
    async ({ webContents }, { url, drag }) => {
      const wc = webContents
        .getAllWebContents()
        .filter((w) => w.getURL() === url)
        .sort((a, b) => b.id - a.id)[0]
      const point = await wc.executeJavaScript(
        '(()=>{const r=document.querySelector("button").getBoundingClientRect();return {x:Math.round(r.left)+5,y:Math.round(r.top)+5}})()'
      )
      wc.focus()
      wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point })
      if (drag) {
        point.x += 48
        point.y += 38
        wc.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...point })
      }
      wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point })
    },
    { url: pair.url, drag }
  )
}

test('BROWSER-P3-06b keeps sent notes and plain draft but drops unsent notes on restart', async () => {
  const userDataDir = await mkdtemp(join(tmpdir(), 'dw-note-user-'))
  const codexHomeDir = await mkdtemp(join(tmpdir(), 'dw-note-home-'))
  const options = {
    ...browserLaunchOptions,
    userDataDir,
    codexHomeDir,
    preserveDataDirectories: true
  }
  const backend = await startMockBackend({
    responses: [assistantMessageResponse('sent-response', 'sent-message', '收到已发批注')]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  const title = 'browser-note-restart'
  try {
    app = await launchApp(backend, [], options)
    let page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    const save = async (comment: string, action: string): Promise<void> => {
      await pickNote(app!, page, pair!, false)
      await page.getByRole('textbox', { name: '网页批注' }).fill(comment)
      await button(page, action).click()
    }
    await save('已发送样例', '添加到聊天')
    await sendComposerMessage(page, title)
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('收到已发批注')
    await expect(button(page, '网页批注 · 已发送样例')).toBeVisible()
    await save('仅保存到页面', '保存到本页')
    await save('只加入输入框', '添加到聊天')
    await expect(page.getByRole('checkbox', { name: '加入聊天 · 仅保存到页面' })).not.toBeChecked()
    await expect(page.getByRole('checkbox', { name: '加入聊天 · 只加入输入框' })).toBeChecked()
    const input = (): Locator => page.locator('.aui-lexical-input[contenteditable="true"]').last()
    await input().fill('保留普通文字草稿')
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), conversationDraftStorageKey))
      .toContain('保留普通文字草稿')
    await closeApp(app)
    app = undefined
    app = await launchApp(backend, [], options)
    page = await app.firstWindow()
    await page
      .locator('[data-slot="codex-sidebar"]')
      .getByRole('button', { name: new RegExp(title) })
      .first()
      .click()
    await expect(input()).toHaveText('保留普通文字草稿')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('收到已发批注')
    await expect(page.locator('[data-role="user"]').last()).toContainText('网页批注 · 已发送样例')
    await expect(button(page, '网页批注 · 已发送样例')).toHaveCount(0)
    await expect(page.getByText(/仅保存到页面|只加入输入框/)).toHaveCount(0)
    await expect(button(page, '移除标签页引用')).toHaveCount(0)
    expect(JSON.stringify(providerResponseBodies(backend))).not.toMatch(
      /仅保存到页面|只加入输入框|保留普通文字草稿/
    )
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([userDataDir, codexHomeDir])
  }
})

test('BROWSER-P3-NOTE sends a page selection, rejects stale annotations and degrades when tools are busy', async () => {
  const backend = await startMockBackend({
    responses: [
      browserCall('direct-note', { action: 'snapshot' }),
      assistantMessageResponse('resp-direct-note', 'msg-direct-note', '已收到直发批注'),
      browserCall('note', { action: 'snapshot' }),
      (request) => {
        const text = functionCallOutputText(JSON.parse(request.body), 'browser-note')
        const annotationId = text?.match(/Shared screenshot annotationId: ([a-f0-9-]{36})/)?.[1]
        return browserCall('crop', { action: 'screenshot', annotationId })
      },
      assistantMessageResponse('resp-note', 'msg-note', '已收到页面批注'),
      browserCall('busy', { action: 'snapshot' }),
      assistantMessageResponse('resp-busy', 'msg-busy', '浏览器暂不可用'),
      assistantMessageResponse('resp-plain', 'msg-plain', '普通对话正常')
    ]
  })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await pair.evaluateB(
      'document.body.style.minHeight="2800px";document.querySelector("button").style.cssText="width:100px;height:64px;background:lime;border:none"'
    )
    const pick = (drag: boolean, screenshot = false): Promise<void> =>
      pickNote(app!, page, pair!, drag, screenshot)
    await pick(true)
    await expect(page.getByText(/^区域 \(.*48, 38\)$/)).toBeVisible()
    await button(page, '取消').click()
    await pick(false)
    const note = page.getByRole('textbox', { name: '网页批注' })
    await note.fill('暂存原文')
    await button(page, '保存到本页').click()
    await expect(page.getByRole('checkbox', { name: '加入聊天 · 暂存原文' })).not.toBeChecked()
    await button(page, '编辑批注').click()
    await expect(note).toHaveValue('暂存原文')
    await note.fill('暂存改稿')
    await button(page, '保存批注').click()
    await expect(button(page, '暂存改稿')).toBeVisible()
    await button(page, '删除批注').click()
    await expect(button(page, '暂存改稿')).toHaveCount(0)
    expect(providerResponseBodies(backend)).toHaveLength(0)
    await pick(false)
    await note.fill('核对按钮文案')
    await button(page, '添加到聊天').click()
    const composer = page.locator('.aui-lexical-input[contenteditable="true"]').last()
    await composer.fill('尚未发送的正文')
    await pick(false)
    await note.fill('只直发这条')
    await button(page, '直接发送').click()
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已收到直发批注')
    const direct = providerResponseBodies(backend)
    expect(direct).toHaveLength(2)
    expect(functionCallOutputText(direct[1], 'browser-direct-note')).toContain('只直发这条')
    expect(JSON.stringify(direct)).not.toMatch(/暂存原文|暂存改稿|尚未发送的正文|核对按钮文案/)
    await expect(composer).toContainText('尚未发送的正文')
    await expect(page.getByRole('checkbox', { name: '加入聊天 · 核对按钮文案' })).toBeChecked()
    await pick(true, true)
    const preview = page.getByRole('img', { name: '选区截图预览' })
    await expect(preview).toBeVisible()
    const crop = await preview.getAttribute('src')
    expect(crop?.startsWith('data:image/jpeg;base64,')).toBe(true)
    const { width, height, green, other } = await app.evaluate(({ nativeImage }, dataUrl) => {
      const frame = nativeImage.createFromDataURL(dataUrl)
      const [blue, green, red] = frame.toBitmap()
      return { ...frame.getSize(), green, other: Math.max(red, blue) }
    }, crop!)
    expect(width / height).toBeCloseTo(48 / 38, 1)
    expect(green).toBeGreaterThan(190)
    expect(other).toBeLessThan(150)
    await note.fill('核对这一片区域')
    await button(page, '添加到聊天').click()
    expect((await pair.inspect())[1].clicks).toBe('0')
    await sendComposerMessage(page, '请检查批注。')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已收到页面批注')
    const result = functionCallOutputText(providerResponseBodies(backend)[3], 'browser-note')
    expect(result).toContain('核对按钮文案')
    expect(result).toContain('button (')
    expect(result).toContain('区域 (')
    expect(result).toContain('核对这一片区域')
    expect(result?.match(/Shared screenshot annotationId:/g)).toHaveLength(1)
    expect(JSON.stringify(providerResponseBodies(backend)[4]).includes(crop!)).toBe(true)
    await app.evaluate(({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .filter((w) => w.getURL() === url)
        .sort((a, b) => b.id - a.id)[0]
      wc.setZoomFactor(1.25)
    }, pair.url)
    await pair.evaluateB('window.scrollTo(0,900)')
    await expect.poll(() => pair!.evaluateB('window.scrollY')).toBeGreaterThan(500)
    await pair.tabs.nth(0).click()
    await button(page, '网页批注 · 核对这一片区域').click()
    await expect(pair.tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    const reopen = button(page, '网页批注 · 核对按钮文案')
    await pair.tabs.nth(0).click()
    await reopen.click()
    await expect(pair.tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect
      .poll(() =>
        pair!.evaluateB(`(() => {
      const r = document.querySelector('button').getBoundingClientRect()
      const box = document.documentElement.lastElementChild
      const b = box.getBoundingClientRect()
      return box.style.zIndex === '2147483647' && Math.abs(r.left-b.left) < 1 &&
        Math.abs(r.top-b.top) < 1 && Math.abs(r.width-b.width) < 1 &&
        Math.abs(r.height-b.height) < 1 && b.top < innerHeight && b.bottom > 0
    })()`)
      )
      .toBe(true)
    await button(page, 'Refresh').click()
    await expect.poll(pair.loads).toBe(3)
    await reopen.click()
    await expect(page.getByText(/原页面或选区已失效/)).toBeVisible()
    await button(page, '引用此标签页').click()
    await app.evaluate(({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .filter((w) => w.getURL() === url)
        .sort((a, b) => b.id - a.id)[0]
      wc.debugger.attach('1.3')
    }, pair.url)
    await sendComposerMessage(page, '检查此页')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('浏览器暂不可用')
    expect(
      functionCallOutputText(providerResponseBodies(backend).at(-1), 'browser-busy')
    ).toContain('browser_unavailable')
    await sendComposerMessage(page, '普通聊天')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('普通对话正常')
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
  }
})

// Opt-in desktop check. Neither the chooser nor the save path is intercepted.
test('BROWSER-DIALOG opens the native chooser and save panel for user files', async () => {
  const mode = process.env.DASWORK_BROWSER_NATIVE_DIALOG
  const macOS = process.platform === 'darwin' && mode === 'macos'
  const automate = macOS || (process.platform === 'win32' && mode === 'windows')
  test.skip(!automate && mode !== '1', 'Requires an interactive desktop')
  test.setTimeout(300_000)
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'dw-dialog-')))
  const backend = await startMockBackend({ responses: [] })
  let app: ElectronApplication | undefined
  let pair: Pair | undefined
  try {
    await writeFile(join(folder, 'selected.txt'), 'browser-only-fixture')
    app = await launchApp(backend, [], browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await button(page, '移除标签页引用').click()
    await page.evaluate(() =>
      window.desktopApp.workspace.browser.manage({
        version: 1,
        command: { action: 'preference', patch: { askLocation: true } }
      })
    )
    const appPid = await app.evaluate(({ app, BrowserWindow }, activate) => {
      if (activate) {
        app.focus({ steal: true })
        BrowserWindow.getAllWindows()
          .find((win) => win.isVisible())
          ?.focus()
      }
      return process.pid
    }, macOS)
    const confirmFile = async (name: string): Promise<void> => {
      if (!automate) return
      if (macOS) {
        await promisify(execFile)(
          '/usr/bin/swift',
          [
            join(__dirname, 'support', 'browser-file-dialog.swift'),
            String(appPid),
            join(folder, name)
          ],
          { timeout: 45_000 }
        )
        return
      }
      await promisify(execFile)(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-File',
          join(__dirname, 'support', 'browser-file-dialog.ps1'),
          String(appPid),
          join(folder, name)
        ],
        { timeout: 45_000, windowsHide: true }
      )
    }
    console.log('在系统对话框中选取 selected.txt，随后将 result.txt 保存到同一目录', folder)
    await app.evaluate(async ({ webContents }, url) => {
      const wc = webContents
        .getAllWebContents()
        .filter((w) => w.getURL() === url)
        .sort((a, b) => b.id - a.id)[0]
      wc.focus()
      await wc.executeJavaScript(
        `const picker = Object.assign(document.createElement('input'), {type:'file'})
        picker.onchange=async()=>{
          const file = picker.files[0]
          if (file?.name==='selected.txt' && file.size===20 && await file.text()==='browser-only-fixture') {
            await fetch('/upload',{method:'POST',body:file})
          }
        }
        document.body.append(picker)
        picker.click()`,
        true
      )
    }, pair.url)
    await confirmFile('selected.txt')
    await expect.poll(() => pair!.uploads, { timeout: 135_000 }).toEqual(['browser-only-fixture'])
    // Observe the native decision without supplying a Save path or exposing it in diagnostics.
    const download = await app.evaluateHandle(
      ({ webContents }, { url, folder }) => {
        const result = { state: 'pending', expectedFolder: false, expectedName: false }
        const tab = webContents.getAllWebContents().find((wc) => wc.getURL() === url)!
        tab.session.once('will-download', (_event, item) => {
          result.state = 'started'
          item.once('done', (_event, state) => {
            const saved = item.getSavePath().replaceAll('\\', '/')
            const split = saved.lastIndexOf('/')
            result.expectedFolder =
              saved.slice(0, split).toLowerCase() === folder.replaceAll('\\', '/').toLowerCase()
            result.expectedName = saved.slice(split + 1) === 'result.txt'
            result.state = state
          })
        })
        return result
      },
      { url: pair.url, folder }
    )
    await pair.evaluateB(
      `Object.assign(document.createElement('a'),{href:'/file',download:'result.txt'}).click()`
    )
    await confirmFile('result.txt')
    await expect
      .poll(async () => (await download.jsonValue()).state, { timeout: 135_000 })
      .toMatch(/^(completed|cancelled|interrupted)$/)
    expect(await download.jsonValue()).toEqual({
      state: 'completed',
      expectedFolder: true,
      expectedName: true
    })
    expect(await readFile(join(folder, 'result.txt'), 'utf8')).toBe('browser-download')
    await settings(page).click()
    await button(page, '下载').click()
    await expect(page.getByText(/已完成 · 16 \/ 16/)).toBeVisible()
    expect(providerResponseBodies(backend)).toHaveLength(0)
  } finally {
    pair?.close()
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([folder])
  }
})
