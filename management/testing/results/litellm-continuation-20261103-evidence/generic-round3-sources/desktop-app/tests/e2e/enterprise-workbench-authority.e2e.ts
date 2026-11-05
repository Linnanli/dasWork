import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import electronExecutable from 'electron'
import { EnterpriseBackend, field } from './support/enterpriseBackend'

test('production workbench hides unqualified models, rejects selection and discards delayed Java catalog results after account changes', async () => {
  test.setTimeout(360_000)
  const backend = new EnterpriseBackend(),
    root = await mkdtemp(join(tmpdir(), 'daswork-catalog-'))
  const password = `目录 隔离 9Q!${randomBytes(16).toString('hex')}`
  const executablePath: unknown = electronExecutable
  if (typeof executablePath !== 'string') throw new Error('Real Electron executable unavailable')
  let app: ElectronApplication | undefined,
    held: ReturnType<EnterpriseBackend['holdNextCatalog']> | undefined
  const evidence: Record<string, unknown> = {
    project: backend.project,
    paidCalls: 0,
    costCny: '0.00',
    runtimeQualified: false,
    dispatchPermitGranted: false,
    qualifiedModelProjectionAccepted: false
  }
  try {
    await backend.start()
    await backend.api('/enterprise/setup', {
      enterpriseName: '目录验收企业',
      login: 'catalog.admin',
      name: '目录管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    })
    const admin = field(
      await backend.api('/enterprise/auth/login', { login: 'catalog.admin', password }),
      'token'
    )
    const command = (input: Record<string, unknown>): Record<string, unknown> => ({
      commandId: randomUUID(),
      reason: '目录隔离验收',
      expectedVersion: 0,
      ...input
    })
    await backend.api(
      '/enterprise/ai/models',
      {
        commandId: randomUUID(),
        reason: '目录隔离验收',
        alias: 'unqualified-draft',
        displayName: '不可选草稿'
      },
      admin
    )
    const department = await backend.api(
      '/enterprise/departments',
      command({ code: 'CATALOG', name: '目录部门' }),
      admin
    )
    const person = await backend.api(
      '/enterprise/people',
      command({ login: 'catalog.member', name: '目录员工', departmentId: field(department, 'id') }),
      admin
    )
    const delivery = await backend.api(
      `/enterprise/deliveries/${field(person, 'deliveryId')}/claim`,
      {},
      admin
    )
    const initial = field((delivery.items as Record<string, unknown>[])[0], 'credential')
    const proxy = await backend.identityProxy(),
      profile = join(root, 'profile'),
      documents = join(root, 'documents')
    await mkdir(profile)
    await mkdir(documents)
    app = await _electron.launch({
      executablePath,
      args: ['.'],
      cwd: resolve(__dirname, '../..'),
      env: Object.fromEntries(
        Object.entries({
          ...process.env,
          DASWORK_ENTERPRISE_API_BASE_URL: proxy,
          DASWORK_E2E_USER_DATA_DIR: profile,
          DASWORK_E2E_DOCUMENTS_DIR: documents
        }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      )
    })
    const page = await app.firstWindow()
    await page.getByLabel('账号', { exact: true }).fill('catalog.member')
    await page.getByLabel('密码', { exact: true }).fill(initial)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByText('请先设置登录密码。', { exact: true })).toBeVisible()
    expect(
      await page.evaluate(() =>
        ['enterpriseChat', 'enterpriseCatalog', 'enterpriseTasks'].every(
          (name) => !(name in window.desktopApp)
        )
      )
    ).toBe(true)
    await page.getByLabel('新密码', { exact: true }).fill(password)
    await page.getByLabel('确认新密码', { exact: true }).fill(password)
    await page.getByRole('button', { name: '保存密码', exact: true }).click()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    const first = await page.evaluate(() => window.desktopApp.codex.listModels())
    expect(first.models).toEqual([])
    expect(first.selectedModelId).toBeUndefined()
    for (const secret of [
      admin,
      initial,
      password,
      'unqualified-draft',
      'endpoint',
      'token',
      'sessionRef'
    ])
      expect(JSON.stringify(first)).not.toContain(secret)
    await expect(page.locator('[data-slot="model-selector-trigger"]')).not.toContainText(
      '不可选草稿'
    )
    await page
      .locator('.aui-composer-input [contenteditable="true"]')
      .fill('无资格草稿不能启动调用')
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
    await backend.api(
      '/enterprise/ai/models',
      {
        commandId: randomUUID(),
        reason: '目录变更验收',
        alias: 'second-draft',
        displayName: '第二草稿'
      },
      admin
    )
    const changed = await page.evaluate(() => window.desktopApp.codex.listModels())
    expect(changed.models).toEqual([])
    expect(changed.selectedModelId).toBeUndefined()
    const staleChoice = await page.evaluate(async () => {
      try {
        await window.desktopApp.codex.setSelectedModel('1')
        return 'ACCEPTED'
      } catch {
        return 'REJECTED'
      }
    })
    expect(staleChoice).toBe('REJECTED')
    held = backend.holdNextCatalog()
    const late = page
      .evaluate(() => window.desktopApp.codex.listModels())
      .then(
        () => 'STALE_CATALOG_RESOLVED',
        (error: unknown) =>
          error instanceof Error && error.message.endsWith('请重新登录后使用工作台')
            ? 'AUTHORITY_INVALIDATED'
            : 'UNEXPECTED_REJECTION'
      )
    await held.arrived
    await page.getByRole('button', { name: '账户', exact: true }).click()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    held.release()
    expect(await late).toBe('AUTHORITY_INVALIDATED')
    await page.getByLabel('账号', { exact: true }).fill('catalog.admin')
    await page.getByLabel('密码', { exact: true }).fill(password)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    const account = await page.evaluate(async () => ({
      models: await window.desktopApp.codex.listModels(),
      conversations: await window.desktopApp.conversations.getConversationList()
    }))
    expect(account.models.models).toEqual([])
    expect(account.models.selectedModelId).toBeUndefined()
    expect(account.conversations.conversations).toEqual([])
    const encryption = await app.evaluate(({ app, safeStorage }) => ({
      mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
      passwordStore: app.commandLine.getSwitchValue('password-store'),
      encryptionAvailable: safeStorage.isEncryptionAvailable()
    }))
    expect(encryption).toMatchObject({ mockKeychain: false, encryptionAvailable: true })
    expect(encryption.passwordStore).not.toBe('basic')
    for (const table of [
      'enterprise_ai_task',
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ])
      expect(await backend.sql(`select count(*) from ${table}`)).toBe('0')
    evidence.realEmployeeCatalogThroughMainPreloadAndJava = true
    evidence.unqualifiedDraftNotSelectable = true
    evidence.currentCatalogReadFromJava = true
    evidence.unqualifiedModelSelectionRejectedThroughWorkbench = true
    evidence.accountSwitchRestoresNoForeignConversation = true
    evidence.legacyPublicBridgesAbsent = true
    evidence.logoutDiscardsDelayedCatalog = true
    evidence.noTaskOrExecutionAuthorityCreated = true
    evidence.encryption = encryption
    evidence.fixedCatalogReads = backend.requests.filter(
      (path) => path === 'GET /desktop/ai/models'
    ).length
    const directory = process.env.DASWORK_WORKBENCH_AUTHORITY_EVIDENCE_DIR
    if (directory) {
      await mkdir(directory, { recursive: true })
      await page.screenshot({ path: join(directory, 'signed-out.png') })
    }
  } finally {
    held?.release()
    try {
      if (app) await app.close()
    } finally {
      await backend.stop()
      evidence.cleanupConfirmed = backend.cleanupConfirmed
      const directory = process.env.DASWORK_WORKBENCH_AUTHORITY_EVIDENCE_DIR
      if (directory) {
        await mkdir(directory, { recursive: true })
        await writeFile(
          join(directory, 'electron-workbench-authority-acceptance.json'),
          JSON.stringify(evidence, null, 2) + '\n'
        )
      }
      await rm(root, { recursive: true, force: true })
    }
  }
})
