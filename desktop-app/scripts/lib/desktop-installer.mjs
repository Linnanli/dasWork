/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function openDesktopInstaller(artifactPath, temporaryRoot, kind) {
  if (kind === 'dmg') return mountDmg(artifactPath, temporaryRoot)
  if (kind === 'nsis') return installNsis(artifactPath, temporaryRoot)
  if (kind === 'appimage') return extractAppImage(artifactPath, temporaryRoot)
  if (kind === 'deb') return extractDeb(artifactPath, temporaryRoot)
  if (kind === 'snap') return extractSnap(artifactPath, temporaryRoot)
  throw new Error(`Installer smoke is not supported for: ${kind}`)
}

function mountDmg(artifactPath, temporaryRoot) {
  const mountPoint = join(temporaryRoot, 'mounted-dmg')
  mkdirSync(mountPoint)
  run('hdiutil', ['attach', artifactPath, '-nobrowse', '-readonly', '-mountpoint', mountPoint])
  const root = join(mountPoint, 'DasWork.app')
  return {
    root,
    executable: join(root, 'Contents', 'MacOS', 'DasWork'),
    cleanup: () => run('hdiutil', ['detach', mountPoint])
  }
}

function installNsis(artifactPath, temporaryRoot) {
  const installDirectory = join(temporaryRoot, 'installed')
  mkdirSync(installDirectory)
  run(artifactPath, ['/S', `/D=${installDirectory}`], { windowsVerbatimArguments: true })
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
  const root = join(extractDirectory, 'opt', 'desktop-app')
  return {
    root,
    executable: join(root, 'desktop-app'),
    cleanup: () => undefined
  }
}

function extractSnap(artifactPath, temporaryRoot) {
  const extractDirectory = join(temporaryRoot, 'snap-root')
  run('unsquashfs', ['-force', '-dest', extractDirectory, artifactPath])
  const root = join(extractDirectory, 'app')
  return {
    root,
    executable: join(root, 'desktop-app'),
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
