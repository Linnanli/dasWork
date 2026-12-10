import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import {
  requirePrimaryRuntimeFeedE2eEnvironment,
  runPrimaryRuntimeFeedE2eCommand
} from '../run-primary-runtime-feed-e2e.mjs'
import { writePackagedAppAssetReceipt } from '../packaged-app-assets.mjs'

const appRoot = resolve(import.meta.dirname, '../..')
const packageJsonPath = resolve(appRoot, 'package.json')
const playwrightConfigPath = resolve(appRoot, 'playwright.config.ts')
const e2ePath = resolve(appRoot, 'tests/e2e/primary-runtime-feed.e2e.ts')
const r07SupportPath = resolve(appRoot, 'tests/e2e/support/r07Presentation.ts')
const r07PreviewCapturePath = resolve(appRoot, 'tests/e2e/support/r07PreviewCapture.ts')
const runnerPath = resolve(appRoot, 'scripts/run-primary-runtime-feed-e2e.mjs')
const packagedRunnerPath = resolve(appRoot, 'scripts/run-primary-runtime-packaged-feed-e2e.mjs')
const officeSmokePath = resolve(appRoot, 'scripts/run-office-runtime-smoke.mjs')

test('signed Feed E2E requires an explicit real-Runtime opt-in', () => {
  assert.throws(
    () => requirePrimaryRuntimeFeedE2eEnvironment({}),
    /DASWORK_PRIMARY_RUNTIME_FEED_E2E=1/u
  )
  assert.doesNotThrow(() =>
    requirePrimaryRuntimeFeedE2eEnvironment({ DASWORK_PRIMARY_RUNTIME_FEED_E2E: '1' })
  )
})

test('Feed E2E commands inherit the host PATH and reject an app-server stand-in', async () => {
  const checkEnvironment = [
    'const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path")',
    'if (!pathKey || !process.env[pathKey] || process.env.CODEX_APP_SERVER_BIN) process.exit(1)'
  ].join('; ')
  assert.equal(await runPrimaryRuntimeFeedE2eCommand(process.execPath, ['-e', checkEnvironment]), 0)
  assert.equal(
    await runPrimaryRuntimeFeedE2eCommand(process.execPath, ['-e', checkEnvironment], {
      ...process.env,
      CODEX_APP_SERVER_BIN: 'test-stand-in'
    }),
    0
  )
})

test('deployed installer E2E takes the target ZIP from final CI provenance', async () => {
  const root = await mkdtemp(join(tmpdir(), 'daswork-deployed-runtime-evidence-'))
  try {
    const path = join(root, 'provenance.json')
    const evidence = {
      schemaVersion: 'daswork-primary-runtime-provenance.v1',
      releaseClass: 'engineering-final-candidate',
      target: `${process.platform}-${process.arch}`,
      archiveSha256: 'a'.repeat(64),
      workflowRun: { id: '1234' }
    }
    const options = {
      encoding: 'utf8',
      env: {
        ...process.env,
        DASWORK_PRIMARY_RUNTIME_FEED_E2E: '1',
        DASWORK_PRIMARY_RUNTIME_PACKAGED_ASSET_RECEIPT: ''
      }
    }
    await writeFile(path, JSON.stringify({ ...evidence, target: 'other-target' }))
    const mismatch = spawnSync(process.execPath, [packagedRunnerPath, '--deployed', path], options)
    assert.equal(mismatch.status, 1)
    assert.match(mismatch.stderr, /Expected final CI provenance/u)

    await writeFile(path, JSON.stringify(evidence))
    const accepted = spawnSync(process.execPath, [packagedRunnerPath, '--deployed', path], options)
    assert.equal(accepted.status, 1)
    assert.match(accepted.stderr, /requires an independent asset receipt path/u)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('signed Feed E2E stays outside fixture tests and runs only through its dedicated runner', async () => {
  const [
    packageJsonSource,
    playwrightConfig,
    e2eSource,
    r07SupportSource,
    r07PreviewCaptureSource,
    runnerSource,
    packagedRunnerSource,
    officeSmokeSource
  ] = await Promise.all([
    readFile(packageJsonPath, 'utf8'),
    readFile(playwrightConfigPath, 'utf8'),
    readFile(e2ePath, 'utf8'),
    readFile(r07SupportPath, 'utf8'),
    readFile(r07PreviewCapturePath, 'utf8'),
    readFile(runnerPath, 'utf8'),
    readFile(packagedRunnerPath, 'utf8'),
    readFile(officeSmokePath, 'utf8')
  ])
  const packageJson = JSON.parse(packageJsonSource)

  assert.equal(
    packageJson.scripts['test:e2e:primary-runtime-feed'],
    'node scripts/run-primary-runtime-feed-e2e.mjs'
  )
  assert.equal(
    packageJson.scripts['test:e2e:primary-runtime-feed:packaged'],
    'node scripts/run-primary-runtime-packaged-feed-e2e.mjs'
  )
  assert.equal(
    packageJson.scripts['smoke:office-runtime'],
    'node scripts/run-office-runtime-smoke.mjs'
  )
  assert.match(playwrightConfig, /DASWORK_PRIMARY_RUNTIME_FEED_E2E/u)
  assert.match(playwrightConfig, /primary-runtime-feed\.e2e\.ts/u)
  assert.match(runnerSource, /startPrimaryRuntimeFeed/u)
  assert.match(runnerSource, /primaryRuntimeFeedChildEnvironment/u)
  assert.doesNotMatch(runnerSource, /DASWORK_PRIMARY_RUNTIME_ROOT/u)
  assert.doesNotMatch(runnerSource, /DASWORK_PRIMARY_RUNTIME_ARCHIVE_URL/u)
  assert.match(packagedRunnerSource, /packagedProductConfigFromEnvironment/u)
  assert.match(packagedRunnerSource, /DASWORK_PRIMARY_RUNTIME_PACKAGED_E2E_LOCAL_CA_PATH/u)
  assert.doesNotMatch(packagedRunnerSource, /engineeringTestLocalCaPath/u)
  assert.match(packagedRunnerSource, /build:unpack/u)
  assert.match(packagedRunnerSource, /DASWORK_PRIMARY_RUNTIME_PACKAGED_APP_EXECUTABLE/u)
  assert.match(packagedRunnerSource, /DASWORK_PRIMARY_RUNTIME_PACKAGED_ASSET_RECEIPT/u)
  assert.match(packagedRunnerSource, /writePackagedAppAssetReceipt/u)
  assert.doesNotMatch(packagedRunnerSource, /DASWORK_PRIMARY_RUNTIME_ROOT/u)
  assert.doesNotMatch(packagedRunnerSource, /DASWORK_PRIMARY_RUNTIME_ARCHIVE_URL/u)
  assert.doesNotMatch(e2eSource, /createRuntimeFixture/u)
  assert.doesNotMatch(e2eSource, /DASWORK_PRIMARY_RUNTIME_ROOT/u)
  assert.doesNotMatch(e2eSource, /test\.skip/u)
  assert.match(e2eSource, /AT-E2E-01/u)
  assert.match(e2eSource, /load_workspace_dependencies/u)
  assert.doesNotMatch(e2eSource, /@oai\/artifact-tool/u)
  assert.doesNotMatch(e2eSource, /import pptxgen/u)
  assert.doesNotMatch(e2eSource, /build_deck_pptxgenjs\.js/u)
  assert.doesNotMatch(e2eSource, /layout_lint\.py/u)
  assert.doesNotMatch(e2eSource, /render_slides\.py/u)
  assert.match(e2eSource, /runtimeOfficeCommandResponse/u)
  assert.match(e2eSource, /verifyR07Presentation/u)
  assert.match(e2eSource, /verifyR07RenderedSlides/u)
  assert.match(e2eSource, /writeDisplayedR07PreviewSlides/u)
  assert.match(r07PreviewCaptureSource, /iframe\.presentation-html-frame/u)
  assert.match(r07PreviewCaptureSource, /captureR07PreviewSlides/u)
  assert.match(e2eSource, /openR07PresentationInWorkspace/u)
  assert.match(e2eSource, /cwd: workspace\.root/u)
  assert.match(e2eSource, /args: \[appRoot\]/u)
  assert.match(e2eSource, /launchTimeoutMs: 90_000/u)
  assert.match(e2eSource, /contactSheetFile/u)
  assert.doesNotMatch(e2eSource, /runtimePresentationCommandResponse/u)
  assert.match(e2eSource, /getSkillContents/u)
  assert.match(e2eSource, /runtimeOfficeSkillContractFromContents/u)
  assert.match(e2eSource, /runtimeOfficeSkillSuffix/u)
  const skillLookupStart = e2eSource.indexOf('async function expectRuntimeOfficeSkill')
  const skillLookupEnd = e2eSource.indexOf('function runtimeOfficeCommandResponse')
  assert.ok(skillLookupStart >= 0 && skillLookupEnd > skillLookupStart)
  const skillLookupSource = e2eSource.slice(skillLookupStart, skillLookupEnd)
  assert.match(skillLookupSource, /page\.evaluate\(async \(skillSuffix\) =>/u)
  assert.match(skillLookupSource, /\.endsWith\(skillSuffix\)/u)
  assert.ok(skillLookupSource.includes('}, runtimeOfficeSkillSuffix)'))
  assert.doesNotMatch(skillLookupSource, /\.endsWith\(runtimeOfficeSkillSuffix\)/u)
  assert.match(e2eSource, /instructionsSha256/u)
  assert.match(e2eSource, /DASWORK_APP_TOOLS_LIVE_TRACE_REPORT/u)
  assert.match(e2eSource, /DASWORK_R07_VISUAL_ARTIFACT_DIRECTORY/u)
  assert.match(e2eSource, /exportR07VisualArtifacts/u)
  assert.match(e2eSource, /r07-preview-render-receipt\.json/u)
  assert.match(e2eSource, /parseR07AppServerTrace/u)
  assert.match(e2eSource, /workspace\.artifacts\.onEvent/u)
  assert.match(e2eSource, /workspace\.artifacts\.readBinary/u)
  assert.match(e2eSource, /workspacePresentationSha256/u)
  assert.match(e2eSource, /expect\(binary\.content\.generation\)\.toBeGreaterThan\(0\)/u)
  assert.match(e2eSource, /triggerArtifactPreviewChangeRoundTrip/u)
  assert.match(e2eSource, /utimes\(path, now, now\)/u)
  assert.doesNotMatch(
    e2eSource,
    /writeFile\(presentationPath,\s*await readFile\(presentationPath\)\)/u
  )
  assert.match(e2eSource, /data-workspace-tab-id/u)
  assert.match(e2eSource, /daswork-primary-runtime-r07-live-trace\.v2/u)
  assert.match(e2eSource, /createR07EvidenceRecorder/u)
  assert.match(e2eSource, /evidenceRecorder\.observe\('loader'\)/u)
  assert.match(e2eSource, /evidenceRecorder\.observe\('command'\)/u)
  assert.match(e2eSource, /evidenceRecorder\.observe\('artifact'\)/u)
  assert.match(e2eSource, /evidenceRecorder\.observe\('preview'\)/u)
  assert.match(e2eSource, /appServerLogIndex/u)
  assert.match(e2eSource, /scripted-external-model/u)
  assert.match(e2eSource, /doesNotProve: 'live-model-skill-compliance'/u)
  const liveTraceWriterStart = e2eSource.indexOf('async function writeR07LiveTraceReport')
  const liveTraceWriterEnd = e2eSource.indexOf('function parseR07AppServerTrace')
  assert.ok(liveTraceWriterStart >= 0 && liveTraceWriterEnd > liveTraceWriterStart)
  assert.doesNotMatch(
    e2eSource.slice(liveTraceWriterStart, liveTraceWriterEnd),
    /sequence:\s*[1-4]\b/u
  )
  assert.match(e2eSource, /renderQaReceipt/u)
  assert.match(
    e2eSource,
    /renderReportSha256\s*=\s*sha256Text\(JSON\.stringify\(input\.renderQaReceipt\)\)/u
  )
  assert.match(r07SupportSource, /daswork-r07-render-qa\.v1/u)
  assert.match(r07SupportSource, /nonWhiteRatio/u)
  assert.match(r07SupportSource, /colorBucketCount/u)
  assert.doesNotMatch(e2eSource, /nonWhiteRatio:\s*0\.2/u)
  assert.doesNotMatch(e2eSource, /colorBucketCount:\s*24/u)
  assert.match(e2eSource, /sha256/u)
  assert.match(e2eSource, /electron-host-preview/u)
  assert.doesNotMatch(e2eSource, /join\(process\.env\.CODEX_HOME/u)
  assert.doesNotMatch(e2eSource, /readFileSync\(join\(skillRoot, 'SKILL\.md'\)/u)
  assert.match(e2eSource, /DASWORK_PRIMARY_RUNTIME_PACKAGED_APP_EXECUTABLE/u)
  assert.doesNotMatch(e2eSource, /Buffer\.from\(source, 'utf8'\)\.toString\('base64'\)/u)
  assert.match(e2eSource, /dependencies\.officecli/u)
  assert.match(e2eSource, /process\.platform === 'win32'/u)
  assert.doesNotMatch(e2eSource, /PPTX_RUNTIME_SOFFICE_USER_INSTALLATION/u)
  assert.match(e2eSource, /-env:UserInstallation=/u)
  assert.match(e2eSource, /runtimeDocumentSmokeCommands/u)
  const sandboxStart = e2eSource.indexOf("test('AT-RT-LIBREOFFICE-SANDBOX")
  const sandboxEnd = e2eSource.indexOf('if (p3bSampleOutput)')
  assert.ok(sandboxStart >= 0 && sandboxEnd > sandboxStart)
  const sandboxSource = e2eSource.slice(sandboxStart, sandboxEnd)
  assert.match(
    sandboxSource,
    /expectPrimaryRuntimeReady\(page, logs\)[\s\S]*readNativeRuntimeSelection\(cacheRoot\)[\s\S]*openRuntimeToolConversation\(page, projectName\)[\s\S]*Convert the three workspace documents/u
  )
  assert.match(sandboxSource, /nativeCommandContinuation/u)
  assert.match(sandboxSource, /type: 'workspaceWrite', networkAccess: false/u)
  assert.doesNotMatch(sandboxSource, /sandbox_permissions|require_escalated/u)
  assert.match(e2eSource, /officecli:created:6/u)
  assert.match(e2eSource, /officecli-svg/u)
  assert.match(officeSmokeSource, /run-primary-runtime-feed-e2e\.mjs/u)
  assert.doesNotMatch(officeSmokeSource, /DASWORK_PRIMARY_RUNTIME_ROOT/u)
  assert.doesNotMatch(officeSmokeSource, /spawnSync/u)
})

test('packaged asset receipts bind a sorted real file tree', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'daswork-packaged-assets-'))
  const root = join(directory, 'app')
  const output = join(directory, 'receipt.json')
  try {
    await mkdir(join(root, 'resources'), { recursive: true })
    await writeFile(join(root, 'desktop-app'), 'binary')
    await writeFile(join(root, 'resources', 'app.asar'), 'application')
    const first = await writePackagedAppAssetReceipt({ root, output })
    assert.equal(first.entryCount, 3)
    assert.equal(first.fileCount, 2)
    assert.match(first.assetSha256, /^[a-f0-9]{64}$/u)

    await writeFile(join(root, 'resources', 'app.asar'), 'changed application')
    const second = await writePackagedAppAssetReceipt({ root, output })
    assert.notEqual(second.assetSha256, first.assetSha256)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
