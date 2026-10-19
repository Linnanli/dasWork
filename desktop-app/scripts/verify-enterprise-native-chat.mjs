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
const javaControl = process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG
  ? JSON.parse(readFileSync(process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG, 'utf8'))
  : undefined
const scenarios = javaControl
  ? [javaControl.scenario]
  : ['success', 'lost-confirm-ack', 'wrong-turn', 'authentication-failure']
const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-chat-integration-'))
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  scope:
    'production-employee-renderer-preload-main-task-service-identity-catalog-native-host-helper-real-native-tls-fixture',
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
    'Lifecycle and closure acknowledgments are explicit authority fixtures, not Java/PG acceptance, actual task clock closure, Provider stop or fee settlement. No continuation or workspace/approval acceptance; authentication-failure case exercises a terminal gateway response, not production LiteLLM denial persistence.'
  ]
}
if (javaControl) {
  report.scope =
    'actual-employee-main-native-terminal-java-http-pg-with-explicit-inference-fixtures'
  report.limitations = [
    'Login identity and bearer transport are fixtures; the original session, model grants, proof registration, task, preparation and lifecycle signatures/transactions/receipts/audit use actual Java/PG.',
    'Bootstrap, credential issuance/delivery, TLS gateway, hold-confirm-send and local Provider are explicit fixtures. No actual business Key issuance, Java hold/activation, LiteLLM inference, enterprise entitlement or CNY budget acceptance.',
    'Actual native results are accepted only as MAIN_REPORT. Java task remains READY and generation remains PREPARED, native turn binding is not invented, the real closure API rejects fixture credentials with CLOSURE_SOURCE_UNAVAILABLE, and Provider stop/cost settlement are UNKNOWN.',
    'The proxy deliberately loses one committed lifecycle acknowledgment; Main recovers by original GET only. Independent attestation, production login/CA deployment, workspace/approvals and release gates remain unproven.'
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
 fixture=await createEnterpriseNativeChatFixture({production,root,nativeBinary:${JSON.stringify(native)},helperPath:${JSON.stringify(join(desktop, 'resources/enterprise-native/credential-helper.mjs'))},codec:safeStorage,scenario:process.env.DASWORK_CHAT_FIXTURE_SCENARIO,javaControl:process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG?JSON.parse(readFileSync(process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG,'utf8')):undefined});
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
    const deadlineCase = scenario.startsWith('deadline-')
    assert(!deadlineCase || javaControl, 'Deadline integration requires the original Java/PG clock')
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
    const input = page.getByRole('textbox', { name: '任务目标', exact: true }),
      send = page.getByRole('button', { name: '开始调用', exact: true })
    await expect(input).toBeVisible()
    await expect(send).toBeDisabled()
    assert.equal(await page.evaluate(() => typeof require), 'undefined')
    await page
      .getByRole('combobox', { name: '企业模型', exact: true })
      .selectOption(javaControl?.modelId ?? '42')
    await input.fill('联调第一行')
    await input.press('Shift+Enter')
    await input.press('Shift+Enter')
    await page.keyboard.insertText('第二行')
    await expect(send).toBeEnabled()
    await send.click()
    await expect
      .poll(async () => (await read()).nativeState, {
        timeout: 60_000,
        message: `${scenario}: actual native terminal observation`
      })
      .toMatch(/^(COMPLETED|FAILED|INTERRUPTED|UNKNOWN)$/)
    const terminal = (await read()).nativeState
    if (['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(terminal)) {
      await expect
        .poll(async () => (await read()).lifecycles[0]?.receipt?.state, { timeout: 10_000 })
        .toBe('ACCEPTED')
    }
    if (['success', 'lost-confirm-ack'].includes(scenario)) {
      await expect
        .poll(async () => (await read()).closures[0]?.receipt?.state, { timeout: 10_000 })
        .toBe(javaControl ? 'REJECTED' : 'ACCEPTED')
    }
    let state = await read()
    if (deadlineCase) {
      assert.equal(state.nativeState, 'UNKNOWN', 'TIMEOUT_INVENTED_NATIVE_TERMINAL')
      if (scenario === 'deadline-before-http')
        assert.equal(state.nativeTurnId, null, 'TURN_ID_WAS_ALREADY_KNOWN')
      const expires = Date.parse(state.turnExpiresAt)
      const source = state.deadlineObservation.original
      assert.equal(source.profile, 'DESKTOP_TASK_EXECUTION_DEADLINE_V1')
      assert.equal(source.taskId, state.serverTaskId)
      assert.equal(source.preparationOperationId, state.preparation.operationId)
      assert(expires <= Date.parse(source.expiresAt), 'MAIN_EXTENDED_ORIGINAL_PG_CLOCK')
      assert(Date.now() >= expires, 'TURN_ENDED_BEFORE_ORIGINAL_DEADLINE')
      // These observations happen before fixture.shutdown: cleanup cannot manufacture a passing stop.
      await expect.poll(() => state.nativePids.some(alive), { timeout: 4000 }).toBe(false)
      await expect
        .poll(async () => (await read()).gatewayOpenConnections, { timeout: 4000 })
        .toBe(0)
      const nativeExitObservedAt = new Date().toISOString()
      assert(
        Date.parse(nativeExitObservedAt) <= expires + 4000,
        'ORIGINAL_NATIVE_DID_NOT_STOP_PROMPTLY'
      )
      state = await read()
      assert(state.deadlineObservation.gatewayConnectedAt, 'NO_REAL_NATIVE_CONNECTION')
      assert(state.deadlineObservation.gatewayClosedAt, 'ORIGINAL_NATIVE_CONNECTION_STILL_OPEN')
      if (scenario === 'deadline-pending-hold') {
        assert(state.deadlineObservation.pendingHoldEnteredAt, 'CONTROL_READ_WAS_NOT_PENDING')
        assert(state.deadlineObservation.pendingHoldClosedAt, 'CONTROL_READ_NOT_CANCELLED')
        assert(Date.parse(state.deadlineObservation.pendingHoldClosedAt) <= expires + 4000)
        assert.equal(state.holdState, 'HELD')
      } else assert.equal(state.holdState, null)
      state.deadlineStopEvidence = {
        nativeExitObservedAt,
        beforeFixtureShutdown: true,
        originalTaskDeadline: source.expiresAt,
        originalTurnDeadline: state.turnExpiresAt
      }
      report.checks.push(
        `${scenario}: original frozen Java/PG deadline cancels Main control reads and the real original native PID/socket before fixture cleanup; terminal/Provider/fees remain unknown.`
      )
    }
    if (['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(terminal)) {
      assert.equal(state.stats.lifecyclePosts, 1)
      assert(state.stats.lifecycleGets > state.stats.lifecyclePendingGets)
      assert.equal(state.lifecycles.length, 1)
      assert.equal(state.lifecycles[0].intent.nativeTurnId, state.nativeTurnId)
      assert.equal(state.lifecycles[0].intent.nativeResult, terminal)
      assert.equal(state.lifecycles[0].receipt.taskClosureState, 'UNCONFIRMED')
      assert.equal(state.lifecycles[0].receipt.upstreamStopState, 'UNKNOWN')
      report.checks.push(
        `${scenario}: actual persisted native terminal -> durable Main lifecycle intent -> one verified signature -> deliberately lost POST acknowledgment -> original GET only.`
      )
    } else {
      assert.equal(state.stats.lifecyclePosts, 0)
      assert.equal(state.lifecycles.length, 0)
    }
    ownedPids.push(...state.nativePids)
    assert.deepEqual(state.failures, [])
    assert.deepEqual(errors, [])
    assert.equal(state.ownerCount, 1)
    assert.equal(state.nativePids.length, 1)
    assert.equal(state.stats.registrationPosts, 1)
    assert.equal(state.stats.taskPosts, 1)
    assert.equal(state.stats.preparationPosts, 1)
    assert.equal(state.stats.issuePosts, 1)
    assert.equal(state.stats.claimPosts, 1)
    assert.equal(state.stats.nativePosts, scenario === 'deadline-before-http' ? 0 : 1)
    assert.equal(state.stats.requestPromptExact, scenario !== 'deadline-before-http')
    assert.equal(state.runtimeQualified, false)
    assert.equal(state.processGeneration, null)
    assert.equal(state.journalContainsKey, false)
    if (scenario === 'success' || scenario === 'lost-confirm-ack') {
      assert.equal(state.nativeState, 'COMPLETED')
      assert.equal(state.stats.closurePosts, 1)
      assert(state.stats.closureGets > state.stats.closurePendingGets)
      assert.equal(state.closures.length, 1)
      assert.deepEqual(state.closures[0].intent.activityEvidence, state.activityEvidence)
      assert.equal(
        state.closures[0].intent.lifecycleOperationId,
        state.lifecycles[0].intent.operationId
      )
      assert.equal(state.closures[0].receipt.costSettlementState, 'UNKNOWN')
      assert.equal(state.closures[0].receipt.upstreamStopState, 'UNKNOWN')
      if (javaControl) {
        assert.equal(state.closures[0].receipt.errorCode, 'CLOSURE_SOURCE_UNAVAILABLE')
        assert.equal(state.closures[0].receipt.closedAt, null)
      } else assert.equal(state.closures[0].receipt.taskClosureState, 'CLOSED')
      assert.equal(state.confirmations, 1)
      assert.equal(state.stats.confirmationPosts, 1)
      assert.equal(state.stats.upstreamCalls, 1)
      assert.deepEqual(state.events, [
        'AUTHENTICATED_NATIVE_REQUEST',
        'HELD',
        'MAIN_SIGNED_REAL_TURN',
        'SEND_CLAIMED',
        'LOCAL_RESPONSE_FINISHED'
      ])
      await expect(page.locator('[data-role="assistant"] [data-streamdown="strong"]')).toHaveText(
        '真实原生联调回复'
      )
      await page.getByRole('button', { name: '核对原调用', exact: true }).click()
      await expect(page.getByLabel('原调用状态')).toContainText('原生本轮已完成')
      await expect(page.getByLabel('原调用状态')).toContainText(
        javaControl ? '本次结束核对未通过，计时尚未确认停止。' : '任务结束已确认，本代计时已停止。'
      )
      await page.reload()
      await expect(page.locator('[data-role="assistant"] code')).toContainText('local_fixture')
      await expect(page.locator('[data-role="user"]')).toHaveCount(1)
      const recovered = await read()
      const { nativeModelDiscoveryRequests: ignoredBefore, ...beforeEffects } = state.stats
      const { nativeModelDiscoveryRequests: ignoredAfter, ...afterEffects } = recovered.stats
      assert(ignoredAfter >= ignoredBefore)
      assert.deepEqual(afterEffects, beforeEffects, 'RELOAD_REPEATED_NATIVE_OR_SIGNED_OPERATION')
      report.checks.push(
        `${scenario}: real employee UI -> production catalog/IPC/TaskService/identity/store/host/private helper -> pinned native -> CA-validated HTTPS -> one signed real-turn hold and one local response; reload replays without another operation.`
      )
    } else {
      assert.notEqual(state.nativeState, 'COMPLETED')
      assert.equal(state.stats.closurePosts, 0)
      assert.deepEqual(state.closures, [])
      assert.equal(state.confirmations, 0)
      assert.equal(state.stats.confirmationPosts, 0)
      assert.equal(state.stats.upstreamCalls, 0)
      await page.getByRole('button', { name: '核对原调用', exact: true }).click()
      const recovered = await read()
      assert.equal(recovered.stats.nativePosts, state.stats.nativePosts)
      if (deadlineCase) {
        assert.equal(recovered.nativeState, 'UNKNOWN')
        assert.deepEqual(recovered.stats, state.stats, 'RECOVERY_REPEATED_OPERATION_AFTER_DEADLINE')
        assert.equal(recovered.snapshots[0].phase, 'UNKNOWN')
        await expect(input).toHaveAttribute('aria-readonly', 'true')
        await expect(page.getByRole('button', { name: /^(开始调用|继续对话)$/ })).toBeDisabled()
      }
      report.checks.push(
        `${scenario}: original native call terminates, no hold signature or upstream send, and status reads do not retry.`
      )
    }
    if (['success', 'lost-confirm-ack'].includes(scenario)) {
      assert.equal(state.activityEvidence?.profile, 'MAIN_NATIVE_TEXT_ACTIVITY_V1')
      assert.equal(state.activityEvidence.nativeThreadId, state.nativeThreadId)
      assert.equal(state.activityEvidence.nativeTurnId, state.nativeTurnId)
      assert.equal(state.activityEvidence.nativeResult, 'COMPLETED')
      assert(state.activityEvidence.itemCount >= 2)
      assert.match(state.activityEvidence.digest, /^[0-9a-f]{64}$/)
      assert.deepEqual(state.activitySnapshot.activity, state.activityEvidence)
      assert.equal(state.activitySnapshot.profile, 'MAIN_NATIVE_TEXT_SNAPSHOT_V1')
      assert.equal(state.activitySnapshot.items.length, state.activityEvidence.itemCount)
      assert.equal(
        state.activitySnapshot.observedItems.length,
        state.activityEvidence.observedItemCount
      )
      assert(
        state.activitySnapshot.items.every(
          (item) => Object.keys(item).sort().join(',') === 'id,type'
        )
      )
      assert(!/"(?:text|content|apiKey|signature)":/.test(JSON.stringify(state.activitySnapshot)))
      const snapshotHash = createHash('sha256')
        .update(
          JSON.stringify({
            profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
            nativeThreadId: state.activityEvidence.nativeThreadId,
            nativeTurnId: state.activityEvidence.nativeTurnId,
            nativeResult: state.activityEvidence.nativeResult,
            items: state.activitySnapshot.items,
            observedItems: state.activitySnapshot.observedItems
          })
        )
        .digest('hex')
      assert.equal(snapshotHash, state.activityEvidence.digest)
      const afterRead = await read()
      assert.deepEqual(afterRead.activityEvidence, state.activityEvidence)
      assert.deepEqual(afterRead.activitySnapshot, state.activitySnapshot)
    } else if (scenario === 'wrong-turn') assert.equal(state.activityEvidence, null)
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
