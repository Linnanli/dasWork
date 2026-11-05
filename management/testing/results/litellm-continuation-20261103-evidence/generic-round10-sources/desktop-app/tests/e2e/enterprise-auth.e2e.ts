import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import electronExecutable from 'electron'
import { EnterpriseBackend, field } from './support/enterpriseBackend'

test('real Desktop session stays Main-private across password replacement, restart, revocation, cancellation and failed-logout crash', async () => {
  test.setTimeout(360_000)
  const backend = new EnterpriseBackend(),
    root = await mkdtemp(join(tmpdir(), 'daswork-enterprise-e2e-'))
  const userData = join(root, 'profile'),
    codexHome = join(root, 'codex'),
    password = `隔离 验证 9Q!${randomBytes(16).toString('hex')}`
  const nextPassword = `更新 验证 9Q!${randomBytes(16).toString('hex')}`
  const executablePath: unknown = electronExecutable
  if (typeof executablePath !== 'string') throw new Error('Electron executable path is unavailable')
  let app: ElectronApplication | undefined, releaseHeld: (() => void) | undefined
  const evidence: Record<string, unknown> = {
    project: backend.project,
    paidCalls: 0,
    costCny: '0.00',
    modelInferenceQualified: false
  }
  try {
    await backend.start()
    await backend.api('/enterprise/setup', {
      enterpriseName: '桌面隔离企业',
      login: 'desktop.admin',
      name: '隔离管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    })
    const admin = field(
      await backend.api('/enterprise/auth/login', { login: 'desktop.admin', password }),
      'token'
    )
    const command = (extra: Record<string, unknown>): Record<string, unknown> => ({
      commandId: randomUUID(),
      expectedVersion: 0,
      reason: '桌面隔离验收',
      ...extra
    })
    const department = await backend.api(
      '/enterprise/departments',
      command({ code: 'DESKTOP', name: '桌面部门' }),
      admin
    )
    const person = await backend.api(
      '/enterprise/people',
      command({
        login: 'desktop.employee',
        name: '桌面员工',
        departmentId: field(department, 'id')
      }),
      admin
    )
    const personId = field(person, 'id')
    expect(personId).toMatch(/^[1-9][0-9]*$/)
    const delivery = await backend.api(
      `/enterprise/deliveries/${field(person, 'deliveryId')}/claim`,
      {},
      admin
    )
    const credential = field((delivery.items as Record<string, unknown>[])[0], 'credential')
    const identityUrl = await backend.identityProxy()
    await mkdir(userData, { recursive: true })
    await mkdir(codexHome)
    await mkdir(join(root, 'documents'))
    const personalSentinel = 'invalid-personal-catalog-must-not-be-opened'
    await writeFile(join(userData, 'local-models.json'), personalSentinel)
    const environment = {
      ...process.env,
      DASWORK_ENTERPRISE_API_BASE_URL: identityUrl,
      DASWORK_E2E_USER_DATA_DIR: userData,
      DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
      CODEX_HOME: codexHome,
      CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1'
    }
    const launch = async (): Promise<ElectronApplication> =>
      _electron.launch({
        executablePath,
        args: ['.'],
        cwd: resolve(__dirname, '../..'),
        env: environment
      })
    app = await launch()
    let page = await app.firstWindow()
    const openAccount = async (): Promise<void> => {
      const accountButton = page.getByRole('button', { name: '账户', exact: true })
      await expect(accountButton).toBeVisible()
      if ((await accountButton.getAttribute('aria-expanded')) === 'false')
        await accountButton.click()
      await expect(page.getByRole('button', { name: '退出登录', exact: true })).toBeVisible()
    }
    await page.getByLabel('账号', { exact: true }).fill('desktop.employee')
    await page.getByLabel('密码', { exact: true }).fill(credential)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByText('请先设置登录密码。', { exact: true })).toBeVisible()
    await page.getByLabel('新密码', { exact: true }).fill(password)
    await page.getByLabel('确认新密码', { exact: true }).fill(password)
    await page.getByRole('button', { name: '保存密码', exact: true }).click()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '新对话', exact: true })).toBeVisible()
    await expect(page.locator('[data-slot="codex-sidebar"]')).toBeVisible()
    await expect(page.getByRole('button', { name: '插件', exact: true })).toBeVisible()
    await expect(page.getByText('企业聊天', { exact: true })).toHaveCount(0)
    await expect(page.getByText('企业模型', { exact: true })).toHaveCount(0)
    await expect(page.locator('.aui-composer-input [contenteditable="true"]')).toBeVisible()
    const workbench = await page.evaluate(async () => ({
      models: await window.desktopApp.codex.listModels(),
      projects: await window.desktopApp.projects.getState(),
      conversations: await window.desktopApp.conversations.getConversationList()
    }))
    expect(workbench.models.models).toEqual([])
    expect(workbench.models.selectedModelId).toBeUndefined()
    expect(workbench.projects.localProjects).toEqual({})
    expect(workbench.projects.remoteProjects).toEqual([])
    expect(workbench.conversations.conversations).toEqual([])
    evidence.originalWorkbenchAfterLogin = true
    const evidenceDirectory = process.env.DASWORK_ENTERPRISE_AUTH_EVIDENCE_DIR
    if (evidenceDirectory) {
      await mkdir(evidenceDirectory, { recursive: true })
    }
    await page.screenshot({
      path: evidenceDirectory
        ? join(evidenceDirectory, 'authenticated-workbench.png')
        : test.info().outputPath('authenticated-workbench.png')
    })
    const rendererState = await page.evaluate(() => window.desktopApp.enterprise.getState())
    expect(Object.keys(rendererState.state).sort()).toEqual([
      'errorCode',
      'expiresAt',
      'status',
      'user'
    ])
    const stored = await app.evaluate(
      async ({ safeStorage, app }, args) => {
        const fs = process.getBuiltinModule('node:fs').promises
        const crypto = process.getBuiltinModule('node:crypto')
        const { Buffer } = process.getBuiltinModule('node:buffer')
        const content = await fs.readFile(`${args.userData}/enterprise/session.json`, 'utf8')
        const encrypted = JSON.parse(content)
        const document = JSON.parse(
          safeStorage.decryptString(Buffer.from(encrypted.encrypted, 'base64'))
        )
        const active = document.active
        return {
          encryptionAvailable: safeStorage.isEncryptionAvailable(),
          mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
          passwordStore: app.commandLine.getSwitchValue('password-store'),
          fingerprint: crypto.createHash('sha256').update(active.token).digest('hex'),
          reference: active.sessionRef,
          purpose: active.purpose,
          runState: document.runState,
          expiresAt: active.expiresAt,
          encryptedFileContainsToken: content.includes(active.token),
          rendererContainsToken: args.renderer.includes(active.token),
          cipherKeys: Object.keys(encrypted).sort()
        }
      },
      { userData, renderer: JSON.stringify(rendererState) }
    )
    expect(stored.encryptionAvailable).toBe(true)
    expect(stored.mockKeychain).toBe(false)
    expect(stored.passwordStore).not.toBe('basic')
    expect(stored.encryptedFileContainsToken).toBe(false)
    expect(stored.rendererContainsToken).toBe(false)
    expect(stored.cipherKeys).toEqual(['encrypted', 'version'])
    expect(stored.purpose).toBe('NORMAL')
    expect(stored.runState).toBe('OPEN')
    expect(stored.reference).toMatch(/^[0-9a-f-]{36}$/)
    expect(stored.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    await expect
      .poll(() =>
        backend.sql(
          `select count(*) from enterprise_ai_execution_instance i join enterprise_ai_execution_challenge c on c.id=i.challenge_id where i.session_ref='${stored.reference}'::uuid and c.consumed_at=i.registered_at and i.key_fingerprint=c.key_fingerprint and i.expires_at='${stored.expiresAt}'::timestamptz`
        )
      )
      .toBe('1')
    expect(JSON.stringify(rendererState)).not.toContain(stored.reference)
    evidence.nodeEd25519AcceptedByRealJava = true
    evidence.proofBindsOriginalDesktopSession = true
    evidence.proofDoesNotQualifyRuntime = true
    expect(
      await backend.sql(
        `select token_fingerprint from enterprise_ai_desktop_session where ref='${stored.reference}'::uuid`
      )
    ).toBe(stored.fingerprint)
    // A competing owned Electron process must exit without becoming a second checkpoint writer.
    await new Promise<void>((resolveExit, reject) => {
      const other = spawn(executablePath, ['.'], {
        cwd: resolve(__dirname, '../..'),
        env: environment,
        stdio: 'ignore'
      })
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        other.kill('SIGKILL')
      }, 10_000)
      other.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      other.once('exit', (code) => {
        clearTimeout(timer)
        if (timedOut) {
          reject(new Error('Competing enterprise profile process did not exit'))
          return
        }
        code === 0
          ? resolveExit()
          : reject(new Error('Competing enterprise profile process failed'))
      })
    })
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    evidence.singleEnterpriseProfileOwner = true
    evidence.encryptionRuntime = {
      mockKeychain: stored.mockKeychain,
      passwordStore: stored.passwordStore,
      encryptionAvailable: stored.encryptionAvailable
    }
    await openAccount()
    await page.getByRole('button', { name: '修改密码', exact: true }).click()
    await page.getByLabel('当前密码', { exact: true }).fill(password)
    await page.getByLabel('新密码', { exact: true }).fill(nextPassword)
    await page.getByLabel('确认新密码', { exact: true }).fill(nextPassword)
    await page.getByRole('button', { name: '保存密码', exact: true }).click()
    await openAccount()
    await expect(page.getByRole('button', { name: '修改密码', exact: true })).toBeVisible()
    expect(
      await backend.sql(
        `select (revoked_at is not null)::text from enterprise_ai_desktop_session where ref='${stored.reference}'::uuid`
      )
    ).toBe('true')
    const replacedReference = await app.evaluate(async ({ app, safeStorage }) => {
      const fs = process.getBuiltinModule('node:fs').promises
      const { Buffer } = process.getBuiltinModule('node:buffer')
      const encrypted = JSON.parse(
        await fs.readFile(`${app.getPath('userData')}/enterprise/session.json`, 'utf8')
      )
      return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted.encrypted, 'base64')))
        .active.sessionRef as string
    })
    expect(replacedReference).toMatch(/^[0-9a-f-]{36}$/)
    await expect
      .poll(() =>
        backend.sql(
          `select count(*) from enterprise_ai_execution_instance where session_ref='${replacedReference}'::uuid`
        )
      )
      .toBe('1')
    await app.close()
    app = undefined
    const loginCount = backend.requests.filter((path) => path === 'POST /desktop/auth/login').length
    app = await launch()
    page = await app.firstWindow()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    expect(backend.requests.filter((path) => path === 'POST /desktop/auth/login')).toHaveLength(
      loginCount
    )
    await expect
      .poll(() =>
        backend.sql(
          `select count(distinct key_fingerprint) from enterprise_ai_execution_instance where session_ref='${replacedReference}'::uuid`
        )
      )
      .toBe('2')
    evidence.restartedMainUsesNewInstanceKey = true
    expect(await readFile(join(userData, 'local-models.json'), 'utf8')).toBe(personalSentinel)
    const authorizedCatalog = await page.evaluate(() => window.desktopApp.codex.listModels())
    expect(authorizedCatalog.models).toEqual([])
    expect(authorizedCatalog.selectedModelId).toBeUndefined()
    const current = await backend.api(`/enterprise/people/${personId}`, undefined, admin)
    await backend.api(
      `/enterprise/people/${personId}/status`,
      command({
        state: 'DISABLED',
        confirmationLogin: 'desktop.employee',
        expectedVersion: current.version
      }),
      admin
    )
    await openAccount()
    await page.getByRole('button', { name: '刷新账户', exact: true }).click()
    await expect(page.getByLabel('账号', { exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toContainText('会话已失效')
    const disabled = await backend.api(`/enterprise/people/${personId}`, undefined, admin)
    await backend.api(
      `/enterprise/people/${personId}/status`,
      command({
        state: 'ACTIVE',
        confirmationLogin: 'desktop.employee',
        expectedVersion: disabled.version
      }),
      admin
    )
    const held = backend.holdNextMe()
    releaseHeld = held.release
    await page.getByLabel('账号', { exact: true }).fill('desktop.employee')
    await page.getByLabel('密码', { exact: true }).fill(nextPassword)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await held.arrived
    await page.getByRole('button', { name: '取消操作', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeEnabled()
    held.release()
    releaseHeld = undefined
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_desktop_session where actor_id=${personId} and revoked_at is null`
      )
    ).toBe('0')
    // Real filesystem denial plus an unavailable logout transport leaves the old token live remotely.
    await page.getByLabel('账号', { exact: true }).fill('desktop.employee')
    await page.getByLabel('密码', { exact: true }).fill(nextPassword)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    await chmod(join(userData, 'enterprise'), 0o500)
    backend.setLogoutUnavailable(true)
    await openAccount()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('企业会话存储无法读取或保存')
    await expect(page.getByRole('button', { name: '账户', exact: true })).toHaveCount(0)
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_desktop_session where actor_id=${personId} and revoked_at is null`
      )
    ).toBe('1')
    const interrupted = app.process()
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolveExit) => {
      interrupted.once('exit', (code, signal) => resolveExit({ code, signal }))
    })
    expect(interrupted.kill('SIGKILL')).toBe(true)
    expect(await exited).toEqual({ code: null, signal: 'SIGKILL' })
    app = undefined
    await chmod(join(userData, 'enterprise'), 0o700)
    const beforeRecovery = backend.requests.length
    app = await launch()
    page = await app.firstWindow()
    await expect(page.getByRole('alert')).toContainText('服务器退出尚未确认')
    await expect(page.getByRole('button', { name: '账户', exact: true })).toHaveCount(0)
    expect(
      backend.requests.slice(beforeRecovery).every((path) => path === 'POST /desktop/auth/logout')
    ).toBe(true)
    expect(backend.requests.slice(beforeRecovery)).toContain('POST /desktop/auth/logout')
    await page.getByLabel('账号', { exact: true }).fill('desktop.employee')
    await page.getByLabel('密码', { exact: true }).fill(nextPassword)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('服务器退出尚未确认')
    expect(
      backend.requests.slice(beforeRecovery).every((path) => path === 'POST /desktop/auth/logout')
    ).toBe(true)
    backend.setLogoutUnavailable(false)
    await page.getByRole('button', { name: '重试退出原账户', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_desktop_session where actor_id=${personId} and revoked_at is null`
      )
    ).toBe('0')
    expect(
      backend.requests.slice(beforeRecovery).every((path) => path === 'POST /desktop/auth/logout')
    ).toBe(true)
    evidence.realCombinedDiskTransportFailureAndSigkill = true
    evidence.interruptedSessionNeverRestored = true
    await page.getByLabel('账号', { exact: true }).fill('desktop.employee')
    await page.getByLabel('密码', { exact: true }).fill(nextPassword)
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    await openAccount()
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_desktop_session where actor_id=${personId} and revoked_at is null`
      )
    ).toBe('0')
    evidence.realJavaPgRedis = true
    evidence.realElectronSafeStorage = true
    evidence.originalSourceFingerprintMatched = true
    evidence.passwordReplacementRestartRevocationCancellationLogout = true
    evidence.personalCatalogBlocked = true
    evidence.fixedIdentityRequests = backend.requests
    evidence.servingModelChainCompleted = false
  } finally {
    releaseHeld?.()
    backend.setLogoutUnavailable(false)
    await chmod(join(userData, 'enterprise'), 0o700).catch(() => undefined)
    try {
      try {
        if (app) await app.close()
      } finally {
        await backend.stop()
        evidence.cleanupConfirmed = backend.cleanupConfirmed
      }
    } finally {
      const directory = process.env.DASWORK_ENTERPRISE_AUTH_EVIDENCE_DIR
      if (directory) {
        await mkdir(directory, { recursive: true })
        await writeFile(
          join(directory, 'electron-acceptance.json'),
          JSON.stringify(evidence, null, 2) + '\n'
        )
      }
      await rm(root, { recursive: true, force: true })
    }
  }
})
