import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { _electron, expect } from '@playwright/test'
import electronExecutable from 'electron'
import { binaryPath, bounded } from './verify-native-provider-key-refresh.mjs'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Opt-in actual Electron/native integration verifier. */
const here = fileURLToPath(import.meta.url),
  desktop = resolve(dirname(here), '..')
const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-java-integration-'))
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  scope:
    'production-employee-electron-main-codex-java-pg-real-native-key-denial-signed-stop-lost-ack',
  checks: [],
  scenarios: [],
  failures: [],
  resourcesClosed: false,
  paidCalls: 0,
  costCny: '0.00',
  originalCnyCap: '1.00',
  capReset: false,
  runtimeQualified: false,
  independentProcessAttestation: false,
  limitations: [
    'Account/login transport, Java subject and CNY price observations remain explicit fixtures; all signed Desktop instance/task/preparation/credential services and controllers use real PostgreSQL.',
    'Actual fixed native TLS management rejects the required bound execution Key. This verifies refusal followed by signed stop, not successful Key delivery, inference or licensed enterprise/CNY budget acceptance.',
    'The test HTTP filter explicitly withdraws model permission before the stop challenge and suppresses one committed lifecycle response. The production lifecycle controller, signature checks, transaction and PostgreSQL receipt are not replaced.',
    'The owned native wrapper trusts only the ephemeral fixture CA; no production CA installation, process attestation or core change is included.'
  ]
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    if (e.code === 'ESRCH') return false
    throw e
  }
}
const source = (name) => join(desktop, 'src/main/enterprise', `${name}.ts`)
const productionExports = [
  'EnterpriseTaskService',
  'EnterpriseThreadOwnerStore',
  'EnterpriseNativeThreadHost',
  'EnterpriseExecutionIdentity',
  'EnterpriseCatalogService',
  'EnterpriseDesktopTaskProof',
  'EnterpriseDesktopGenerationProof',
  'EnterpriseDesktopCredentialProof',
  'EnterpriseNativeRequestHoldProof',
  'EnterpriseGenerationLifecycle'
]
const roots = []
let application,
  currentRoot,
  lastPage,
  ownedPids = []
try {
  assert.notEqual(process.platform, 'win32', 'Verifier requires a POSIX native PID wrapper')
  for (const path of ['out/renderer/index.html', 'out/preload/index.js'])
    assert(existsSync(join(desktop, path)), 'Run npm run build before this verifier')
  const native = binaryPath()
  report.runtimeVersion = execFileSync(native, ['--version'], {
    encoding: 'utf8',
    timeout: 10_000
  }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
  report.verifierSha256 = createHash('sha256').update(readFileSync(here)).digest('hex')
  report.fixtureSha256 = createHash('sha256')
    .update(readFileSync(join(desktop, 'scripts/fixtures/enterprise-native-java-fixture.mjs')))
    .digest('hex')
  report.helperSha256 = createHash('sha256')
    .update(readFileSync(join(desktop, 'resources/enterprise-native/credential-helper.mjs')))
    .digest('hex')
  report.nativeBinarySha256 = createHash('sha256').update(readFileSync(native)).digest('hex')
  report.protocolVersion = protocolManifest.schemaGenerator.version
  const productionEntry = join(scratch, 'production.ts')
  writeFileSync(
    productionEntry,
    productionExports.map((name) => `export * from ${JSON.stringify(source(name))};`).join('\n')
  )
  const main = join(scratch, 'main.cjs')
  const mainSource = `
import {app,BrowserWindow,ipcMain,protocol,safeStorage} from 'electron';
import {readFileSync} from 'node:fs';
import {join,resolve,extname} from 'node:path';
import * as production from ${JSON.stringify(productionEntry)};
import {createEnterpriseNativeJavaFixture} from ${JSON.stringify(join(desktop, 'scripts/fixtures/enterprise-native-java-fixture.mjs'))};
import {registerEnterpriseAuthIpc} from ${JSON.stringify(source('registerEnterpriseAuthIpc'))};
import {registerEnterpriseCatalogIpc} from ${JSON.stringify(source('registerEnterpriseCatalogIpc'))};
import {registerEnterpriseChatIpc} from ${JSON.stringify(source('registerEnterpriseChatIpc'))};
const root=process.env.DASWORK_CHAT_FIXTURE_ROOT;
app.setPath('userData',join(root,'electron-profile'));
protocol.registerSchemesAsPrivileged([{scheme:'app',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
let fixture,window;const registrations=[];
globalThis.integration={observe:()=>fixture.observe(),shutdown:()=>fixture.shutdown()};
app.whenReady().then(async()=>{
 if(!safeStorage.isEncryptionAvailable())throw new Error('Real Electron safeStorage unavailable');
 fixture=await createEnterpriseNativeJavaFixture({production,root,nativeBinary:${JSON.stringify(native)},helperPath:${JSON.stringify(join(desktop, 'resources/enterprise-native/credential-helper.mjs'))},codec:safeStorage,config:JSON.parse(readFileSync(process.env.DASWORK_NATIVE_JAVA_CONFIG,'utf8'))});
 protocol.handle('app',request=>{const path=resolve(${JSON.stringify(join(desktop, 'out/renderer'))},'.'+new URL(request.url).pathname);if(!path.startsWith(${JSON.stringify(join(desktop, 'out/renderer') + '/')}))return new Response('',{status:404});const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'};try{return new Response(readFileSync(path),{headers:{'content-type':mime[extname(path)]??'application/octet-stream'}})}catch{return new Response('',{status:404})}});
 const windowForSender=event=>window?.webContents===event.sender?window:null;
 registrations.push(registerEnterpriseAuthIpc({ipcMain,windowForSender,service:{execute:async()=>({ok:true,state:fixture.authState}),cancel:async()=>undefined,cancelPending:()=>undefined,failure:code=>({ok:false,state:fixture.authState,error:{code,message:'fixture refusal'}})}}));
 registrations.push(registerEnterpriseCatalogIpc({ipcMain,windowForSender,service:fixture.catalog}));
 registrations.push(registerEnterpriseChatIpc({ipcMain,windowForSender,service:fixture.service}));
 window=new BrowserWindow({width:1280,height:1000,show:false,webPreferences:{preload:${JSON.stringify(join(desktop, 'out/preload/index.js'))},contextIsolation:true,nodeIntegration:false,sandbox:false}});
 await window.loadURL('app://-/index.html');
}).catch(()=>{process.stderr.write('ISOLATED_INTEGRATION_STARTUP_FAILED\\n');app.exit(1)});
app.on('before-quit',()=>registrations.forEach(r=>r.dispose()));
`
  await build({
    stdin: {
      contents: mainSource,
      resolveDir: desktop,
      sourcefile: 'enterprise-native-java-main.ts',
      loader: 'ts'
    },
    outfile: main,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    logLevel: 'silent'
  })
  currentRoot = join(scratch, 'native-key-refused')
  mkdirSync(currentRoot, { mode: 0o700 })
  roots.push(currentRoot)
  const errors = []
  application = await _electron.launch({
    executablePath: electronExecutable,
    args: [main],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '', DASWORK_CHAT_FIXTURE_ROOT: currentRoot },
    timeout: 40_000
  })
  const page = (lastPage = await bounded(
    application.firstWindow(),
    'ELECTRON_WINDOW_TIMEOUT',
    45_000
  ))
  page.on('pageerror', (error) => errors.push(error.message))
  const read = () => application.evaluate(() => globalThis.integration.observe())
  const input = page.getByRole('textbox', { name: '任务目标', exact: true })
  await expect(input).toBeVisible()
  assert.equal(await page.evaluate(() => typeof require), 'undefined')
  await page.getByRole('combobox', { name: '企业模型', exact: true }).selectOption('200')
  await input.fill('真实桌面与 Java 签名联验')
  await page.getByRole('button', { name: '开始调用', exact: true }).click()
  await expect
    .poll(
      async () => {
        const observed = await read()
        return observed.credentials[0]?.receipt?.credential?.state
      },
      { timeout: 90_000, message: 'Actual signed Java issue retains original native refusal' }
    )
    .toBe('ISSUE_UNKNOWN')
  await expect
    .poll(async () => (await read()).snapshots[0]?.phase, { timeout: 15_000 })
    .toBe('UNKNOWN')
  const state = await read()
  ownedPids.push(...state.nativePids)
  assert.deepEqual(errors, [])
  assert.equal(state.ownerCount, 1)
  assert.equal(state.nativePids.length, 1)
  assert.equal(state.proof.runtimeQualified, false)
  assert.equal(state.preparation.state, 'PREPARED')
  assert.equal(state.preparation.runtimeQualified, false)
  assert.equal(state.preparation.nativeThreadId, state.nativeThreadId)
  assert.equal(state.credentials.length, 1)
  assert.equal(state.credentials[0].intent.action, 'ISSUE')
  assert.equal(state.credentials[0].receipt.state, 'ACCEPTED')
  assert.equal(state.credentials[0].receipt.credential.state, 'ISSUE_UNKNOWN')
  assert.equal(state.credentials[0].receipt.credential.cleanupState, 'PENDING')
  assert.deepEqual(state.nativeTurns, [])
  await page.getByRole('button', { name: '核对原调用', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '核对原调用', exact: true })).toBeVisible()
  await expect(input).toHaveCount(0)
  const recovered = await read()
  for (const field of [
    'ownerCount',
    'nativeThreadId',
    'serverTaskId',
    'preparation',
    'credentials',
    'nativeTurns',
    'proof'
  ])
    assert.deepEqual(
      recovered[field],
      state[field],
      'Original metadata changed or a refused operation was resubmitted: ' + field
    )
  assert.deepEqual(recovered.nativePids, state.nativePids)
  report.checks.push(
    'Actual employee UI/Main/Codex registers one proof key, creates one real native thread, signs Java task/preparation/issue, and retains one ISSUE_UNKNOWN without claim, turn or native inference; reload/status do not repeat effects.'
  )
  report.scenarios.push(state)
  const stop = page.getByRole('button', { name: '请求停止', exact: true })
  await expect(stop).toBeEnabled()
  await stop.click()
  await expect
    .poll(async () => (await read()).lifecycles[0]?.receipt?.state, { timeout: 20_000 })
    .toBe('ACCEPTED')
  await expect
    .poll(async () => (await read()).credentialCleanups[0]?.receipt?.state, {
      timeout: 20_000
    })
    .toBe('ACCEPTED')
  const stopped = await read()
  assert.equal(stopped.snapshots[0].phase, 'STOP_REQUESTED')
  assert.equal(stopped.snapshots[0].stop.upstreamStopState, 'UNKNOWN')
  assert.equal(stopped.lifecycles.length, 1)
  const lifecycle = stopped.lifecycles[0]
  assert.equal(lifecycle.intent.action, 'STOP')
  assert.equal(lifecycle.intent.taskId, state.serverTaskId)
  assert.equal(lifecycle.intent.generation, state.preparation.preparation.generation)
  assert.equal(lifecycle.intent.preparationOperationId, state.preparation.operationId)
  assert.equal(lifecycle.intent.nativeThreadId, state.nativeThreadId)
  assert.equal(lifecycle.intent.executionInstanceId, state.proof.executionInstanceId)
  assert.equal(lifecycle.intent.nativeTurnId, null)
  assert.equal(lifecycle.intent.nativeResult, null)
  for (const [field, expected] of Object.entries({
    fenceRecorded: true,
    taskClosureState: 'UNCONFIRMED',
    upstreamStopState: 'UNKNOWN',
    costSettlementState: 'UNKNOWN',
    runtimeQualified: false,
    executionAuthorized: false
  }))
    assert.equal(lifecycle.receipt[field], expected)
  assert.equal(stopped.credentialCleanups.length, 1)
  assert.equal(stopped.credentialCleanups[0].receipt.credential.state, 'REVOKED')
  assert.equal(stopped.credentialCleanups[0].receipt.credential.cleanupState, 'PENDING')
  assert.deepEqual(stopped.nativeTurns, [])
  assert.deepEqual(stopped.credentials, state.credentials)
  assert.equal(stopped.serverTaskId, state.serverTaskId)
  assert.deepEqual(stopped.nativePids, state.nativePids)
  await expect(stop).toBeDisabled()
  await page.getByRole('button', { name: '核对原调用', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '请求停止', exact: true })).toBeDisabled()
  const afterStopReload = await read()
  for (const field of [
    'ownerCount',
    'nativeThreadId',
    'serverTaskId',
    'preparation',
    'credentials',
    'nativeTurns',
    'proof',
    'chatStop',
    'lifecycles',
    'credentialCleanups'
  ])
    assert.deepEqual(
      afterStopReload[field],
      stopped[field],
      'STOP_RELOAD_CHANGED_ORIGINAL: ' + field
    )
  report.scenarios.push(stopped)
  report.checks.push(
    'Employee stop after the real Key refusal signs the known original generation through actual Java/PG after model permission withdrawal; one committed response is suppressed, Main recovers the original receipt by GET, original credential cleanup proceeds, and reload creates no replacement operation or native turn.'
  )
  await bounded(
    application.evaluate(() => globalThis.integration.shutdown()),
    'FIXTURE_SHUTDOWN_TIMEOUT',
    30_000
  )
  await application.close()
  application = undefined
  lastPage = undefined
  await expect.poll(() => state.nativePids.some(alive), { timeout: 10_000 }).toBe(false)
} catch (error) {
  report.failures.push(error.message ?? String(error))
  if (application) {
    const observation = await application
      .evaluate(() => globalThis.integration.observe())
      .catch(() => null)
    if (observation) {
      report.failedObservation = observation
      ownedPids.push(...observation.nativePids)
    }
  }
  if (lastPage)
    await lastPage
      .screenshot({
        path: process.env.DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT || join(scratch, 'failure.png'),
        fullPage: true
      })
      .catch(() => undefined)
  process.exitCode = 1
} finally {
  if (application) {
    await bounded(
      application.evaluate(() => globalThis.integration.shutdown()).catch(() => undefined),
      'FAILURE_CLEANUP_TIMEOUT',
      30_000
    ).catch(() => undefined)
    await application.close().catch(() => undefined)
  }
  for (const root of roots) {
    const path = join(root, 'owned-native-pids')
    if (existsSync(path))
      ownedPids.push(...readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(Number))
  }
  ownedPids = [...new Set(ownedPids)]
  report.ownedNativeProcesses = ownedPids.length
  report.resourcesClosed = !ownedPids.some(alive)
  if (!report.resourcesClosed) {
    report.failures.push('OWNED_NATIVE_PROCESS_STILL_ALIVE')
    process.exitCode = 1
  }
  rmSync(scratch, { recursive: true, force: true })
  const text = JSON.stringify(report, null, 2) + '\n'
  if (process.env.DASWORK_NATIVE_CHAT_REPORT)
    writeFileSync(process.env.DASWORK_NATIVE_CHAT_REPORT, text)
  process.stdout.write(text)
}
