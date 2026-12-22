import { mkdtemp, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  appRoot,
  attachDiagnostics,
  cleanupTempDirs,
  closeApp,
  collectRendererLogs,
  e2eTempRoot,
  launchApp
} from './support/app'
import {
  createLocalProject,
  openArchivedChats,
  sendComposerMessage,
  sendMessage
} from './support/chatActions'
import {
  assistantMessageResponse,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

async function search(page: Page, query: string): Promise<void> {
  await page
    .locator('[data-slot="codex-sidebar"]')
    .getByRole('button', { name: '搜索', exact: true })
    .click()
  const input = page.getByPlaceholder('搜索会话', { exact: true })
  await expect(input).toBeFocused()
  await input.fill(query)
}

function expectOneRefresh(logs: string[], method: string): void {
  const methods = [
    ...logs.join('\n').matchAll(/"method":"thread\/(name\/set|archive|list|unarchive|search)"/gu)
  ].map((match) => match[1])
  const action = methods.lastIndexOf(method)
  expect(action).toBeGreaterThanOrEqual(0)
  // This fixture owns one isolated history, so each list pass is one RPC.
  expect(methods.slice(action + 1, action + 3)).toEqual([
    'list',
    method === 'name/set' ? 'archive' : 'search'
  ])
}

test('keeps healthy history searchable and restorable while another source is offline, then retries in place', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(180_000)
  const keyword = 'probe' + Date.now().toString(36)
  const available = '保留的会话'
  const unavailable = '暂时离线 ' + keyword
  const replies = ['已开始', '已保存正文', '第二条历史']
  const backend = await startMockBackend({
    responses: replies.map((text, i) =>
      assistantMessageResponse('resp-partial-' + i, 'msg-partial-' + i, text)
    )
  })
  const root = await mkdtemp(join(e2eTempRoot(), 'daswork-history-retry-'))
  const options = {
    userDataDir: join(root, 'data'),
    codexHomeDir: join(root, 'codex'),
    preserveDataDirectories: true
  }
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs, options)
    const first = await app.firstWindow()
    collectRendererLogs(first, logs)
    await sendMessage(first, available)
    await expect(first.locator('[data-role="assistant"]').last()).toContainText(replies[0])
    await sendComposerMessage(first, '可检索正文 ' + keyword)
    await expect(first.locator('[data-role="assistant"]').last()).toContainText(replies[1])
    const creations = join(options.userDataDir, 'enterprise', 'native-creations')
    const prior = new Set(await readdir(creations))
    await first
      .locator('[data-slot="codex-sidebar"]')
      .getByRole('button', { name: '新对话', exact: true })
      .click()
    await expect(first.locator('[data-role="user"]')).toHaveCount(0)
    await sendComposerMessage(first, unavailable)
    await expect(first.locator('[data-role="assistant"]').last()).toContainText(replies[2])
    await closeApp(app)
    app = undefined
    // Only touch the new, disposable second source while no process owns it.
    const added = (await readdir(creations)).filter((entry) => !prior.has(entry))
    expect(added).toHaveLength(1)
    const config = join(creations, added[0], 'codex', 'config.toml')
    const offline = join(root, 'held-fixture-config.toml')
    await rename(config, offline)
    app = await launchApp(backend, logs, options)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const row = sidebar.locator('[data-sidebar-thread]').filter({ hasText: available }).first()
    await expect(row).toBeVisible()
    await expect(sidebar).toContainText('部分会话未能加载')
    await expect(sidebar).not.toContainText(unavailable)
    await search(page, keyword)
    const palette = page.getByRole('dialog', { name: '搜索会话和命令' })
    const hit = palette.getByRole('option').filter({ hasText: available })
    await expect(hit).toContainText(keyword)
    await expect(palette).toContainText('部分会话暂时无法加载')
    await page.screenshot({ path: testInfo.outputPath('partial-history-search.png') })
    await hit.click()
    await expect(page.locator('[data-role="user"]').last()).toContainText(keyword)
    await row.hover()
    await row.getByRole('button', { name: /^归档「/ }).click()
    await expect(row).toHaveCount(0)
    const archive = await openArchivedChats(page)
    await expect(archive.getByRole('alert')).toContainText('暂时无法加载')
    await expect(archive).toContainText(available)
    await expect(archive.getByRole('button', { name: '项目操作' })).toBeDisabled()
    await expect(archive.getByRole('button', { name: '删除所有已归档本地聊天' })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('partial-history-archive.png') })
    await archive.getByRole('button', { name: '取消归档', exact: true }).click()
    await expect(archive).not.toContainText(available)
    await page.keyboard.press('Escape')
    await expect(row).toBeVisible()
    await search(page, keyword)
    await expect(hit).toContainText(keyword)
    await rename(offline, config)
    await palette.getByRole('button', { name: '重试', exact: true }).click()
    await expect(palette.getByRole('option').filter({ hasText: unavailable })).toBeVisible()
    await expect(hit).toContainText(keyword)
    await expect(palette.getByRole('button', { name: '重试', exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('history-recovered.png') })
    await page.keyboard.press('Escape')
    await expect(sidebar).not.toContainText('部分会话未能加载')
    await expect(sidebar).toContainText(unavailable)
    expect(providerResponseBodies(backend)).toHaveLength(replies.length)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('isolates searches and archives between enterprises sharing the same desktop data directory and user ID', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(150_000)
  const keyword = 'scope' + Date.now().toString(36)
  const firstBackend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-old', 'msg-old', '归档来源'),
      assistantMessageResponse('resp-live', 'msg-live', '当前来源')
    ]
  })
  // Each mock session generates a distinct enterprise with the same synthetic
  // member ID. Reuse the desktop roots so stale caches would be observable.
  const secondBackend = await startMockBackend({ responses: [] })
  const root = await mkdtemp(join(e2eTempRoot(), 'daswork-search-account-'))
  const options = {
    userDataDir: join(root, 'data'),
    codexHomeDir: join(root, 'codex'),
    preserveDataDirectories: true
  }
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(firstBackend, logs, options)
    const first = await app.firstWindow()
    collectRendererLogs(first, logs)
    await sendMessage(first, '旧会话 ' + keyword)
    await expect(first.locator('[data-role="assistant"]').last()).toContainText('归档来源')
    await expect(first.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    const archived = first.locator('[data-sidebar-thread]').filter({ hasText: keyword }).first()
    const archivedId = await archived.getAttribute('data-sidebar-thread')
    expect(archivedId).toBeTruthy()
    await archived.hover()
    await archived.getByRole('button', { name: /^归档「/ }).click()
    await expect(archived).toHaveCount(0)
    await sendComposerMessage(first, '当前会话 ' + keyword)
    await expect(first.locator('[data-role="assistant"]').last()).toContainText('当前来源')
    await search(first, keyword)
    await expect(first.getByRole('option').filter({ hasText: keyword })).toHaveCount(1)
    await first.keyboard.press('Escape')
    await first.getByRole('button', { name: '账户', exact: true }).click()
    await first.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(first.getByLabel('账号', { exact: true })).toBeVisible()
    await closeApp(app)
    app = undefined

    app = await launchApp(secondBackend, logs, options)
    const other = await app.firstWindow()
    collectRendererLogs(other, logs)
    await search(other, keyword)
    const palette = other.getByRole('dialog', { name: '搜索会话和命令' })
    await expect(palette.getByRole('status')).toHaveText('未找到匹配的会话')
    await expect(palette.getByRole('option')).toHaveCount(0)
    await other.keyboard.press('Escape')
    await expect(await openArchivedChats(other)).toContainText('暂无已归档的聊天')
    expect(
      await other.evaluate(
        async (conversationId) =>
          window.desktopApp.conversations.openConversation({ conversationId, readOnly: true }).then(
            () => true,
            () => false
          ),
        archivedId!
      )
    ).toBe(false)
    expect(providerResponseBodies(firstBackend)).toHaveLength(2)
    expect(providerResponseBodies(secondBackend)).toHaveLength(0)
  } finally {
    await attachDiagnostics(testInfo, logs, secondBackend, app)
    await closeApp(app)
    await firstBackend.close()
    await secondBackend.close()
    await cleanupTempDirs([root])
  }
})

test('finds an older message, hides archived hits, reads history after restart and restores the same thread', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(150_000)
  const token = Date.now().toString(36)
  const title = '更新图标规范'
  const keyword = '蓝莓色'
  const prompts = [title, '保存这条旧消息 ' + keyword, '请结束当前记录']
  const replies = ['开始记录', '记录完成', '已结束记录']
  const backend = await startMockBackend({
    responses: replies.map((text, i) =>
      assistantMessageResponse('resp-search-' + i, 'msg-search-' + i, text)
    )
  })
  const root = await mkdtemp(join(e2eTempRoot(), 'daswork-search-'))
  const options = {
    userDataDir: join(root, 'data'),
    codexHomeDir: join(root, 'codex'),
    preserveDataDirectories: true
  }
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs, options)
    let page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await page.emulateMedia({ colorScheme: 'dark' })
    await createLocalProject(page, '设计中心', appRoot)
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('设计中心')
    for (const [index, prompt] of prompts.entries()) {
      await sendComposerMessage(page, prompt)
      await expect(page.locator('[data-role="assistant"]').last()).toContainText(replies[index])
    }

    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const row = sidebar.locator('[data-sidebar-thread]').filter({ hasText: title }).first()
    await expect(row).toBeVisible()
    const threadId = await row.getAttribute('data-sidebar-thread')
    expect(threadId).toBeTruthy()
    await expect(row).not.toContainText(keyword)

    // The current conversation must be searchable too. Switching terms should not reuse its previous match.
    await search(page, '图标')
    const palette = page.getByRole('dialog', { name: '搜索会话和命令' })
    const result = palette.getByRole('option').filter({ hasText: title })
    await expect(result).toHaveCount(1)
    const input = palette.getByRole('combobox')
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await expect(palette).toBeVisible()
    await input.fill(threadId!.slice(0, 8))
    await expect(result).toHaveCount(1)
    await input.fill('旧')
    await expect(result).toContainText('保存这条旧消息')
    await input.fill('absent' + token)
    await input.fill(keyword)
    await expect(result).toContainText(keyword)
    await expect(result.locator('mark').first()).toHaveText(keyword)
    await page.keyboard.press('Escape')

    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await expect(page.locator('[data-role="user"]')).toHaveCount(0)
    await search(page, keyword)
    await expect(result).toHaveCount(1)
    await expect(result).toContainText(keyword)
    await palette.screenshot({ path: testInfo.outputPath('message-search.png') })
    await input.press('Enter')
    await expect(palette).toBeHidden()
    await expect(page.locator('[data-role="user"]').filter({ hasText: keyword })).toBeVisible()
    await expect(page.locator('[data-role="assistant"]').last()).toContainText(replies[2])
    await expect(row.getByRole('button', { name: title, exact: true })).toBeVisible()
    const renamed = title + ' 已校对'
    await row.getByRole('button', { name: title, exact: true }).dblclick()
    const rename = page.getByRole('dialog', { name: '重命名会话' })
    await rename.getByRole('textbox').fill(renamed)
    await rename.getByRole('button', { name: '保存', exact: true }).click()
    await expect(row).toContainText(renamed)
    await row.hover()
    await row.getByRole('button', { name: '归档「' + renamed + '」', exact: true }).click()
    await expect(row).toHaveCount(0)
    await search(page, keyword)
    await expect(palette.getByRole('status')).toHaveText('未找到匹配的会话')
    await expect(palette.getByRole('combobox')).toBeFocused()
    await expect(result).toHaveCount(0)
    expectOneRefresh(logs, 'name/set')
    expectOneRefresh(logs, 'archive')
    await page.keyboard.press('Escape')
    await closeApp(app)
    app = undefined

    app = await launchApp(backend, logs, options)
    page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const after = page.locator('[data-slot="codex-sidebar"]')
    // Before opening the archive, neither a stale selected ID nor a window
    // target may reactivate an otherwise still-readable historical thread.
    const attempts = await page.evaluate(async (conversationId) => {
      const api = window.desktopApp.conversations
      const results = await Promise.allSettled([
        api.openConversation({ conversationId }),
        api.openInNewWindow({ conversationId })
      ])
      return results.map((result) => result.status)
    }, threadId!)
    expect(attempts).toEqual(['rejected', 'rejected'])
    expect(app.windows()).toHaveLength(1)
    const archive = await openArchivedChats(page)
    await expect(archive.getByRole('button').filter({ hasText: title })).toBeVisible()
    await expect(archive.getByRole('heading', { name: '设计中心' })).toBeVisible()
    await archive.getByRole('textbox', { name: '搜索已归档的聊天' }).fill('没有这个标题')
    await expect(archive).toContainText('未找到匹配的归档聊天')
    await archive.getByRole('textbox', { name: '搜索已归档的聊天' }).fill('')
    await page.screenshot({ path: testInfo.outputPath('archive-projects.png') })
    await archive.getByRole('combobox', { name: '按项目筛选已归档的聊天' }).click()
    await page.getByRole('option', { name: '设计中心', exact: true }).click()
    await expect(archive.getByRole('heading', { name: '设计中心' })).toHaveCount(0)
    await archive.getByRole('button', { name: '筛选已归档聊天' }).click()
    await page.getByRole('menuitem', { name: '本地', exact: true }).click()
    await page.screenshot({ path: testInfo.outputPath('archived-list.png') })
    await archive.getByRole('button').filter({ hasText: title }).click()
    const detail = page.getByRole('dialog', { name: title })
    await expect(detail).toContainText(keyword)
    await expect(detail).toContainText(replies[2])
    await expect(after.locator('[data-sidebar-thread]')).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('archived-history.png') })
    await detail.getByRole('button', { name: '取消归档', exact: true }).click()
    await expect(archive).toContainText('暂无已归档的聊天')
    await page.getByRole('button', { name: '查看', exact: true }).click({ timeout: 5_000 })
    await expect(archive).toBeHidden()
    await expect(page.locator('[data-role="user"]').filter({ hasText: keyword })).toBeVisible()
    const restored = after.locator('[data-sidebar-thread="' + threadId + '"]').first()
    await expect(restored).toContainText(renamed)
    await search(page, keyword)
    const restoredSearch = page.getByRole('dialog', { name: '搜索会话和命令' })
    await expect(restoredSearch.getByRole('option').filter({ hasText: title })).toContainText(
      keyword
    )
    await restoredSearch.getByRole('combobox').press('ControlOrMeta+1')
    await expect(restoredSearch).toBeHidden()
    await expect(page.locator('[data-role="user"]').filter({ hasText: keyword })).toBeVisible()
    expectOneRefresh(logs, 'unarchive')
    expect(providerResponseBodies(backend)).toHaveLength(prompts.length)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('manages only the confirmed archive selection in settings and leaves chats outside the filter alone', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(180_000)
  const topics = ['核对配色方案', '设计图标尺寸', '设计交互流程']
  const backend = await startMockBackend({
    responses: topics.map((text, i) =>
      assistantMessageResponse('resp-archive-' + i, 'msg-archive-' + i, '已记录' + text)
    )
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await page.emulateMedia({ colorScheme: 'dark' })
    await createLocalProject(page, '设计中心', appRoot)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    for (const title of topics) {
      await sendComposerMessage(page, title)
      await expect(page.locator('[data-role="assistant"]').last()).toContainText('已记录' + title)
      const row = sidebar.locator('[data-sidebar-thread]').filter({ hasText: title }).first()
      await row.hover()
      await row.getByRole('button', { name: /^归档「/ }).click()
      await expect(row).toHaveCount(0)
      await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
      await expect(page.locator('[data-role="user"]')).toHaveCount(0)
    }
    const archive = await openArchivedChats(page)
    await expect(archive).toContainText('3 个聊天')
    await page.screenshot({ path: testInfo.outputPath('archive-settings.png') })
    await page.setViewportSize({ width: 760, height: 540 })
    const viewport = archive.locator('[data-slot="scroll-area-viewport"]')
    expect(await viewport.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('archive-compact.png') })
    await page.setViewportSize({ width: 1280, height: 800 })
    await archive.getByRole('button', { name: '删除已归档的聊天 ' + topics[0] }).click()
    const single = page.getByRole('dialog', { name: '删除已归档的聊天？' })
    await expect(single.getByRole('button', { name: '删除', exact: true })).toBeEnabled()
    await single.getByRole('button', { name: '取消' }).click()
    const searchBox = archive.getByRole('textbox', { name: '搜索已归档的聊天' })
    await searchBox.fill('设计交')
    await expect(archive).toContainText('1 个聊天')
    await archive.getByRole('button', { name: '删除所有已归档本地聊天' }).click()
    const all = page.getByRole('dialog', { name: '删除所有已归档本地聊天？' })
    await expect(all).toContainText('全部 3 个')
    await all.getByRole('button', { name: '取消' }).click()
    await searchBox.fill('图标')
    await expect(archive).toContainText('1 个聊天')
    await archive.getByRole('button', { name: '项目操作' }).click()
    await page.getByRole('menuitem', { name: '删除项目中匹配的聊天' }).click()
    const group = page.getByRole('dialog', { name: '删除该项目中的归档聊天？' })
    await expect(group).toContainText('1 个已归档的聊天')
    await group.getByRole('button', { name: '全部删除' }).click()
    await expect(archive).toContainText('未找到匹配的归档聊天')
    await searchBox.fill('')
    await expect(archive).toContainText('2 个聊天')
    await expect(archive).not.toContainText(topics[1])
    await archive.getByRole('button', { name: '项目操作' }).click()
    await page.getByRole('menuitem', { name: '删除项目中的全部归档聊天' }).click()
    await expect(group).toContainText('2 个已归档的聊天')
    await group.getByRole('button', { name: '全部删除' }).click()
    await expect(archive).toContainText('暂无已归档的聊天')
    await archive.getByRole('button', { name: '返回应用' }).click()
    await expect(await openArchivedChats(page)).toContainText('暂无已归档的聊天')
    expect(providerResponseBodies(backend)).toHaveLength(topics.length)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})
