import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { binaryPath, bounded, filesBelow } from './verify-native-provider-key-refresh.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable real-native conformance verifier. */
const here = fileURLToPath(import.meta.url),
  desktopRoot = resolve(dirname(here), '..')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"

/** Exercises the production runtime/helper and pinned app-server. No turn or Provider request is started. */
export async function verifyNativeDiagnosticRuntime() {
  assert.notEqual(process.platform, 'win32', 'POSIX executable ownership fixture required')
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-diagnostic-native-'))
  const report = {
    schemaVersion: 1,
    stage: 'NATIVE_DIAGNOSTIC_RUNTIME_REAL_BOOTSTRAP',
    generatedAt: new Date().toISOString(),
    status: 'FAILED',
    checks: [],
    failures: [],
    runtimeQualified: false,
    productionQualified: false,
    fullSuiteExecuted: false,
    nativeModelTurns: 0,
    paidProviderCalls: 0,
    paidProviderCostCny: '0.00',
    limitations: [
      'Bootstrap and RAM bearer channel only; no model turn, suite result, Java/LiteLLM, enterprise license, budget or real supplier billing is qualified.',
      'Diagnostic identities and Key are isolated fixtures. Wrapper PIDs are fixture ownership observations, not independent OS/device attestation.'
    ]
  }
  let runtime,
    stage = 'BUILD'
  const material = Buffer.from(`sk-diagnostic-${randomUUID()}`)
  const pids = join(scratch, 'pids'),
    root = join(scratch, 'user-data')
  writeFileSync(pids, '', { mode: 0o600 })
  mkdirSync(root, { mode: 0o700 })
  const owned = () => readFileSync(pids, 'utf8').trim().split('\n').filter(Boolean).map(Number)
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
    const bundle = join(scratch, 'runtime.mjs')
    await build({
      entryPoints: [join(desktopRoot, 'src/main/taskExecution/NativeDiagnosticRuntime.ts')],
      outfile: bundle,
      platform: 'node',
      format: 'esm',
      bundle: true,
      logLevel: 'silent',
      banner: {
        js: "import {createRequire as fixtureCreateRequire} from 'node:module'; const require=fixtureCreateRequire(import.meta.url);"
      }
    })
    stage = 'IMPORT'
    const { NativeDiagnosticRuntime } = await import(pathToFileURL(bundle).href)
    stage = 'PINNED_EXECUTABLE'
    const native = binaryPath(),
      helper = join(desktopRoot, 'resources/enterprise-native/credential-helper.mjs')
    report.nativeBinarySha256 = sha(readFileSync(native))
    report.helperSha256 = sha(readFileSync(helper))
    const wrapper = join(scratch, 'native-app-server')
    writeFileSync(
      wrapper,
      `#!/bin/sh\nprintf '%s\\n' "$$" >> ${quote(pids)}\nif [ "$1" = '--version' ]; then exec ${quote(native)} --version; fi\nexec ${quote(native)} app-server "$@"\n`,
      { mode: 0o700 }
    )
    const now = Date.now(),
      operationId = randomUUID(),
      checkId = randomUUID(),
      fingerprint = sha(material)
    const config = {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId,
      checkId,
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: randomUUID(),
      subjectId: '42',
      sessionRef: randomUUID(),
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: fingerprint,
      serviceId: 'fixture',
      gatewayId: 'fixture-gateway',
      inferenceBaseUrl: 'https://diagnostic.fixture.invalid/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 59_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    }
    const delivery = {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
      operationId,
      checkId,
      fingerprint,
      state: 'AVAILABLE',
      expiresAt: new Date(now + 24_000).toISOString(),
      nativeExpiresAt: new Date(now + 120_000).toISOString()
    }
    stage = 'REAL_THREAD_START'
    runtime = await bounded(
      NativeDiagnosticRuntime.start(
        root,
        { helperPath: helper, nodeExecutable: process.execPath },
        { PATH: process.env.PATH, TMPDIR: scratch, CODEX_APP_SERVER_BIN: wrapper },
        { config, delivery, signal: new AbortController().signal, requireCurrent: () => undefined }
      ),
      stage,
      25_000
    )
    assert.match(runtime.id, /^[A-Za-z0-9._:-]{1,128}$/)
    report.checks.push('PINNED_APP_SERVER_INITIALIZE_AND_ACTUAL_THREAD_START')
    stage = 'PRIVATE_MATERIAL'
    await runtime.consume(
      {
        schemaVersion: 1,
        operationId,
        fingerprint,
        expiresAt: delivery.nativeExpiresAt,
        executionAuthorized: false
      },
      material,
      new AbortController().signal
    )
    // Main does not export launch environment. Inspect the isolated directory rather than requesting a turn.
    const files = filesBelow(root)
    for (const file of files)
      assert(!readFileSync(file).includes(material), 'KEY_PERSISTED_IN_RUNTIME_FILES')
    report.checks.push(
      'ORIGINAL_KEY_CONSUMED_WITHOUT_TASK_IDENTITY',
      'NO_KEY_BYTES_IN_PRIVATE_RUNTIME_FILES'
    )
    stage = 'CLOSE'
    await bounded(runtime.close(), stage, 10_000)
    stage = 'PROCESS_EXIT'
    for (let attempt = 0; attempt < 40 && owned().some(alive); attempt++)
      await new Promise((done) => setTimeout(done, 50))
    assert(
      owned().length >= 2 && owned().every((pid) => !alive(pid)),
      'OWNED_NATIVE_PROCESS_REMAINED'
    )
    report.checks.push('OWNED_PROCESS_CLOSED')
    stage = 'ORIGINAL_REPLAY_REJECT'
    await assert.rejects(
      NativeDiagnosticRuntime.start(root, { helperPath: helper }, process.env, {
        config,
        delivery,
        signal: new AbortController().signal,
        requireCurrent: () => undefined
      })
    )
    report.checks.push('ORIGINAL_DIRECTORY_CANNOT_RESTART_OR_REPLAY')
    report.status = 'PASSED'
  } catch {
    report.failures.push(stage)
  } finally {
    await runtime?.close().catch(() => undefined)
    // Only PIDs recorded by this fixture wrapper are eligible for fallback termination.
    for (const pid of owned())
      if (alive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* already closed */
        }
      }
    material.fill(0)
    rmSync(scratch, { recursive: true, force: true })
  }
  return report
}

if (resolve(process.argv[1] ?? '') === here) {
  const report = await verifyNativeDiagnosticRuntime()
  if (process.argv[2])
    writeFileSync(resolve(process.argv[2]), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  console.log(
    JSON.stringify({
      status: report.status,
      checks: report.checks,
      failures: report.failures,
      paidProviderCalls: 0
    })
  )
  if (report.status !== 'PASSED') process.exitCode = 1
}
