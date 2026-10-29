import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, expect } from '@playwright/test'
import electronExecutable from 'electron'
import { binaryPath } from './verify-native-provider-key-refresh.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Opt-in complete Electron/Java integration verifier. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const input = JSON.parse(readFileSync(process.env.DASWORK_NATIVE_DIAGNOSTIC_JAVA_CONFIG, 'utf8'))
assert.match(input.baseUrl, /^http:\/\/127\.0\.0\.1:[0-9]+$/)
assert.match(input.operationId, /^[a-f0-9-]{36}$/)
const root = mkdtempSync(join(tmpdir(), 'daswork-diagnostic-workbench-'))
const profile = join(root, 'profile'),
  documents = join(root, 'documents'),
  pids = join(root, 'pids')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const report = {
  schemaVersion: 1,
  scope: 'PRODUCTION_ELECTRON_MAIN_PRELOAD_RENDERER_APPSERVER_JAVA_PG_REDIS_DIAGNOSTIC',
  realNativeMode: input.realNativeMode === true,
  originalAdmissionMode: input.originalAdmissionMode === true,
  status: 'FAILED',
  operationId: input.operationId,
  failures: [],
  productionQualified: false,
  runtimeQualified: false,
  paidProviderCalls: 0,
  costCny: '0.00',
  limitations: [
    input.originalAdmissionMode === true
      ? 'Login/session and creation/catalog/CNY-review inputs remain explicit fixtures; original check admission and source commits use production services; native license is mocked.'
      : input.realNativeMode === true
        ? 'Login/session context, accepted business check/mapping preflight and model responses are explicit isolated fixtures; native license is mocked.'
        : 'Login bearer, accepted check, native Key and model responses are explicit isolated fixtures.',
    'Actual Main signs and calls production Java controllers; PostgreSQL guards and Redis delivery remain enabled.',
    input.realNativeMode === true
      ? 'Native Key issuance, auth and mTLS policy run against the actual development runtime; this does not prove formal license, budget boundary behavior, supplier billing, business preflight or activation.'
      : 'This does not prove native LiteLLM Key issuance, budgets, supplier billing, check preflight or activation.'
  ]
}
let app
let page
let stage = 'PREPARE'
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}
try {
  mkdirSync(profile, { mode: 0o700 })
  mkdirSync(documents, { mode: 0o700 })
  writeFileSync(pids, '', { mode: 0o600 })
  const native = binaryPath(),
    wrapper = join(root, 'app-server')
  report.nativeBinarySha256 = createHash('sha256').update(readFileSync(native)).digest('hex')
  report.nativeVersion = execFileSync(native, ['--version'], { encoding: 'utf8' }).trim()
  writeFileSync(
    wrapper,
    `#!/bin/sh\nprintf '%s\\n' "$$" >> ${quote(pids)}\nif [ "$1" = '--version' ]; then exec ${quote(native)} --version; fi\nSSL_CERT_FILE=${quote(input.caPath)} exec ${quote(native)} app-server "$@"\n`,
    { mode: 0o700 }
  )
  stage = 'LAUNCH'
  app = await _electron.launch({
    executablePath: electronExecutable,
    args: ['.'],
    cwd: desktop,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '',
      DASWORK_ENTERPRISE_API_BASE_URL: input.baseUrl,
      CODEX_APP_SERVER_BIN: wrapper,
      DASWORK_E2E_USER_DATA_DIR: profile,
      DASWORK_E2E_DOCUMENTS_DIR: documents
    },
    timeout: 40_000
  })
  page = await app.firstWindow()
  stage = 'LOGIN'
  await page.getByLabel('账号', { exact: true }).fill(input.login)
  await page.getByLabel('密码', { exact: true }).fill('fixture-login-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await expect(page.getByRole('button', { name: '模型检查', exact: true })).toBeVisible()
  stage = 'DIAGNOSTIC'
  await page.getByRole('button', { name: '模型检查', exact: true }).click()
  const panel = page.getByRole('dialog', { name: '受限模型检查' })
  await panel.getByLabel('原检查操作编号').fill(input.operationId)
  if (input.workerReadyUrl) {
    stage = 'WORKER_READINESS'
    const started = performance.now()
    // Original admission first captures the real Docker topology/configuration, then waits up to
    // 40 seconds for CHECKING. This test transport wait is outside Main's bounded bootstrap.
    const ready = await fetch(input.workerReadyUrl, {
      signal: AbortSignal.timeout(input.originalAdmissionMode ? 90_000 : 45_000)
    }).finally(() => {
      report.workerReadinessElapsedMs = Math.round(performance.now() - started)
    })
    report.workerReadinessHttpStatus = ready.status
    assert.equal(ready.status, 200)
    const current = (await ready.json()).data
    assert.equal(current.ready, true)
    if (input.originalAdmissionMode === true) {
      assert.match(current.operationId, /^[a-f0-9-]{36}$/)
      input.operationId = current.operationId
      report.operationId = current.operationId
      await panel.getByLabel('原检查操作编号').fill(input.operationId)
    }
  }
  stage = 'DIAGNOSTIC'
  await panel.getByRole('button', { name: '启动原检查', exact: true }).click()
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const current = await page.evaluate(
      (operationId) => window.desktopApp.modelDiagnostics.read({ operationId }),
      input.operationId
    )
    if (current.ok) {
      report.view = current.view
      if (!['PREPARING', 'RUNNING'].includes(current.view.state)) {
        assert.equal(current.view.state, 'PASSED')
        break
      }
    }
    await new Promise((done) => setTimeout(done, 300))
  }
  assert.equal(report.view?.state, 'PASSED')
  await expect(panel.getByRole('status').filter({ hasText: '功能通过' })).toBeVisible()
  stage = 'REPORT_RECEIPT'
  await expect
    .poll(
      async () => {
        const result = await page.evaluate(
          (operationId) => window.desktopApp.modelDiagnostics.read({ operationId }),
          input.operationId
        )
        return result.ok ? result.view.resultSubmission : 'UNAVAILABLE'
      },
      { timeout: 20_000 }
    )
    .toBe('CONFIRMED')
  const result = await page.evaluate(
    (operationId) => window.desktopApp.modelDiagnostics.read({ operationId }),
    input.operationId
  )
  assert(result.ok)
  assert.equal(result.view.state, 'PASSED')
  assert.equal(result.view.cases.length, 8)
  assert(result.view.cases.every((item) => item.state === 'PASSED'))
  assert.equal(result.view.runtimeClosed, true)
  assert.equal(result.view.productionQualified, false)
  report.view = result.view
  // Read-only refresh must retain the original report and must not run the suite again.
  await panel.getByRole('button', { name: '查询原结果', exact: true }).click()
  report.status = 'PASSED'
} catch {
  report.failures.push(`${stage}_FAILED`)
  if (page) {
    report.visibleDiagnostic = await page
      .getByRole('dialog', { name: '受限模型检查' })
      .innerText()
      .catch(() => null)
    if (process.env.DASWORK_NATIVE_DIAGNOSTIC_SCREENSHOT)
      await page
        .screenshot({ path: process.env.DASWORK_NATIVE_DIAGNOSTIC_SCREENSHOT })
        .catch(() => undefined)
  }
} finally {
  await app?.close().catch(() => undefined)
  const owned = readFileSync(pids, 'utf8').trim().split('\n').filter(Boolean).map(Number)
  for (let round = 0; round < 40 && owned.some(alive); round++)
    await new Promise((done) => setTimeout(done, 50))
  report.ownedNativeProcessCount = owned.length
  report.resourcesClosed = owned.every((pid) => !alive(pid))
  for (const pid of owned.filter(alive)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* Exact verifier-owned process only. */
    }
  }
  if (!report.resourcesClosed) {
    report.status = 'FAILED'
    report.failures.push('OWNED_NATIVE_PROCESS_NOT_CLOSED')
  }
  writeFileSync(
    resolve(process.env.DASWORK_NATIVE_DIAGNOSTIC_REPORT),
    `${JSON.stringify(report, null, 2)}\n`,
    { mode: 0o600 }
  )
  rmSync(root, { recursive: true, force: true })
}
console.log(
  JSON.stringify({
    status: report.status,
    failures: report.failures,
    resourcesClosed: report.resourcesClosed,
    paidProviderCalls: 0
  })
)
if (report.status !== 'PASSED') process.exitCode = 1
