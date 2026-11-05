import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import electronExecutable from 'electron'
import type { EnterpriseResult } from '../../src/shared/enterpriseAuthApi'
import { EnterpriseBackend } from './support/enterpriseBackend'
import { startMockBackend } from './support/mockBackend'

// Authentication input must not enter a retained Playwright trace.
test.use({ trace: 'off' })

test('real enterprise login keeps the original 24-hour session across restart and fails closed without native Key service', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(420_000)
  const backend = new EnterpriseBackend()
  const canary = await startMockBackend({ responses: [] })
  const root = await mkdtemp(join(tmpdir(), 'daswork-session-e2e-'))
  const password = `会话 验收 9Q!${randomBytes(16).toString('hex')}`
  const executablePath: unknown = electronExecutable
  if (typeof executablePath !== 'string') throw new Error('Real Electron executable unavailable')
  let app: ElectronApplication | undefined
  const proof: Record<string, unknown> = {
    project: backend.project,
    scope:
      'actual Electron/Main/preload/Java/PostgreSQL/Redis; native Key runtime deliberately unconfigured',
    positiveInferenceAccepted: false,
    nativeExpiryAccepted: false,
    formalAcceptance: false,
    paidSupplierCalls: 0,
    costCny: '0.00'
  }
  try {
    await backend.start()
    await backend.api('/enterprise/setup', {
      enterpriseName: '会话验收企业',
      login: 'session.admin',
      name: '会话管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    })
    const proxy = await backend.identityProxy()
    const profile = join(root, 'profile')
    const documents = join(root, 'documents')
    const codexHome = join(root, 'codex')
    await Promise.all([profile, documents, codexHome].map((path) => mkdir(path)))
    const launch = async (): Promise<Page> => {
      app = await _electron.launch({
        executablePath,
        args: ['.'],
        cwd: resolve(__dirname, '../..'),
        env: Object.fromEntries(
          Object.entries({
            ...process.env,
            CODEX_HOME: codexHome,
            DASWORK_ENTERPRISE_API_BASE_URL: proxy,
            DASWORK_E2E_USER_DATA_DIR: profile,
            DASWORK_E2E_DOCUMENTS_DIR: documents
          }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        )
      })
      return app.firstWindow()
    }
    const login = async (page: Page): Promise<void> => {
      await page.getByLabel('账号', { exact: true }).fill('session.admin')
      await page.getByLabel('密码', { exact: true }).fill(password)
      await page.getByRole('button', { name: '登录', exact: true }).click()
      await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    }
    const state = (page: Page): Promise<EnterpriseResult> =>
      page.evaluate(() => window.desktopApp.enterprise.getState())
    const sessionRows = async (): Promise<Record<string, unknown>[]> =>
      JSON.parse(
        await backend.sql(`select coalesce(json_agg(x order by x.issued_at), '[]') from (
          select ref::text, issued_at, expires_at, revoked_at is not null as revoked,
            extract(epoch from expires_at-issued_at)::bigint as duration
          from enterprise_ai_desktop_session where purpose='NORMAL') x`)
      ) as Record<string, unknown>[]
    let page = await launch()
    await login(page)
    const original = await state(page)
    expect(original.ok).toBe(true)
    expect(original.state).toMatchObject({
      status: 'authenticated',
      modelCredential: {
        state: 'UNAVAILABLE',
        expiresAt: null,
        reasonCode: 'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
      }
    })
    expect(Object.keys(original.state).sort()).toEqual([
      'errorCode',
      'expiresAt',
      'modelCredential',
      'status',
      'user'
    ])
    expect(Object.keys(original.state.modelCredential!).sort()).toEqual([
      'expiresAt',
      'reasonCode',
      'state'
    ])
    const issued = await sessionRows()
    expect(issued).toHaveLength(1)
    expect(issued[0].duration).toBe(86400)
    expect(issued[0].revoked).toBe(false)
    expect(Date.parse(String(issued[0].expires_at))).toBe(Date.parse(original.state.expiresAt!))
    proof.defaultDurationSeconds = issued[0].duration
    const assertNoModelFallback = async (): Promise<void> => {
      const models = await page.evaluate(() => window.desktopApp.codex.listModels())
      expect(models.models).toEqual([])
      expect(models.selectedModelId).toBeUndefined()
      const rejected = await page.evaluate(async (baseUrl) => {
        try {
          await window.desktopApp.codex.addLocalModel({
            platform: 'custom',
            baseUrl,
            fullUrl: false,
            apiKey: 'sk-unreachable-canary',
            modelId: 'qwen3.7-plus',
            imageInput: 'unsupported',
            apiMode: 'responses'
          })
          return false
        } catch (error) {
          return (
            error instanceof Error && error.message.endsWith('模型由后台统一管理，请联系管理员。')
          )
        }
      }, canary.baseUrl)
      expect(rejected).toBe(true)
      await page
        .locator('.aui-composer-input [contenteditable="true"]')
        .fill('没有会话 Key 时不能发送')
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
      expect(canary.requests).toHaveLength(0)
    }
    await assertNoModelFallback()
    const encryption = await app!.evaluate(({ app, safeStorage }) => ({
      mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
      passwordStore: app.commandLine.getSwitchValue('password-store'),
      available: safeStorage.isEncryptionAvailable()
    }))
    expect(encryption).toMatchObject({ mockKeychain: false, available: true })
    expect(encryption.passwordStore).not.toBe('basic')
    proof.encryption = encryption
    await app!.close()
    app = undefined
    page = await launch()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    expect((await state(page)).state).toEqual(original.state)
    expect(await sessionRows()).toEqual(issued)
    await assertNoModelFallback()
    proof.coldRestartPreservesOriginalSession = true
    await backend.restartWithDesktopSessionDuration(172800)
    expect((await state(page)).state).toEqual(original.state)
    expect(await sessionRows()).toEqual(issued)
    await assertNoModelFallback()
    proof.configurationChangeDoesNotExtendOriginalSession = true
    await page.getByRole('button', { name: '账户', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    expect((await sessionRows())[0]).toMatchObject({ ...issued[0], revoked: true })
    await login(page)
    const renewed = await sessionRows()
    expect(renewed).toHaveLength(2)
    expect(renewed[1].duration).toBe(172800)
    expect(renewed[1].ref).not.toBe(issued[0].ref)
    await assertNoModelFallback()
    proof.newSessionUsesChangedDurationSeconds = renewed[1].duration
    const stateTables = [
      'enterprise_ai_session_key',
      'enterprise_ai_execution_instance',
      'enterprise_ai_task',
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ]
    const counts = Object.fromEntries(
      await Promise.all(
        stateTables.map(async (table) => [
          table,
          await backend.sql(`select count(*) from ${table}`)
        ])
      )
    )
    proof.stateTableCounts = counts
    proof.desktopRequestPaths = [...backend.requests]
    for (const table of stateTables) expect(counts[table], table).toBe('0')
    expect(backend.requests).toContain('POST /desktop/ai/session-key:deliver')
    expect(
      backend.requests.some((path) =>
        /\/instances|\/tasks|\/generations|\/native-diagnostic-readiness/.test(path)
      )
    ).toBe(false)
    proof.noLegacyNewWritesOrProviderFallback = true
    proof.realSessionKeyCompensationRouteReached = true
    proof.canaryRequests = canary.requests.length
    proof.assertionsPassed = true
  } finally {
    try {
      if (app) await app.close()
    } finally {
      try {
        await backend.stop()
      } finally {
        await canary.close()
        proof.cleanupConfirmed = backend.cleanupConfirmed
        await rm(root, { recursive: true, force: true })
        await writeFile(
          testInfo.outputPath('enterprise-session-proof.json'),
          JSON.stringify(proof, null, 2) + '\n'
        )
      }
    }
  }
})
