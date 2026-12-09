import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { withoutRealModelSmokeCredentials } from '../../scripts/lib/real-model-smoke-config.mjs'
import { attachDiagnostics, closeApp, collectRendererLogs, launchApp } from './support/app'
import { sendMessage } from './support/chatActions'
import { assistantMessageResponse, startMockBackend } from './support/mockBackend'

// This uses owned synthetic services only, never a formal or paid endpoint.
test.use({ trace: 'off', screenshot: 'off' })

test('authenticates and selects a managed model without a direct-provider fallback', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('managed-launch', 'managed-launch-answer', 'Managed launcher ready')
    ]
  })
  const profile = await mkdtemp(join(tmpdir(), 'daswork-managed-launch-'))
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    const session = await backend.openSession(profile)
    app = await launchApp({ baseUrl: session.baseUrl }, logs, {
      userDataDir: profile,
      enterprise: { login: 'e2e.member', password: 'fixture-login-only', modelId: '1' },
      environment: {
        CODEX_APP_SERVER_BIN: undefined,
        NODE_EXTRA_CA_CERTS: session.caPath,
        PATH: session.nativeCommandPath + delimiter + (process.env.PATH ?? ''),
        ...withoutRealModelSmokeCredentials()
      }
    })
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    expect(backend.requests).toHaveLength(0)
    expect(
      await app.evaluate(() =>
        ['DASWORK_DEV_', 'DASWORK_RELEASE_'].every((prefix) =>
          ['ADMIN_BACKEND_LOGIN', 'ADMIN_BACKEND_PASSWORD', 'MODEL_API_KEY'].every(
            (suffix) => process.env[prefix + suffix] === undefined
          )
        )
      )
    ).toBe(true)
    await sendMessage(page, 'Validate the managed acceptance launcher.')
    await expect(page.locator('[data-role="assistant"]')).toContainText('Managed launcher ready')
    const calls = backend.requests.filter(
      (request) => request.method === 'POST' && request.url === '/responses'
    )
    expect(calls).toHaveLength(1)
    expect(calls[0].headers.authorization).toMatch(/^Bearer sk-fixture-/)
    expect(JSON.parse(calls[0].body).model).toBe('dw-model-1')
    await page.getByRole('button', { name: '账户', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.desktopApp.enterprise.getState())).toMatchObject({
      ok: true,
      state: { status: 'signed-out' }
    })
    expect(
      backend.requests.filter(
        (request) => request.method === 'POST' && request.url === '/responses'
      )
    ).toEqual(calls)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await rm(profile, { recursive: true, force: true })
  }
})
