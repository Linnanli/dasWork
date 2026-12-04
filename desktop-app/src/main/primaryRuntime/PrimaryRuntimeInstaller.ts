import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, lstat, mkdir, readdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import * as yauzl from 'yauzl'

import {
  PrimaryRuntimeActivePointer,
  selectVersion,
  type PrimaryRuntimeActiveSelection,
  versionDirectoryForArchive
} from './PrimaryRuntimeActivePointer'
import { PrimaryRuntimeDiagnostics } from './PrimaryRuntimeDiagnostics'
import type { PrimaryRuntimeReleaseProvider } from './PrimaryRuntimeReleaseProvider'
import type {
  PrimaryRuntimeDiagnostic,
  PrimaryRuntimeReadyDiagnostic,
  PrimaryRuntimeReleaseDescriptor
} from './primaryRuntimeTypes'

export type PrimaryRuntimeInstallResult = {
  status: 'installed'
  version: string
  activeRoot: string
  archiveSha256: string
  diagnostic: PrimaryRuntimeReadyDiagnostic
}

type PreparedPrimaryRuntimeInstall = {
  version: string
  archiveSha256: string
  versionDirectory: string
  manifestSha256: string
  diagnostic: PrimaryRuntimeReadyDiagnostic
}

export type PrimaryRuntimeInstallerInput = {
  cacheRoot: string
  releaseProvider?: PrimaryRuntimeReleaseProvider
  diagnostics?: PrimaryRuntimeDiagnostics
  releaseBudget?: PrimaryRuntimeInstallBudget
  availableDiskBytes?: (path: string) => Promise<number>
  /** Main-only progress hook; it must not affect installation correctness. */
  onProgress?: (progress: PrimaryRuntimeInstallerProgress) => void | Promise<void>
}

export type PrimaryRuntimeInstallBudget = {
  maxArchiveBytes: number
  maxUnpackedBytes: number
  minimumFreeDiskBytes: number
}

export type PrimaryRuntimeInstallerProgress = {
  phase: 'downloading' | 'installing' | 'verifying' | 'activating'
  downloadedBytes?: number
  totalBytes?: number
}

const STAGING_PREFIX = '.staging-'
const DOWNLOADS_DIRECTORY = 'downloads'
const DEFAULT_MAX_ARCHIVE_BYTES = 2 * 1024 * 1024 * 1024
const STAGING_DISK_HEADROOM_BYTES = 64 * 1024
const MAX_UNPACKED_RUNTIME_BYTES = 8 * 1024 * 1024 * 1024
const MAX_ARCHIVE_ENTRIES = 200_000
const RUNTIME_TREE_FS_CONCURRENCY = 16

/**
 * Installs Primary Runtime archives without ever materialising an archive in
 * the JavaScript heap. A verified archive is retained on disk, extracted one
 * ZIP entry at a time, validated before publication, then exposed through an
 * atomically replaced active pointer.
 */
export class PrimaryRuntimeInstaller {
  private readonly diagnostics: PrimaryRuntimeDiagnostics
  private readonly availableDiskBytes: (path: string) => Promise<number>
  private readonly activePointer: PrimaryRuntimeActivePointer
  private startupRecovery: Promise<void> | undefined
  private installTail: Promise<unknown> = Promise.resolve()

  constructor(private readonly input: PrimaryRuntimeInstallerInput) {
    this.diagnostics = input.diagnostics ?? new PrimaryRuntimeDiagnostics()
    assertInstallBudget(input.releaseBudget)
    this.availableDiskBytes = input.availableDiskBytes ?? readAvailableDiskBytes
    this.activePointer = new PrimaryRuntimeActivePointer(input.cacheRoot)
  }

  install(
    signal: AbortSignal,
    descriptor?: PrimaryRuntimeReleaseDescriptor
  ): Promise<PrimaryRuntimeInstallResult> {
    const install = this.installTail.then(() => this.installOnce(signal, descriptor))
    this.installTail = install.catch(() => undefined)
    return install
  }

  private async installOnce(
    signal: AbortSignal,
    descriptor?: PrimaryRuntimeReleaseDescriptor
  ): Promise<PrimaryRuntimeInstallResult> {
    await this.recoverActivation()
    await this.removeStaging()
    throwIfAborted(signal)

    const releaseProvider = this.input.releaseProvider
    if (!releaseProvider) throw new Error('Primary Runtime release provider is not configured.')
    const release = descriptor ?? (await releaseProvider.getRelease())
    if (!release) throw new Error('Primary Runtime release descriptor is not configured.')
    const budget = installBudgetFor(release, this.input.releaseBudget)
    assertSupportedDescriptor(release, budget.maxArchiveBytes)

    // The budget covers a cold install with room for a retained version. Only
    // the excess over those byte ceilings is reserve for both pending writes.
    const reserve = Math.max(
      STAGING_DISK_HEADROOM_BYTES,
      budget.minimumFreeDiskBytes - budget.maxArchiveBytes - 2 * budget.maxUnpackedBytes
    )
    const current = await this.activePointer.read()
    const verifiedCurrent = current ? await this.diagnoseSelection(current) : undefined
    if (
      verifiedCurrent &&
      current?.archiveSha256 === release.archiveSha256 &&
      current.version === release.version
    ) {
      return {
        status: 'installed',
        version: current.version,
        activeRoot: verifiedCurrent.root,
        archiveSha256: current.archiveSha256,
        diagnostic: { ...verifiedCurrent, archiveSha256: current.archiveSha256 }
      }
    }
    const previous = verifiedCurrent ? current : current?.previous
    const previousHealthy =
      current && !verifiedCurrent && previous
        ? await this.diagnoseSelection(previous)
        : verifiedCurrent

    const retained = current?.previous
    const retainedDiagnostic =
      retained?.archiveSha256 === release.archiveSha256 && retained.version === release.version
        ? verifiedCurrent
          ? await this.diagnoseSelection(retained)
          : previousHealthy
        : undefined
    const candidate =
      retained && retainedDiagnostic
        ? {
            version: retained.version,
            archiveSha256: retained.archiveSha256,
            manifestSha256: retained.manifestSha256,
            versionDirectory: retained.directory,
            diagnostic: retainedDiagnostic
          }
        : await this.downloadAndPrepare(
            release,
            releaseProvider,
            budget.maxUnpackedBytes,
            reserve,
            signal
          )
    throwIfAborted(signal)
    this.reportProgress({ phase: 'activating' })
    const activeRoot = await this.activePointer.activate(
      {
        version: candidate.version,
        archiveSha256: candidate.archiveSha256,
        manifestSha256: candidate.manifestSha256,
        directory: candidate.versionDirectory
      },
      candidate.diagnostic.root,
      previousHealthy && previous && previous.directory !== candidate.versionDirectory
        ? selectVersion(previous)
        : undefined
    )
    return {
      status: 'installed',
      version: candidate.version,
      activeRoot,
      archiveSha256: candidate.archiveSha256,
      diagnostic: { ...candidate.diagnostic, archiveSha256: candidate.archiveSha256 }
    }
  }

  private async downloadAndPrepare(
    release: PrimaryRuntimeReleaseDescriptor,
    releaseProvider: PrimaryRuntimeReleaseProvider,
    maxUnpackedBytes: number,
    reserve: number,
    signal: AbortSignal
  ): Promise<PreparedPrimaryRuntimeInstall> {
    const archivePath = join(
      this.input.cacheRoot,
      DOWNLOADS_DIRECTORY,
      `${release.archiveSha256}.zip`
    )
    await ensureVerifiedArchive({
      archivePath,
      descriptor: release,
      releaseProvider,
      signal,
      beforeDownload: async () => {
        this.reportProgress({
          phase: 'downloading',
          downloadedBytes: 0,
          totalBytes: release.archiveSizeBytes
        })
        await assertDiskCapacity(
          this.input.cacheRoot,
          release.archiveSizeBytes + reserve,
          this.availableDiskBytes
        )
      },
      onProgress: (progress) => this.reportProgress({ phase: 'downloading', ...progress })
    })
    throwIfAborted(signal)

    this.reportProgress({ phase: 'installing' })
    return this.prepare(archivePath, release, maxUnpackedBytes, reserve, signal)
  }

  private async prepare(
    archivePath: string,
    descriptor: PrimaryRuntimeReleaseDescriptor,
    maxUnpackedBytes: number,
    reserve: number,
    signal: AbortSignal
  ): Promise<PreparedPrimaryRuntimeInstall> {
    const stagingRoot = join(this.input.cacheRoot, `${STAGING_PREFIX}${randomUUID()}`)
    const extractedRoot = join(stagingRoot, 'runtime')
    const preferredDirectory = versionDirectoryForArchive(descriptor.archiveSha256)
    const versionDirectory = (await pathExists(join(this.input.cacheRoot, preferredDirectory)))
      ? `${preferredDirectory}.${randomUUID()}`
      : preferredDirectory
    const versionRoot = join(this.input.cacheRoot, versionDirectory)
    let moved = false
    try {
      await extractRuntimeZip(
        archivePath,
        extractedRoot,
        signal,
        maxUnpackedBytes,
        async (bytes) => {
          await assertDiskCapacity(this.input.cacheRoot, bytes + reserve, this.availableDiskBytes)
        }
      )
      throwIfAborted(signal)
      await mkdir(dirname(versionRoot), { recursive: true })
      await rename(extractedRoot, versionRoot)
      moved = true
      await freezeRuntimeTree(versionRoot)

      this.reportProgress({ phase: 'verifying' })
      const diagnostic = readyRuntimeDiagnostic(await this.diagnostics.diagnose(versionRoot))
      if (diagnostic.manifest.bundleVersion !== descriptor.version) {
        throw new Error(
          'Primary Runtime release version differs from the verified bundle manifest.'
        )
      }
      return {
        version: descriptor.version,
        archiveSha256: descriptor.archiveSha256,
        versionDirectory,
        manifestSha256: diagnostic.manifestSha256,
        diagnostic
      }
    } catch (error) {
      if (moved) await removeRuntimeTree(versionRoot).catch(() => undefined)
      throw error
    } finally {
      await rm(stagingRoot, { recursive: true, force: true })
    }
  }

  cleanupStaging(): Promise<number> {
    const cleanup = this.installTail.then(async () => {
      await this.recoverActivation()
      return this.removeStaging()
    })
    this.installTail = cleanup.catch(() => undefined)
    return cleanup
  }

  private async removeStaging(): Promise<number> {
    const entries = await readdir(this.input.cacheRoot, { withFileTypes: true })
    const stagingEntries = entries.filter(
      (entry) => entry.isDirectory() && entry.name.startsWith(STAGING_PREFIX)
    )
    await Promise.all(
      stagingEntries.map((entry) =>
        rm(join(this.input.cacheRoot, entry.name), { recursive: true, force: true })
      )
    )
    if (entries.some((entry) => entry.isDirectory() && entry.name === DOWNLOADS_DIRECTORY)) {
      await cleanupPartialDownloads(join(this.input.cacheRoot, DOWNLOADS_DIRECTORY))
    }
    return stagingEntries.length
  }

  recoverActivation(): Promise<void> {
    this.startupRecovery ??= this.recoverOnce().catch((error) => {
      this.startupRecovery = undefined
      throw error
    })
    return this.startupRecovery
  }

  private async recoverOnce(): Promise<void> {
    await mkdir(this.input.cacheRoot, { recursive: true })
    await this.activePointer.recover()
    const current = await this.activePointer.read()
    if (current && !(await this.diagnoseSelection(current)) && current.previous) {
      const previous = await this.diagnoseSelection(current.previous)
      if (previous) await this.activePointer.activate(current.previous, previous.root)
    }
    // Versions already sent to an app-server in this process are retained
    // until the next start. Only startup recovery may collect old directories.
    const active = await this.activePointer.read()
    const protectedNames = new Set([
      active && basename(active.directory),
      active?.previous && basename(active.previous.directory)
    ])
    const entries = await readdir(this.activePointer.versionsRoot, { withFileTypes: true }).catch(
      () => []
    )
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        /^[a-f0-9]{64}(?:\.[a-f0-9-]{36})?$/u.test(entry.name) &&
        !protectedNames.has(entry.name)
      ) {
        await removeRuntimeTree(join(this.activePointer.versionsRoot, entry.name)).catch(
          () => undefined
        )
      }
    }
  }

  private async diagnoseSelection(
    selection: PrimaryRuntimeActiveSelection
  ): Promise<PrimaryRuntimeReadyDiagnostic | undefined> {
    const root = await this.activePointer
      .resolveDirectory(selection.directory)
      .catch(() => undefined)
    if (!root) return undefined
    const diagnostic = await this.diagnostics.diagnose(root)
    return diagnostic.status === 'ready' &&
      diagnostic.manifest?.bundleVersion === selection.version &&
      diagnostic.manifestSha256 === selection.manifestSha256
      ? readyRuntimeDiagnostic(diagnostic)
      : undefined
  }

  private reportProgress(progress: PrimaryRuntimeInstallerProgress): void {
    try {
      void Promise.resolve(this.input.onProgress?.(progress)).catch(() => undefined)
    } catch {
      // Observability must not weaken fail-closed installation behavior.
    }
  }
}

export class PrimaryRuntimeInstallValidationError extends Error {
  constructor(readonly diagnostic: PrimaryRuntimeDiagnostic) {
    super('Primary Runtime release failed diagnostics.')
    this.name = 'PrimaryRuntimeInstallValidationError'
  }
}

async function ensureVerifiedArchive({
  archivePath,
  descriptor,
  releaseProvider,
  signal,
  beforeDownload,
  onProgress
}: {
  archivePath: string
  descriptor: PrimaryRuntimeReleaseDescriptor
  releaseProvider: PrimaryRuntimeReleaseProvider
  signal: AbortSignal
  beforeDownload: () => Promise<void>
  onProgress?: (
    progress: import('./PrimaryRuntimeReleaseProvider').PrimaryRuntimeDownloadProgress
  ) => void
}): Promise<void> {
  if (await verifyArchiveFile(archivePath, descriptor).catch(() => false)) return
  await rm(archivePath, { force: true })
  await beforeDownload()
  try {
    const downloaded = await releaseProvider.downloadArchive(
      descriptor,
      archivePath,
      signal,
      onProgress
    )
    if (downloaded.path !== archivePath) {
      throw new Error('Primary Runtime release provider wrote the archive to an unexpected path.')
    }
    if (
      downloaded.sizeBytes !== descriptor.archiveSizeBytes ||
      downloaded.sha256 !== descriptor.archiveSha256 ||
      !(await verifyArchiveFile(archivePath, descriptor))
    ) {
      throw new Error('Primary Runtime archive did not pass final file verification.')
    }
  } catch (error) {
    await rm(archivePath, { force: true }).catch(() => undefined)
    throw error
  }
}

async function verifyArchiveFile(
  archivePath: string,
  descriptor: PrimaryRuntimeReleaseDescriptor
): Promise<boolean> {
  const details = await lstat(archivePath)
  if (!details.isFile() || details.size !== descriptor.archiveSizeBytes) return false
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(archivePath)) {
    digest.update(chunk)
  }
  return digest.digest('hex') === descriptor.archiveSha256
}

async function extractRuntimeZip(
  archivePath: string,
  targetRoot: string,
  signal: AbortSignal,
  maxUnpackedBytes: number,
  beforeWrite: (bytes: number) => Promise<void>
): Promise<void> {
  const archive = await openZip(archivePath)
  try {
    const { entries, diskBytes } = await planExtraction(
      archive,
      targetRoot,
      signal,
      maxUnpackedBytes
    )
    await beforeWrite(diskBytes)
    await mkdir(targetRoot, { recursive: true })
    for (const { entry, path } of entries) {
      throwIfAborted(signal)
      if (isDirectoryEntry(entry)) {
        await mkdir(path, { recursive: true })
        continue
      }
      await mkdir(dirname(path), { recursive: true })
      const stream = await openEntryReadStream(archive, entry)
      await pipeline(stream, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal })
      const mode = unixFileMode(entry)
      if (mode !== null) await chmod(path, mode)
    }
  } finally {
    archive.close()
  }
}

function planExtraction(
  archive: yauzl.ZipFile,
  targetRoot: string,
  signal: AbortSignal,
  maxUnpackedBytes: number
): Promise<{ entries: { entry: yauzl.Entry; path: string }[]; diskBytes: number }> {
  if (archive.entryCount > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Primary Runtime archive contains too many entries.')
  }
  const entries: { entry: yauzl.Entry; path: string }[] = []
  let unpackedBytes = 0
  let diskBytes = 0
  return new Promise((resolvePlan, reject) => {
    archive.once('error', reject)
    archive.once('end', () => resolvePlan({ entries, diskBytes }))
    archive.on('entry', (entry: yauzl.Entry) => {
      try {
        throwIfAborted(signal)
        if (entries.length >= MAX_ARCHIVE_ENTRIES) {
          throw new Error('Primary Runtime archive contains too many entries.')
        }
        if (isSymlinkEntry(entry) || entry.isEncrypted()) {
          throw new Error('Primary Runtime archive contains a symbolic link or encrypted entry.')
        }
        const path = resolve(targetRoot, normalizedArchivePath(entry.fileName))
        if (path === targetRoot || !isPathInside(targetRoot, path)) {
          throw new Error('Primary Runtime archive contains a path outside the runtime root.')
        }
        unpackedBytes = checkedUnpackedBytes(
          unpackedBytes,
          entry.uncompressedSize,
          maxUnpackedBytes
        )
        // Account for filesystem allocation and directory entries as well as
        // logical uncompressed bytes. yauzl validates actual stream sizes.
        diskBytes += (Math.ceil(entry.uncompressedSize / 4096) + 1) * 4096
        entries.push({ entry, path })
        archive.readEntry()
      } catch (error) {
        reject(error)
      }
    })
    archive.readEntry()
  })
}

function checkedUnpackedBytes(total: number, entrySize: number, maxUnpackedBytes: number): number {
  if (!Number.isSafeInteger(entrySize) || entrySize < 0) {
    throw new Error('Primary Runtime archive contains an entry with an invalid size.')
  }
  const next = total + entrySize
  if (!Number.isSafeInteger(next) || next > maxUnpackedBytes) {
    throw new Error('Primary Runtime archive expands beyond the configured size limit.')
  }
  return next
}

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolvePromise, rejectPromise) => {
    yauzl.open(
      path,
      { autoClose: false, lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (error, archive) => {
        if (error || !archive) {
          rejectPromise(error ?? new Error('Primary Runtime archive could not be opened.'))
          return
        }
        resolvePromise(archive)
      }
    )
  })
}

function openEntryReadStream(
  archive: yauzl.ZipFile,
  entry: yauzl.Entry
): Promise<NodeJS.ReadableStream> {
  return new Promise((resolvePromise, rejectPromise) => {
    archive.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        rejectPromise(error ?? new Error('Primary Runtime archive entry could not be opened.'))
        return
      }
      resolvePromise(stream)
    })
  })
}

function isDirectoryEntry(entry: yauzl.Entry): boolean {
  return entry.fileName.endsWith('/')
}

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  return ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000
}

async function freezeRuntimeTree(root: string): Promise<void> {
  const tree = await inspectRuntimeTree(root)
  // A Runtime can contain hundreds of thousands of package files. Keep the
  // libuv filesystem queue busy without issuing an unbounded chmod burst.
  await forEachRuntimePath(tree.files, async (path) => {
    const mode = (await stat(path)).mode
    await chmod(path, mode & 0o111 ? 0o555 : 0o444)
  })
  await forEachRuntimePath(tree.directories, (path) => chmod(path, 0o555))
}

async function makeRuntimeTreeWritable(root: string): Promise<void> {
  const tree = await inspectRuntimeTree(root)
  await forEachRuntimePath(tree.directories, (path) => chmod(path, 0o700))
  await forEachRuntimePath(tree.files, (path) => chmod(path, 0o600))
}

async function inspectRuntimeTree(
  root: string
): Promise<{ directories: string[]; files: string[] }> {
  const pendingDirectories = [root]
  const directories: string[] = []
  const files: string[] = []
  while (pendingDirectories.length > 0) {
    const directory = pendingDirectories.pop()
    if (directory === undefined) break
    directories.push(directory)
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) pendingDirectories.push(path)
      else if (entry.isFile()) files.push(path)
      else {
        throw new Error('Primary Runtime extraction created an unsupported filesystem entry.')
      }
    }
  }
  return { directories, files }
}

async function forEachRuntimePath(
  paths: readonly string[],
  action: (path: string) => Promise<void>
): Promise<void> {
  let nextIndex = 0
  const workerCount = Math.min(RUNTIME_TREE_FS_CONCURRENCY, paths.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < paths.length) {
      const path = paths[nextIndex]
      nextIndex += 1
      if (path === undefined) return
      await action(path)
    }
  })
  // Do not return while another worker can still mutate a tree that the caller
  // may immediately remove after an error.
  const results = await Promise.allSettled(workers)
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason
  }
}

async function readAvailableDiskBytes(path: string): Promise<number> {
  const filesystem = await statfs(path)
  return filesystem.bavail * filesystem.bsize
}

async function assertDiskCapacity(
  path: string,
  requiredBytes: number,
  availableDiskBytes: (path: string) => Promise<number>
): Promise<void> {
  const availableBytes = await availableDiskBytes(path)
  if (!Number.isFinite(availableBytes) || availableBytes < requiredBytes) {
    throw new Error('Primary Runtime installation does not have enough free disk space.')
  }
}

function assertSupportedDescriptor(
  descriptor: PrimaryRuntimeReleaseDescriptor,
  maxArchiveBytes: number
): void {
  if (descriptor.archiveFormat !== 'zip') {
    throw new Error('Primary Runtime release archive format is not supported.')
  }
  if (descriptor.archiveSizeBytes > maxArchiveBytes) {
    throw new Error('Primary Runtime release archive exceeds the configured size limit.')
  }
  if (!/^[a-f0-9]{64}$/u.test(descriptor.archiveSha256)) {
    throw new Error('Primary Runtime release archive SHA256 is invalid.')
  }
}

function assertInstallBudget(budget: PrimaryRuntimeInstallBudget | undefined): void {
  if (!budget) return
  for (const [name, value] of Object.entries(budget)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`Primary Runtime ${name} must be a positive safe integer.`)
    }
  }
  if (budget.maxArchiveBytes > DEFAULT_MAX_ARCHIVE_BYTES) {
    throw new Error('Primary Runtime archive budget exceeds the installer hard limit.')
  }
  if (budget.maxUnpackedBytes > MAX_UNPACKED_RUNTIME_BYTES) {
    throw new Error('Primary Runtime unpacked budget exceeds the installer hard limit.')
  }
}

function installBudgetFor(
  descriptor: PrimaryRuntimeReleaseDescriptor,
  configuredBudget: PrimaryRuntimeInstallBudget | undefined
): PrimaryRuntimeInstallBudget {
  const budget = descriptor.budget ?? configuredBudget
  if (!budget) {
    return {
      maxArchiveBytes: DEFAULT_MAX_ARCHIVE_BYTES,
      maxUnpackedBytes: MAX_UNPACKED_RUNTIME_BYTES,
      minimumFreeDiskBytes: STAGING_DISK_HEADROOM_BYTES
    }
  }
  assertInstallBudget(budget)
  return budget
}

function normalizedArchivePath(path: string): string {
  const normalized = path.replace(/\\/gu, '/').replace(/^\/+/u, '')
  if (
    !normalized ||
    isAbsolute(path) ||
    normalized.split('/').includes('..') ||
    /^[A-Za-z]:\//u.test(normalized)
  ) {
    throw new Error('Primary Runtime archive contains an unsafe path.')
  }
  return normalized
}

function unixFileMode(entry: yauzl.Entry): number | null {
  // Primary Runtime archives are written on Unix with the file mode in the
  // central-directory attributes. Restore that audited mode instead of
  // guessing from an executable path: macOS application bundles keep their
  // entry points below `.app/Contents/MacOS`, not a `bin/` directory.
  const hostSystem = entry.versionMadeBy >>> 8
  if (hostSystem !== 3) return null
  return (entry.externalFileAttributes >>> 16) & 0o777
}

function isPathInside(root: string, path: string): boolean {
  const diff = relative(root, path)
  return diff === '' || (!diff.startsWith('..') && !isAbsolute(diff))
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
      return false
    throw error
  }
}

async function removeRuntimeTree(root: string): Promise<void> {
  await makeRuntimeTreeWritable(root)
  await rm(root, { recursive: true, force: true })
}

async function cleanupPartialDownloads(downloadsRoot: string): Promise<void> {
  const entries = await readdir(downloadsRoot, { withFileTypes: true }).catch(() => [])
  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.includes('.part-'))
      .map((entry) => rm(join(downloadsRoot, entry.name), { force: true }))
  )
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('Primary Runtime installation was cancelled.', 'AbortError')
  }
}

function readyRuntimeDiagnostic(
  diagnostic: PrimaryRuntimeDiagnostic
): PrimaryRuntimeReadyDiagnostic {
  if (
    diagnostic.status !== 'ready' ||
    !diagnostic.root ||
    !diagnostic.manifest ||
    !diagnostic.manifestSha256 ||
    !diagnostic.dependencies
  ) {
    throw new PrimaryRuntimeInstallValidationError(diagnostic)
  }

  return {
    ...diagnostic,
    status: 'ready',
    root: diagnostic.root,
    manifest: diagnostic.manifest,
    manifestSha256: diagnostic.manifestSha256,
    dependencies: diagnostic.dependencies
  }
}
