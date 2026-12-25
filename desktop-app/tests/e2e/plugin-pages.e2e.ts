import { createHash } from 'node:crypto'
import { cp, mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type ElectronApplication } from '@playwright/test'
import {
  launchApp,
  attachDiagnostics,
  closeApp,
  cleanupTempDirs,
  collectRendererLogs,
  e2eTempRoot
} from './support/app'
import {
  createLocalProject,
  openSiblingWindow,
  sendComposerMessage,
  sendMessage
} from './support/chatActions'
import {
  startMockBackend,
  dynamicFunctionCallResponse,
  functionCallOutputText,
  assistantMessageResponse,
  providerResponseBodies
} from './support/mockBackend'

test('installs an isolated MCP app and moves one interactive result to the workspace', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(120000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-editor-'))
  const source = join(root, 'demo')
  const output = join(root, 'saved.txt')
  const logs: string[] = []
  const backend = await startMockBackend({
    responses: [
      dynamicFunctionCallResponse('resp-demo', 'call-demo', 'show', {}, { namespace: 'mcp__demo' }),
      assistantMessageResponse('resp-after', 'msg-after', 'The editor is ready.')
    ]
  })
  let app: ElectronApplication | undefined
  try {
    await writeTestPlugin(source, output)
    const options = {
      userDataDir: await mkdtemp(join(root, 'desktop-')),
      codexHomeDir: await mkdtemp(join(root, 'workbench-')),
      preserveDataDirectories: true
    }
    app = await launchApp(backend, logs, options)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await installTestPlugin(app, source)
    await sendMessage(page, 'Open the demo editor')
    await expect(page.getByText('The editor is ready.', { exact: true }).first()).toBeVisible()
    const frame = page.frameLocator('iframe[title="插件交互页面"]')
    await expect(frame.locator('output')).toHaveText('undefined/undefined Original result')
    const draft = frame.getByLabel('Draft')
    await page.screenshot({ path: testInfo.outputPath('plugin-inline.png') })
    await draft.fill('first')
    await frame.getByRole('button').click()
    await expect(frame.locator('output')).toHaveText('Saved first')
    await draft.fill('second')
    await page.getByRole('button', { name: '展开到右侧' }).click()
    await expect(page.getByText('已在工作区打开')).toBeVisible()
    await expect(draft).toHaveValue('second')
    await page.screenshot({ path: testInfo.outputPath('plugin-expanded.png') })
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    await sidebar.getByRole('button', { name: '插件', exact: true }).click()
    await expect(page.locator('[data-slot="plugin-center-page"]')).toBeVisible()
    await sidebar.getByText('Open the demo editor', { exact: true }).first().click()
    await expect(draft).toBeVisible()
    await expect(draft).toHaveValue('second')
    await frame.getByRole('button').press('Enter')
    await expect(frame.locator('output')).toHaveText('Saved second')
    const panel = page.locator('[data-slot="server-request-panel"]')
    await draft.fill('review me')
    await frame.getByRole('button').click()
    await expect(panel).toContainText('Review save')
    await page.screenshot({ path: testInfo.outputPath('plugin-approval.png') })
    await panel.getByRole('button', { name: '拒绝', exact: true }).click()
    await expect(frame.locator('output')).toHaveText('Skipped')
    expect(await readFile(output, 'utf8')).toBe('show\nsave\nsave\n')
    await frame.getByRole('button').click()
    await expect(panel).toContainText('Review save')
    await panel.getByLabel('Label').fill('confirmed')
    await panel.getByRole('button', { name: '提交', exact: true }).click()
    await expect(frame.locator('output')).toHaveText('Saved confirmed')
    await page.getByRole('button', { name: 'Open workspace tab' }).first().click()
    await page.getByText('更多工具', { exact: true }).click()
    await page.getByRole('menuitem', { name: 'Demo editor' }).click()
    await expect(page.getByRole('tab', { name: 'Demo editor' })).toBeVisible()
    await expect(page.locator('iframe[title="插件交互页面"]')).toHaveCount(2)
    await expect(
      page.frameLocator('iframe[title="插件交互页面"]').last().locator('output')
    ).toHaveText('undefined/undefined Original result')
    expect(await readFile(output, 'utf8')).toBe('show\nsave\nsave\nsave\nshow\n')
    expect(providerResponseBodies(backend)).toHaveLength(2)

    // Browsing historical messages should not invoke the plugin again.
    await closeApp(app)
    app = await launchApp(backend, logs, options)
    const restored = await app.firstWindow()
    collectRendererLogs(restored, logs)
    await restored
      .locator('[data-slot="codex-sidebar"]')
      .getByText('Open the demo editor', { exact: true })
      .first()
      .click()
    const card = restored.locator('[data-slot="plugin-result"]')
    await expect(card).toBeVisible()
    await expect(restored.locator('iframe[title="插件交互页面"]')).toHaveCount(0)
    // Keyboard activation avoids triggering the sidebar hover preview over the card.
    const restore = card.getByRole('button', { name: '恢复并打开' })
    await expect(restore).toBeEnabled()
    await restore.press('Enter')
    const resumed = restored.frameLocator('iframe[title="插件交互页面"]').first()
    await expect(resumed.locator('output')).toHaveText('undefined/undefined Original result')
    await resumed.getByLabel('Draft').fill('after restart')
    const row = restored.locator('[data-section="recent"] [data-sidebar-thread]').first()
    const id = await row.getAttribute('data-sidebar-thread')
    if (!id) throw new Error('Missing plugin conversation ID')
    const sibling = await openSiblingWindow(app, restored, id, logs)
    // The result is already restored for this thread. Each window owns a separate page.
    const otherDraft = sibling
      .locator('[data-slot="plugin-result"]')
      .frameLocator('iframe[title="插件交互页面"]')
      .getByLabel('Draft')
    await expect(otherDraft).toHaveValue('')
    await otherDraft.fill('other window')
    await expect(otherDraft).toHaveValue('other window')
    await sibling.close()
    await expect(resumed.getByLabel('Draft')).toHaveValue('after restart')
    await resumed.getByRole('button').click()
    await expect(resumed.locator('output')).toHaveText('Saved after restart')
    expect(await readFile(output, 'utf8')).toBe('show\nsave\nsave\nsave\nshow\nsave\n')
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('rejects the old conversation connection and a same-name MCP replacement after restart', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(95000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-page-source-'))
  const options = {
    userDataDir: await mkdtemp(join(root, 'desktop-')),
    codexHomeDir: await mkdtemp(join(root, 'workbench-')),
    preserveDataDirectories: true
  }
  const logs: string[] = []
  const backend = await startMockBackend({
    responses: [
      dynamicFunctionCallResponse('resp-user', 'call-user', 'show', {}, { namespace: 'mcp__demo' }),
      assistantMessageResponse('resp-end', 'msg-end', 'Opened the editor.')
    ]
  })
  let app: ElectronApplication | undefined
  try {
    const { workbenchCodexHome } = await backend.openSession(options.userDataDir)
    const command = process.execPath
    const script = join(__dirname, 'support', 'plugin-page-mcp.mjs')
    const original = join(root, 'original.txt')
    await mkdir(workbenchCodexHome, { recursive: true, mode: 0o700 })
    await writeFile(
      join(workbenchCodexHome, 'config.toml'),
      [
        '[mcp_servers.demo]',
        'command = ' + JSON.stringify(command),
        'args = ' + JSON.stringify([script, original]),
        'required = true'
      ].join('\n'),
      { mode: 0o600 }
    )
    app = await launchApp(backend, logs, options)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await sendMessage(page, 'Open user editor')
    const card = page.locator('[data-slot="plugin-result"]')
    await expect(card.frameLocator('iframe').locator('output')).toContainText('Original result')
    const update = await page.evaluate(
      (server) =>
        window.desktopApp.plugins.upsertMcpServer({ version: 1, serverId: 'demo', server }),
      {
        transport: 'stdio' as const,
        command,
        args: [script, join(root, 'replacement.txt')],
        env: [],
        envVars: []
      }
    )
    expect(update.status).toBe('applied')
    await card.getByRole('button', { name: '重新加载' }).click()
    await expect(card).toContainText('暂时无法加载插件页面')
    await expect(card.locator('iframe')).toHaveCount(0)
    await closeApp(app)
    app = await launchApp(backend, logs, options)
    const restored = await app.firstWindow()
    collectRendererLogs(restored, logs)
    await restored
      .locator('[data-slot="codex-sidebar"]')
      .getByText('Open user editor', { exact: true })
      .first()
      .click()
    const history = restored.locator('[data-slot="plugin-result"]')
    // As in the successful restore case, the sidebar hover preview can cover this button.
    const restore = history.getByRole('button', { name: '恢复并打开' })
    await expect(restore).toBeEnabled()
    await restore.press('Enter')
    await expect(history).toContainText('暂时无法加载插件页面')
    await expect(history.locator('iframe')).toHaveCount(0)
    expect(await readFile(original, 'utf8')).toBe('show\n')
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('opens a consented file in a plugin, detects external edits and saves', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(95000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-plugin-file-'))
  const project = join(root, 'project')
  const source = join(root, 'demo')
  const output = join(root, 'opened.txt')
  const file = join(project, 'notes.dwtest')
  const backend = await startMockBackend({
    responses: [assistantMessageResponse('file-thread', 'file-message', 'Workspace ready')]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    await mkdir(project)
    await writeFile(file, 'original')
    await writeFile(output, '')
    await writeTestPlugin(source, output)
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1500, height: 900 })
    collectRendererLogs(page, logs)
    await installTestPlugin(app, source)
    await createLocalProject(page, 'Plugin file workspace ' + Date.now(), project)
    await sendComposerMessage(page, 'Open the test project.')
    await expect(page.getByText('Workspace ready', { exact: true }).first()).toBeVisible()
    await app.evaluate(({ dialog }) => {
      const confirm = dialog.showMessageBox
      let attempts = 0
      dialog.showMessageBox = async () => {
        if (++attempts === 2) dialog.showMessageBox = confirm
        return { response: attempts === 1 ? 0 : 2, checkboxChecked: false }
      }
    })
    await page.getByRole('button', { name: '打开工作区', exact: true }).click()
    await page.getByRole('button', { name: 'Open Files', exact: true }).click()
    await page.getByRole('button', { name: '最大化工作区', exact: true }).click()
    const right = page.locator('[data-slot="right-workspace-shell"]')
    await right.getByRole('treeitem', { name: 'notes.dwtest', exact: true }).click()
    const menu = right.getByRole('button', { name: '选择文件查看器' })
    await expect(menu).toHaveText('内置查看器')
    expect(await readFile(output, 'utf8')).toBe('')
    await menu.click()
    await page.getByRole('menuitem', { name: 'Demo file editor' }).click()
    const frame = right.frameLocator('iframe[title="插件交互页面"]')
    await expect(frame.locator('output')).toHaveText('editable')
    const field = frame.getByLabel('File content')
    await expect(field).toHaveValue('original')
    expect(await readFile(output, 'utf8')).toBe('file\n')
    await field.fill('pending')
    await writeFile(file, 'external')
    await expect(frame.locator('span')).toHaveText('changed')
    await frame.getByRole('button', { name: 'Save' }).click()
    await expect(frame.locator('output')).toHaveText('conflict')
    expect(await readFile(file, 'utf8')).toBe('external')
    await frame.getByRole('button', { name: 'Refresh' }).click()
    await expect(field).toHaveValue('external')
    await field.fill('edited')
    await frame.getByRole('button', { name: 'Save' }).click()
    await expect(frame.locator('output')).toHaveText('saved')
    expect(await readFile(file, 'utf8')).toBe('edited')
    expect(providerResponseBodies(backend)).toHaveLength(1)
    for (const width of [1500, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await menu.click()
      await expect(page.getByRole('menuitem', { name: '内置查看器' })).toBeVisible()
      for (const theme of ['light', 'dark']) {
        await page.evaluate(
          (dark) => document.documentElement.classList.toggle('dark', dark),
          theme === 'dark'
        )
        const name = 'file-viewer-' + width + '-' + theme
        const path = testInfo.outputPath(name + '.png')
        await page.screenshot({ path, animations: 'disabled' })
        await testInfo.attach(name, { contentType: 'image/png', path })
      }
      await page.keyboard.press('Escape')
    }
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('opens global pages, quick actions and settings before the first conversation', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(95000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-plugin-global-'))
  const source = join(root, 'demo')
  const output = join(root, 'events.txt')
  const logs: string[] = []
  const backend = await startMockBackend({ responses: [] })
  let app: ElectronApplication | undefined
  try {
    await writeFile(output, '')
    await writeTestPlugin(source, output)
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const frame = page.frameLocator('[data-slot="app-main-section"] iframe[title="插件交互页面"]')
    const capture = async (name: string): Promise<void> => {
      await expect(page.getByText('安装本地插件完成', { exact: true })).toHaveCount(0)
      for (const [width, dark] of [
        [1360, false],
        [1024, true]
      ] as const) {
        await page.setViewportSize({ width, height: 860 })
        await page.evaluate(
          (value) => document.documentElement.classList.toggle('dark', value),
          dark
        )
        if (name === 'plugin-global')
          await expect(frame.locator('html')).toHaveCSS('color-scheme', dark ? 'dark' : 'light')
        const label = name + '-' + width + (dark ? '-dark' : '-light')
        const path = testInfo.outputPath(label + '.png')
        await page.screenshot({ path, animations: 'disabled' })
        await testInfo.attach(label, { path, contentType: 'image/png' })
      }
    }
    const sidebar = page.locator('[data-slot="codex-sidebar"]')
    const board = sidebar.getByRole('button', { name: 'Demo board', exact: true })
    const center = sidebar.getByRole('button', { name: '插件', exact: true })
    await mockPluginDialogs(app, source)
    await center.click()
    await page.getByRole('button', { name: '添加', exact: true }).click()
    await page.getByRole('menuitem', { name: '从本地目录安装' }).click()
    const installed = page
      .locator('[data-slot="installed-plugin-rail"]')
      .getByRole('button', { name: /查看 demo[- ]editor 详情/i })
    await expect(installed).toBeVisible()
    await expect(board).toBeVisible()
    expect(await readFile(output, 'utf8')).toBe('')
    await board.click()
    await expect(frame.locator('output')).toHaveText('undefined/undefined Board ready')
    await frame.getByLabel('Draft').fill('Unsaved note')
    await capture('plugin-global')
    await center.click()
    await expect(page.locator('[data-slot="plugin-center-page"]')).toBeVisible()
    await board.click()
    await expect(frame.getByLabel('Draft')).toHaveValue('Unsaved note')
    await sidebar.getByRole('button', { name: 'Add a note' }).click()
    await expect(frame.locator('output')).toHaveText('undefined/undefined New note')
    await board.click()
    await expect(frame.getByLabel('Draft')).toHaveValue('Unsaved note')
    expect(await readFile(output, 'utf8')).toBe('open_board\nadd_note\n')
    await center.click()
    await installed.click()
    const detail = page.locator('[data-slot="plugin-detail-page"]')
    await detail.getByRole('button', { name: 'Board editor' }).click()
    await expect(frame.locator('output')).toHaveText('undefined/undefined Board ready')
    const settings = detail.getByRole('button', { name: 'demo', exact: true })
    await settings.click()
    const form = detail.getByRole('form', { name: '插件设置' })
    await expect(form.getByLabel('看板标题')).toHaveValue('项目进展')
    await form.getByLabel('背景色').selectOption('绿色')
    await capture('plugin-settings')
    await form.getByRole('button', { name: '保存设置' }).click()
    await expect(form.getByText('设置已保存')).toBeVisible()
    await settings.click()
    await settings.click()
    await expect(form.getByLabel('背景色')).toHaveValue('绿色')
    await board.click()
    await frame.getByLabel('Draft').fill('review me')
    await frame.getByRole('button', { name: 'Save draft' }).click()
    const panel = page.locator('[data-slot="server-request-panel"]')
    await expect(panel).toContainText('Review save')
    await panel.getByRole('button', { name: '拒绝', exact: true }).click()
    await expect(frame.locator('output')).toHaveText('Skipped')
    expect(await readFile(output, 'utf8')).toBe(
      'open_board\nadd_note\nopen_board\n{"color":"绿色"}\n'
    )
    expect(providerResponseBodies(backend)).toHaveLength(0)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('enforces the installed package approval policy on a direct page call', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-page-policy-'))
  const source = join(root, 'demo')
  const output = join(root, 'events.txt')
  const logs: string[] = []
  const backend = await startMockBackend({ responses: [] })
  let app: ElectronApplication | undefined
  try {
    await writeTestPlugin(source, output)
    const path = join(source, '.mcp.json')
    const manifest = JSON.parse(await readFile(path, 'utf8'))
    manifest.mcpServers.demo.default_tools_approval_mode = 'prompt'
    manifest.mcpServers.demo.tools = { open_board: { approval_mode: 'approve' } }
    await writeFile(path, JSON.stringify(manifest))
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await installTestPlugin(app, source)
    await page.getByRole('button', { name: 'Demo board', exact: true }).click()
    const frame = page.frameLocator('iframe[title="插件交互页面"]')
    await expect(frame.locator('output')).toHaveText('undefined/undefined Board ready')
    await frame.getByLabel('Draft').fill('must stay local')
    await frame.getByRole('button', { name: 'Save draft' }).click()
    await expect(frame.locator('output')).toContainText('当前策略要求确认')
    expect(await readFile(output, 'utf8')).toBe('open_board\n')
    expect(providerResponseBodies(backend)).toHaveLength(0)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

async function writeTestPlugin(source: string, output: string, mode?: 'composer'): Promise<void> {
  await mkdir(join(source, '.codex-plugin'), { recursive: true })
  await writeFile(
    join(source, '.codex-plugin/plugin.json'),
    JSON.stringify({
      name: 'demo-editor',
      version: '1.0.0',
      description: 'Demo editor',
      mcpServers: './.mcp.json'
    })
  )
  await writeFile(
    join(source, '.mcp.json'),
    JSON.stringify({
      mcpServers: {
        demo: {
          // The mock model calls demo.show on its first response, before optional tools may be ready.
          required: true,
          command: process.execPath,
          args: [join(__dirname, 'support', 'plugin-page-mcp.mjs'), output, ...(mode ? [mode] : [])]
        }
      }
    })
  )
}

async function mockPluginDialogs(app: ElectronApplication, source: string): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    const choose = dialog.showOpenDialog
    const confirm = dialog.showMessageBox
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = choose
      return { canceled: false, filePaths: [path] }
    }
    dialog.showMessageBox = async () => {
      dialog.showMessageBox = confirm
      return { response: 1, checkboxChecked: false }
    }
  }, source)
}

async function installTestPlugin(
  app: ElectronApplication,
  source: string,
  market?: string
): Promise<void> {
  const page = await app.firstWindow()
  await mockPluginDialogs(app, source)
  const result = market
    ? await page.evaluate(async (root) => {
        await window.desktopApp.plugins.addMarketplace({
          version: 1,
          source: root,
          sparsePaths: []
        })
        return window.desktopApp.plugins.installPlugin({
          version: 1,
          plugin: { id: 'creative-production@validation', marketplaceId: 'validation' }
        })
      }, market)
    : await page.evaluate(() => window.desktopApp.plugins.installLocalPlugin({ version: 1 }))
  expect(result).toMatchObject({ status: 'applied' })
}

// Opt in with a checkout of openai/plugins at b81fd9eb. Use this server only
// for a blank local board, with a synthetic model response and no cloud login.
for (const from of ['directory', 'market'])
  test(
    'opens an unmodified Creative Production MCP App from ' + from,
    async ({ browserName }, testInfo) => {
      const source = process.env.DASWORK_TEST_CREATIVE_PLUGIN_DIR
      test.skip(
        browserName !== 'chromium' || !source,
        'Requires a local checkout of the official plugin'
      )
      if (!source) return
      test.setTimeout(120000)
      const manifest = JSON.parse(await readFile(join(source, '.codex-plugin/plugin.json'), 'utf8'))
      expect(manifest).toMatchObject({ name: 'creative-production', version: '0.1.25' })
      const config = JSON.parse(await readFile(join(source, '.mcp.json'), 'utf8'))
      expect(config).toEqual({
        mcpServers: {
          creative_production_mcp: { command: 'node', args: ['./mcp/server.bundle.mjs'], cwd: '.' }
        }
      })
      const server = await readFile(join(source, 'mcp/server.bundle.mjs'))
      expect(createHash('sha256').update(server).digest('hex')).toBe(
        '1656710c65e918423fd10fcf43c6cb2e9c46cfe921e5a77ed639a9dd9aff2dc6'
      )
      const logs: string[] = []
      const backend = await startMockBackend({
        responses: [
          dynamicFunctionCallResponse(
            'resp-open',
            'call-board',
            'creative_production_board',
            { action: 'open' },
            { namespace: 'mcp__creative_production_mcp' }
          ),
          assistantMessageResponse('resp-board', 'msg-board', 'The local test board is ready.')
        ]
      })
      let app: ElectronApplication | undefined
      const root = await mkdtemp(join(e2eTempRoot(), 'dw-market-'))
      try {
        if (from === 'market') {
          await mkdir(join(root, '.agents/plugins'), { recursive: true })
          await cp(source, join(root, 'creative-production'), { recursive: true })
          await writeFile(
            join(root, '.agents/plugins/marketplace.json'),
            JSON.stringify({
              name: 'validation',
              plugins: [
                {
                  name: 'creative-production',
                  source: { source: 'local', path: './creative-production' },
                  policy: { authentication: 'ON_USE' }
                }
              ]
            })
          )
        }
        app = await launchApp(backend, logs)
        const page = await app.firstWindow()
        collectRendererLogs(page, logs)
        await installTestPlugin(app, source, from === 'market' ? root : undefined)
        await sendMessage(page, 'Open a blank local creative board')
        await expect(
          page.getByText('The local test board is ready.', { exact: true }).first()
        ).toBeVisible()
        const open = page.getByRole('button', { name: '在右侧打开' })
        if (await open.isVisible()) await open.click()
        const frame = page.frameLocator('iframe[title="插件交互页面"]')
        await expect(frame.getByRole('heading', { name: 'Creative Production' })).toBeVisible()
        const starter = frame.getByRole('button', { name: 'Explore logo ideas' })
        await expect(starter).toBeVisible()
        await expect(page.getByText('已在工作区打开')).toBeVisible()
        await expect
          .poll(
            () =>
              logs.filter(
                (line) =>
                  line.includes('"method":"mcpServer/tool/call"') &&
                  line.includes('creative_production_mcp')
              ).length
          )
          .toBeGreaterThan(0)
        if (from === 'market') {
          // Return the live official document to the card before interacting.
          await page.getByRole('button', { name: /^关闭.+标签页$/ }).click()
          await expect(page.locator('[data-slot="plugin-result"] iframe')).toBeVisible()
        }
        await starter.click()
        const description = frame.getByRole('textbox', { name: 'Describe what you want to create' })
        await description.fill('Test brand')
        await page.screenshot({ path: testInfo.outputPath('creative-' + from + '.png') })
        if (from === 'market') {
          await page.getByRole('button', { name: '展开到右侧' }).click()
          await expect(page.getByText('已在工作区打开')).toBeVisible()
          await expect(description).toHaveValue('Test brand')
        }
        // This pinned version issues four chained tools/call requests after
        // initialize and display-mode. Hiding an active request cancels it.
        await expect
          .poll(
            () =>
              logs.filter(
                (line) =>
                  line.includes('Parsed message') &&
                  line.includes('id:') &&
                  line.includes('result: Object')
              ).length
          )
          .toBeGreaterThanOrEqual(6)
        const sidebar = page.locator('[data-slot="codex-sidebar"]')
        await sidebar.getByRole('button', { name: '插件', exact: true }).click()
        await expect(page.locator('[data-slot="plugin-center-page"]')).toBeVisible()
        await sidebar
          .getByText('Open a blank local creative board', { exact: true })
          .first()
          .click()
        await expect(description).toBeVisible()
        await expect(description).toHaveValue('Test brand')
        expect(
          logs.filter((line) => line.includes('Parsed message') && line.includes('error: Object'))
        ).toHaveLength(0)
        expect(providerResponseBodies(backend)).toHaveLength(2)
      } finally {
        await attachDiagnostics(testInfo, logs, backend, app)
        await closeApp(app)
        await backend.close()
        await cleanupTempDirs([root])
      }
    }
  )

test('confirms plugin conversation messages, preserves drafts and searches the selected plugin', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(95000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-plugin-composer-'))
  const source = join(root, 'demo')
  const logs: string[] = []
  const backend = await startMockBackend({
    responses: [
      dynamicFunctionCallResponse(
        'resp-widget',
        'call-widget',
        'show',
        {},
        { namespace: 'mcp__demo' }
      ),
      assistantMessageResponse('resp-ready', 'msg-ready', 'Ready for comments.'),
      assistantMessageResponse('resp-followup', 'msg-followup', 'I received your comment.')
    ]
  })
  let app: ElectronApplication | undefined
  try {
    await writeTestPlugin(source, join(root, 'calls.txt'), 'composer')
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await installTestPlugin(app, source)
    const capture = async (name: string): Promise<void> => {
      for (const [width, dark] of [
        [1360, false],
        [1024, true]
      ] as const) {
        await page.setViewportSize({ width, height: 860 })
        await page.evaluate(
          (value) => document.documentElement.classList.toggle('dark', value),
          dark
        )
        const label = name + '-' + width + (dark ? '-dark' : '-light')
        const path = testInfo.outputPath(label + '.png')
        await page.screenshot({ path, animations: 'disabled', scale: 'css' })
        await testInfo.attach(label, { path, contentType: 'image/png' })
      }
    }
    await sendMessage(page, 'Start a discussion')
    await expect(page.getByText('Ready for comments.', { exact: true }).first()).toBeVisible()
    const frame = page.frameLocator('iframe[title="插件交互页面"]')
    const output = frame.locator('output')
    const comment = frame.getByLabel('Comment')
    const composer = page.locator('.aui-lexical-input[contenteditable="true"]').last()
    await expect(output).toHaveText('Ready')
    await composer.fill('@')
    const picker = page.getByTestId('composer-suggestion-panel')
    await picker.getByRole('option', { name: /Search example documents/i }).click()
    await page.keyboard.type('brand')
    await expect(picker.getByRole('option', { name: /Brand brief/ })).toBeVisible()
    await capture('plugin-mentions')
    await page.keyboard.press('Enter')
    await expect(composer).toContainText('Brand brief')
    await comment.fill('Draft from form')
    await frame.getByRole('button', { name: 'Add to draft' }).click()
    await expect(output).toHaveText('Draft added')
    await expect(composer).toContainText('Draft from form')
    await frame.getByRole('button', { name: 'Use selection' }).click()
    await expect(output).toHaveText('Selected')
    await expect(page.getByText(/随消息发送插件上下文/)).toBeVisible()
    await comment.fill('Review this selection')
    const send = frame.getByRole('button', { name: 'Send comment' })
    await send.click()
    const confirmation = page.getByRole('dialog', { name: '插件想向本对话发送消息' })
    await expect(confirmation).toContainText('Review this selection')
    await capture('plugin-message-confirm')
    await confirmation.getByRole('button', { name: '取消' }).click()
    await expect(output).toHaveText('Declined')
    expect(providerResponseBodies(backend)).toHaveLength(2)
    await send.click()
    await confirmation.getByRole('button', { name: '发送', exact: true }).click()
    await expect(page.getByText('I received your comment.', { exact: true }).first()).toBeVisible()
    await expect(composer).toContainText('Draft from form')
    const bodies = providerResponseBodies(backend)
    expect(bodies).toHaveLength(3)
    expect(JSON.stringify(bodies[2])).toContain('Review this selection')
    expect(JSON.stringify(bodies[2])).toContain('selected-node-831')
    expect(JSON.stringify(bodies[2])).not.toContain('Draft from form')
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('operates an expanded plugin through the native mcpapps tool only after approval', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Requires Electron')
  test.setTimeout(120000)
  const root = await mkdtemp(join(e2eTempRoot(), 'dw-plugin-controls-'))
  const source = join(root, 'demo')
  const output = join(root, 'operations.txt')
  const logs: string[] = []
  const command = (
    action: string,
    args: Record<string, unknown> = {}
  ): ReturnType<typeof dynamicFunctionCallResponse> =>
    dynamicFunctionCallResponse(
      'resp-app-' + action,
      'app-' + action,
      'mcpapps',
      { action, ...args },
      { namespace: 'daswork_app' }
    )
  let id = ''
  let control = -1
  const backend = await startMockBackend({
    responses: [
      dynamicFunctionCallResponse(
        'resp-open',
        'open-editor',
        'show',
        {},
        { namespace: 'mcp__demo' }
      ),
      assistantMessageResponse('resp-ready', 'msg-ready', 'The plugin is ready.'),
      command('list'),
      (request) => {
        const value = functionCallOutputText(JSON.parse(request.body), 'app-list') ?? '[]'
        id = JSON.parse(value)[0]?.id ?? ''
        return command('snapshot', { id })
      },
      (request) => {
        const value = functionCallOutputText(JSON.parse(request.body), 'app-snapshot') ?? '{}'
        control =
          JSON.parse(value).controls?.find((item: { label: string }) => item.label === 'Draft')
            ?.ref ?? -1
        return command('fill', { id, ref: control, text: 'automated' })
      },
      assistantMessageResponse('resp-done', 'msg-done', 'Plugin action finished.')
    ]
  })
  let app: ElectronApplication | undefined
  try {
    await writeTestPlugin(source, output)
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await installTestPlugin(app, source)
    await sendMessage(page, 'Open the local editor.')
    await expect(page.getByText('The plugin is ready.', { exact: true }).first()).toBeVisible()
    const draft = page.frameLocator('iframe[title="插件交互页面"]').getByLabel('Draft')
    await expect(draft).toBeVisible()
    await page.getByRole('button', { name: '展开到右侧' }).click()
    await expect(page.getByText('已在工作区打开')).toBeVisible()
    await app.evaluate(({ dialog }) => {
      const original = dialog.showMessageBox
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as { message: string }
        if (!options.message.includes('允许助手操作已展开的插件页面'))
          return { response: 1, checkboxChecked: false }
        dialog.showMessageBox = original
        return { response: 0, checkboxChecked: false }
      }
    })
    await sendComposerMessage(page, 'Fill in the draft without submitting.')
    await expect(page.getByText('Plugin action finished.', { exact: true }).first()).toBeVisible()
    expect(id).not.toBe('')
    expect(control).toBeGreaterThanOrEqual(0)
    await expect(draft).toHaveValue('automated')
    expect(await readFile(output, 'utf8')).toBe('show\n')
    await page.screenshot({ path: testInfo.outputPath('plugin-approved-controls.png') })
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

// Exercise the shipped, disabled-by-default local service without an authenticated GitHub account.
test('routes a PR deep link into the unmodified Code Review app', async ({
  browserName
}, testInfo) => {
  const source = process.env.DASWORK_TEST_CODE_REVIEW_PLUGIN_DIR
  test.skip(
    !source || browserName !== 'chromium',
    'Requires the Codex 26.1007.30912 Code Review package'
  )
  test.setTimeout(90000)
  const logs: string[] = []
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse(
        'resp-pr',
        'msg-pr',
        '[View sample PR](codex://review?pr=https%3A%2F%2Fgithub.com%2Fexample%2Ffixture%2Fpull%2F41)'
      )
    ]
  })
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await app.evaluate(({ dialog }, path) => {
      const choose = dialog.showOpenDialog
      const confirm = dialog.showMessageBox
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = choose
        return { canceled: false, filePaths: [path] }
      }
      dialog.showMessageBox = async (opts) => {
        dialog.showMessageBox = confirm
        const allowed = 'detail' in opts && opts.detail?.includes('Code Review 本地服务')
        return { response: allowed ? 1 : 0, checkboxChecked: false }
      }
    }, source!)
    const result = await page.evaluate(() =>
      window.desktopApp.plugins.installLocalPlugin({ version: 1 })
    )
    expect(result).toMatchObject({ status: 'applied', changedItemId: 'code-review@daswork-local' })
    await page.setViewportSize({ width: 1300, height: 820 })
    await sendMessage(page, 'Display a link to the sample PR')
    const link = page.getByText('View sample PR', { exact: true }).first()
    await expect(link).toBeVisible()
    await link.click()
    await page.mouse.move(5, 5)
    const frame = page.frameLocator('iframe[title="插件交互页面"]')
    await expect(frame.locator('#root')).not.toBeEmpty({ timeout: 20000 })
    await expect(frame.locator('#root')).not.toContainText(/failed to load|dynamically imported/i)
    await expect(frame.locator('#root')).toContainText(/GitHub|Sign in|#41|example\/fixture/i, {
      timeout: 15000
    })
    await expect(
      page.locator('[data-slot="codex-sidebar"]').getByText('Code Review', { exact: true })
    ).toBeVisible()
    const calls = (name: string): number =>
      logs.filter(
        (line) =>
          line.includes('"method":"mcpServer/tool/call"') &&
          line.includes('"tool":"pull_requests.' + name + '"')
      ).length
    await expect.poll(() => calls('account')).toBeGreaterThan(0)
    expect(calls('open')).toBe(1)
    await expect(frame.locator('#root')).not.toContainText(/Code Review is unavailable/i)
    await page.screenshot({ path: testInfo.outputPath('code-review.png'), scale: 'css' })
    expect(providerResponseBodies(backend)).toHaveLength(1)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})
