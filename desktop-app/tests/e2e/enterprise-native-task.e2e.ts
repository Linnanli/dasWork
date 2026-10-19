import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { mkdir, mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import electronExecutable from 'electron'
import { EnterpriseBackend, field } from './support/enterpriseBackend'

test('real Electron owns native threads before publishing task metadata, hides foreign tasks and reconciles a committed late receipt', async () => {
  test.setTimeout(360_000)
  const backend = new EnterpriseBackend(),
    root = await mkdtemp(join(tmpdir(), 'daswork-native-task-'))
  const userData = join(root, 'profile'),
    wrapper = join(root, 'bin')
  const password = `隔离 任务 9Q!${randomBytes(16).toString('hex')}`
  const executablePath: unknown = electronExecutable
  if (typeof executablePath !== 'string') throw new Error('Real Electron executable unavailable')
  const native = process.env.DASWORK_E2E_NATIVE_CODEX_BIN
  if (!native || !native.startsWith('/'))
    throw new Error('A pinned real native Codex binary is required')
  let app: ElectronApplication | undefined,
    held: ReturnType<EnterpriseBackend['holdNextCommittedTask']> | undefined,
    heldGeneration: ReturnType<EnterpriseBackend['holdNextCommittedGeneration']> | undefined
  const evidence: Record<string, unknown> = {
    project: backend.project,
    paidCalls: 0,
    costCny: '0.00',
    runtimeQualified: false,
    dispatchPermitGranted: false,
    modelInferenceQualified: false
  }
  try {
    await backend.start()
    await backend.api('/enterprise/setup', {
      enterpriseName: '真实原生任务企业',
      login: 'native.admin',
      name: '原生管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    })
    const admin = field(
      await backend.api('/enterprise/auth/login', { login: 'native.admin', password }),
      'token'
    )
    const command = (input: Record<string, unknown>): Record<string, unknown> => ({
      commandId: randomUUID(),
      expectedVersion: 0,
      reason: '真实原生归属验收',
      ...input
    })
    const department = await backend.api(
      '/enterprise/departments',
      command({ code: 'NATIVE', name: '原生部门' }),
      admin
    )
    const person = await backend.api(
      '/enterprise/people',
      command({ login: 'native.other', name: '另一主体', departmentId: field(department, 'id') }),
      admin
    )
    const delivery = await backend.api(
      `/enterprise/deliveries/${field(person, 'deliveryId')}/claim`,
      {},
      admin
    )
    const credential = field((delivery.items as Record<string, unknown>[])[0], 'credential')
    const proxy = await backend.identityProxy()
    await mkdir(userData)
    await mkdir(wrapper)
    await mkdir(join(root, 'documents'))
    // Only the isolated test process PATH selects the locked executable; Main still performs its version probe.
    const quote = (value: string): string => "'" + value.replaceAll("'", "'\\''") + "'"
    await writeFile(join(wrapper, 'codex'), `#!/bin/sh\nexec ${quote(native)} "$@"\n`, {
      mode: 0o700
    })
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${wrapper}:${process.env.PATH ?? ''}`,
      DASWORK_ENTERPRISE_API_BASE_URL: proxy,
      DASWORK_E2E_USER_DATA_DIR: userData,
      DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents')
    }
    delete env.CODEX_APP_SERVER_BIN
    const launch = (): Promise<ElectronApplication> =>
      _electron.launch({
        executablePath,
        args: ['.'],
        cwd: resolve(__dirname, '../..'),
        env: Object.fromEntries(
          Object.entries(env).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
          )
        )
      })
    app = await launch()
    let page = await app.firstWindow()
    const login = async (name: string, secret: string): Promise<void> => {
      await page.getByLabel('账号', { exact: true }).fill(name)
      await page.getByLabel('密码', { exact: true }).fill(secret)
      await page.getByRole('button', { name: '登录', exact: true }).click()
    }
    await login('native.admin', password)
    await expect(page.getByText('已登录企业账户。', { exact: true })).toBeVisible()
    const operationId = randomUUID()
    const created = await page.evaluate(
      (requestId) => window.desktopApp.enterpriseTasks.create({ requestId }),
      operationId
    )
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(`Real native task failed (${created.code})`)
    const task = created.tasks[0]
    expect(task.registration).toBe('REGISTERED')
    expect(task.nativeThreadId).toMatch(/^[0-9a-f-]{36}$/)
    expect(task.runtimeQualified).toBe(false)
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_desktop_task_owner o join enterprise_ai_task_thread t on t.task_id=o.task_id where o.task_id='${task.taskId}'::uuid and t.native_thread_id='${task.nativeThreadId}' and o.operation_id='${operationId}'::uuid`
      )
    ).toBe('1')
    const frozenLimits = await backend.sql(
      `select row_to_json(l)::text from enterprise_ai_task_execution_limit l where task_id='${task.taskId}'::uuid`
    )
    expect(JSON.parse(frozenLimits)).toMatchObject({
      task_id: task.taskId,
      max_calls: 3,
      max_active_millis: 120000,
      max_consecutive_failures: 2
    })
    expect(
      await backend.sql(
        `select count(*) from enterprise_ai_task_execution_pointer where task_id='${task.taskId}'::uuid and generation is null and native_thread_id is null and version=1`
      )
    ).toBe('1')
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.create(input), {
        requestId: operationId
      })
    ).toEqual(created)
    expect(backend.requests.filter((path) => path === 'POST /desktop/ai/tasks')).toHaveLength(1)
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.read(input), {
        clientTaskId: task.clientTaskId
      })
    ).toEqual({ ...created, tasks: [{ ...task, nativeHistory: 'AVAILABLE' }] })
    const generationOperation = randomUUID()
    const refused = await page.evaluate(
      (input) => window.desktopApp.enterpriseTasks.prepare(input),
      {
        requestId: generationOperation,
        clientTaskId: task.clientTaskId
      }
    )
    expect(refused).toEqual({
      ...created,
      generationControl: {
        operationId: generationOperation,
        state: 'REJECTED',
        reasonCode: 'RUNTIME_NOT_QUALIFIED',
        executionAuthorized: false
      }
    })
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.prepare(input), {
        requestId: generationOperation,
        clientTaskId: task.clientTaskId
      })
    ).toEqual(refused)
    const generationPath = `POST /desktop/ai/tasks/${task.taskId}/generations`
    expect(backend.requests.filter((path) => path === generationPath)).toHaveLength(1)
    expect(await backend.sql('select count(*) from enterprise_ai_generation_control_receipt')).toBe(
      '1'
    )
    for (const extra of [
      { nativeThreadId: task.nativeThreadId },
      { runtimeQualified: true },
      { expectedVersion: '1' },
      { modelId: '1' }
    ])
      expect(
        await page.evaluate((input) => window.desktopApp.enterpriseTasks.prepare(input), {
          requestId: randomUUID(),
          clientTaskId: task.clientTaskId,
          ...extra
        })
      ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    evidence.realMainAndNativeOwnedThreadSignedGenerationDeniedByIndependentQualification = true
    evidence.originalGenerationOperationDoesNotRepeatSignedPost = true
    const credentialRequest = { requestId: randomUUID(), clientTaskId: task.clientTaskId }
    expect(
      await page.evaluate(
        (input) => window.desktopApp.enterpriseTasks.issueCredential(input),
        credentialRequest
      )
    ).toEqual({ ok: false, code: 'PREPARATION_UNCONFIRMED' })
    expect(
      await page.evaluate(
        (input) => window.desktopApp.enterpriseTasks.credentialStatus(input),
        credentialRequest
      )
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(
      await page.evaluate(() =>
        Object.keys(window.desktopApp.enterpriseTasks).some((key) =>
          key.toLowerCase().includes('claim')
        )
      )
    ).toBe(false)
    for (const extra of [
      { preparationOperationId: generationOperation },
      { action: 'CLAIM' },
      { expectedVersion: '1' },
      { key: 'must-not-cross' }
    ])
      expect(
        await page.evaluate((input) => window.desktopApp.enterpriseTasks.issueCredential(input), {
          ...credentialRequest,
          ...extra
        })
      ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    for (const extra of [
      { action: 'CLAIM' },
      { sessionRef: randomUUID() },
      { key: 'must-not-cross' }
    ])
      expect(
        await page.evaluate((input) => window.desktopApp.enterpriseTasks.credentialStatus(input), {
          ...credentialRequest,
          ...extra
        })
      ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(
      backend.requests.some(
        (path) => path.includes('credential-challenges') || path.includes('credentials:')
      )
    ).toBe(false)
    expect(await backend.sql('select count(*) from enterprise_ai_credential_challenge')).toBe('0')
    evidence.realElectronControlledCredentialRequestRejectsMissingPreparationAndAuthorityInjection = true
    evidence.realElectronCredentialStatusRequiresOriginalOwnedOperationAndHasNoClaimBridge = true
    const cleanupRequest = {
      ...credentialRequest,
      requestId: randomUUID(),
      credentialRequestId: credentialRequest.requestId
    }
    expect(
      await page.evaluate(
        (input) => window.desktopApp.enterpriseTasks.cleanupCredential(input),
        cleanupRequest
      )
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(
      await page.evaluate(
        (input) => window.desktopApp.enterpriseTasks.credentialCleanupStatus(input),
        credentialRequest
      )
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    for (const extra of [
      { credentialId: randomUUID() },
      { deliveryId: randomUUID() },
      { key: 'must-not-cross' },
      { executionInstanceId: randomUUID() }
    ])
      expect(
        await page.evaluate((input) => window.desktopApp.enterpriseTasks.cleanupCredential(input), {
          ...cleanupRequest,
          ...extra
        })
      ).toEqual({ ok: false, code: 'INVALID_REQUEST' })
    expect(
      await backend.sql('select count(*) from enterprise_ai_credential_cleanup_challenge')
    ).toBe('0')
    evidence.realElectronCleanupWhitelistRequiresKnownOriginalOwnerAndRejectsMaterialInjection = true
    expect(await backend.sql('select count(*) from enterprise_ai_task_generation_clock')).toBe('0')
    expect(await backend.sql('select count(*) from enterprise_ai_task_attempt_call')).toBe('0')
    evidence.realTaskMetadataFreezesLimitsWithoutExecutionGrant = true
    const stored = await app.evaluate(async ({ app, safeStorage }) => {
      const fs = process.getBuiltinModule('node:fs').promises
      const { Buffer } = process.getBuiltinModule('node:buffer')
      const raw = await fs.readFile(
        `${app.getPath('userData')}/enterprise/thread-owners.json`,
        'utf8'
      )
      const document = JSON.parse(
        safeStorage.decryptString(Buffer.from(JSON.parse(raw).encrypted, 'base64'))
      )
      return {
        owners: document.owners,
        mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
        passwordStore: app.commandLine.getSwitchValue('password-store'),
        encryptionAvailable: safeStorage.isEncryptionAvailable()
      }
    })
    expect(stored.owners).toHaveLength(1)
    expect(stored.owners[0]).toMatchObject({
      source: 'MAIN_NATIVE_THREAD_START_V1',
      nativeThreadId: task.nativeThreadId,
      receipt: { taskId: task.taskId }
    })
    expect(stored.owners[0].generationOperations).toHaveLength(1)
    expect(stored.owners[0].generationOperations[0]).toMatchObject({
      intent: {
        operationId: generationOperation,
        taskId: task.taskId,
        nativeThreadId: task.nativeThreadId,
        selection: null
      },
      receipt: { state: 'REJECTED', errorCode: 'RUNTIME_NOT_QUALIFIED', executionAuthorized: false }
    })
    expect(stored.mockKeychain).toBe(false)
    expect(stored.passwordStore).not.toBe('basic')
    expect(stored.encryptionAvailable).toBe(true)
    evidence.realElectronNativeThreadOwnedAndRegistered = true
    evidence.originalOperationDoesNotCreateAnotherThread = true
    evidence.systemSafeStorage = {
      mockKeychain: stored.mockKeychain,
      passwordStore: stored.passwordStore,
      encryptionAvailable: stored.encryptionAvailable
    }
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.desktopApp.enterpriseTasks.list())).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
    await login('native.other', credential)
    await expect(page.getByText('请先设置个人密码。', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.desktopApp.enterpriseTasks.list())).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
    await page.getByLabel('新密码', { exact: true }).fill(password)
    await page.getByLabel('确认新密码', { exact: true }).fill(password)
    await page.getByRole('button', { name: '保存密码', exact: true }).click()
    await expect(page.getByText('已登录企业账户。', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.desktopApp.enterpriseTasks.list())).toEqual({
      ok: true,
      tasks: []
    })
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.read(input), {
        clientTaskId: task.clientTaskId
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.prepare(input), {
        requestId: generationOperation,
        clientTaskId: task.clientTaskId
      })
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(
      await page.evaluate(
        (requestId) => window.desktopApp.enterpriseTasks.create({ requestId }),
        operationId
      )
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    evidence.foreignSubjectReadAndOriginalOperationDenied = true
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    await login('native.admin', password)
    await expect(page.getByText('已登录企业账户。', { exact: true })).toBeVisible()
    const lateGenerationOperation = randomUUID()
    heldGeneration = backend.holdNextCommittedGeneration()
    const lateGeneration = page.evaluate(
      (input) => window.desktopApp.enterpriseTasks.prepare(input),
      {
        requestId: lateGenerationOperation,
        clientTaskId: task.clientTaskId
      }
    )
    await heldGeneration.arrived
    expect(await backend.sql('select count(*) from enterprise_ai_generation_control_receipt')).toBe(
      '2'
    )
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    heldGeneration.release()
    expect(await lateGeneration).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    await login('native.admin', password)
    await expect(page.getByText('已登录企业账户。', { exact: true })).toBeVisible()
    const reconciledGeneration = await page.evaluate(
      (input) => window.desktopApp.enterpriseTasks.prepare(input),
      {
        requestId: lateGenerationOperation,
        clientTaskId: task.clientTaskId
      }
    )
    expect(reconciledGeneration).toEqual({
      ...created,
      generationControl: {
        operationId: lateGenerationOperation,
        state: 'REJECTED',
        reasonCode: 'RUNTIME_NOT_QUALIFIED',
        executionAuthorized: false
      }
    })
    expect(backend.requests.filter((path) => path === generationPath)).toHaveLength(2)
    evidence.lateGenerationRefusalNotDeliveredAfterLogoutAndReconciledByOriginalOperationOnly = true
    held = backend.holdNextCommittedTask()
    const late = page.evaluate(
      (requestId) => window.desktopApp.enterpriseTasks.create({ requestId }),
      randomUUID()
    )
    await held.arrived
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    held.release()
    expect(await late).toEqual({ ok: false, code: 'AUTH_CHANGED' })
    expect(await backend.sql('select count(*) from enterprise_ai_desktop_task_owner')).toBe('2')
    await app.close()
    app = undefined
    app = await launch()
    page = await app.firstWindow()
    await login('native.admin', password)
    await expect(page.getByText('已登录企业账户。', { exact: true })).toBeVisible()
    const restored = await page.evaluate(() => window.desktopApp.enterpriseTasks.list())
    expect(restored.ok).toBe(true)
    if (!restored.ok) throw new Error('Original owner could not restore local metadata')
    expect(restored.tasks).toHaveLength(2)
    const pending = restored.tasks.find((entry) => entry.registration === 'UNCONFIRMED')!
    expect(pending).toBeDefined()
    const recovered = await page.evaluate(
      (clientTaskId) => window.desktopApp.enterpriseTasks.read({ clientTaskId }),
      pending.clientTaskId
    )
    expect(recovered.ok).toBe(true)
    if (!recovered.ok) throw new Error('Original committed operation could not be reconciled')
    expect(recovered.tasks[0].registration).toBe('REGISTERED')
    expect(recovered.tasks[0].nativeHistory).toBe('UNAVAILABLE')
    expect(recovered.tasks[0].runtimeQualified).toBe(false)
    expect(backend.requests.filter((path) => path === 'POST /desktop/ai/tasks')).toHaveLength(2)
    evidence.lateReceiptNotDeliveredAfterLogout = true
    evidence.restartReconcilesOriginalTaskMetadataWithoutNativeOrHttpCreateReplay = true
    evidence.zeroTurnNativeHistoryNotMaterializedByPinnedRuntime = true
    evidence.missingNativeHistoryExplicitlyUnavailableAndNotRecreated = true
    expect(
      await page.evaluate(
        (input) => window.desktopApp.enterpriseTasks.credentialStatus(input),
        credentialRequest
      )
    ).toEqual({ ok: false, code: 'NOT_FOUND' })
    evidence.restartCredentialStatusWithNoOriginalOperationRemainsNotFound = true
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.prepare(input), {
        requestId: generationOperation,
        clientTaskId: task.clientTaskId
      })
    ).toEqual(refused)
    expect(
      await page.evaluate((input) => window.desktopApp.enterpriseTasks.prepare(input), {
        requestId: randomUUID(),
        clientTaskId: task.clientTaskId
      })
    ).toEqual({ ok: false, code: 'NATIVE_UNAVAILABLE' })
    expect(backend.requests.filter((path) => path === generationPath)).toHaveLength(2)
    evidence.restartRecoversRefusalButMissingNativeHistoryCannotStartAnotherGeneration = true
    expect(
      await backend.sql(
        `select row_to_json(l)::text from enterprise_ai_task_execution_limit l where task_id='${task.taskId}'::uuid`
      )
    ).toBe(frozenLimits)
    expect(await backend.sql('select count(*) from enterprise_ai_task_execution_limit')).toBe('2')
    evidence.logoutAndRealMainRestartRetainOriginalFrozenTaskLimits = true
    for (const table of [
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential',
      'enterprise_ai_task_generation_clock',
      'enterprise_ai_task_attempt_call'
    ])
      expect(await backend.sql(`select count(*) from ${table}`)).toBe('0')
    evidence.noGenerationBindingLeaseOrCredentialGranted = true
    evidence.binarySha256 = createHash('sha256')
      .update(await readFile(native))
      .digest('hex')
  } finally {
    heldGeneration?.release()
    held?.release()
    try {
      if (app) await app.close()
    } finally {
      await backend.stop()
      evidence.cleanupConfirmed = backend.cleanupConfirmed
      const directory = process.env.DASWORK_ENTERPRISE_NATIVE_TASK_EVIDENCE_DIR
      if (directory) {
        await mkdir(directory, { recursive: true })
        await writeFile(
          join(directory, 'electron-native-task-acceptance.json'),
          JSON.stringify(evidence, null, 2) + '\n'
        )
      }
      await rm(root, { recursive: true, force: true })
    }
  }
})
