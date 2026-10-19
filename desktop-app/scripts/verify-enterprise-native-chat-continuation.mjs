import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  scratch = mkdtempSync(join(tmpdir(), 'daswork-main-native-continuation-')),
  report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: 'production-main-taskservice-identity-journal-native-three-workflow-local-authority',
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
  const binary = binaryPath()
  report.runtimeVersion = execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
  report.nativeBinarySha256 = createHash('sha256').update(readFileSync(binary)).digest('hex')
  const names = [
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
  const entry = join(scratch, 'production.ts'),
    output = join(scratch, 'production.cjs')
  writeFileSync(
    entry,
    names
      .map(
        (name) =>
          `export * from ${JSON.stringify(join(desktop, 'src/main/enterprise', name + '.ts'))};`
      )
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
    multiTurn: true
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
    const result = await bounded(
      round === 1
        ? fixture.service.startNativeChat(request)
        : fixture.service.continueNativeChat(request),
      'MAIN_CONTINUATION_TIMEOUT',
      45_000
    )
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
    assert.equal(observed.stats.upstreamCalls, round)
    assert.equal(observed.stats.nativePosts, round)
    assert.equal(observed.stats.preparationPosts, round)
    assert.equal(observed.stats.issuePosts, round)
    assert.equal(observed.stats.claimPosts, round)
    assert.equal(observed.stats.confirmationPosts, round)
    assert.equal(observed.stats.taskPosts, 1)
    assert.equal(observed.journalContainsKey, false)
    assert.equal(observed.activitySnapshot.activity.nativeTurnId, result.nativeTurnId)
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
