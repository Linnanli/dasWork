#!/usr/bin/env node
/* eslint-disable @typescript-eslint/explicit-function-return-type -- The runner's options and receipts are covered by its Node contract test. */

import { spawn } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { copyFile, link, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'

import { createPrimaryRuntimeLocalTls } from './lib/primary-runtime-local-tls.mjs'
import { runPackagedPrimaryRuntimeFeedE2e } from './run-primary-runtime-packaged-feed-e2e.mjs'

import { signFeedMetadata } from '../../services/primary-runtime-feed/src/repository.mjs'

import {
  primaryRuntimeFeedChildEnvironment,
  resolvePrimaryRuntimeFeedDevelopmentConfiguration,
  startPrimaryRuntimeFeed
} from './dev-with-primary-runtime-feed.mjs'

const appRoot = resolve(import.meta.dirname, '..')
const channel = 'p3b-calibration'
const options = parseOptions(process.argv.slice(2))

const root = await mkdtemp(join(tmpdir(), 'daswork-primary-runtime-p3b-feed-'))
let server
try {
  const fixture = await createP1aCalibrationFeedFixture(root, options)
  const configuration = resolvePrimaryRuntimeFeedDevelopmentConfiguration({
    ...process.env,
    DASWORK_PRIMARY_RUNTIME_FEED_REPOSITORY_ROOT: fixture.repositoryRoot,
    DASWORK_PRIMARY_RUNTIME_FEED_STAGED_ROOT: fixture.stagedRoot,
    DASWORK_PRIMARY_RUNTIME_FEED_TLS_KEY: fixture.tls.keyPath,
    DASWORK_PRIMARY_RUNTIME_FEED_TLS_CERT: fixture.tls.certPath,
    DASWORK_PRIMARY_RUNTIME_FEED_TLS_CA: fixture.tls.caPath,
    DASWORK_PRIMARY_RUNTIME_MANIFEST_PUBLIC_KEYS_JSON: fixture.manifestPublicKeys,
    DASWORK_PRIMARY_RUNTIME_MANIFEST_CHANNEL: channel,
    DASWORK_PRIMARY_RUNTIME_FEED_HOST: fixture.host,
    DASWORK_PRIMARY_RUNTIME_FEED_PORT: String(fixture.port)
  })
  server = await startPrimaryRuntimeFeed(configuration, { allowCalibrationCandidate: true })
  const environment = withPinnedCodexCliOnPath(
    primaryRuntimeFeedChildEnvironment(configuration, {
      ...process.env,
      DASWORK_PRIMARY_RUNTIME_FEED_E2E: '1',
      DASWORK_PRIMARY_RUNTIME_MANIFEST_LOCAL_TEST_CA_PATH: fixture.tls.caPath
    })
  )
  if (options.packaged) {
    const reportRoot = join(options.output, options.target, fixture.archiveSha256)
    process.exitCode = await runPackagedPrimaryRuntimeFeedE2e(
      configuration,
      {
        ...environment,
        DASWORK_APP_TOOLS_LIVE_TRACE_REPORT: join(reportRoot, 'live-tools.json'),
        DASWORK_R07_VISUAL_ARTIFACT_DIRECTORY: join(reportRoot, 'preview'),
        DASWORK_PRIMARY_RUNTIME_NATIVE_EXPECTED_SHA256: fixture.archiveSha256,
        DASWORK_PRIMARY_RUNTIME_NATIVE_INSTALL_REPORT: join(reportRoot, 'cold-install.json'),
        ...(fixture.upgradeControlPath
          ? {
              DASWORK_PRIMARY_RUNTIME_NATIVE_UPGRADE_CONTROL: fixture.upgradeControlPath,
              DASWORK_PRIMARY_RUNTIME_NATIVE_UPGRADE_REPORT: join(
                reportRoot,
                'upgrade-rollback.json'
              )
            }
          : {}),
        ...libreOfficeEnvironment(options, fixture)
      },
      {
        assetReceiptPath: join(reportRoot, 'packaged-app-assets.json'),
        useInstallerMedia: process.env.GITHUB_ACTIONS === 'true'
      }
    )
  } else {
    const buildStatus = await ensureDesktopBuild(environment)
    if (buildStatus !== 0) process.exitCode = buildStatus
    else if (options.libreOfficeSourceReport) {
      process.exitCode = await runLibreOfficeSandbox(options, fixture, environment)
    } else {
      // Run R07 in its own Playwright process before the ten cold-install launches.
      const previewStatus = await run(
        process.execPath,
        [
          'node_modules/@playwright/test/cli.js',
          'test',
          'tests/e2e/primary-runtime-feed.e2e.ts',
          '--grep',
          'AT-E2E-01/OFFICECLI-RUNTIME',
          '--reporter=line'
        ],
        environment
      )
      if (options.r07Only) {
        process.exitCode = previewStatus
      } else {
        const samplePaths = []
        let overlapStatus = 0
        for (let sampleIndex = 1; sampleIndex <= 10; sampleIndex += 1) {
          const samplePath = join(root, `p3b-main-overlap-sample-${sampleIndex}.json`)
          samplePaths.push(samplePath)
          overlapStatus = await run(
            process.execPath,
            [
              'node_modules/@playwright/test/cli.js',
              'test',
              'tests/e2e/primary-runtime-feed.e2e.ts',
              '--grep',
              'AT-P3B-MAIN-OVERLAP',
              '--reporter=line'
            ],
            {
              ...environment,
              DASWORK_PRIMARY_RUNTIME_P3B_SAMPLE_INDEX: String(sampleIndex),
              DASWORK_PRIMARY_RUNTIME_P3B_SAMPLE_OUTPUT: samplePath
            }
          )
          if (overlapStatus !== 0) break
        }
        if (overlapStatus === 0) await writeReceipt(options.output, fixture, samplePaths)
        process.exitCode = previewStatus || overlapStatus
      }
    }
  }
} finally {
  if (server?.listening) {
    server.close()
    await once(server, 'close')
  }
  await rm(root, { recursive: true, force: true })
}

async function runLibreOfficeSandbox(input, fixture, environment) {
  return run(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      'tests/e2e/primary-runtime-feed.e2e.ts',
      '--grep',
      'AT-RT-LIBREOFFICE-SANDBOX',
      '--reporter=line'
    ],
    { ...environment, ...libreOfficeEnvironment(input, fixture) }
  )
}

function libreOfficeEnvironment(input, fixture) {
  if (!input.libreOfficeSourceReport) return {}
  return {
    DASWORK_RUNTIME_LIBREOFFICE_ARCHIVE_SHA256: fixture.archiveSha256,
    DASWORK_RUNTIME_LIBREOFFICE_REPORT_DIRECTORY: input.output,
    DASWORK_RUNTIME_LIBREOFFICE_SOURCE_REPORT: input.libreOfficeSourceReport
  }
}

async function createP1aCalibrationFeedFixture(root, input) {
  const firstRelease = await readCalibrationCandidate(input)
  const host = '127.0.0.1'
  const port = await reserveLoopbackPort(host)
  const origin = `https://${host}:${port}`
  const manifestKey = generateFeedKey()
  const manifestPublicKeys = JSON.stringify({
    'p3b-calibration-manifest-v1': manifestKey.publicKey
  })
  const repositoryRoot = join(root, 'repository')
  const stagedRoot = join(repositoryRoot, 'staged')
  const publishInputs = { origin, manifestKey }
  const firstArchive = await stageCalibrationCandidate(stagedRoot, 1, firstRelease, publishInputs)
  let upgradeControlPath
  if (input.upgradeRoot) {
    const provenance = join(input.upgradeRoot, 'provenance.json')
    const identity = JSON.parse(await readFile(provenance, 'utf8'))
    const secondRelease = await readCalibrationCandidate({
      target: input.target,
      archive: join(input.upgradeRoot, 'primary-runtime.zip'),
      p1aReceipt: join(input.upgradeRoot, 'build-unpack-measurement.json'),
      version: identity.bundleVersion,
      sha256: identity.archiveSha256,
      provenance
    })
    if (
      secondRelease.version === firstRelease.version ||
      secondRelease.sha256 === firstRelease.sha256
    ) {
      throw new Error('Native upgrade validation requires two distinct archives and versions.')
    }

    const upgradeRoot = join(repositoryRoot, 'staged-upgrade')
    const returnRoot = join(repositoryRoot, 'staged-return')
    await stageCalibrationCandidate(upgradeRoot, 2, secondRelease, publishInputs)
    await stageCalibrationCandidate(
      returnRoot,
      3,
      { ...firstRelease, stagedArchive: firstArchive },
      publishInputs
    )
    upgradeControlPath = join(root, 'native-upgrade-control.json')
    await writeJson(upgradeControlPath, {
      repositoryRoot,
      manifestPublicKeys,
      releases: [
        { version: firstRelease.version, sha256: firstRelease.sha256, sequence: 1 },
        {
          version: secondRelease.version,
          sha256: secondRelease.sha256,
          sequence: 2,
          stagedRoot: upgradeRoot
        },
        {
          version: firstRelease.version,
          sha256: firstRelease.sha256,
          sequence: 3,
          stagedRoot: returnRoot
        }
      ]
    })
  }
  const tls = await createPrimaryRuntimeLocalTls(root)
  return {
    archiveSha256: firstRelease.sha256,
    host,
    port,
    repositoryRoot,
    stagedRoot,
    tls,
    manifestPublicKeys,
    upgradeControlPath
  }
}

async function readCalibrationCandidate(input) {
  if (typeof input.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._+-]*$/u.test(input.version)) {
    throw new Error('P3b Main-overlap feed candidate version is invalid.')
  }
  const archive = await stat(input.archive)
  const archiveSha256 = await sha256File(input.archive)
  if (archiveSha256 !== input.sha256) {
    throw new Error('P3b Main-overlap feed archive digest does not match --sha256.')
  }
  const provenance = JSON.parse(await readFile(input.provenance, 'utf8'))
  if (
    provenance?.schemaVersion !== 'daswork-primary-runtime-provenance.v1' ||
    provenance.target !== input.target ||
    provenance.bundleVersion !== input.version ||
    provenance.archiveSha256 !== archiveSha256 ||
    provenance.archiveSizeBytes !== archive.size ||
    provenance.releaseClass !== 'engineering-candidate' ||
    provenance.productionTrust !== false
  ) {
    throw new Error('P3b Main-overlap feed requires the exact verified P1a candidate provenance.')
  }
  const measurement = JSON.parse(await readFile(input.p1aReceipt, 'utf8'))
  if (
    measurement?.schemaVersion !== 'daswork-primary-runtime-p1a-build-unpack-measurement.v1' ||
    measurement.target !== input.target ||
    measurement.archiveSha256 !== archiveSha256 ||
    !positiveInteger(measurement.unpackedBytes)
  ) {
    throw new Error('P3b Main-overlap feed requires a P1a receipt bound to the archive.')
  }

  return {
    ...input,
    sha256: archiveSha256,
    archiveSizeBytes: archive.size,
    budget: calibrationFeedBudget(archive.size, measurement.unpackedBytes)
  }
}

async function stageCalibrationCandidate(stagedRoot, sequence, input, { origin, manifestKey }) {
  const now = Date.now()
  const [platform, arch] = input.target.split('-')
  const manifest = signFeedMetadata(
    {
      schemaVersion: 1,
      sequence,
      channel,
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60 * 60 * 1000).toISOString(),
      keyId: 'p3b-calibration-manifest-v1',
      releases: [
        {
          platform,
          arch,
          version: input.version,
          archiveFormat: 'zip',
          archiveUrl: `${origin}/v1/runtime/archives/${input.version}/${input.target}/primary-runtime.zip`,
          archiveSizeBytes: input.archiveSizeBytes,
          archiveSha256: input.sha256,
          budget: input.budget
        }
      ]
    },
    manifestKey.privateKey
  )
  const archiveRoot = join(stagedRoot, 'archives', input.version, input.target)
  const archivePath = join(archiveRoot, 'primary-runtime.zip')
  await writeJson(join(stagedRoot, channel, 'LATEST.json'), manifest)
  await mkdir(archiveRoot, { recursive: true })
  if (input.stagedArchive) await link(input.stagedArchive, archivePath)
  else await copyFile(input.archive, archivePath)
  await copyFile(input.provenance, join(archiveRoot, 'provenance.json'))
  return archivePath
}

function calibrationFeedBudget(archiveBytes, unpackedBytes) {
  const maxArchiveBytes = archiveBytes
  const maxUnpackedBytes = unpackedBytes
  return {
    maxArchiveBytes,
    maxUnpackedBytes,
    minimumFreeDiskBytes: Math.ceil((maxArchiveBytes + 2 * maxUnpackedBytes) * 1.15),
    maxColdInstallMs: 86_400_000,
    maxMainEventLoopDelayP99Ms: 60_000,
    maxMainEventLoopDelayMaxMs: 60_000
  }
}

function withPinnedCodexCliOnPath(environment) {
  const pathEntries = Object.entries(environment)
  const existingPath = pathEntries.find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? ''
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH'
  const withoutPath = Object.fromEntries(
    pathEntries.filter(([key]) => key.toUpperCase() !== 'PATH')
  )
  const pinnedCliDirectory = join(appRoot, 'node_modules', '.bin')
  return {
    ...withoutPath,
    [pathKey]: [pinnedCliDirectory, existingPath].filter(Boolean).join(delimiter)
  }
}

async function writeReceipt(path, fixture, samplePaths) {
  const installAttempts = []
  for (const samplePath of samplePaths) {
    installAttempts.push(JSON.parse(await readFile(samplePath, 'utf8')))
  }
  await mkdir(dirname(path), { recursive: true })
  await writeFile(
    path,
    `${JSON.stringify(
      {
        schemaVersion: 'daswork-primary-runtime-main-overlap-performance.v1',
        target: options.target,
        candidateArchiveSha256: fixture.archiveSha256,
        installAttempts
      },
      null,
      2
    )}\n`,
    { mode: 0o600 }
  )
}

function parseOptions(argv) {
  const values = new Map()
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (!flag.startsWith('--')) throw new Error(`Unknown argument: ${flag}`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`Expected a value after ${flag}.`)
    values.set(flag, value)
    index += 1
  }
  const required = (name) => {
    const value = values.get(name)
    if (!value) throw new Error(`Expected ${name}.`)
    return value
  }
  const target = required('--target')
  if (target !== `${process.platform}-${process.arch}`) {
    throw new Error(`P3b Main-overlap feed target ${target} must run on its native runner.`)
  }
  const sha256 = required('--sha256').toLowerCase()
  if (!/^[a-f0-9]{64}$/u.test(sha256)) throw new Error('P3b Main-overlap feed SHA256 is invalid.')
  const packaged = values.get('--packaged') === 'true'
  const upgradeRoot = values.get('--upgrade-root')
  if (upgradeRoot && !packaged) {
    throw new Error('Native archive upgrades are verified through the packaged host.')
  }
  const libreOfficeOnly = values.get('--libreoffice-only') === 'true'
  if (libreOfficeOnly && (packaged || process.platform !== 'darwin')) {
    throw new Error('The LibreOffice-only validation requires a native macOS development host.')
  }
  const verifyLibreOffice = process.platform === 'darwin' && (packaged || libreOfficeOnly)
  return {
    target,
    packaged,
    r07Only: values.get('--r07-only') === 'true',
    ...(upgradeRoot ? { upgradeRoot: resolve(upgradeRoot) } : {}),
    ...(verifyLibreOffice
      ? { libreOfficeSourceReport: resolve(required('--libreoffice-source-report')) }
      : {}),
    archive: resolve(required('--archive')),
    version: required('--version'),
    sha256,
    provenance: resolve(required('--provenance')),
    p1aReceipt: resolve(required('--p1a-receipt')),
    output: resolve(required('--output'))
  }
}

async function ensureDesktopBuild(environment) {
  if (environment.DASWORK_PRIMARY_RUNTIME_E2E_BUILD_READY !== '1') {
    for (const arguments_ of [
      [
        'node_modules/typescript/bin/tsc',
        '--noEmit',
        '-p',
        'tsconfig.node.json',
        '--composite',
        'false'
      ],
      [
        'node_modules/typescript/bin/tsc',
        '--noEmit',
        '-p',
        'tsconfig.web.json',
        '--composite',
        'false'
      ],
      ['node_modules/electron-vite/bin/electron-vite.js', 'build']
    ]) {
      const status = await run(process.execPath, arguments_, environment)
      if (status !== 0) return status
    }
    return 0
  }

  const expectedOutputs = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html']
  for (const output of expectedOutputs) {
    let details
    try {
      details = await stat(resolve(appRoot, output))
    } catch {
      throw new Error(`P3b prebuilt desktop output is missing: ${output}`)
    }
    if (!details.isFile()) throw new Error(`P3b prebuilt desktop output is invalid: ${output}`)
  }
  return 0
}

function generateFeedKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return {
    privateKey,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString()
  }
}

async function reserveLoopbackPort(host) {
  const server = createServer()
  await new Promise((resolveServer, reject) => {
    server.once('error', reject)
    server.listen(0, host, () => {
      server.off('error', reject)
      resolveServer(undefined)
    })
  })
  const address = server.address()
  server.close()
  await once(server, 'close')
  if (!address || typeof address === 'string') throw new Error('Could not reserve a loopback port.')
  return address.port
}

async function writeJson(path, value) {
  await mkdir(resolve(path, '..'), { recursive: true })
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0
}

async function sha256File(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function run(command, args, environment) {
  const env = { ...environment }
  delete env.CODEX_APP_SERVER_BIN
  return new Promise((resolveExit, reject) => {
    const child = spawn(command, args, { cwd: appRoot, env, stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code) => resolveExit(code ?? 1))
  })
}
