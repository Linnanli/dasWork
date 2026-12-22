import { mkdir, mkdtemp, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import type { ProjectState } from '../../src/shared/projects/projectTypes'
import {
  attachDiagnostics,
  cleanupTempDirs,
  closeApp,
  collectRendererLogs,
  e2eTempRoot,
  launchApp
} from './support/app'
import {
  chooseSidebarSubmenu,
  currentDirectory,
  expectConversationInAuthoritativeList,
  sendComposerMessage
} from './support/chatActions'
import {
  assistantMessageResponse,
  functionCallOutputText,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

test('moves a mixed Shift selection once through the project menu and drag, preserving both cwds on relaunch', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(180_000)
  const root = await realpath(await mkdtemp(join(e2eTempRoot(), 'dw-batch-')))
  const launch = {
    userDataDir: join(root, 'profile'),
    codexHomeDir: join(root, 'home'),
    preserveDataDirectories: true
  }
  const [design, assets, site, publish] = ['design', 'assets', 'site', 'publish'].map((name) =>
    join(root, name)
  )
  const source = '设计中心'
  const target = '产品网站'
  const incomingTitle = '更新图标规范'
  const existingTitle = '检查移动端导航'
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-design', 'msg-design', '原设计记录'),
      assistantMessageResponse('resp-site', 'msg-site', '原网站记录'),
      currentDirectory('cwd-incoming'),
      assistantMessageResponse('resp-resumed-design', 'msg-resumed-design', '已核对移入目录'),
      currentDirectory('cwd-existing'),
      assistantMessageResponse('resp-resumed-site', 'msg-resumed-site', '已核对旧目录')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    const folders = [design, assets, site, publish]
    for (const path of [...folders, launch.userDataDir, launch.codexHomeDir]) await mkdir(path)
    app = await launchApp(backend, logs, launch)
    const page = await app.firstWindow()
    await page.emulateMedia({ colorScheme: 'dark' })
    collectRendererLogs(page, logs)
    await app.evaluate(({ dialog }, allowed) => {
      const show = dialog.showMessageBox
      dialog.showMessageBox = (async (...args: unknown[]) => {
        const prompt = args.at(-1) as Electron.MessageBoxOptions
        if (prompt.title !== '信任项目文件夹') return Reflect.apply(show, dialog, args)
        if (!prompt.detail?.split('\n').every((path) => allowed.includes(path)))
          throw new Error('Unexpected project fixture directory')
        return { response: 1, checkboxChecked: false }
      }) as typeof dialog.showMessageBox
    }, folders)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const projects = sidebar.locator('[data-section="projects"]')
    const recent = sidebar.locator('[data-section="recent"]')
    const heading = (name: string): Locator => projects.getByRole('button', { name, exact: true })
    const row = (title: string): Locator =>
      projects.locator('[data-sidebar-thread]').filter({ hasText: title })
    const state = (): Promise<ProjectState> =>
      page.evaluate(() => window.desktopApp.projects.getState())
    const seed = async (
      name: string,
      sourceRoots: string[],
      title: string,
      answer: string
    ): Promise<string> => {
      await page.evaluate((input) => window.desktopApp.projects.createLocalProject(input), {
        name,
        sourceRoots
      })
      await heading(name).hover()
      await projects.getByRole('button', { name: '在 ' + name + ' 中新对话', exact: true }).click()
      await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(name)
      await sendComposerMessage(page, title)
      await expect(page.locator('[data-role="assistant"]').last()).toContainText(answer)
      await expectConversationInAuthoritativeList(page, title)
      await expect(row(title)).toBeVisible()
      const id = await row(title).getAttribute('data-sidebar-thread')
      if (!id) throw new Error('Missing conversation identity')
      return id
    }
    const incoming = await seed(source, [design, assets], incomingTitle, '原设计记录')
    const existing = await seed(target, [site, publish], existingTitle, '原网站记录')
    const destination = (await state()).threadProjectAssignments[existing]
    if (destination?.projectKind !== 'local') throw new Error('Missing destination project')
    const projectId = destination.projectId
    await page.evaluate(
      ({ name, projectId, site, publish }) =>
        window.desktopApp.projects.editLocalProject({
          selection: { projectKind: 'local', projectId },
          expected: { name, sourceRoots: [site, publish], defaultCwd: site },
          name,
          sourceRoots: [site, publish],
          defaultCwd: publish
        }),
      { name: target, projectId, site, publish }
    )
    const original = await state()
    expect(original.threadProjectAssignments[existing].cwd).toBe(site)
    const targetGroup = projects
      .locator('[data-slot="collapsible"]')
      .filter({ has: page.getByRole('button', { name: target, exact: true }) })
      .last()
    const targetRows = targetGroup.locator('[data-sidebar-thread]')
    const dialog = page.getByRole('dialog', { name: /来源文件夹/ })
    // Both project rows recur under Recent. Use the destination member as the menu and
    // drag source so a single-row action cannot pass these checks by accident.
    const selectBoth = async (visibleCount: number): Promise<void> => {
      await projects.locator('[data-sidebar-thread]').first().locator('button').first().click()
      await recent
        .locator('[data-sidebar-thread]')
        .last()
        .locator('button')
        .first()
        .click({ modifiers: ['Shift'] })
      await expect(sidebar.locator('[data-sidebar-thread][data-selected="true"]')).toHaveCount(
        visibleCount
      )
    }
    const cancel = async (): Promise<void> => {
      await expect(dialog).toContainText(target)
      await expect(dialog).toContainText('所有会话')
      await expect(dialog.getByRole('listitem')).toHaveText([design, assets])
      await dialog.getByRole('button', { name: '取消' }).click()
      await expect(dialog).toBeHidden()
      const after = await state()
      expect(after.threadProjectAssignments).toEqual(original.threadProjectAssignments)
      expect(after.threadWritableRoots).toEqual(original.threadWritableRoots)
      expect(after.localProjects[projectId]).toEqual(original.localProjects[projectId])
      await expect(targetRows).toHaveCount(1)
      expect(providerResponseBodies(backend)).toHaveLength(2)
    }
    await selectBoth(4)
    await row(existingTitle).dragTo(heading(target))
    await cancel()
    await selectBoth(4)
    await chooseSidebarSubmenu(row(existingTitle), '项目', target)
    await cancel()
    await selectBoth(4)
    await chooseSidebarSubmenu(row(existingTitle), '项目', target)
    await expect(dialog.getByRole('listitem')).toHaveText([design, assets])
    await dialog.screenshot({
      path: testInfo.outputPath('mixed-project-confirm.png'),
      animations: 'disabled'
    })
    await dialog.getByRole('button', { name: '添加并移动' }).click()
    await expect(dialog).toBeHidden()
    const checkBoth = async (): Promise<void> => {
      await expect(targetRows).toHaveCount(2)
      await expect(targetRows.filter({ hasText: incomingTitle })).toHaveAttribute(
        'data-sidebar-thread',
        incoming
      )
      await expect(targetRows.filter({ hasText: existingTitle })).toHaveAttribute(
        'data-sidebar-thread',
        existing
      )
      await expect(sidebar.locator('[data-selected="true"]')).toHaveCount(0)
      const current = await state()
      const roots = [site, publish, design, assets]
      expect(current.localProjects[projectId].writableRoots).toEqual(roots)
      for (const [id, cwd] of [
        [existing, site],
        [incoming, publish]
      ]) {
        expect(current.threadProjectAssignments[id]).toMatchObject({
          projectKind: 'local',
          projectId,
          cwd
        })
        expect(current.threadWritableRoots[id]).toEqual(roots)
      }
      expect(providerResponseBodies(backend)).toHaveLength(2)
    }
    await checkBoth()
    await chooseSidebarSubmenu(row(incomingTitle), '项目', '移出项目')
    await expect(targetRows).toHaveCount(1)
    expect((await state()).threadWritableRoots[incoming]).toEqual([publish])
    // The target now covers every source. The second mixed move must skip the prompt.
    await selectBoth(3)
    await row(existingTitle).dragTo(heading(target))
    await checkBoth()
    await expect(dialog).toBeHidden()
    await sidebar.screenshot({
      path: testInfo.outputPath('mixed-project-moved.png'),
      animations: 'disabled'
    })

    await closeApp(app)
    app = undefined
    app = await launchApp(backend, logs, launch)
    const reopened = await app.firstWindow()
    collectRendererLogs(reopened, logs)
    const resume = async (
      window: Page,
      id: string,
      oldReply: string,
      newReply: string
    ): Promise<void> => {
      const saved = window.locator('[data-section="projects"] [data-sidebar-thread="' + id + '"]')
      await saved.locator('button').first().click()
      await expect(window.locator('[data-role="assistant"]').last()).toContainText(oldReply)
      await sendComposerMessage(window, '核对当前工作目录')
      await expect(window.locator('[data-role="assistant"]').last()).toContainText(newReply)
    }
    await resume(reopened, incoming, '原设计记录', '已核对移入目录')
    await resume(reopened, existing, '原网站记录', '已核对旧目录')
    const bodies = providerResponseBodies(backend)
    expect(bodies).toHaveLength(6)
    expect(JSON.stringify(bodies[2])).toContain('原设计记录')
    expect(JSON.stringify(bodies[4])).toContain('原网站记录')
    expect(functionCallOutputText(bodies[3], 'cwd-incoming')).toContain(publish)
    expect(functionCallOutputText(bodies[5], 'cwd-existing')).toContain(site)
    const rows = await reopened.evaluate(
      async () => (await window.desktopApp.conversations.refreshConversationList()).conversations
    )
    expect(rows.map((item) => item.id).sort()).toEqual([existing, incoming].sort())
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})
