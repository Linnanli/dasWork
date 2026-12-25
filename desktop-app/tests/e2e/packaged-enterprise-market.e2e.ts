import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { _electron, test, expect, type ElectronApplication } from '@playwright/test'
import {
  baseUrl,
  origin,
  password,
  relist,
  request,
  root,
  type Entry
} from '../../src/main/pluginCenter/enterprise/testSupport/liveHub'
import { logoutFromUserMenu } from './support/userMenu'

const executable = process.env.DASWORK_PACKAGED_APP_EXECUTABLE
const name = 'channel-editor'

async function confirmFixture(
  app: ElectronApplication,
  name: 'channel-editor' | 'channel-notes',
  action: '安装并启用' | '更新并启用' = '安装并启用'
): Promise<void> {
  await app.evaluate(
    ({ dialog }, fixture) => {
      const original = dialog.showMessageBox
      dialog.showMessageBox = async (...args) => {
        dialog.showMessageBox = original
        const options = args.length === 1 ? args[0] : args[1]
        if (
          !options ||
          options.message !== fixture.action + '“' + fixture.name + '”？' ||
          options.buttons?.[1] !== fixture.action ||
          options.cancelId !== 0 ||
          options.defaultId !== 0
        )
          throw new Error('Unexpected package prompt')
        return { response: 1, checkboxChecked: false }
      }
    },
    { name, action }
  )
}

test.use({ trace: 'off', video: 'off', screenshot: 'off' })
test('packaged Main uses the desktop session for TLS market and the control stream', async () => {
  test.skip(
    !executable || !origin || process.env.DASWORK_TEST_HUB_REVOKE !== 'true',
    'Disposable loopback Hub only'
  )
  test.setTimeout(300_000)
  // The helper accepts only the isolated loopback fixture. The admin credential
  // stays in the test runner, with no privileged token or mock API in the app.
  const { token } = (await request('/enterprise/auth/login', undefined, {
    login: 'hubadmin',
    password
  })) as { token: string }
  const dir = await mkdtemp(join(tmpdir(), 'daswork-packaged-hub-'))
  const profile = join(dir, 'profile')
  const docs = join(dir, 'documents')
  const home = join(dir, 'home')
  const codex = join(dir, 'codex')
  let instance: ElectronApplication | undefined
  try {
    await relist(token, name)
    await relist(token, 'channel-notes')
    for (const folder of [profile, docs, home, codex]) await mkdir(folder)
    const env = {
      ...process.env,
      PATH: resolve('node_modules/.bin') + delimiter + process.env.PATH,
      HOME: home,
      CODEX_HOME: codex,
      CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
      DASWORK_ENTERPRISE_API_BASE_URL: baseUrl,
      DASWORK_E2E_USER_DATA_DIR: profile,
      DASWORK_E2E_DOCUMENTS_DIR: docs,
      DASWORK_HUB_E2E_PASSWORD: undefined,
      CODEX_APP_SERVER_BIN: undefined
    }
    const launch = async (): Promise<ElectronApplication> =>
      _electron.launch({
        executablePath: executable,
        env,
        args: ['--use-mock-keychain'],
        cwd: dir
      })
    instance = await launch()
    expect(await instance.evaluate(({ app }) => app.isPackaged)).toEqual(true)
    const page = await instance.firstWindow()
    await page.getByLabel('账号', { exact: true }).fill('hubmember')
    await page.getByLabel('密码', { exact: true }).fill(password!)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    const enter = async (window: typeof page): Promise<void> => {
      await window
        .locator('[data-slot="codex-sidebar"]')
        .getByRole('button', { name: '插件', exact: true })
        .click({ timeout: 40000 })
      await window.getByRole('button', { name: '企业市场', exact: true }).click()
    }
    await enter(page)
    const market = page.locator('[data-slot="enterprise-market"]')
    await market.getByRole('tab', { name: '技能', exact: true }).click()
    await market.getByRole('searchbox').fill('channel-notes')
    const notes = market.getByRole('button', { name: '查看 channel-notes', exact: true })
    await expect(notes).toBeVisible()
    await market.getByLabel('输入标签').fill('absent-market-tag')
    await market.getByRole('button', { name: '按标签筛选' }).click()
    await expect(market.getByText('没有匹配的技能')).toBeVisible()
    await market.getByRole('button', { name: '全部标签' }).click()
    await notes.click()
    await confirmFixture(instance, 'channel-notes')
    await market.getByRole('button', { name: '安装', exact: true }).click()
    const disable = market.getByRole('button', { name: '停用', exact: true })
    await expect(disable).toBeVisible({ timeout: 45000 })
    await disable.click()
    await market.getByRole('button', { name: '启用', exact: true }).click()
    await expect(disable).toBeVisible()
    await market.getByRole('button', { name: '返回企业市场' }).click()
    await market.getByRole('tab', { name: '插件', exact: true }).click()
    await market.getByRole('searchbox').fill(name)
    await market.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    await expect(market.getByRole('heading', { name: 'Channel Editor' })).toBeVisible()
    const images = market.locator('article img[src^="app://fs/@hub/"]')
    await expect
      .poll(() =>
        images.evaluateAll(
          (nodes) =>
            nodes.filter((i) => i instanceof HTMLImageElement && i.complete && i.naturalWidth > 0)
              .length
        )
      )
      .toBeGreaterThanOrEqual(2)
    // Capture only the disposable fixture panel. Never capture the login window.
    await market.screenshot({ path: test.info().outputPath('plugin-details.png') })
    await market.getByRole('button', { name: '查看截图' }).click()
    const preview = page.getByRole('dialog', { name: 'Channel Editor 截图' })
    const image = preview.getByRole('img', { name: 'Channel Editor 截图' })
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(320)
    await page.keyboard.press('Escape')
    await expect(preview).toBeHidden()
    await confirmFixture(instance, name)
    await market.getByRole('button', { name: '安装', exact: true }).click()
    await expect(market.getByRole('button', { name: '权限与设置' })).toBeVisible({ timeout: 45000 })
    // A fresh process must verify the existing managed copy before it may be used.
    await instance.close()
    instance = await launch()
    const restored = await instance.firstWindow()
    await enter(restored)
    const installed = restored.locator('[data-slot="enterprise-market"]')
    await installed.getByRole('button', { name: '已安装', exact: true }).click()
    await expect(installed.getByRole('button', { name: '权限与设置' })).toBeVisible({
      timeout: 35000
    })
    await installed.getByRole('button', { name: '权限与设置' }).click()
    await restored.getByRole('button', { name: '在企业市场管理' }).click({ timeout: 30000 })
    await expect(installed.getByRole('button', { name: '权限与设置' })).toBeVisible()
    const item = (await request(root + '/market/' + name, token)) as Entry
    const operationId = randomUUID()
    await request(root + '/revocations', token, {
      operationId,
      name,
      itemId: item.id,
      expectedUpdatedAt: item.updated_at,
      reason: 'Packaged test'
    })
    await expect(installed.getByText(/已强制停用/)).toBeVisible()
    await expect(installed.getByRole('button', { name: '权限与设置' })).toHaveCount(0)
    await expect
      .poll(
        async () =>
          (
            (await request(root + '/revocations/' + operationId, token)) as {
              counts: Record<string, number>
            }
          ).counts.DISABLED
      )
      .toBe(1)
    await relist(token, name)
    await installed.getByRole('button', { name: '浏览市场', exact: true }).click()
    await installed.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    await expect(installed.getByText(/旧副本已由管理员停用/)).toBeVisible()
    const reinstall = installed.getByRole('button', { name: '重新安装', exact: true })
    await expect(reinstall).toBeVisible()
    await expect(installed.getByRole('button', { name: '启用', exact: true })).toHaveCount(0)
    await installed.screenshot({ path: test.info().outputPath('requires-reinstall.png') })
    await confirmFixture(instance, name, '更新并启用')
    await reinstall.click()
    await expect(installed.getByRole('button', { name: '权限与设置' })).toBeVisible({
      timeout: 45000
    })
    await expect(installed.getByText(/旧副本已由管理员停用/)).toHaveCount(0)
    await logoutFromUserMenu(restored)
    await expect(restored.getByLabel('账号', { exact: true })).toBeVisible()
  } finally {
    await instance?.close().catch(() => undefined)
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    await relist(token, name)
    await request('/enterprise/auth/logout', token, {})
  }
})
