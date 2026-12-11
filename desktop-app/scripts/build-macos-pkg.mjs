/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const appRoot = resolve(import.meta.dirname, '..')
const flags = process.argv.slice(2)
const architectures = flags.filter((flag) => flag === '--x64' || flag === '--arm64')
const arch = architectures[0]?.slice(2) ?? process.arch
if (process.platform !== 'darwin' || architectures.length > 1 || !['x64', 'arm64'].includes(arch)) {
  throw new Error('Build one PKG on macOS with either --x64 or --arm64')
}
const { version } = JSON.parse(await readFile(resolve(appRoot, 'package.json'), 'utf8'))
const app = resolve(appRoot, 'dist', arch === 'arm64' ? 'mac-arm64' : 'mac', 'DasWork.app')
const pkg = resolve(appRoot, 'dist', 'daswork-' + version + '-' + arch + '.pkg')
const identity = process.env.DASWORK_MAC_INSTALLER_IDENTITY
const run = (command, args) => execFileSync(command, args, { cwd: appRoot, stdio: 'inherit' })
const builderArgs = flags.filter((flag) => !architectures.includes(flag))
run('electron-builder', [
  '--mac',
  'dir',
  '--' + arch,
  ...builderArgs,
  '--publish',
  'never',
  ...(identity ? ['--config.forceCodeSigning=true'] : [])
])

if (identity) run('codesign', ['--verify', '--deep', '--strict', app])
run('pkgbuild', [
  '--component',
  app,
  '--install-location',
  '/Applications',
  '--identifier',
  'com.daswork.desktop',
  '--version',
  version,
  '--scripts',
  resolve(appRoot, 'build/pkg-scripts'),
  ...(identity ? ['--sign', identity] : []),
  pkg
])

if (identity) {
  const { APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID } = process.env
  if (!APPLE_ID || !APPLE_APP_SPECIFIC_PASSWORD || !APPLE_TEAM_ID) {
    throw new Error('Configure Apple notarization credentials before signing a release PKG')
  }
  run('xcrun', [
    'notarytool',
    'submit',
    pkg,
    '--wait',
    '--apple-id',
    APPLE_ID,
    '--password',
    APPLE_APP_SPECIFIC_PASSWORD,
    '--team-id',
    APPLE_TEAM_ID
  ])
  run('xcrun', ['stapler', 'staple', pkg])
  run('xcrun', ['stapler', 'validate', pkg])
  run('pkgutil', ['--check-signature', pkg])
}
