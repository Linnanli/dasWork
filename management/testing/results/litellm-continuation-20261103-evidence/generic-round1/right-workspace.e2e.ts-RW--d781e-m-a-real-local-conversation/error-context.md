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
Received string:    "本次调用未完成，请核对原任务状态。重试"
Timeout: 20000ms

Call log:
  - Expect "toContainText" with timeout 20000ms
  - waiting for locator('[data-role="assistant"]')
    13 × locator resolved to <div data-role="assistant" data-aui-top-anchor-target="" data-slot="aui_assistant-message-root" data-message-id="message:assistant:local-turn-1:initial" class="relative mx-auto w-full max-w-(--thread-max-width) duration-150 animate-in fade-in slide-in-from-bottom-1">…</div>
       - unexpected value "正在思考"
    30 × locator resolved to <div data-role="assistant" data-aui-top-anchor-target="" data-slot="aui_assistant-message-root" data-message-id="message:assistant:local-turn-1:initial" class="relative mx-auto w-full max-w-(--thread-max-width) duration-150 animate-in fade-in slide-in-from-bottom-1">…</div>
       - unexpected value "本次调用未完成，请核对原任务状态。重试"

```

```yaml
- alert:
  - text: 本次调用未完成，请核对原任务状态。
  - button "重试"
- button "复制" [disabled]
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
  46  | 
  47  |     await expect(page.getByRole('button', { name: 'Open Files', exact: true })).toBeVisible()
  48  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-01-launcher')
  49  | 
  50  |     await page.getByRole('button', { name: 'Open Files', exact: true }).click()
  51  |     await expect(page.getByText('只读预览')).toBeVisible()
  52  |     await expect(page.getByRole('tablist', { name: 'Workspace tabs' })).toBeVisible()
  53  |     await expect(page.getByRole('treeitem', { name: 'README.md', exact: true })).toBeVisible()
  54  |     await expect
  55  |       .poll(() =>
  56  |         page
  57  |           .locator('file-tree-container')
  58  |           .evaluate((element) => element.getBoundingClientRect().height)
  59  |       )
  60  |       .toBeGreaterThan(0)
  61  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-03-files')
  62  | 
  63  |     await openWorkspaceMenuItem(page, 'Browser')
  64  |     await expect(page.getByRole('textbox', { name: 'Browser address' })).toBeVisible()
  65  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-04-browser-empty')
  66  | 
  67  |     await openWorkspaceMenuItem(page, 'Terminal')
  68  |     await expect(page.locator('.xterm')).toBeVisible()
  69  |     const terminalInput = page.locator('.xterm-helper-textarea')
  70  |     await terminalInput.focus()
  71  |     await page.keyboard.type('printf terminal-ready')
  72  |     await page.keyboard.press('Enter')
  73  |     await expect(page.locator('.xterm')).toContainText('terminal-ready')
  74  |     await expectWorkspaceLayout(page)
  75  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-02-terminal')
  76  | 
  77  |     await openWorkspaceMenuItem(page, 'Review')
  78  |     await expect(page.locator('[data-slot="review-workspace"]')).toBeVisible()
  79  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-05-review')
  80  | 
  81  |     await page.setViewportSize({ width: 1_100, height: 800 })
  82  |     await page.getByRole('tab', { name: 'Files', exact: true }).click()
  83  |     await expect(page.getByText('只读预览')).toBeVisible()
  84  |     await captureWorkspaceScreenshot(page, testInfo, 'RW-06-narrow-files')
  85  |   } finally {
  86  |     await attachDiagnostics(testInfo, logs, backend, app)
  87  |     await closeApp(app)
  88  |     await backend.close()
  89  |     await cleanupTempDirs([projectRoot])
  90  |   }
  91  | })
  92  | 
  93  | test('RW-E2E-02 keeps the shared workspace toggle stable during width transitions', async ({
  94  |   browserName
  95  | }) => {
  96  |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  97  | 
  98  |   const backend = await startMockBackend({ responses: [] })
  99  |   const logs: string[] = []
  100 |   let app: ElectronApplication | undefined
  101 | 
  102 |   try {
  103 |     app = await launchApp(backend, logs)
  104 |     const page = await app.firstWindow()
  105 |     collectRendererLogs(page, logs)
  106 |     await page.waitForTimeout(250)
  107 | 
  108 |     const openingSamples = await sampleWorkspaceTransition(page, '打开工作区')
  109 |     expectMonotonicTransitionWidths(openingSamples, 'opening')
  110 |     expectStableTogglePosition(openingSamples)
  111 | 
  112 |     const closingSamples = await sampleWorkspaceTransition(page, '关闭工作区')
  113 |     expectMonotonicTransitionWidths(closingSamples, 'closing')
  114 |     expectStableTogglePosition(closingSamples)
  115 |   } finally {
  116 |     await closeApp(app)
  117 |     await backend.close()
  118 |   }
  119 | })
  120 | 
  121 | test('RW-E2E-03 keeps a terminal session alive when its tab moves between panels', async ({
  122 |   browserName
  123 | }, testInfo) => {
  124 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  125 | 
  126 |   const projectRoot = await mkdtemp(join(tmpdir(), 'daswork-e2e-terminal-panels-'))
  127 |   const backend = await startMockBackend({
  128 |     responses: [
  129 |       assistantMessageResponse('terminal-panels-thread', 'terminal-panels-message', 'Ready')
  130 |     ]
  131 |   })
  132 |   const logs: string[] = []
  133 |   let app: ElectronApplication | undefined
  134 | 
  135 |   try {
  136 |     await initializeProject(projectRoot)
  137 |     app = await launchApp(backend, logs)
  138 |     const page = await app.firstWindow()
  139 |     await page.evaluate(() => window.localStorage.clear())
  140 |     collectRendererLogs(page, logs)
  141 |     await createLocalProject(page, `Terminal panels ${Date.now().toString(36)}`, projectRoot)
  142 |     await sendComposerMessage(page, 'Open terminal before moving the tab.')
  143 |     await openRightWorkspace(page)
  144 |     await openWorkspaceMenuItem(page, 'Terminal')
```