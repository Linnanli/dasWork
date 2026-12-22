import { mkdir, readdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type ElectronApplication, type Locator } from '@playwright/test'
import { attachDiagnostics, closeApp, collectRendererLogs, launchApp } from './support/app'
import {
  createLocalProject,
  expectConversationInAuthoritativeList,
  sendComposerMessage
} from './support/chatActions'
import {
  assistantMessageResponse,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

test('uses the visible order, applies mixed read status once and limits priority actions to its own group', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(300_000)
  const names = [
    '设计稿交付说明',
    '准备评审记录',
    '复核页面留白',
    '导出示例素材',
    '检查颜色对比度',
    '整理设计稿',
    '更新图标规范'
  ]
  const backend = await startMockBackend({
    responses: names.map((_, i) =>
      assistantMessageResponse('resp-range-' + i, 'msg-range-' + i, '已核对第' + (i + 1) + '项')
    )
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await page.setViewportSize({ width: 1280, height: 820 })
    await page.emulateMedia({ colorScheme: 'dark' })
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const button = (name: string): Locator => sidebar.getByRole('button', { name, exact: true })
    const shots = (name: string): { path: string; animations: 'disabled' } => ({
      path: testInfo.outputPath('sidebar-' + name + '.png'),
      animations: 'disabled' as const
    })
    const primary = process.platform === 'darwin' ? 'Meta' : 'Control'
    await expect(sidebar.getByText('暂无项目')).toBeVisible()
    await sidebar.screenshot(shots('empty'))
    await button('项目').hover()
    await sidebar.locator('[data-section="projects"]').screenshot(shots('add-project'))
    const root = testInfo.outputPath('设计中心')
    await mkdir(root, { recursive: true })
    await createLocalProject(page, '设计中心', await realpath(root))
    for (const [i, name] of names.entries()) {
      if (i) await button('新对话').click()
      await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('设计中心')
      await sendComposerMessage(page, name)
      await expect(page.locator('[data-role="assistant"]').last()).toContainText(
        '已核对第' + (i + 1) + '项',
        { timeout: 30_000 }
      )
      // The final text can render while the turn is still streaming. Backgrounding it
      // at that point would correctly add an extra unread chat to the priority group.
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
      await expectConversationInAuthoritativeList(page, name)
    }
    const projects = sidebar.locator('[data-section="projects"]')
    const rows = projects.locator('[data-sidebar-thread]')
    const recents = sidebar.locator('[data-section="recent"] [data-sidebar-thread]')
    await expect(rows).toHaveCount(5)
    await expect(recents).toHaveCount(7)
    await expect(recents.getByRole('button', { name: /未读/ })).toHaveCount(0)
    await page.mouse.move(630, 390)
    await sidebar.screenshot(shots('seven'))
    await expect(rows.first()).toContainText('更新图标规范')
    const first = rows.first().locator('button').first()
    const second = rows.nth(1).locator('button').first()
    await first.click()
    await rows
      .nth(3)
      .locator('button')
      .first()
      .click({ modifiers: ['Shift'] })
    await page.mouse.move(650, 420)
    await expect(projects.locator('[data-selected=true]')).toHaveCount(4)
    await expect(sidebar.getByText('已选择 4 条会话', { exact: true })).toHaveCount(1)
    await projects.screenshot(shots('range'))
    await page.keyboard.press('Escape')
    await expect(projects.locator('[data-selected=true]')).toHaveCount(0)
    await first.click()
    await page.keyboard.press(primary + '+Shift+u')
    await expect(first).toHaveAccessibleName(/未读/)
    await expect(second).not.toHaveAccessibleName(/未读/)
    await second.click({ modifiers: ['Shift'] })
    await page.mouse.move(650, 420)
    await projects.screenshot(shots('mixed-before'))
    await page.keyboard.press(primary + '+Shift+u')
    await expect(first).toHaveAccessibleName(/未读/)
    await expect(second).toHaveAccessibleName(/未读/)
    await expect(projects.locator('[data-selected=true]')).toHaveCount(0)
    await projects.screenshot(shots('mixed-after'))
    const hint = page.getByRole('note', { name: '查看活动' })
    await expect(hint).toContainText('查看未读、进行中或待回复的聊天')
    await hint.getByRole('button', { name: '关闭提示' }).click()
    await expect(hint).toHaveCount(0)
    await expect(projects).toBeVisible()
    await button('查看活动，需要关注').click()
    const priority = sidebar.locator('[data-section="priority"]')
    const pending = priority.locator('[data-sidebar-thread]')
    const recent = sidebar.locator('[data-section^="date:"] [data-sidebar-thread]')
    await expect(pending).toHaveCount(2)
    await expect(recent).toHaveCount(5)
    await sidebar.screenshot(shots('priority'))
    await button('活动视图选项').click()
    await page.getByRole('menuitem', { name: '归档聊天' }).click()
    const confirmation = page.getByRole('dialog', { name: '归档 2 个优先聊天？' })
    await expect(confirmation).toContainText('最近的聊天不会被归档')
    await confirmation.getByRole('button', { name: '取消' }).click()
    await expect(pending).toHaveCount(2)
    await button('活动视图选项').click()
    await page.getByRole('menuitem', { name: '全部标为已读' }).click()
    await expect(pending.getByRole('button', { name: /未读/ })).toHaveCount(0)
    await button('清除已读聊天').click()
    await expect(pending).toHaveCount(0)
    await expect(recent).toHaveCount(7)
    await expect(button('清除已读聊天')).toHaveCount(0)
    await button('活动视图选项').click()
    await expect(page.getByRole('menuitem', { name: '归档聊天' })).toBeDisabled()
    await page.mouse.move(700, 480)
    await page.screenshot({
      ...shots('activity-options'),
      clip: { x: 0, y: 0, width: 540, height: 610 }
    })
    await page.keyboard.press('Escape')
    await button('关闭活动视图').click()
    await first.hover()
    await expect(rows.first().getByRole('button', { name: /^归档/ })).toBeVisible()
    await first.focus()
    const detail = page.locator('[data-slot="hover-card-content"]').last()
    await expect(detail).toContainText('设计中心')
    await expect(detail).toHaveCSS('opacity', '1')
    const bounds = await detail.boundingBox()
    if (!bounds) throw new Error('Missing conversation detail')
    await page.screenshot({ path: testInfo.outputPath('sidebar-detail.png'), clip: bounds })
    const hover = await rows.first().boundingBox()
    if (!hover) throw new Error('Missing hovered row')
    await page.screenshot({ path: testInfo.outputPath('sidebar-hover.png'), clip: hover })
    await first.hover()
    await detail.getByRole('button', { name: '重命名会话' }).click()
    const rename = page.getByRole('dialog', { name: '重命名会话' })
    await expect(rename).toBeVisible()
    await rename.screenshot(shots('rename'))
    await page.keyboard.press('Escape')
    await first.dblclick()
    await expect(rename).toBeVisible()
    await rename.getByRole('button', { name: '取消' }).click()
    await projects.getByRole('button', { name: '显示更多' }).click()
    await expect(rows).toHaveCount(7)
    await page.keyboard.press(primary + '+7')
    const current = projects.locator('button[aria-current=page]')
    await expect(current).toHaveText(names[0])
    await page.keyboard.press(primary + '+Shift+]')
    await expect(current).toHaveText(names[0])
    await page.keyboard.press(primary + '+Shift+[')
    await expect(current).toHaveText(names[1])
    await page.mouse.move(650, 420)
    await projects.screenshot(shots('expanded'))
    await button('最近会话 的更多操作').click()
    await page.getByRole('menu').last().screenshot(shots('recents-menu'))
    await page.getByRole('menuitem', { name: '项目会话' }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(recents).toHaveCount(0)
    await button('最近会话 的更多操作').press('Enter')
    await expect(button('最近会话 的更多操作')).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('menuitem', { name: '组织侧栏' }).hover()
    await page.getByRole('menuitem', { name: '单列表' }).click()
    await expect(projects).toHaveCount(0)
    await expect(recents).toHaveCount(7)
    await page.emulateMedia({ colorScheme: 'light' })
    await sidebar.screenshot(shots('single-light'))
    await page.setViewportSize({ width: 820, height: 720 })
    await expect(page.getByRole('separator', { name: '调整侧栏宽度' })).toHaveAttribute(
      'aria-valuenow',
      '308'
    )
    await page.screenshot(shots('narrow'))
    const rowsBefore = await recents.evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-sidebar-thread'))
    )
    await recents.first().locator('button').first().click()
    await recents
      .nth(1)
      .locator('button')
      .first()
      .click({ modifiers: ['Shift'] })
    await page.keyboard.press(primary + '+Shift+u')
    await expect(recents.getByRole('button', { name: /未读/ })).toHaveCount(2)
    await button('查看活动，需要关注').click()
    await expect(pending).toHaveCount(2)
    await button('活动视图选项').click()
    await page.getByRole('menuitem', { name: '归档聊天' }).click()
    await confirmation.screenshot(shots('priority-archive'))
    await confirmation.getByRole('button', { name: '归档', exact: true }).click()
    await expect(confirmation).toHaveCount(0)
    await expect(pending).toHaveCount(0)
    await expect(recent).toHaveCount(5)
    await button('关闭活动视图').click()
    await expect(recents).toHaveCount(5)
    expect(
      await recents.evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-sidebar-thread'))
      )
    ).toEqual(rowsBefore.slice(2))
    const runId = rowsBefore[2]!
    const targetId = rowsBefore[3]!
    await addScheduledActivity(app, runId, targetId)
    await page.evaluate(() => window.desktopApp.conversations.refreshConversationList())
    await expect(recents.getByRole('button', { name: /定时任务运行，未读/ })).toHaveCount(1)
    await expect(recents.getByRole('button', { name: /已关联定时任务/ })).toHaveCount(1)
    await button('查看活动').click()
    await expect(pending).toHaveCount(0)
    await expect(recent).toHaveCount(4)
    await expect(recent.getByRole('button', { name: /已关联定时任务/ })).toHaveCount(1)
    const scheduled = page.getByRole('menuitemcheckbox', { name: '定时任务' })
    await button('活动视图选项').click()
    await scheduled.click()
    await expect(scheduled).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(pending).toHaveCount(1)
    await expect(pending).toHaveAttribute('data-sidebar-thread', runId)
    await expect(pending.getByRole('button', { name: /定时任务运行，未读/ })).toBeVisible()
    await expect(recent).toHaveCount(4)
    await page.mouse.move(650, 420)
    await page.emulateMedia({ colorScheme: 'dark' })
    await sidebar.screenshot(shots('scheduled'))
    await button('活动视图选项').click()
    await page.getByRole('menuitem', { name: '全部标为已读' }).click()
    await expect(pending.getByRole('button', { name: /未读/ })).toHaveCount(0)
    await button('清除已读聊天').click()
    await expect(recent).toHaveCount(5)
    await page.evaluate(() => window.desktopApp.conversations.refreshConversationList())
    await expect(pending).toHaveCount(0)
    await button('活动视图选项').click()
    await scheduled.click()
    await expect(scheduled).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(recent).toHaveCount(4)
    await expect(sidebar.locator('[data-sidebar-thread="' + runId + '"]')).toHaveCount(0)
    expect(providerResponseBodies(backend)).toHaveLength(names.length)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

// Use only this launch's isolated account. Both IDs are from real workbench conversations.
async function addScheduledActivity(
  app: ElectronApplication,
  runId: string,
  targetId: string
): Promise<void> {
  const root = await app.evaluate(() => process.env.DASWORK_E2E_USER_DATA_DIR)
  if (!root) throw new Error('Missing temporary E2E profile')
  const accounts = join(root, 'accounts')
  const owners = (await readdir(accounts)).filter((id) => /^[a-f0-9]{64}$/.test(id))
  expect(owners).toHaveLength(1)
  const home = join(accounts, owners[0], 'codex')
  const dir = join(home, 'automations', 'check')
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'automation.toml'),
    [
      'version = 1',
      'id = "check"',
      'kind = "heartbeat"',
      'name = "检查进度"',
      'status = "ACTIVE"',
      'target_thread_id = "' + targetId + '"'
    ].join('\n')
  )
  await mkdir(join(home, 'sqlite'), { recursive: true })
  const db = new DatabaseSync(join(home, 'sqlite', 'codex-dev.db'))
  try {
    db.exec(`
      CREATE TABLE automations (id, name, account_id, user_id, installation_id);
      CREATE TABLE automation_runs (thread_id, automation_id, status, created_at, read_at);
      INSERT INTO automations VALUES ('a','交付提醒',NULL,NULL,NULL);
    `)
    db.prepare("INSERT INTO automation_runs VALUES (?, 'a', 'PENDING_REVIEW', ?, NULL)").run(
      runId,
      Date.now()
    )
  } finally {
    db.close()
  }
}
