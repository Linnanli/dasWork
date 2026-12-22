import { join } from 'node:path'
import type { ThreadProjectAssignment } from '../../src/shared/projects/projectTypes'
import { test, expect } from '@playwright/test'
import type { ElectronApplication, Locator } from '@playwright/test'
import {
  appRoot,
  attachDiagnostics,
  closeApp,
  collectRendererLogs,
  launchApp,
  repoRoot
} from './support/app'
import {
  chooseSidebarSubmenu,
  createLocalProject,
  expectConversationInAuthoritativeList,
  sendComposerMessage,
  sendMessage
} from './support/chatActions'
import {
  assistantMessageResponse,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'
import { logoutFromUserMenu, openAccount, userMenuTrigger } from './support/userMenu'

test('opens account actions above the sidebar user and keeps logout available in narrow windows', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const backend = await startMockBackend({ responses: [] })
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, [], { waitFor: 'workbench' })
    const page = await app.firstWindow()
    await page.emulateMedia({ colorScheme: 'dark' })
    const trigger = userMenuTrigger(page)
    await expect(page.getByRole('button', { name: '账户', exact: true })).toHaveCount(0)
    await expect(trigger).toHaveAccessibleName('E2E member，用户菜单')
    const anchor = await trigger.boundingBox()
    await trigger.press('Enter')
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem')).toHaveText(['账户', '设置', '退出登录'])
    await expect(menu).toContainText('e2e.member')
    await page.screenshot({ path: testInfo.outputPath('user-menu.png'), animations: 'disabled' })
    await menu.getByRole('menuitem', { name: '账户', exact: true }).press('Enter')
    const panel = page.getByRole('dialog', { name: '账户', exact: true })
    await expect(panel.getByRole('button', { name: '关闭账户' })).toBeFocused()
    await expect(panel).toContainText('E2E member（e2e.member）')
    const bounds = await panel.boundingBox()
    expect(Math.abs(bounds!.x - anchor!.x)).toBeLessThan(8)
    expect(bounds!.y + bounds!.height).toBeLessThan(anchor!.y)
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()

    await page.getByRole('button', { name: '隐藏侧栏' }).click()
    await expect(trigger).toBeHidden()
    await page.setViewportSize({ width: 640, height: 540 })
    await expect(trigger).toBeVisible()
    const composer = page.locator('.aui-composer-root')
    await expect(composer).toBeVisible()
    const box = await composer.boundingBox()
    expect(box!.y + box!.height).toBeLessThanOrEqual((await trigger.boundingBox())!.y)
    await openAccount(page)
    await page.getByRole('button', { name: '关闭账户' }).click()
    await expect(trigger).toBeFocused()
    await logoutFromUserMenu(page)
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  } finally {
    await closeApp(app)
    await backend.close()
  }
})

test('expands project names without switching and starts in the chosen project using its action', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const backend = await startMockBackend({
    responses: [assistantMessageResponse('resp-sidebar-switch', 'msg-sidebar-switch', 'ok')]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)

    const runId = Date.now().toString(36)
    const firstProjectName = `E2E Sidebar Alpha ${runId}`
    const secondProjectName = `E2E Sidebar Beta ${runId}`
    await createLocalProject(page, firstProjectName, appRoot)
    await createLocalProject(page, secondProjectName, repoRoot)
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(
      secondProjectName
    )

    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const project = sidebar.getByRole('button', { name: firstProjectName, exact: true })
    await project.click()
    await expect(project).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(
      secondProjectName
    )
    await project.hover()
    await sidebar
      .getByRole('button', { name: '在 ' + firstProjectName + ' 中新对话', exact: true })
      .click()
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(
      firstProjectName
    )
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('inherits the same project in the top new chat card and the actual first turn', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-scope-a', 'msg-scope-a', '确认设计目录'),
      assistantMessageResponse('resp-scope-b', 'msg-scope-b', '确认同一项目')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const card = page.locator('[data-slot="composer-project-card"]')
    const newChat = sidebar.getByRole('button', { name: '新对话', exact: true })
    const root = join(appRoot, 'src')
    await createLocalProject(page, '设计中心', root)
    await expect(card).toContainText('设计中心')
    await sendComposerMessage(page, '更新图标规范')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('确认设计目录')
    await expectConversationInAuthoritativeList(page, '更新图标规范')
    await newChat.click()
    await createLocalProject(page, '产品网站', join(appRoot, 'tests'))
    await expect(card).toContainText('产品网站')
    await sidebar
      .locator('[data-section="projects"]')
      .getByText('更新图标规范', { exact: true })
      .click()
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('确认设计目录')
    await newChat.click()
    await expect(card).toContainText('设计中心')
    await page.screenshot({ path: testInfo.outputPath('sidebar-inherited-project.png') })
    await sendComposerMessage(page, '从顶部新建的会话')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('确认同一项目')
    await expectConversationInAuthoritativeList(page, '从顶部新建的会话')
    const rows = await page.evaluate(
      async () => (await window.desktopApp.conversations.getConversationList()).conversations
    )
    const previous = rows.find((c) => c.title === '更新图标规范')!
    const created = rows.find((c) => c.title === '从顶部新建的会话')!
    expect(created.id).not.toEqual(previous.id)
    expect(created.cwd).toEqual(root)
    expect(created.projectAssignment).toMatchObject({
      projectKind: 'local',
      projectId: (previous.projectAssignment as { projectId: string }).projectId
    })
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('opens a sidebar conversation and continues the same desktop thread', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const runId = Date.now().toString(36)
  const firstPrompt = `sidebar-history-${runId}`
  const secondPrompt = `sidebar-continued-${runId}`
  const firstResponse = `sidebar restored response ${runId}`
  const secondResponse = `sidebar continued response ${runId}`
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse(
        'resp-sidebar-history-first',
        'msg-sidebar-history-first',
        firstResponse
      ),
      assistantMessageResponse(
        'resp-sidebar-history-second',
        'msg-sidebar-history-second',
        secondResponse
      )
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)

    await sendMessage(page, firstPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toBeVisible()
    await expect(page.locator('[data-slot="composer-project-card-shell"]')).toHaveCount(0)

    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    await expect(
      sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()

    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await expect(page.locator('[data-role="user"]').filter({ hasText: firstPrompt })).toHaveCount(0)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toHaveCount(0)

    await sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true }).click()
    await expect(page.locator('[data-role="user"]')).toContainText(firstPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toBeVisible()
    await expect(page.locator('[data-slot="composer-project-card-shell"]')).toHaveCount(0)

    await sendComposerMessage(page, secondPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: secondResponse })
    ).toBeVisible()

    const providerBodies = providerResponseBodies(backend)
    expect(providerBodies).toHaveLength(2)
    const resumedInput = JSON.stringify(providerBodies[1])
    expect(resumedInput).toContain(firstPrompt)
    expect(resumedInput).toContain(firstResponse)
    expect(resumedInput).toContain(secondPrompt)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('keeps sidebar projects and conversations after a renderer reload', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const runId = Date.now().toString(36)
  const projectName = `E2E Reload Project ${runId}`
  const firstPrompt = `reload-history-${runId}`
  const firstResponse = `reload restored response ${runId}`
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-reload-history', 'msg-reload-history', firstResponse)
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)

    await createLocalProject(page, projectName, appRoot)
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(projectName)

    await sendComposerMessage(page, firstPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toBeVisible()
    await expect(page.locator('[data-slot="composer-project-card-shell"]')).toHaveCount(0)

    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    await expect(sidebar.getByText(projectName, { exact: true })).toBeVisible()
    await expect(
      sidebar.locator('[data-section="projects"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()

    const recent = sidebar
      .locator('[data-section="recent"] [data-sidebar-thread]')
      .filter({ hasText: firstPrompt })
    await recent.hover()
    await recent.getByRole('button', { name: '置顶「' + firstPrompt + '」' }).click()
    const pinned = sidebar
      .locator('[data-section="pinned"] [data-sidebar-thread]')
      .filter({ hasText: firstPrompt })
    await expect(pinned).toBeVisible()
    await expect(recent).toHaveCount(0)
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-pinned.png') })
    await page.reload()
    await expect(pinned).toBeVisible()
    await pinned.hover()
    await pinned.getByRole('button', { name: '取消置顶「' + firstPrompt + '」' }).click()
    await expect(recent).toBeVisible()

    await expect(sidebar.getByText(projectName, { exact: true })).toBeVisible()
    await expect(
      sidebar.locator('[data-section="projects"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()
    await sidebar
      .locator('[data-section="projects"]')
      .getByText(firstPrompt, { exact: true })
      .click()
    await expect(page.locator('[data-role="user"]')).toContainText(firstPrompt)
    await expect(page.locator('[data-slot="composer-project-card-shell"]')).toHaveCount(0)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('preserves a new conversation across reload and restores its history', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const runId = Date.now().toString(36)
  const firstPrompt = `preserve-reload-${runId}`
  const firstResponse = `preserve reloaded response ${runId}`
  const backend = await startMockBackend({
    responses: [assistantMessageResponse('resp-preserve', 'msg-preserve', firstResponse)]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)

    await sendMessage(page, firstPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toBeVisible()

    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    await expect(
      sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()
    await expectConversationInAuthoritativeList(page, firstPrompt)
    await expect(
      sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()

    await page.reload()

    await expect(
      sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true })
    ).toBeVisible()

    await sidebar.locator('[data-section="recent"]').getByText(firstPrompt, { exact: true }).click()
    await expect(page.locator('[data-role="user"]')).toContainText(firstPrompt)
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: firstResponse }).first()
    ).toBeVisible()
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('moves a conversation only after confirming the source and keeps its history and staged files', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-move-a', 'msg-move-a', '第一段回复'),
      assistantMessageResponse('resp-move-b', 'msg-move-b', '移动后回复')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const title = '整理发布说明'
    await createLocalProject(page, '设计稿', join(appRoot, 'src'))
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('设计稿')
    await sendComposerMessage(page, title)
    await expect(page.locator('[data-role="assistant"]').first()).toContainText('第一段回复')
    await expectConversationInAuthoritativeList(page, title)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const projects = sidebar.locator('[data-section="projects"]')
    const row = projects.locator('[data-sidebar-thread]').filter({ hasText: title })
    await expect(row).toBeVisible()
    const id = await row.getAttribute('data-sidebar-thread')
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await createLocalProject(page, '上线准备', join(appRoot, 'tests'))
    const destination = projects.getByRole('button', { name: '上线准备', exact: true })
    const group = projects
      .locator('[data-slot="collapsible"]')
      .filter({ has: page.getByRole('button', { name: '上线准备', exact: true }) })
      .last()
    const moved = group.locator('[data-sidebar-thread]')
    const dialog = page.getByRole('dialog', { name: /来源文件夹/ })
    await row.dragTo(destination)
    await expect(dialog).toContainText(join(appRoot, 'src'))
    await page.screenshot({ path: testInfo.outputPath('sidebar-move.png') })
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(moved).toHaveCount(0)
    await row.dragTo(destination)
    await dialog.getByRole('button', { name: '添加并移动' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(moved).toHaveAttribute('data-sidebar-thread', id!)
    await page.reload()
    await expect(moved).toHaveAttribute('data-sidebar-thread', id!)
    await moved.getByText(title, { exact: true }).click()
    await expect(page.locator('[data-role="assistant"]').first()).toContainText('第一段回复')
    expect(providerResponseBodies(backend)).toHaveLength(1)
    await sendComposerMessage(page, '继续整理')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('移动后回复')
    await sidebar.getByRole('button', { name: '新对话', exact: true }).click()
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.hidden = true
      input.id = 'test-local-file'
      document.body.append(input)
    })
    await page.locator('#test-local-file').setInputFiles(join(appRoot, 'package.json'))
    await moved.evaluate((element) => {
      const files = (document.querySelector('#test-local-file') as HTMLInputElement).files!
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(files[0])
      element.dispatchEvent(
        new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })
      )
    })
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('移动后回复')
    const file = page.getByRole('button', { name: 'File attachment', exact: true })
    await expect(file).toHaveCount(1)
    await expect(file).toHaveText('.json')
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('retains the sidebar width, uses desktop shortcuts and keeps sections separate from project ownership', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-organize', 'msg-organize', '已经整理好'),
      assistantMessageResponse('resp-section', 'msg-section', '已记录后续操作')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const separator = sidebar.getByRole('separator', { name: '调整侧栏宽度' })
    const primary = process.platform === 'darwin' ? 'Meta' : 'Control'
    await expect(separator).toHaveAttribute('aria-valuenow', '340')
    await separator.press('ArrowRight')
    await expect
      .poll(() =>
        page.evaluate(async () => (await window.desktopApp.conversations.getPreferences()).width)
      )
      .toBe(348)
    await page.reload()
    await expect(separator).toHaveAttribute('aria-valuenow', '348')
    const bounds = await separator.boundingBox()
    if (!bounds) throw new Error('Expected a resize handle')
    await page.mouse.move(bounds.x + 2, bounds.y + 140)
    await page.mouse.down()
    await page.mouse.move(bounds.x + 14, bounds.y + 140, { steps: 3 })
    await page.mouse.up()
    await expect(separator).toHaveAttribute('aria-valuenow', '360')
    await separator.dblclick()
    await expect(separator).toHaveAttribute('aria-valuenow', '340')
    await separator.focus()
    await page.keyboard.press(primary + '+b')
    await expect(sidebar).toHaveAttribute('aria-hidden', 'true')
    await page.keyboard.press(primary + '+Shift+s')
    await expect(sidebar).toHaveAttribute('aria-hidden', 'false')
    await page.keyboard.press(primary + '+k')
    const palette = page.getByRole('dialog', { name: '搜索会话和命令' })
    await expect(palette).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(palette).toHaveCount(0)
    await page.keyboard.press(primary + '+Alt+u')
    const activity = sidebar.getByRole('button', { name: '关闭活动视图', exact: true })
    await expect(activity).toHaveAttribute('aria-pressed', 'true')
    const settings = sidebar.getByRole('button', { name: '活动视图选项' })
    const priority = sidebar.locator('[data-section="priority"]')
    await expect(priority).toContainText('优先事项')
    await expect(priority.getByRole('button', { name: '清除已读聊天' })).toHaveCount(0)
    await settings.click()
    const menu = page.getByRole('menu')
    const option = (name: string): Locator => menu.getByRole('menuitemcheckbox', { name })
    const reset = menu.getByRole('menuitem', { name: '恢复默认设置' })
    await expect(menu.getByText('显示', { exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitemcheckbox')).toHaveText([
      '优先事项部分',
      '置顶',
      '定时任务'
    ])
    await expect(option('优先事项部分')).toBeChecked()
    await expect(option('置顶')).not.toBeChecked()
    await expect(option('定时任务')).not.toBeChecked()
    await expect(reset).toHaveCount(0)
    await expect(menu.getByRole('menuitem', { name: '全部标为已读' })).toBeDisabled()
    await expect(menu.getByRole('menuitem', { name: '归档聊天' })).toBeDisabled()
    await option('优先事项部分').click()
    await expect(priority).toHaveCount(0)
    await expect(sidebar.getByText('今天', { exact: true })).toBeVisible()
    await expect(option('优先事项部分')).not.toBeChecked()
    for (const name of ['置顶', '定时任务']) {
      await option(name).click()
      await expect(option(name)).toBeChecked()
    }
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await page.reload()
    await sidebar.getByRole('button', { name: '查看活动', exact: true }).click()
    await settings.click()
    await expect(option('优先事项部分')).not.toBeChecked()
    await expect(option('定时任务')).toBeChecked()
    await expect(option('置顶')).toBeChecked()
    await reset.click()
    await expect(priority).toBeVisible()
    await expect(option('优先事项部分')).toBeChecked()
    await expect(option('定时任务')).not.toBeChecked()
    await expect(option('置顶')).not.toBeChecked()
    await expect(reset).toHaveCount(0)
    await page.keyboard.press('Escape')
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-activity.png') })
    await activity.click()
    const title = '归纳用户反馈，按优先级整理下个版本需要解决的问题并列出相关的测试场景'
    await sendMessage(page, title)
    await expect(page.locator('[data-role="assistant"]').first()).toContainText('已经整理好')
    const row = sidebar.locator('[data-section="recent"] [data-sidebar-thread]').first()
    await expect(row).toBeVisible()
    const threadId = await row.getAttribute('data-sidebar-thread')
    const owner = (): Promise<ThreadProjectAssignment | undefined> =>
      page.evaluate(
        async (id) =>
          (await window.desktopApp.conversations.getConversationList()).conversations.find(
            (c) => c.id === id
          )?.projectAssignment,
        threadId
      )
    const initialOwner = await owner()
    expect(initialOwner?.projectKind).toBe('local')
    // Keep Electron's real template construction, including platform icon and shortcut handling.
    // Capture only the final system popup so the isolated test can dismiss it deterministically.
    const menus = await app.evaluateHandle(({ Menu }) => {
      const popup = Menu.prototype.popup
      const seen: { icons: string[]; labels: string[]; x?: number; y?: number; copy?: string[] }[] =
        []
      Menu.prototype.popup = function (options) {
        seen.push({
          icons: this.items
            .filter((item) => item.icon && typeof item.icon !== 'string' && !item.icon.isEmpty())
            .map((item) => item.label),
          labels: this.items.map((item) => item.label),
          x: options?.x,
          y: options?.y,
          copy: this.items
            .find((item) => item.label === '复制')
            ?.submenu?.items.map((item) => item.label)
        })
        options?.callback?.()
      }
      return {
        seen,
        restore: () => {
          Menu.prototype.popup = popup
        }
      }
    })
    try {
      await row.click({ button: 'right' })
      await expect.poll(() => menus.evaluate(({ seen }) => seen.length)).toBe(1)
      const menu = await menus.evaluate(({ seen }) => seen[0])
      expect(menu.labels).toEqual(
        expect.arrayContaining(['置顶', '重命名', '分区', '归档', '永久删除'])
      )
      expect(menu.icons).toEqual(
        expect.arrayContaining(['重命名', '置顶', '项目', '分区', '分叉', '复制', '归档'])
      )
      expect(menu.labels.indexOf('分区')).toBeLessThan(menu.labels.indexOf('分叉'))
      expect(
        menu.labels.slice(menu.labels.indexOf('分叉'), menu.labels.indexOf('复制') + 1)
      ).toEqual(['分叉', '', '复制'])
      expect(menu.copy).toContain('复制会话链接')
      expect(menu.x).toBeGreaterThan(0)
      expect(menu.y).toBeGreaterThan(0)
      const trigger = row.locator('button').first()
      await expect(trigger).toBeFocused()
      await trigger.press('Shift+F10')
      await expect.poll(() => menus.evaluate(({ seen }) => seen.length)).toBe(2)
      await expect(trigger).toBeFocused()
      const project = sidebar.getByRole('button', { name: 'E2E Local Project', exact: true })
      await project.click({ button: 'right' })
      await expect.poll(() => menus.evaluate(({ seen }) => seen.length)).toBe(3)
      const projectMenu = await menus.evaluate(({ seen }) => seen[2])
      await expect(project).toBeFocused()
      await sidebar.getByRole('button', { name: 'E2E Local Project 的更多操作' }).click()
      const dropdown = page.getByRole('menu')
      await expect(dropdown).toBeVisible()
      const items = dropdown.locator('[role="menuitem"],[role="separator"]')
      await expect(items).toHaveText(projectMenu.labels)
      await dropdown.screenshot({ path: testInfo.outputPath('project-menu.png') })
      await page.keyboard.press('Escape')
      await expect(dropdown).toHaveCount(0)
    } finally {
      await menus.evaluate(({ restore }) => restore())
      await menus.dispose()
    }
    // Keep the system clipboard intact. Dispatch the actual native submenu callbacks.
    const copied = await page.evaluateHandle(() => {
      const contents: string[] = []
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: async (text: string) => {
          contents.push(text)
        }
      })
      return contents
    })
    try {
      await chooseSidebarSubmenu(row, '复制', '复制工作目录')
      await expect.poll(() => copied.evaluate((values) => values[0])).toBe(appRoot)
      await chooseSidebarSubmenu(row, '复制', '复制为 Markdown')
      await expect
        .poll(() => copied.evaluate((values) => values[1]))
        .toContain('## 用户\n\n' + title + '\n\n## 助手\n\n已经整理好')
      expect(await copied.evaluate((values) => values.length)).toBe(2)
    } finally {
      await page.evaluate(() => Reflect.deleteProperty(navigator.clipboard, 'writeText'))
      await copied.dispose()
    }
    await sidebar.getByRole('button', { name: '最近会话 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '新建分区', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '新建分区' })
    await dialog.getByRole('textbox').fill('待跟进')
    await dialog.getByRole('button', { name: '创建' }).click()
    const section = sidebar.locator('[data-section^="section:"]')
    await section.getByRole('button', { name: '待跟进 的更多操作' }).click()
    await expect(page.getByRole('menuitem', { name: '归档所有会话' })).toBeDisabled()
    await page.getByRole('menu').screenshot({ path: testInfo.outputPath('section-menu.png') })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    await row.dragTo(section.getByRole('button', { name: '待跟进', exact: true }))
    await expect(section.locator('[data-sidebar-thread]')).toHaveAttribute(
      'data-sidebar-thread',
      threadId!
    )
    await expect(row).toHaveCount(0)
    expect(await owner()).toEqual(initialOwner)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 820, height: 710 })
    await expect(separator).toHaveAttribute('aria-valuenow', '308')
    await page.reload()
    await expect(section.locator('[data-sidebar-thread]')).toHaveAttribute(
      'data-sidebar-thread',
      threadId!
    )
    await expect(separator).toHaveAttribute('aria-valuenow', '308')
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-narrow.png') })
    expect(providerResponseBodies(backend)).toHaveLength(1)

    await section.getByRole('button', { name: '待跟进 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '编辑分区' }).click()
    const edit = page.getByRole('dialog', { name: '编辑分区' })
    await expect(edit.getByRole('textbox')).toHaveValue('待跟进')
    await edit.getByRole('textbox').fill('交付前复核')
    await edit.getByRole('button', { name: '保存' }).click()
    const renamed = section.filter({
      has: page.getByRole('button', { name: '交付前复核', exact: true })
    })
    await renamed.getByRole('button', { name: '在分区中新建会话' }).click()
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('选择项目')
    await sendComposerMessage(page, '核对交付文件')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已记录后续操作')
    const children = renamed.locator('[data-sidebar-thread]')
    await expect(children).toHaveCount(2)
    await expect(children.first()).toContainText('核对交付文件')
    const newId = await children.first().getAttribute('data-sidebar-thread')
    expect(newId).not.toBe(threadId)
    await renamed.getByRole('button', { name: '交付前复核 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '新建分区', exact: true }).click()
    await dialog.getByRole('textbox').fill('待整理')
    await dialog.getByRole('button', { name: '创建' }).click()
    await expect(section).toHaveCount(2)
    const order = await section.evaluateAll((elements) =>
      elements.map((el) => el.getAttribute('aria-label'))
    )
    await section
      .last()
      .getByRole('button', { name: order[1]!, exact: true })
      .dragTo(section.first().getByRole('button', { name: order[0]!, exact: true }))
    await expect(section.first()).toHaveAttribute('aria-label', order[1]!)
    await page.reload()
    await expect(section.first()).toHaveAttribute('aria-label', order[1]!)
    await expect(children).toHaveCount(2)
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-sections.png') })
    await renamed.getByRole('button', { name: '交付前复核 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '移除分区' }).click()
    await page
      .getByRole('dialog', { name: /移除「交付前复核」/ })
      .getByRole('button', { name: '移除', exact: true })
      .click()
    await expect(renamed).toHaveCount(0)
    const recent = sidebar.locator('[data-section="recent"]')
    await expect(recent.locator('[data-sidebar-thread="' + threadId + '"]')).toBeVisible()
    await expect(recent.locator('[data-sidebar-thread="' + newId + '"]')).toBeVisible()
    expect(await owner()).toEqual(initialOwner)
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})
