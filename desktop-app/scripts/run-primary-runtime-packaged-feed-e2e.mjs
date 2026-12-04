#!/usr/bin/env node
/* eslint-disable @typescript-eslint/explicit-function-return-type -- This E2E runner is covered by its Node contract test. */

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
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
import { writePackagedAppAssetReceipt } from './packaged-app-assets.mjs'

const appRoot = resolve(import.meta.dirname, '..')

if (pathToFileURL(resolve(process.argv[1] ?? '')).href === import.meta.url) {
  process.exitCode = await main()
}

async function main() {
  requirePrimaryRuntimeFeedE2eEnvironment()

  const configuration = resolvePrimaryRuntimeFeedDevelopmentConfiguration()
  const environment = primaryRuntimeFeedChildEnvironment(configuration, {
    ...process.env,
    DASWORK_PRIMARY_RUNTIME_FEED_E2E: '1'
  })
  const server = await startPrimaryRuntimeFeed(configuration)
  try {
    return await runPackagedPrimaryRuntimeFeedE2e(configuration, environment, {
      assetReceiptPath: process.env.DASWORK_PRIMARY_RUNTIME_PACKAGED_ASSET_RECEIPT?.trim()
    })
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
  { assetReceiptPath } = {}
) {
  if (!assetReceiptPath) {
    throw new Error('Packaged Primary Runtime E2E requires an independent asset receipt path.')
  }

  const npmCli = process.env.npm_execpath
  if (!npmCli) {
    throw new Error('Run the packaged Primary Runtime E2E through its npm script.')
  }
  const originalProductConfig = await readFile(PACKAGED_PRODUCT_CONFIG_FILE)
  try {
    const packagedResourceEnvironment = {
      ...environment,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      DASWORK_PRIMARY_RUNTIME_MANIFEST_LOCAL_TEST_CA_PATH: undefined
    }
    await writePackagedProductConfig(
      packagedProductConfigFromEnvironment(packagedResourceEnvironment)
    )
    const packageStatus = await run([npmCli, 'run', 'build:unpack'], packagedResourceEnvironment)
    if (packageStatus !== 0) return packageStatus

    const packagedApplication = await findPackagedApplication(join(appRoot, 'dist'))
    if (!packagedApplication) {
      throw new Error(
        `Could not find a packaged application for ${process.platform}/${process.arch}.`
      )
    }
    await writePackagedAppAssetReceipt({ root: packagedApplication.root, output: assetReceiptPath })
    return await run(
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        'tests/e2e/primary-runtime-feed.e2e.ts',
        '--reporter=line'
      ],
      {
        ...environment,
        DASWORK_PRIMARY_RUNTIME_PACKAGED_E2E_LOCAL_CA_PATH: configuration.tlsCaPath,
        DASWORK_PRIMARY_RUNTIME_PACKAGED_APP_EXECUTABLE: packagedApplication.executable
      }
    )
  } finally {
    await writeFile(PACKAGED_PRODUCT_CONFIG_FILE, originalProductConfig, { mode: 0o600 })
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
