import { mkdir, realpath, stat } from 'node:fs/promises'
import { test, expect, type ElectronApplication } from '@playwright/test'
import type { ProjectState } from '../../src/shared/projects/projectTypes'
import { attachDiagnostics, closeApp, collectRendererLogs, launchApp } from './support/app'
import { startMockBackend } from './support/mockBackend'

test('creates and edits a multi-folder project only after saving and approving trust', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const roots = await Promise.all(
    ['product', 'design', 'assets'].map(async (folder) => {
      const path = testInfo.outputPath(folder)
      await mkdir(path, { recursive: true })
      return realpath(path)
    })
  )
  const [product, design, assets] = roots
  const backend = await startMockBackend({ responses: [] })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    await page.emulateMedia({ colorScheme: 'dark' })
    collectRendererLogs(page, logs)
    // Replace only the native UI, in this test's isolated Electron process.
    const dialogs = await app.evaluateHandle(({ dialog, shell }, folders) => {
      const candidates = [[], folders.slice(0, 2), folders.slice(0, 2), folders.slice(2)]
      const prompts: string[] = []
      const opened: string[] = []
      const pick = dialog.showOpenDialog
      const confirm = dialog.showMessageBox
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions
        if (
          !options.properties?.includes('openDirectory') ||
          !options.properties.includes('multiSelections')
        )
          return Reflect.apply(pick, dialog, args)
        const filePaths = candidates.shift()
        if (!filePaths) throw new Error('Unexpected folder selection')
        return { canceled: filePaths.length === 0, filePaths }
      }) as typeof dialog.showOpenDialog
      dialog.showMessageBox = (async (...args: unknown[]) => {
        const prompt = args.at(-1) as Electron.MessageBoxOptions
        if (prompt.title !== '信任项目文件夹') return Reflect.apply(confirm, dialog, args)
        const expected = (prompts.length < 2 ? folders.slice(0, 2) : folders.slice(2)).join('\n')
        if (
          prompt.detail !== expected ||
          prompt.cancelId !== 0 ||
          prompt.defaultId !== 0 ||
          !prompt.message.includes('所有会话') ||
          !prompt.message.includes('修改文件或运行命令')
        )
          throw new Error('Unexpected project trust prompt')
        prompts.push(prompt.detail)
        return { response: prompts.length === 1 ? 0 : 1, checkboxChecked: false }
      }) as typeof dialog.showMessageBox
      shell.openPath = async (path) => {
        opened.push(path)
        return ''
      }
      return { prompts, opened }
    }, roots)
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const create = sidebar.getByRole('button', { name: '新建项目', exact: true })
    const form = page.locator('[data-slot="create-blank-project-dialog"]')
    const add = form.getByRole('button', { name: '添加文件夹', exact: true })
    const save = form.getByRole('button', { name: /^(创建项目|保存)$/ })
    const state = (): Promise<ProjectState> =>
      page.evaluate(() => window.desktopApp.projects.getState())
    const before = await state()
    await create.click()
    await expect(form.getByRole('textbox', { name: '项目名称' })).toHaveValue('')
    await form.screenshot({ path: testInfo.outputPath('project-create-empty.png') })
    await form.getByRole('button', { name: /此电脑/ }).click()
    await page.getByRole('menuitem', { name: '此电脑' }).click()
    await add.click()
    await expect(form.getByRole('listitem')).toHaveCount(0)
    await add.click()
    await expect(form.getByRole('listitem')).toHaveCount(2)
    await form.getByRole('button', { name: '取消' }).click()
    await expect(form).toBeHidden()
    expect(await state()).toEqual(before)

    await create.click()
    await form.getByRole('textbox', { name: '项目名称' }).fill('网站设计')
    await add.click()
    await form.getByRole('button', { name: '设为默认工作目录 design' }).click()
    await form.getByRole('button', { name: '选择项目图标' }).click()
    await page.getByRole('button', { name: '蓝色', exact: true }).click()
    await page.screenshot({ path: testInfo.outputPath('project-icon.png'), animations: 'disabled' })
    await page.getByRole('searchbox', { name: '搜索图标或 Emoji' }).fill('代码')
    await page.getByRole('button', { name: '代码', exact: true }).click()
    await expect(page.getByRole('searchbox', { name: '搜索图标或 Emoji' })).toBeHidden()
    await page.screenshot({
      path: testInfo.outputPath('project-create.png'),
      animations: 'disabled'
    })
    await save.click()
    await expect(form.getByRole('alert')).toContainText('已取消文件夹授权')
    expect(await state()).toEqual(before)
    await save.click()
    await expect(form).toBeHidden()
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('网站设计')
    const created = await state()
    const id = created.activeLocalProjectId!
    expect(created.localProjects[id]).toMatchObject({
      name: '网站设计',
      writableRoots: [product, design],
      defaultCwd: design,
      icon: { name: 'code', color: 'blue' }
    })
    expect(created.projectOrder).toHaveLength(before.projectOrder.length + 1)
    await sidebar.getByRole('button', { name: '网站设计', exact: true }).hover()
    await sidebar.getByRole('button', { name: '网站设计 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '编辑项目' }).click()
    await form.getByRole('textbox', { name: '项目名称' }).fill('品牌设计')
    await form.getByRole('button', { name: '打开文件夹 design' }).click()
    await form.getByRole('button', { name: '移除来源 product' }).click()
    await add.click()
    await form.getByRole('button', { name: '选择项目图标' }).click()
    const search = page.getByRole('searchbox', { name: '搜索图标或 Emoji' })
    await page.getByRole('tab', { name: 'Emoji' }).click()
    const picker = page.getByLabel('项目图标', { exact: true }).filter({ has: search })
    await expect(picker.getByRole('button', { name: '建议' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(picker.getByText('表情与情感', { exact: true })).toBeVisible()
    await picker.screenshot({
      path: testInfo.outputPath('project-emoji.png'),
      animations: 'disabled'
    })
    await picker.getByRole('button', { name: '动物与自然' }).click()
    await expect(
      picker.getByRole('group', { name: 'Emoji', exact: true }).getByRole('button').first()
    ).toBeVisible()
    await search.fill('火箭')
    await expect(picker.getByRole('button', { name: '火箭', exact: true })).toBeVisible()
    await search.fill('🧑‍🎨')
    await search.press('Enter')
    await expect(search).toBeHidden()
    await page.screenshot({ path: testInfo.outputPath('project-edit.png'), animations: 'disabled' })
    await save.click()
    await expect(form).toBeHidden()
    await expect(sidebar.getByRole('button', { name: '品牌设计', exact: true })).toBeVisible()
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('品牌设计')
    const edited = await state()
    expect(edited.localProjects[id]).toMatchObject({
      name: '品牌设计',
      writableRoots: [design, assets],
      defaultCwd: design,
      icon: { emoji: '🧑‍🎨' }
    })
    expect(edited.projectOrder).toEqual(created.projectOrder)
    expect(await dialogs.jsonValue()).toEqual({
      prompts: [[product, design].join('\n'), [product, design].join('\n'), assets],
      opened: [design]
    })
    await page.screenshot({
      path: testInfo.outputPath('sidebar-project.png'),
      animations: 'disabled'
    })
    await sidebar.getByRole('button', { name: '品牌设计', exact: true }).hover()
    await sidebar.getByRole('button', { name: '品牌设计 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '编辑项目' }).click()
    const editName = form.getByRole('textbox', { name: '项目名称' })
    await form.screenshot({
      path: testInfo.outputPath('edit-multi.png'),
      scale: 'css',
      animations: 'disabled'
    })
    await editName.fill('未保存的项目名')
    await form.getByRole('button', { name: '移除本地项目' }).click()
    const confirm = page.getByRole('dialog', { name: /移除「品牌设计」/ })
    await confirm.screenshot({
      path: testInfo.outputPath('remove-project.png'),
      scale: 'css',
      animations: 'disabled'
    })
    await confirm.getByRole('button', { name: '取消' }).click()
    await expect(form).toBeVisible()
    await expect(editName).toHaveValue('未保存的项目名')
    expect((await state()).localProjects[id].name).toBe('品牌设计')
    await form.getByRole('button', { name: '移除本地项目' }).click()
    await page.getByRole('button', { name: '移除项目', exact: true }).click()
    await expect(sidebar.getByRole('button', { name: '品牌设计', exact: true })).toHaveCount(0)
    expect((await state()).localProjects[id]).toBeUndefined()
    for (const folder of roots) expect((await stat(folder)).isDirectory()).toBe(true)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})
