import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

const executeFile = promisify(execFile)
const appRoot = resolve(import.meta.dirname, '../..')
const packageJsonPath = resolve(appRoot, 'package.json')
const runnerPath = resolve(appRoot, 'scripts/run-primary-runtime-calibration-feed-e2e.mjs')
const e2ePath = resolve(appRoot, 'tests/e2e/primary-runtime-feed.e2e.ts')
const tlsPolicyPath = resolve(appRoot, 'src/main/primaryRuntime/PrimaryRuntimeTlsPolicy.ts')

test('P3b calibration feed runner is local-only, P1a-bound, and cannot use a test app-server', async () => {
  const [packageJsonSource, runnerSource, e2eSource, tlsPolicySource, tlsFixtureSource] =
    await Promise.all([
      readFile(packageJsonPath, 'utf8'),
      readFile(runnerPath, 'utf8'),
      readFile(e2ePath, 'utf8'),
      readFile(tlsPolicyPath, 'utf8'),
      readFile(resolve(appRoot, 'scripts/lib/primary-runtime-local-tls.mjs'), 'utf8')
    ])
  const packageJson = JSON.parse(packageJsonSource)

  assert.equal(
    packageJson.scripts['test:e2e:primary-runtime-calibration-feed'],
    'node scripts/run-primary-runtime-calibration-feed-e2e.mjs'
  )
  await assert.rejects(
    () => executeFile(process.execPath, [runnerPath], { cwd: appRoot }),
    /Expected --target/u
  )
  assert.match(runnerSource, /allowCalibrationCandidate: true/u)
  assert.match(runnerSource, /createP1aCalibrationFeedFixture/u)
  assert.match(runnerSource, /P3b Main-overlap feed target .*native runner/u)
  assert.match(runnerSource, /tests\/e2e\/primary-runtime-feed\.e2e\.ts/u)
  assert.match(runnerSource, /DASWORK_PRIMARY_RUNTIME_E2E_BUILD_READY/u)
  assert.match(runnerSource, /node_modules\/@playwright\/test\/cli\.js/u)
  assert.match(runnerSource, /node_modules\/typescript\/bin\/tsc/u)
  assert.match(runnerSource, /node_modules\/electron-vite\/bin\/electron-vite\.js/u)
  assert.doesNotMatch(runnerSource, /npm\.cmd|npx\.cmd/u)
  assert.match(runnerSource, /P3b prebuilt desktop output is missing/u)
  assert.match(runnerSource, /out\/main\/index\.js/u)
  assert.match(runnerSource, /out\/preload\/index\.js/u)
  assert.match(runnerSource, /out\/renderer\/index\.html/u)
  assert.match(runnerSource, /delete env\.CODEX_APP_SERVER_BIN/u)
  assert.match(runnerSource, /function withPinnedCodexCliOnPath/u)
  assert.match(runnerSource, /process\.platform === 'win32' \? 'Path' : 'PATH'/u)
  assert.match(runnerSource, /join\(appRoot, 'node_modules', '\.bin'\)/u)
  assert.match(runnerSource, /key\.toUpperCase\(\) !== 'PATH'/u)
  assert.match(tlsFixtureSource, /extendedKeyUsage=serverAuth/u)
  assert.match(tlsFixtureSource, /basicConstraints=critical,CA:TRUE/u)
  assert.match(tlsFixtureSource, /basicConstraints=critical,CA:FALSE/u)
  assert.match(tlsFixtureSource, /subjectAltName=IP:127\.0\.0\.1/u)
  assert.match(tlsFixtureSource, /'-CAcreateserial'/u)
  assert.match(tlsFixtureSource, /'-extensions',\s*'v3_leaf'/u)
  assert.match(tlsFixtureSource, /'verify',\s*'-x509_strict',\s*'-CAfile'/u)
  assert.match(tlsFixtureSource, /'-purpose',\s*'sslserver'/u)
  assert.match(tlsFixtureSource, /'-verify_ip',\s*'127\.0\.0\.1'/u)
  assert.match(tlsFixtureSource, /subjectKeyIdentifier=hash/u)
  assert.match(tlsFixtureSource, /authorityKeyIdentifier=keyid:always,issuer:always/u)
  assert.doesNotMatch(runnerSource, /NODE_TLS_REJECT_UNAUTHORIZED/u)
  assert.doesNotMatch(runnerSource, /DASWORK_PRIMARY_RUNTIME_ROOT/u)
  assert.doesNotMatch(runnerSource, /DASWORK_PRIMARY_RUNTIME_ARCHIVE_URL/u)
  assert.match(runnerSource, /DASWORK_PRIMARY_RUNTIME_P3B_SAMPLE_OUTPUT/u)
  assert.match(runnerSource, /p3b-main-overlap-sample-\$\{sampleIndex\}\.json/u)
  assert.match(runnerSource, /daswork-primary-runtime-main-overlap-performance\.v1/u)
  assert.match(runnerSource, /'AT-P3B-MAIN-OVERLAP'/u)
  assert.match(runnerSource, /'AT-E2E-01\/OFFICECLI-RUNTIME'/u)
  assert.ok(
    runnerSource.indexOf("'AT-E2E-01/OFFICECLI-RUNTIME'") <
      runnerSource.indexOf("'AT-P3B-MAIN-OVERLAP'")
  )
  assert.match(
    runnerSource,
    /if \(overlapStatus === 0\) await writeReceipt\(options\.output, fixture, samplePaths\)\s+process\.exitCode = previewStatus \|\| overlapStatus/u
  )
  assert.match(e2eSource, /AT-P3B-MAIN-OVERLAP/u)
  assert.match(e2eSource, /startMainDiskProbe/u)
  assert.match(e2eSource, /stopMainDiskProbe/u)
  assert.match(e2eSource, /process\.getBuiltinModule\(\s*'node:perf_hooks'/u)
  assert.match(e2eSource, /process\.getBuiltinModule\(\s*'node:fs\/promises'/u)
  assert.doesNotMatch(e2eSource, /Function\('return require'\)|requireFromMain/u)
  assert.match(e2eSource, /minimumAvailableDiskBytes/u)
  assert.match(e2eSource, /requirePositiveDuration/u)
  assert.doesNotMatch(e2eSource, /function positiveDuration/u)
  assert.doesNotMatch(e2eSource, /test\.skip/u)
  assert.match(e2eSource, /const primaryRuntimeE2eTimeoutMs = 600_000/u)
  assert.match(e2eSource, /test\.setTimeout\(primaryRuntimeE2eTimeoutMs\)/u)
  assert.match(e2eSource, /const primaryRuntimeReadinessTimeoutMs = 300_000/u)
  assert.match(e2eSource, /args: \[appRoot\]/u)
  assert.match(e2eSource, /await expectPrimaryRuntimeReady\(page(?:, logs)?\)/u)
  assert.match(e2eSource, /\{ timeout: primaryRuntimeReadinessTimeoutMs \}/u)
  assert.match(e2eSource, /Primary Runtime did not become ready/u)
  assert.match(e2eSource, /Diagnostic retry status/u)
  assert.match(e2eSource, /safePrimaryRuntimeDiagnosticLogs/u)
  assert.match(e2eSource, /\[bundled-plugins\]/u)
  assert.match(e2eSource, /\^\(\?:ready\|failed\)\$/u)
  assert.match(e2eSource, /post-install plugin synchronization failed/u)
  assert.match(e2eSource, /sandbox_permissions: 'require_escalated'/u)
  assert.match(e2eSource, /const execution = \{\s*workdir: workspace\.root/u)
  assert.match(
    e2eSource,
    /execCommandResponse\('response-runtime-command', runtimeCommandCallId, \{\s*\.\.\.execution,\s*cmd: command/u
  )
  assert.match(
    e2eSource,
    /shellCommandResponse\('response-runtime-command', runtimeCommandCallId, \{\s*\.\.\.execution,\s*command,/u
  )
  assert.match(e2eSource, /runtimeOfficeCommandSource/u)
  assert.match(e2eSource, /OFFICECLI_SKIP_UPDATE/u)
  assert.doesNotMatch(e2eSource, /data:text\/javascript;base64/u)
  assert.match(e2eSource, /process\.platform === 'win32'[\s\S]*?powerShellInvocation\(args\)/u)
  assert.match(e2eSource, /dependencies\.officecli/u)
  assert.doesNotMatch(e2eSource, /invalid `,;` separators/u)
  assert.match(e2eSource, /parseWorkspaceDependencies/u)
  assert.match(e2eSource, /readInstructionPath\(value, 'OfficeCLI', false\)/u)
  assert.match(e2eSource, /OfficeCLI:/u)
  assert.doesNotMatch(e2eSource, /dependencies\.soffice|dependencies\.pdftoppm/u)
  assert.match(e2eSource, /renderer approval surface/u)
  assert.match(e2eSource, /await expect\(approvalPanel\)\.toContainText\('是否允许执行以下命令？'/u)
  assert.match(e2eSource, /\{ timeout: 120_000 \}/u)
  assert.match(e2eSource, /runtimeSuccessMessage/u)
  assert.match(e2eSource, /\.filter\(\{\s*hasText:/u)
  assert.match(e2eSource, /toHaveCount\(1, \{ timeout: 120_000 \}\)/u)
  assert.match(e2eSource, /retain earlier tool outputs as context/u)
  assert.match(
    e2eSource,
    /functionCallOutputCount\(providerBodies, loaderCallId\)\)\.toBeGreaterThanOrEqual\(1\)/u
  )
  assert.match(e2eSource, /runtimeCommandOutput/u)
  assert.match(e2eSource, /expect\(runtimeCommandOutput\)\.toBeTruthy\(\)/u)
  assert.match(
    e2eSource,
    /dynamicFunctionCallResponse\(`response-\$\{nextCallId\}`, nextCallId, 'write_stdin', \{\s*session_id: Number\(sessionId\),\s*chars: ''/u
  )
  assert.match(e2eSource, /'The native Runtime command has exited\.'/u)
  assert.match(e2eSource, /officecli:created:6/u)
  assert.match(e2eSource, /runPrimaryRuntimeUpdate\(\{ version: 1 \}\)/u)
  assert.match(e2eSource, /serializeDiagnosticData/u)
  assert.match(
    e2eSource,
    /window\.desktopApp\.plugins\.getPrimaryRuntimeStatus\(\{ version: 1 \}\)/u
  )
  assert.match(
    await readFile(resolve(appRoot, 'src/main/index.ts'), 'utf8'),
    /void bundledPluginReconciler\.run\('startup'\)\s*if \(primaryRuntimeReleaseProvider\) void primaryRuntimeUpdates\?\.start\(\)/u
  )
  assert.match(tlsPolicySource, /ca: input\.ca/u)
  assert.match(tlsPolicySource, /rejectUnauthorized: true/u)
  assert.match(tlsPolicySource, /local test CA may only contact its configured loopback feed/u)
  assert.doesNotMatch(tlsPolicySource, /NODE_TLS_REJECT_UNAUTHORIZED/u)
})
