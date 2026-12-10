/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { openDesktopInstaller } from './lib/desktop-installer.mjs'
import { releaseArtifactName } from './release-artifacts.mjs'

const appRoot = resolve(import.meta.dirname, '..')
const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const options = parseOptions(process.argv.slice(2))
const artifactName = releaseArtifactName(packageJson.version, options.kind, options.arch)
const artifactPath = join(appRoot, 'dist', artifactName)

if (!existsSync(artifactPath)) throw new Error(`Installer artifact not found: ${artifactPath}`)

const temporaryRoot = mkdtempSync(join(tmpdir(), 'daswork-installer-smoke-'))
let cleanupInstaller = () => undefined

try {
  const installed = openDesktopInstaller(artifactPath, temporaryRoot, options.kind)
  cleanupInstaller = installed.cleanup
  if (!existsSync(installed.executable)) {
    throw new Error(`Installed application executable not found: ${installed.executable}`)
  }

  runNode('scripts/verify-pdf-worker-bundle.mjs')
  runNode('scripts/verify-review-diff-worker-bundle.mjs')
  runNode(
    'node_modules/@playwright/test/cli.js',
    ['test', 'tests/e2e/packaged-local-media-smoke.e2e.ts', '--reporter=line'],
    { DASWORK_PACKAGED_APP_EXECUTABLE: installed.executable }
  )
} finally {
  cleanupInstaller()
  rmSync(temporaryRoot, { recursive: true, force: true })
}

function parseOptions(args) {
  const options = {}
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index]
    const value = args[index + 1]
    if (!name?.startsWith('--') || !value) throw new Error('Expected --kind and --arch values')
    options[name.slice(2)] = value
  }
  if (!options.kind || !options.arch) throw new Error('Both --kind and --arch are required')
  return options
}

function runNode(script, args = [], extraEnv = {}) {
  const pinnedCodexPath = join(appRoot, 'node_modules', '.bin')
  const env = {
    ...process.env,
    ...extraEnv,
    PATH: `${pinnedCodexPath}${delimiter}${process.env.PATH ?? ''}`
  }
  delete env.CODEX_APP_SERVER_BIN
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: appRoot,
    env,
    stdio: 'inherit'
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${script} exited with ${result.signal ?? `status ${result.status}`}`)
  }
}
