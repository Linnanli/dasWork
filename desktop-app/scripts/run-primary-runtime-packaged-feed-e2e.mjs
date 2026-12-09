#!/usr/bin/env node
/* eslint-disable @typescript-eslint/explicit-function-return-type -- This E2E runner is covered by its Node contract test. */

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  PACKAGED_PRODUCT_CONFIG_FILE,
  packagedProductConfigFromEnvironment,
  writePackagedProductConfig
} from './write-primary-runtime-product-config.mjs'
import {
  primaryRuntimeFeedChildEnvironment,
  resolvePrimaryRuntimeFeedDevelopmentConfiguration,
  startPrimaryRuntimeFeed
} from './dev-with-primary-runtime-feed.mjs'
import { requirePrimaryRuntimeFeedE2eEnvironment } from './run-primary-runtime-feed-e2e.mjs'
import { openDesktopInstaller } from './lib/desktop-installer.mjs'
import { writePackagedAppAssetReceipt } from './packaged-app-assets.mjs'
import { releaseArtifactName } from './release-artifacts.mjs'

const appRoot = resolve(import.meta.dirname, '..')

if (pathToFileURL(resolve(process.argv[1] ?? '')).href === import.meta.url) {
  process.exitCode = await main()
}

async function main() {
  requirePrimaryRuntimeFeedE2eEnvironment()

  const args = process.argv.slice(2)
  const assetReceiptPath = process.env.DASWORK_PRIMARY_RUNTIME_PACKAGED_ASSET_RECEIPT?.trim()
  if (args.length > 0) {
    if (args.length !== 2 || args[0] !== '--deployed') {
      throw new Error(
        'Usage: test:e2e:primary-runtime-feed:packaged [--deployed <provenance.json>]'
      )
    }
    const provenance = JSON.parse(await readFile(resolve(args[1]), 'utf8'))
    const target = `${process.platform}-${process.arch}`
    if (
      provenance?.schemaVersion !== 'daswork-primary-runtime-provenance.v1' ||
      provenance.releaseClass !== 'engineering-final-candidate' ||
      provenance.target !== target ||
      !/^[a-f0-9]{64}$/u.test(provenance.archiveSha256) ||
      !/^[1-9][0-9]*$/u.test(provenance.workflowRun?.id)
    ) {
      throw new Error(`Expected final CI provenance for ${target}.`)
    }
    return await runPackagedPrimaryRuntimeFeedE2e(
      {},
      {
        ...process.env,
        DASWORK_PRIMARY_RUNTIME_NATIVE_EXPECTED_SHA256: provenance.archiveSha256
      },
      { assetReceiptPath, useInstallerMedia: true, deployedRunId: provenance.workflowRun.id }
    )
  }

  const configuration = resolvePrimaryRuntimeFeedDevelopmentConfiguration()
  const environment = primaryRuntimeFeedChildEnvironment(configuration, {
    ...process.env,
    DASWORK_PRIMARY_RUNTIME_FEED_E2E: '1'
  })
  const server = await startPrimaryRuntimeFeed(configuration)
  try {
    return await runPackagedPrimaryRuntimeFeedE2e(configuration, environment, { assetReceiptPath })
  } finally {
    if (server.listening) {
      server.close()
      await once(server, 'close')
    }
  }
}

export async function runPackagedPrimaryRuntimeFeedE2e(
  configuration,
  environment,
  { assetReceiptPath, useInstallerMedia = false, deployedRunId } = {}
) {
  if (!assetReceiptPath) {
    throw new Error('Packaged Primary Runtime E2E requires an independent asset receipt path.')
  }

  const npmCli = process.env.npm_execpath
  if (!npmCli) {
    throw new Error('Run the packaged Primary Runtime E2E through its npm script.')
  }
  const originalProductConfig = await readFile(PACKAGED_PRODUCT_CONFIG_FILE)
  let installerRoot
  let cleanUpInstaller
  try {
    const packagedResourceEnvironment = {
      ...environment,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      DASWORK_PRIMARY_RUNTIME_MANIFEST_LOCAL_TEST_CA_PATH: undefined
    }
    await writePackagedProductConfig(
      packagedProductConfigFromEnvironment(packagedResourceEnvironment)
    )
    let packagedApplication
    let artifact
    if (useInstallerMedia) {
      const media = {
        darwin: { kind: 'pkg', command: ['scripts/build-macos-pkg.mjs'] },
        linux: {
          kind: 'appimage',
          command: [
            'node_modules/electron-builder/cli.js',
            '--linux',
            'AppImage',
            '--publish',
            'never'
          ]
        },
        win32: {
          kind: 'nsis',
          command: ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--publish', 'never']
        }
      }[process.platform]
      if (!media) throw new Error(`Unsupported Desktop installer target ${process.platform}.`)
      const buildStatus = await run([npmCli, 'run', 'build'], packagedResourceEnvironment)
      if (buildStatus !== 0) return buildStatus
      const packageStatus = await run(
        [...media.command, `--${process.arch}`],
        packagedResourceEnvironment
      )
      if (packageStatus !== 0) return packageStatus
      const { version } = JSON.parse(await readFile(join(appRoot, 'package.json'), 'utf8'))
      artifact = join(appRoot, 'dist', releaseArtifactName(version, media.kind, process.arch))
      installerRoot = await mkdtemp(join(tmpdir(), 'daswork-runtime-desktop-media-'))
      packagedApplication = openDesktopInstaller(artifact, installerRoot, media.kind)
      cleanUpInstaller = packagedApplication.cleanup
    } else {
      const packageStatus = await run([npmCli, 'run', 'build:unpack'], packagedResourceEnvironment)
      if (packageStatus !== 0) return packageStatus
      packagedApplication = await findPackagedApplication(join(appRoot, 'dist'))
    }
    if (!packagedApplication) {
      throw new Error(
        `Could not find a packaged application for ${process.platform}/${process.arch}.`
      )
    }
    await writePackagedAppAssetReceipt({ root: packagedApplication.root, output: assetReceiptPath })
    if (artifact) {
      const sha256 = createHash('sha256')
      for await (const chunk of createReadStream(artifact)) sha256.update(chunk)
      await writeFile(
        join(dirname(assetReceiptPath), 'desktop-installer.json'),
        JSON.stringify({ file: basename(artifact), sha256: sha256.digest('hex') }, null, 2) + '\n'
      )
    }
    return await run(
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        'tests/e2e/primary-runtime-feed.e2e.ts',
        '--reporter=line',
        ...(deployedRunId ? ['--grep', 'from the deployed HTTPS Feed'] : [])
      ],
      {
        ...environment,
        DASWORK_PRIMARY_RUNTIME_PACKAGED_E2E_LOCAL_CA_PATH: configuration.tlsCaPath,
        DASWORK_PRIMARY_RUNTIME_PACKAGED_APP_EXECUTABLE: packagedApplication.executable,
        DASWORK_PRIMARY_RUNTIME_DEPLOYED_RUN_ID: deployedRunId,
        DASWORK_PRIMARY_RUNTIME_NATIVE_INSTALL_REPORT: deployedRunId
          ? join(dirname(assetReceiptPath), 'cold-install.json')
          : environment.DASWORK_PRIMARY_RUNTIME_NATIVE_INSTALL_REPORT
      }
    )
  } finally {
    try {
      await writeFile(PACKAGED_PRODUCT_CONFIG_FILE, originalProductConfig, { mode: 0o600 })
    } finally {
      cleanUpInstaller?.()
      if (installerRoot) {
        await rm(installerRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
      }
    }
  }
}

function run(args, environment) {
  const env = { ...environment }
  delete env.CODEX_APP_SERVER_BIN
  return new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, args, { cwd: appRoot, env, stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code) => resolveExit(code ?? 1))
  })
}

async function findPackagedApplication(distRoot) {
  if (process.platform === 'win32') {
    const root = join(distRoot, 'win-unpacked')
    return { root, executable: join(root, 'daswork.exe') }
  }
  if (process.platform === 'linux') {
    const root = join(distRoot, 'linux-unpacked')
    return { root, executable: join(root, 'daswork') }
  }

  const macDirectory = (await readdir(distRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('mac'))
    .map((entry) => entry.name)
    .sort((left, right) => {
      const preferred = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
      return Number(right === preferred) - Number(left === preferred)
    })[0]
  if (!macDirectory) return undefined
  const root = join(distRoot, macDirectory, 'DasWork.app')
  return { root, executable: join(root, 'Contents', 'MacOS', 'DasWork') }
}
