import { execFile } from 'node:child_process'
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { runtimeBundleFormatVersion } from '../../../../primary-runtime/bundle-manifest.mjs'
import { PrimaryRuntimeDiagnostics } from './PrimaryRuntimeDiagnostics'
import { PrimaryRuntimeInstaller } from './PrimaryRuntimeInstaller'

const build = promisify(execFile)
const target = process.platform + '-' + process.arch
const builder = resolve(
  import.meta.dirname,
  '../../../../primary-runtime/scripts/build-synthetic-runtime.mjs'
)
const diagnostics = new PrimaryRuntimeDiagnostics({ allowSyntheticTestRuntime: true })
let scratch: string

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'daswork-runtime-bundle-'))
})

afterAll(async () => {
  async function writable(root: string): Promise<void> {
    await chmod(root, 0o700)
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isDirectory()) await writable(join(root, entry.name))
      else await chmod(join(root, entry.name), 0o600)
    }
  }
  if (scratch) {
    await writable(scratch)
    await rm(scratch, { recursive: true, force: true })
  }
})

describe('Primary Runtime bundle contract', () => {
  it('installs and diagnoses both synthetic releases through the desktop entry points', async () => {
    const cacheRoot = join(scratch, 'cache')
    for (const version of ['0.0.0-synthetic.1', '0.0.0-synthetic.2']) {
      const { stdout } = await build(process.execPath, [
        builder,
        '--output',
        join(scratch, version),
        '--version',
        version
      ])
      const metadata = JSON.parse(stdout) as {
        targets: Array<{
          target: string
          archivePath: string
          archiveSizeBytes: number
          archiveSha256: string
        }>
      }
      const archive = metadata.targets.find((entry) => entry.target === target)!
      const descriptor = {
        version,
        archiveFormat: 'zip' as const,
        archiveSizeBytes: archive.archiveSizeBytes,
        archiveSha256: archive.archiveSha256
      }
      const installer = new PrimaryRuntimeInstaller({
        cacheRoot,
        diagnostics,
        availableDiskBytes: async () => 80 * 1024 ** 3,
        releaseProvider: {
          getRelease: async () => descriptor,
          downloadArchive: async (_, path) => {
            await mkdir(dirname(path), { recursive: true })
            await copyFile(archive.archivePath, path)
            return {
              path,
              sizeBytes: descriptor.archiveSizeBytes,
              sha256: descriptor.archiveSha256
            }
          }
        }
      })
      const installed = await installer.install(new AbortController().signal)
      const diagnostic = await diagnostics.diagnose(installed.activeRoot)
      expect(diagnostic).toMatchObject({
        status: 'ready',
        manifest: {
          bundleFormatVersion: runtimeBundleFormatVersion,
          bundleVersion: descriptor.version
        },
        dependencies: {
          binaries: expect.arrayContaining([expect.objectContaining({ name: 'soffice' })])
        }
      })
      await expect(
        new PrimaryRuntimeDiagnostics().diagnose(installed.activeRoot)
      ).resolves.toMatchObject({
        status: 'broken',
        issues: [expect.objectContaining({ code: 'synthetic-test-runtime-disallowed' })]
      })
    }
  })

  it('gives a recovery instruction for an unsupported bundle format', async () => {
    const old = join(scratch, 'invalid-format')
    await mkdir(old)
    await writeFile(join(old, 'runtime.json'), JSON.stringify({ bundleFormatVersion: 1 }))
    await expect(diagnostics.diagnose(old)).resolves.toMatchObject({
      status: 'broken',
      issues: [
        expect.objectContaining({
          code: 'invalid-manifest',
          message: expect.stringContaining(
            'Install or repair using the latest Primary Runtime package'
          )
        })
      ]
    })
  })
})
