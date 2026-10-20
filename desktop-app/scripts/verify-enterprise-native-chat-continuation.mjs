import { mainModuleSource } from './main-module-source.mjs'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { binaryPath, bounded } from './verify-native-provider-key-refresh.mjs'
import { createEnterpriseNativeChatFixture } from './fixtures/enterprise-native-chat-fixture.mjs'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Opt-in real native/Main verifier with explicit local business authority. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  workbench = process.argv.includes('--workbench'),
  steer = process.argv.includes('--steer'),
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'daswork-main-native-continuation-'))),
  report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: workbench
      ? 'production-main-single-workbench-context-v2-native-three-turn-local-authority'
      : 'production-main-taskservice-identity-journal-native-three-workflow-local-authority',
    completedTurns: 0,
    checks: [],
    failures: [],
    resourcesClosed: false,
    paidCalls: 0,
    costCny: '0.00',
    originalCnyCap: '1.00',
    capReset: false,
    limitations: [
      'TaskService, identity, catalog, owner journal, host/helper and pinned native execution are production classes. Business session/task/preparation/credential/hold/lifecycle/closure authority and Provider responses are explicit network fixtures.',
      'This does not exercise employee follow-up IPC/UI, real Java/PG/LiteLLM restricted business Key or licensed CNY budget acceptance.',
      'The test codec only encodes owner data; OS safeStorage is exercised separately by the existing Electron verifier. No independent device/process attestation is claimed.'
    ]
  }
let fixture,
  ownedPids = []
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
  assert(!steer || workbench, 'STEER_REQUIRES_WORKBENCH')
  const binary = binaryPath()
  report.runtimeVersion = execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
  report.nativeBinarySha256 = createHash('sha256').update(readFileSync(binary)).digest('hex')
  const names = [
    'TaskService',
    'ThreadOwnerStore',
    'NativeThreadHost',
    'ExecutionIdentity',
    'ModelCatalogService',
    'DesktopTaskProof',
    'DesktopGenerationProof',
    'DesktopCredentialProof',
    'NativeRequestHoldProof',
    'GenerationLifecycle',
    'GenerationClosure'
  ]
  const entry = join(scratch, 'production.ts'),
    output = join(scratch, 'production.cjs')
  writeFileSync(
    entry,
    names
      .map((name) => `export * from ${JSON.stringify(mainModuleSource(desktop, name))};`)
      .join('\n')
  )
  await build({
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
  const production = createRequire(import.meta.url)(output)
  fixture = await createEnterpriseNativeChatFixture({
    production,
    root: join(scratch, 'fixture'),
    nativeBinary: binary,
    helperPath: join(desktop, 'resources/enterprise-native/credential-helper.mjs'),
    nodeExecutable: process.execPath,
    codec: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(value),
      decryptString: (value) => value.toString()
    },
    multiTurn: true,
    steerProbe: steer
  })
  const catalog = await fixture.catalog.execute('refresh', { requestId: randomUUID() })
  assert(catalog.ok)
  const selected = await fixture.catalog.execute('select', {
    requestId: randomUUID(),
    modelId: '42',
    policyEpoch: catalog.catalog.policyEpoch,
    catalogVersion: catalog.catalog.catalogVersion,
    capabilityDigest: catalog.catalog.models[0].capabilityDigest
  })
  assert(selected.ok && selected.selection === 'SELECTED')
  const cwd = join(scratch, 'workspace'),
    sharedRoot = join(scratch, 'shared')
  if (workbench) {
    mkdirSync(cwd)
    mkdirSync(sharedRoot)
  }
  const first = { requestId: randomUUID(), text: '联调第一行\n\n第二行' },
    requests = [first]
  let permanent
  for (let round = 1; round <= 3; round++) {
    const request =
      round === 1
        ? first
        : {
            requestId: randomUUID(),
            workflowRequestId: requests.at(-1).requestId,
            text: 'explicit follow-up ' + round
          }
    if (round > 1) requests.push(request)
    const chunks = [],
      started = []
    let activeThreadId
    const options = workbench
      ? {
          context: {
            cwd,
            runtimeWorkspaceRoots: [cwd, sharedRoot],
            clientUserMessageId: request.requestId,
            developerInstructions: 'Main-owned workbench context in isolated verification.',
            approvalSettings: {
              approvalPolicy: 'on-request',
              approvalsReviewer: 'user',
              sandbox: 'workspace-write',
              sandboxPolicy: {
                type: 'workspaceWrite',
                writableRoots: [cwd, sharedRoot],
                networkAccess: false,
                excludeTmpdirEnvVar: false,
                excludeSlashTmp: false
              }
            },
            dynamicTools: [
              {
                type: 'function',
                name: 'fixture_tool',
                description: 'Main fixture',
                inputSchema: { type: 'object' }
              }
            ],
            threadConfig: { mcp_servers: {} },
            onTurnStarted: async (id) => {
              started.push(id)
            }
          },
          requireModelCurrent: async () => {
            await fixture.catalog.requireSelectedModel('42')
          },
          onThreadStarted: async ({ threadId }) => {
            activeThreadId = threadId
            await fixture.service.withWorkbenchHistory(threadId, async (client) => {
              assert.equal((await client.readThread(threadId)).cwd, cwd)
            })
          }
        }
      : undefined
    const operation =
      round === 1
        ? fixture.service.startNativeChat(
            request,
            (chunk) => chunks.push(chunk),
            undefined,
            options
          )
        : fixture.service.continueNativeChat(
            request,
            (chunk) => chunks.push(chunk),
            undefined,
            options
          )
    if (steer && round === 1) {
      try {
        const deadline = Date.now() + 20_000
        let observed
        do {
          observed = await fixture.observe()
          if (started.length && observed.stats.upstreamCalls === 1) break
          await new Promise((done) => setTimeout(done, 20))
        } while (Date.now() < deadline)
        assert.equal(observed.stats.upstreamCalls, 1, 'STEER_ORIGINAL_REQUEST_NOT_ACTIVE')
        const addition = {
          expectedTurnId: started[0],
          clientUserMessageId: randomUUID(),
          input: [{ type: 'text', text: 'Main native steer addition', text_elements: [] }]
        }
        assert.deepEqual(await fixture.service.steerWorkbench(activeThreadId, addition), {
          turnId: started[0]
        })
        await assert.rejects(fixture.service.steerWorkbench(activeThreadId, addition), {
          code: 'steer_result_unknown'
        })
        report.checks.push({ originalTurnSteerAccepted: true, duplicateSteerNotResent: true })
      } finally {
        fixture.releaseSteerResponse()
      }
    }
    const result = await bounded(operation, 'MAIN_CONTINUATION_TIMEOUT', 45_000)
    assert.equal(result.phase, 'COMPLETED', 'ORIGINAL_ACTUAL_TURN_NOT_COMPLETED')
    let observed
    const deadline = Date.now() + 15_000
    do {
      await fixture.service.readNativeChat({ requestId: request.requestId })
      observed = await fixture.observe()
      if (
        observed.closures.length === round &&
        observed.closures.every((entry) => entry.receipt?.state === 'ACCEPTED')
      )
        break
      await new Promise((done) => setTimeout(done, 20))
    } while (Date.now() < deadline)
    assert.equal(observed.closures.length, round)
    assert(observed.closures.every((entry) => entry.receipt?.state === 'ACCEPTED'))
    assert.deepEqual(observed.failures, [])
    assert.equal(observed.ownerCount, 1)
    assert.equal(observed.workflowCount, round)
    assert.equal(observed.distinctFixtureKeys, round)
    assert.equal(observed.stats.upstreamCalls, round + Number(steer))
    assert.equal(observed.stats.nativePosts, round + Number(steer))
    assert.equal(observed.stats.preparationPosts, round)
    assert.equal(observed.stats.issuePosts, round)
    assert.equal(observed.stats.claimPosts, round)
    assert.equal(observed.stats.confirmationPosts, round + Number(steer))
    assert.equal(observed.stats.taskPosts, 1)
    assert.equal(observed.journalContainsKey, false)
    assert.equal(observed.activitySnapshot.activity.nativeTurnId, result.nativeTurnId)
    if (workbench) {
      assert.equal(observed.activityEvidence.profile, 'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2')
      assert.equal(observed.activitySnapshot.profile, 'MAIN_NATIVE_WORKBENCH_SNAPSHOT_V2')
      assert.deepEqual(started, [result.nativeTurnId])
      assert(
        chunks.some((chunk) => chunk.type === 'text-delta'),
        'ORIGINAL_WORKBENCH_TEXT_STREAM_MISSING'
      )
    }
    assert.equal(observed.runtimeQualified, false)
    assert.equal(observed.processGeneration, null)
    const identity = {
      task: observed.serverTaskId,
      thread: observed.nativeThreadId,
      client: result.clientTaskId
    }
    if (permanent) assert.deepEqual(identity, permanent)
    else permanent = identity
    assert.equal(observed.nativePids.length, round)
    for (const pid of observed.nativePids.slice(0, -1))
      assert.equal(alive(pid), false, 'OLD_NATIVE_CACHE_STILL_LIVE')
    report.completedTurns = round
    report.checks.push({
      round,
      samePermanentTaskAndThread: true,
      acceptedClosure: true,
      workbenchContext: workbench,
      distinctKeys: round,
      oldProcessesClosed: true
    })
    const before = structuredClone(observed.stats)
    for (const original of requests)
      await (original.workflowRequestId
        ? fixture.service.continueNativeChat(original)
        : fixture.service.startNativeChat(original))
    assert.deepEqual((await fixture.observe()).stats, before, 'REPLAY_CREATED_EFFECTS')
    ownedPids = observed.nativePids
  }
  await assert.rejects(
    fixture.service.continueNativeChat({
      requestId: randomUUID(),
      workflowRequestId: first.requestId,
      text: 'stale predecessor'
    })
  )
  const final = await fixture.observe()
  report.stats = final.stats
  report.nativeProcessCount = ownedPids.length
  report.checks.push({ readOnlyReplay: true, stalePredecessorRejected: true })
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error))
  if (fixture) {
    const observed = await fixture.observe()
    report.diagnostic = {
      stats: observed.stats,
      fixtureFailures: observed.failures,
      nativeState: observed.nativeState,
      phases: observed.snapshots.map((entry) => entry.phase)
    }
  }
} finally {
  try {
    if (fixture) {
      ownedPids = (await fixture.observe()).nativePids
      await fixture.shutdown()
    }
    for (let attempt = 0; ownedPids.some(alive) && attempt < 100; attempt++)
      await new Promise((done) => setTimeout(done, 20))
    report.resourcesClosed = ownedPids.every((pid) => !alive(pid))
    if (!report.resourcesClosed) report.failures.push('OWNED_NATIVE_PROCESS_STILL_LIVE')
  } catch (error) {
    report.failures.push(error instanceof Error ? error.message : String(error))
  }
  rmSync(scratch, { recursive: true, force: true })
  if (process.env.DASWORK_NATIVE_CONTINUATION_REPORT)
    writeFileSync(
      process.env.DASWORK_NATIVE_CONTINUATION_REPORT,
      JSON.stringify(report, null, 2) + '\n',
      { mode: 0o600 }
    )
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
}
if (report.failures.length || report.completedTurns !== 3 || !report.resourcesClosed)
  process.exitCode = 1
