/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export function openDesktopInstaller(artifactPath, temporaryRoot, kind) {
  if (kind === 'pkg') return installPkg(artifactPath, temporaryRoot)
  if (kind === 'nsis') return installNsis(artifactPath, temporaryRoot)
  if (kind === 'appimage') return extractAppImage(artifactPath, temporaryRoot)
  if (kind === 'deb') return extractDeb(artifactPath, temporaryRoot)
  if (kind === 'snap') return extractSnap(artifactPath, temporaryRoot)
  throw new Error(`Installer smoke is not supported for: ${kind}`)
}

function installPkg(artifactPath, temporaryRoot) {
  const name = basename(artifactPath).replace(/\.pkg$/u, '--dw1~10.20.30.40~smoke.pkg')
  const downloaded = join(temporaryRoot, name)
  copyFileSync(artifactPath, downloaded)
  const hostedRunner =
    process.env.CI === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
  const root = hostedRunner
    ? '/Applications/DasWork.app'
    : join(temporaryRoot, 'expanded', 'Payload', 'DasWork.app')
  if (hostedRunner) {
    if (existsSync(root)) throw new Error('PKG smoke requires a fresh hosted macOS runner')
    run('sudo', [
      '-n',
      '/usr/sbin/installer',
      '-allowUntrusted',
      '-pkg',
      downloaded,
      '-target',
      '/'
    ])
  } else {
    const expanded = join(temporaryRoot, 'expanded')
    run('pkgutil', ['--expand-full', downloaded, expanded])
    run(join(expanded, 'Scripts', 'postinstall'), [downloaded, '/Applications', temporaryRoot])
  }
  const target = hostedRunner ? '/' : temporaryRoot
  const source = join(target, 'Library/Application Support/DasWork/enterprise-site-source')
  if (readFileSync(source, 'utf8').trim() !== name) {
    throw new Error('macOS postinstall did not save the actual downloaded name')
  }
  return { root, executable: join(root, 'Contents', 'MacOS', 'DasWork'), cleanup: () => undefined }
}

function installNsis(artifactPath, temporaryRoot) {
  const installDirectory = join(temporaryRoot, 'installed')
  mkdirSync(installDirectory)
  const name = basename(artifactPath).replace(/\.exe$/u, '--dw1~10.20.30.40~smoke.exe')
  const downloaded = join(temporaryRoot, name)
  copyFileSync(artifactPath, downloaded)
  run(downloaded, ['/S', '/D=' + installDirectory], { windowsVerbatimArguments: true })
  if (readFileSync(join(installDirectory, 'enterprise-site-source'), 'utf8') !== name) {
    throw new Error('NSIS did not save the original installer name')
  }
  return {
    root: installDirectory,
    executable: join(installDirectory, 'daswork.exe'),
    cleanup: () => undefined
  }
}

function extractAppImage(artifactPath, temporaryRoot) {
  chmodSync(artifactPath, 0o755)
  run(artifactPath, ['--appimage-extract'], { cwd: temporaryRoot })
  const root = join(temporaryRoot, 'squashfs-root')
  return {
    root,
    executable: join(root, 'daswork'),
    cleanup: () => undefined
  }
}

function extractDeb(artifactPath, temporaryRoot) {
  const extractDirectory = join(temporaryRoot, 'deb-root')
  mkdirSync(extractDirectory)
  run('dpkg-deb', ['--extract', artifactPath, extractDirectory])
  const root = join(extractDirectory, 'opt', 'DasWork')
  return {
    root,
    executable: join(root, 'daswork'),
    cleanup: () => undefined
  }
}

function extractSnap(artifactPath, temporaryRoot) {
  const root = join(temporaryRoot, 'snap-root')
  run('unsquashfs', ['-force', '-dest', root, artifactPath])
  // The release's x64 Snap template places the application at the archive root.
  return {
    root,
    executable: join(root, 'daswork'),
    cleanup: () => undefined
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { ...options, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status ?? 1}`)
  }
}
