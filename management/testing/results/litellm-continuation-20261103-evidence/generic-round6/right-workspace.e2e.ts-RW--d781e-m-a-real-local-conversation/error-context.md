# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: right-workspace.e2e.ts >> RW-E2E-01 opens the four workspace surfaces from a real local conversation
- Location: tests/e2e/right-workspace.e2e.ts:22:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('[data-role="assistant"]')
Expected substring: "Thread ready"
Received string:    "正在思考"
Timeout: 20000ms

Call log:
  - Expect "toContainText" with timeout 20000ms
  - waiting for locator('[data-role="assistant"]')
    44 × locator resolved to <div data-role="assistant" data-aui-top-anchor-target="" data-slot="aui_assistant-message-root" data-message-id="message:assistant:local-turn-1:initial" class="relative mx-auto w-full max-w-(--thread-max-width) duration-150 animate-in fade-in slide-in-from-bottom-1">…</div>
       - unexpected value "正在思考"

```

```yaml
- text: 正在思考
```

# Test source

```ts
  1   | import { execFile as execFileCallback } from 'node:child_process'
  2   | import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
  3   | import { tmpdir } from 'node:os'
  4   | import { join } from 'node:path'
  5   | import { promisify } from 'node:util'
  6   | 
  7   | import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
  8   | import type { ElectronApplication } from '@playwright/test'
  9   | 
  10  | import {
  11  |   attachDiagnostics,
  12  |   cleanupTempDirs,
  13  |   closeApp,
  14  |   collectRendererLogs,
  15  |   launchApp
  16  | } from './support/app'
  17  | import { createLocalProject, sendComposerMessage } from './support/chatActions'
  18  | import { assistantMessageResponse, startMockBackend } from './support/mockBackend'
  19  | 
  20  | const execFile = promisify(execFileCallback)
  21  | 
  22  | test('RW-E2E-01 opens the four workspace surfaces from a real local conversation', async ({
  23  |   browserName
  24  | }, testInfo) => {
  25  |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  26  | 
  27  |   const projectRoot = await mkdtemp(join(tmpdir(), 'daswork-e2e-right-workspace-'))
  28  |   const backend = await startMockBackend({
  29  |     responses: [
  30  |       assistantMessageResponse('right-workspace-thread', 'right-workspace-message', 'Thread ready')
  31  |     ]
  32  |   })
  33  |   const logs: string[] = []
  34  |   let app: ElectronApplication | undefined
  35  | 
  36  |   try {
  37  |     await initializeProject(projectRoot)
  38  |     app = await launchApp(backend, logs)
  39  |     const page = await app.firstWindow()
  40  |     await page.evaluate(() => window.localStorage.clear())
  41  |     collectRendererLogs(page, logs)
  42  |     await createLocalProject(page, `Right workspace ${Date.now().toString(36)}`, projectRoot)
  43  |     await sendComposerMessage(page, 'Open the right workspace acceptance test.')
> 44  |     await expect(page.locator('[data-role="assistant"]')).toContainText('Thread ready')
      |                                                           ^ Error: expect(locator).toContainText(expected) failed
  45  |     await openRightWorkspace(page)
  46  |     await expect(
  47  |       page.locator('[data-slot="workspace-header-actions"]').getByRole('button', {
  48  |         name: '账户',
  49  |         exact: true
  50  |       })
  51  |     ).toBeVisible()
  52  | 
  53  |     await expect(page.getByRole('button', { name: 'Open Files', exact: true })).toBeVisible()
  54  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-01-launcher')
  55  | 
  56  |     await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  57  |     await expect(page.getByText('只读预览')).toBeVisible()
  58  |     await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toBeVisible()
  59  |     await expect(page.getByRole('treeitem', { name: 'README.md', exact: true })).toBeVisible()
  60  |     await expect
  61  |       .poll(() =>
  62  |         page
  63  |           .locator('file-tree-container')
  64  |           .evaluate((element) => element.getBoundingClientRect().height)
  65  |       )
  66  |       .toBeGreaterThan(0)
  67  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-03-files')
  68  | 
  69  |     await openWorkspaceMenuItem(page, 'Browser')
  70  |     await expect(page.getByRole('textbox', { name: 'Browser address' })).toBeVisible()
  71  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-04-browser-empty')
  72  | 
  73  |     await openWorkspaceMenuItem(page, 'Terminal')
  74  |     await expect(page.locator('.xterm')).toBeVisible()
  75  |     const terminalInput = page.locator('.xterm-helper-textarea')
  76  |     await terminalInput.focus()
  77  |     await page.keyboard.type('printf terminal-ready')
  78  |     await page.keyboard.press('Enter')
  79  |     await expect(page.locator('.xterm')).toContainText('terminal-ready')
  80  |     await expectWorkspaceLayout(page)
  81  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-02-terminal')
  82  | 
  83  |     await openWorkspaceMenuItem(page, 'Review')
  84  |     await expect(page.locator('[data-slot="review-workspace"]')).toBeVisible()
  85  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-05-review')
  86  | 
  87  |     await page.setViewportSize({ width: 1_100, height: 800 })
  88  |     await page.getByRole('tab', { name: 'Files', exact: true }).click()
  89  |     await expect(page.getByText('只读预览')).toBeVisible()
  90  |     await openWorkspaceMenuItem(page, 'Browser')
  91  |     await expect(page.getByRole('textbox', { name: 'Browser address' })).toBeVisible()
  92  |     await page.getByRole('button', { name: '账户', exact: true }).click()
  93  |     await expect(page.getByRole('button', { name: '退出登录', exact: true })).toBeVisible()
  94  |     await page.getByRole('button', { name: '账户', exact: true }).click()
  95  |     await page.getByRole('tab', { name: 'Files', exact: true }).click()
  96  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-06-narrow-files')
  97  |   } finally {
  98  |     await attachDiagnostics(testInfo, logs, backend, app)
  99  |     await closeApp(app)
  100 |     await backend.close()
  101 |     await cleanupTempDirs([projectRoot])
  102 |   }
  103 | })
  104 | 
  105 | test('RW-E2E-02 keeps the shared workspace toggle stable during width transitions', async ({
  106 |   browserName
  107 | }) => {
  108 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  109 | 
  110 |   const backend = await startMockBackend({ responses: [] })
  111 |   const logs: string[] = []
  112 |   let app: ElectronApplication | undefined
  113 | 
  114 |   try {
  115 |     app = await launchApp(backend, logs)
  116 |     const page = await app.firstWindow()
  117 |     collectRendererLogs(page, logs)
  118 |     await page.waitForTimeout(250)
  119 | 
  120 |     const openingSamples = await sampleWorkspaceTransition(page, '打开工作区')
  121 |     expectMonotonicTransitionWidths(openingSamples, 'opening')
  122 |     expectStableTogglePosition(openingSamples)
  123 | 
  124 |     const closingSamples = await sampleWorkspaceTransition(page, '关闭工作区')
  125 |     expectMonotonicTransitionWidths(closingSamples, 'closing')
  126 |     expectStableTogglePosition(closingSamples)
  127 |   } finally {
  128 |     await closeApp(app)
  129 |     await backend.close()
  130 |   }
  131 | })
  132 | 
  133 | test('RW-E2E-03 keeps a terminal session alive when its tab moves between panels', async ({
  134 |   browserName
  135 | }, testInfo) => {
  136 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  137 | 
  138 |   const projectRoot = await mkdtemp(join(tmpdir(), 'daswork-e2e-terminal-panels-'))
  139 |   const backend = await startMockBackend({
  140 |     responses: [
  141 |       assistantMessageResponse('terminal-panels-thread', 'terminal-panels-message', 'Ready')
  142 |     ]
  143 |   })
  144 |   const logs: string[] = []
```