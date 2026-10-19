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
const scenarios = ['READ_ONLY', 'READ_WRITE']
const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-chat-workspace-'))
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  scope: 'main-selected-workspace-binding-real-electron-native-three-rounds',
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
    'Account/session verification and server-side task, model, credential/lease authority are explicit fixtures. Main classes and real native execution are not replaced or spied on.',
    'The certificate-validating HTTPS gateway, signed hold store and provider response are explicit local fixtures, not LiteLLM, Java/PostgreSQL or licensed enterprise/CNY budget acceptance.',
    'An owned native exec wrapper trusts only the ephemeral fixture CA. Production private-CA installation and packaged distribution are not exercised.',
    'Lifecycle and closure acknowledgments are explicit authority fixtures, not Java/PG acceptance, actual task clock closure, Provider stop or fee settlement. Employee three-turn continuation is covered. The OS directory chooser is an explicit fixture selecting an actual temporary directory. Production selection service, preload/IPC/Main/encrypted store, UI and native are actual. No workspace tool execution, approval or production LiteLLM acceptance is claimed.'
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
const source = (name) =>
  join(
    desktop,
    'src/main/enterprise',
    `${name === 'EnterpriseWorkspaceSelectionService' ? 'EnterpriseWorkspaceSelection' : name}.ts`
  )
const productionExports = [
  'EnterpriseTaskService',
  'EnterpriseWorkspaceSelectionService',
  'EnterpriseThreadOwnerStore',
  'EnterpriseNativeThreadHost',
  'EnterpriseExecutionIdentity',
  'EnterpriseCatalogService',
  'EnterpriseDesktopTaskProof',
  'EnterpriseDesktopGenerationProof',
  'EnterpriseDesktopCredentialProof',
  'EnterpriseNativeRequestHoldProof',
  'EnterpriseGenerationLifecycle',
  'EnterpriseGenerationClosure'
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
    .update(readFileSync(join(desktop, 'scripts/fixtures/enterprise-native-chat-fixture.mjs')))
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
import {createEnterpriseNativeChatFixture} from ${JSON.stringify(join(desktop, 'scripts/fixtures/enterprise-native-chat-fixture.mjs'))};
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
 fixture=await createEnterpriseNativeChatFixture({production,root,nativeBinary:${JSON.stringify(native)},helperPath:${JSON.stringify(join(desktop, 'resources/enterprise-native/credential-helper.mjs'))},codec:safeStorage,scenario:'success',multiTurn:true,workspaceSelection:true});
 protocol.handle('app',request=>{const path=resolve(${JSON.stringify(join(desktop, 'out/renderer'))},'.'+new URL(request.url).pathname);if(!path.startsWith(${JSON.stringify(join(desktop, 'out/renderer') + '/')}))return new Response('',{status:404});const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml'};try{return new Response(readFileSync(path),{headers:{'content-type':mime[extname(path)]??'application/octet-stream'}})}catch{return new Response('',{status:404})}});
 const windowForSender=event=>window?.webContents===event.sender?window:null;
 registrations.push(registerEnterpriseAuthIpc({ipcMain,windowForSender,service:{execute:async()=>({ok:true,state:fixture.authState}),cancel:async()=>undefined,cancelPending:()=>undefined,failure:code=>({ok:false,state:fixture.authState,error:{code,message:'fixture refusal'}})}}));
 registrations.push(registerEnterpriseCatalogIpc({ipcMain,windowForSender,service:fixture.catalog}));
 let lostAdmission=false;
 const chatIpc={handle:(channel,handler)=>ipcMain.handle(channel,async(event,payload)=>{const result=await handler(event,payload);if(channel==='enterprise-chat:continue'&&result.ok&&!lostAdmission&&process.env.DASWORK_CHAT_FIXTURE_SCENARIO==='lost-admission-ack'){lostAdmission=true;throw new Error('EXPLICIT_FIXTURE_LOST_ADMISSION_ACK')}return result}),removeHandler:ipcMain.removeHandler.bind(ipcMain),on:ipcMain.on.bind(ipcMain),removeListener:ipcMain.removeListener.bind(ipcMain)};
 registrations.push(registerEnterpriseChatIpc({ipcMain:chatIpc,windowForSender,service:fixture.service}));
 window=new BrowserWindow({width:1280,height:1000,show:false,webPreferences:{preload:${JSON.stringify(join(desktop, 'out/preload/index.js'))},contextIsolation:true,nodeIntegration:false,sandbox:false}});
 await window.loadURL('app://-/index.html');
}).catch(()=>{process.stderr.write('ISOLATED_INTEGRATION_STARTUP_FAILED\\n');app.exit(1)});
app.on('before-quit',()=>registrations.forEach(r=>r.dispose()));
`
  await build({
    stdin: {
      contents: mainSource,
      resolveDir: desktop,
      sourcefile: 'enterprise-native-chat-main.ts',
      loader: 'ts'
    },
    outfile: main,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    logLevel: 'silent'
  })
  for (const scenario of scenarios) {
    currentRoot = join(scratch, scenario)
    mkdirSync(currentRoot, { mode: 0o700 })
    roots.push(currentRoot)
    const errors = []
    application = await _electron.launch({
      executablePath: electronExecutable,
      args: [main],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '',
        DASWORK_CHAT_FIXTURE_ROOT: currentRoot,
        DASWORK_CHAT_FIXTURE_SCENARIO: scenario
      },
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
    await page.getByRole('combobox', { name: '企业模型', exact: true }).selectOption('42')
    await page
      .getByRole('button', {
        name: scenario === 'READ_ONLY' ? '选择只读工作区' : '选择可写工作区',
        exact: true
      })
      .click()
    await expect(page.getByLabel('任务工作区')).toContainText('selected-workspace')
    let originalBinding
    let permanent
    const rounds = []
    for (let round = 1; round <= 3; round++) {
      const prompt = round === 1 ? '联调第一行\n\n第二行' : '员工明确追问 ' + round
      await expect(input).toBeEditable()
      await input.fill(prompt)
      const send = page.getByRole('button', {
        name: round === 1 ? '开始调用' : '继续对话',
        exact: true
      })
      await expect(send).toBeEnabled()
      await send.click()
      if (scenario === 'lost-admission-ack' && round === 2) {
        await expect(page.getByLabel('原调用状态')).toContainText('尚未确认')
        await expect(input).toHaveText(prompt)
        await expect(send).toBeDisabled()
        assert.equal((await read()).workflowCount, 2)
        await page.getByRole('button', { name: '恢复原消息', exact: true }).click()
      }
      await expect
        .poll(
          async () => {
            const state = await read()
            if (
              state.workflowCount === round &&
              state.nativeState === 'COMPLETED' &&
              state.closures.length === round &&
              state.closures.every((entry) => entry.receipt?.state === 'ACCEPTED')
            )
              return true
            const check = page.getByRole('button', { name: '核对原调用', exact: true })
            if (await check.isVisible()) await check.click()
            return false
          },
          {
            timeout: 60_000,
            message: scenario + ' round ' + round + ' actual terminal and accepted original closure'
          }
        )
        .toBe(true)
      await page.getByRole('button', { name: '核对原调用', exact: true }).click()
      await expect(page.getByLabel('原调用状态')).toContainText('任务结束已确认')
      await expect(page.locator('[data-role="user"]')).toHaveCount(round)
      await expect(page.locator('[data-role="assistant"]')).toHaveCount(round)
      await expect(page.locator('[data-role="assistant"]').last()).toContainText(
        'fixture-answer-round-' + round
      )
      await expect(input).toHaveText('')
      const state = await read()
      assert.equal(state.workspaceBinding.mode, scenario)
      if (originalBinding) assert.deepEqual(state.workspaceBinding, originalBinding)
      else originalBinding = state.workspaceBinding
      await expect(page.getByLabel('已绑定工作区')).toContainText('selected-workspace')
      await expect(page.getByRole('button', { name: '选择只读工作区', exact: true })).toHaveCount(0)
      const identity = { task: state.serverTaskId, thread: state.nativeThreadId }
      if (permanent) assert.deepEqual(identity, permanent)
      else permanent = identity
      assert.deepEqual(state.failures, [])
      assert.equal(state.ownerCount, 1)
      assert.equal(state.workflowCount, round)
      assert.equal(state.distinctFixtureKeys, round)
      for (const field of [
        'preparationPosts',
        'issuePosts',
        'claimPosts',
        'nativePosts',
        'confirmationPosts',
        'lifecyclePosts',
        'closurePosts',
        'upstreamCalls'
      ])
        assert.equal(state.stats[field], round, field)
      assert.equal(state.stats.taskPosts, 1)
      assert.equal(state.journalContainsKey, false)
      assert.equal(state.runtimeQualified, false)
      assert.equal(state.processGeneration, null)
      for (const pid of state.nativePids.slice(0, -1))
        assert.equal(alive(pid), false, 'OLD_NATIVE_CACHE_LIVE')
      ownedPids.push(...state.nativePids)
      rounds.push({
        round,
        sameTaskAndThread: true,
        acceptedClosure: true,
        originalMessagesVisible: true,
        distinctKeys: round
      })
    }
    const before = await read()
    await page.reload()
    await expect(page.locator('[data-role="user"]')).toHaveCount(3)
    await expect(page.locator('[data-role="assistant"]')).toHaveCount(3)
    for (let round = 1; round <= 3; round++)
      await expect(page.locator('[data-role="assistant"]').nth(round - 1)).toContainText(
        'fixture-answer-round-' + round
      )
    await page.getByRole('button', { name: '核对调用列表', exact: true }).click()
    await page.getByRole('button', { name: '恢复原消息', exact: true }).click()
    await expect(page.locator('[data-role="assistant"]')).toHaveCount(3)
    const state = await read()
    assert.deepEqual(state.workspaceBinding, originalBinding)
    await expect(page.getByLabel('已绑定工作区')).toContainText('selected-workspace')
    const { nativeModelDiscoveryRequests: ignoredBefore, ...beforeEffects } = before.stats
    const { nativeModelDiscoveryRequests: ignoredAfter, ...afterEffects } = state.stats
    assert(ignoredAfter >= ignoredBefore)
    assert.deepEqual(afterEffects, beforeEffects, 'READ_ONLY_RECOVERY_CREATED_EFFECTS')
    assert.deepEqual(errors, [])
    report.checks.push({
      scenario,
      rounds,
      reloadListAndReconnectReadOnly: true,
      lostAdmissionAckRecoveredWithoutResubmit: scenario === 'lost-admission-ack'
    })
    if (process.env.DASWORK_NATIVE_CHAT_WORKSPACE_SCREENSHOT && scenario === 'READ_ONLY')
      await page.screenshot({
        path: process.env.DASWORK_NATIVE_CHAT_WORKSPACE_SCREENSHOT,
        fullPage: true
      })
    report.scenarios.push(state)
    await bounded(
      application.evaluate(() => globalThis.integration.shutdown()),
      'FIXTURE_SHUTDOWN_TIMEOUT',
      30_000
    )
    await application.close()
    application = undefined
    lastPage = undefined
    await expect.poll(() => state.nativePids.some(alive), { timeout: 10_000 }).toBe(false)
  }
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
        path:
          process.env.DASWORK_NATIVE_CHAT_WORKSPACE_FAILURE_SCREENSHOT ||
          join(scratch, 'failure.png'),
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
  if (process.env.DASWORK_NATIVE_CHAT_WORKSPACE_REPORT)
    writeFileSync(process.env.DASWORK_NATIVE_CHAT_WORKSPACE_REPORT, text)
  process.stdout.write(text)
}
