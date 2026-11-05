# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: managed-acceptance.e2e.ts >> authenticates and selects a managed model without a direct-provider fallback
- Location: tests/e2e/managed-acceptance.e2e.ts:13:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('button', { name: '登录', exact: true })
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 20000ms
  - waiting for getByRole('button', { name: '登录', exact: true })

```

```yaml
- main:
  - text: C dasWork
  - button "隐藏侧栏"
  - complementary:
    - button "新对话"
    - button "插件"
    - region "Projects":
      - text: Projects
      - button "Open folder"
      - button "Select E2E Local Project": E2E Local Project
      - button "Collapse E2E Local Project" [expanded]
      - button "在 E2E Local Project 中新对话"
      - button "Remove E2E Local Project"
      - button "Validate the managed acceptance launcher.": Validate the managed acceptance launcher. 2026/11/4 00:58:35
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "账户"
  - button "打开底部工作区"
  - button "打开工作区"
  - text: Validate the managed acceptance launcher.
  - button "切换置顶摘要"
  - text: Validate the managed acceptance launcher.
  - paragraph: Managed launcher ready
  - alert:
    - text: 停止结果无法确认，请重新打开任务检查状态
    - button "重试"
  - button "复制"
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: qwen3.7-plus
  - button "发送消息"
  - region "Notifications alt+T"
  - status
```

# Test source

```ts
  1  | import { mkdtemp, rm } from 'node:fs/promises'
  2  | import { tmpdir } from 'node:os'
  3  | import { delimiter, join } from 'node:path'
  4  | import { expect, test, type ElectronApplication } from '@playwright/test'
  5  | import { withoutRealModelSmokeCredentials } from '../../scripts/lib/real-model-smoke-config.mjs'
  6  | import { attachDiagnostics, closeApp, collectRendererLogs, launchApp } from './support/app'
  7  | import { sendMessage } from './support/chatActions'
  8  | import { assistantMessageResponse, startMockBackend } from './support/mockBackend'
  9  | 
  10 | // This uses owned synthetic services only, never a formal or paid endpoint.
  11 | test.use({ trace: 'off', screenshot: 'off' })
  12 | 
  13 | test('authenticates and selects a managed model without a direct-provider fallback', async ({
  14 |   browserName
  15 | }, testInfo) => {
  16 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  17 |   const backend = await startMockBackend({
  18 |     responses: [
  19 |       assistantMessageResponse('managed-launch', 'managed-launch-answer', 'Managed launcher ready')
  20 |     ]
  21 |   })
  22 |   const profile = await mkdtemp(join(tmpdir(), 'daswork-managed-launch-'))
  23 |   const logs: string[] = []
  24 |   let app: ElectronApplication | undefined
  25 |   try {
  26 |     const session = await backend.openSession(profile)
  27 |     app = await launchApp({ baseUrl: session.baseUrl }, logs, {
  28 |       userDataDir: profile,
  29 |       enterprise: { login: 'e2e.member', password: 'fixture-login-only', modelId: '1' },
  30 |       environment: {
  31 |         CODEX_APP_SERVER_BIN: undefined,
  32 |         PATH: session.nativeCommandPath + delimiter + (process.env.PATH ?? ''),
  33 |         ...withoutRealModelSmokeCredentials()
  34 |       }
  35 |     })
  36 |     const page = await app.firstWindow()
  37 |     collectRendererLogs(page, logs)
  38 |     expect(backend.requests).toHaveLength(0)
  39 |     expect(
  40 |       await app.evaluate(() =>
  41 |         ['DASWORK_DEV_', 'DASWORK_RELEASE_'].every((prefix) =>
  42 |           ['ADMIN_BACKEND_LOGIN', 'ADMIN_BACKEND_PASSWORD', 'MODEL_API_KEY'].every(
  43 |             (suffix) => process.env[prefix + suffix] === undefined
  44 |           )
  45 |         )
  46 |       )
  47 |     ).toBe(true)
  48 |     await sendMessage(page, 'Validate the managed acceptance launcher.')
  49 |     await expect(page.locator('[data-role="assistant"]')).toContainText('Managed launcher ready')
  50 |     const calls = backend.requests.filter(
  51 |       (request) => request.method === 'POST' && request.url === '/responses'
  52 |     )
  53 |     expect(calls).toHaveLength(1)
  54 |     expect(calls[0].headers.authorization).toMatch(/^Bearer sk-fixture-/)
  55 |     expect(JSON.parse(calls[0].body).model).toBe('dw-model-1')
  56 |     expect(await page.evaluate(() => window.desktopApp.enterprise.logout())).toMatchObject({
  57 |       ok: true,
  58 |       state: { status: 'signed-out' }
  59 |     })
> 60 |     await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
     |                                                                         ^ Error: expect(locator).toBeVisible() failed
  61 |     expect(backend.requests).toHaveLength(1)
  62 |   } finally {
  63 |     await attachDiagnostics(testInfo, logs, backend, app)
  64 |     await closeApp(app)
  65 |     await backend.close()
  66 |     await rm(profile, { recursive: true, force: true })
  67 |   }
  68 | })
  69 | 
```