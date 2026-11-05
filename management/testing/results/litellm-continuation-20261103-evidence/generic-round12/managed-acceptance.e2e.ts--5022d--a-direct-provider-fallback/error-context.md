# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: managed-acceptance.e2e.ts >> authenticates and selects a managed model without a direct-provider fallback
- Location: tests/e2e/managed-acceptance.e2e.ts:13:5

# Error details

```
Error: expect(received).toHaveLength(expected)

Expected length: 1
Received length: 2
Received array:  [[Object], [Object]]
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
  56 |     await page.getByRole('button', { name: '账户', exact: true }).click()
  57 |     await page.getByRole('button', { name: '退出登录', exact: true }).click()
  58 |     await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  59 |     expect(await page.evaluate(() => window.desktopApp.enterprise.getState())).toMatchObject({
  60 |       ok: true,
  61 |       state: { status: 'signed-out' }
  62 |     })
> 63 |     expect(backend.requests).toHaveLength(1)
     |                              ^ Error: expect(received).toHaveLength(expected)
  64 |   } finally {
  65 |     await attachDiagnostics(testInfo, logs, backend, app)
  66 |     await closeApp(app)
  67 |     await backend.close()
  68 |     await rm(profile, { recursive: true, force: true })
  69 |   }
  70 | })
  71 | 
```