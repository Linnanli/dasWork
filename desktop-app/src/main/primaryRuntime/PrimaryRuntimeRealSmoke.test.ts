import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'

import { afterEach, describe, expect, it } from 'vitest'

import { DesktopHostCapabilityRuntime } from '../appTools/DesktopHostCapabilityRuntime'
import {
  readPrimaryRuntimeBundledPluginDescriptors,
  RuntimeOwnedSkillManager
} from '../bundledPlugins'
import { PrimaryRuntimeLocator } from './PrimaryRuntimeLocator'
import { PrimaryRuntimeService } from './PrimaryRuntimeService'
import {
  documentSkillNames,
  runtimeBundleFormatVersion
} from '../../../../primary-runtime/bundle-manifest.mjs'

const candidateArchive = process.env.DASWORK_PRIMARY_RUNTIME_CANDIDATE_ARCHIVE?.trim()
const candidateVersion = process.env.DASWORK_PRIMARY_RUNTIME_CANDIDATE_VERSION?.trim()
const candidateSha256 = process.env.DASWORK_PRIMARY_RUNTIME_CANDIDATE_SHA256?.trim().toLowerCase()
const realRuntimeSmokeEnabled = process.env.DASWORK_REAL_PRIMARY_RUNTIME_SMOKE === '1'
// P3a proves native installer correctness. P3b owns the cold-install timing
// budget, so this collection ceiling must accommodate the slower fixed Intel
// Mac runner without changing the reviewed product budget.
const realRuntimeSmokeTimeoutMs = 15 * 60 * 1000
const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map(removeRuntimeCache))
}, realRuntimeSmokeTimeoutMs)

describe.skipIf(!realRuntimeSmokeEnabled)('Primary Runtime real integration', () => {
  it(
    'installs the Claude Skill scripts and publishes the managed tool paths',
    async () => {
      expect(candidateArchive, 'real Runtime gate requires a P1a candidate archive').toBeTruthy()
      expect(candidateVersion, 'real Runtime gate requires a P1a candidate version').toBeTruthy()
      expect(candidateSha256, 'real Runtime gate requires a P1a candidate SHA256').toMatch(
        /^[a-f0-9]{64}$/u
      )
      const archiveDetails = await stat(candidateArchive!)
      const cacheRoot = await mkdtemp(join(tmpdir(), 'primary-runtime-real-smoke-'))
      directories.push(cacheRoot)
      const service = new PrimaryRuntimeService({
        cacheRoot,
        locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
        releaseProvider: {
          getRelease: async () => ({
            version: candidateVersion!,
            archiveFormat: 'zip',
            archiveSizeBytes: archiveDetails.size,
            archiveSha256: candidateSha256!
          }),
          downloadArchive: async (_descriptor, destinationPath, signal) => {
            await mkdir(dirname(destinationPath), { recursive: true })
            await pipeline(
              createReadStream(candidateArchive!),
              createWriteStream(destinationPath),
              {
                signal
              }
            )
            return {
              path: destinationPath,
              sizeBytes: archiveDetails.size,
              sha256: await sha256File(destinationPath)
            }
          }
        }
      })
      let toolLoadCount = 0
      const capabilities = new DesktopHostCapabilityRuntime({
        workspaceDependencies: {
          diagnoseDependencies: () => service.diagnoseDependencies(),
          async loadDependencies() {
            toolLoadCount += 1
            return service.loadDependencies()
          }
        }
      })

      const install = await service.install()
      const diagnostic = await service.diagnoseDependencies()
      expect(diagnostic).toMatchObject({
        status: 'ready',
        root: install.activeRoot,
        manifest: { bundleFormatVersion: runtimeBundleFormatVersion }
      })

      capabilities.updatePrimaryRuntimeState({ diagnostic, runtimePluginsSynchronized: false })
      const beforeSkillSync = await capabilities.snapshot()
      expect(beforeSkillSync.presentationsEligible).toBe(true)
      expect(beforeSkillSync.workspaceInstructionsEnabled).toBe(false)
      expect(beforeSkillSync.availableToolNames).toContain('load_workspace_dependencies')

      const codexHome = join(cacheRoot, 'codex-home')
      await mkdir(codexHome)
      const installedSkills = await new RuntimeOwnedSkillManager({
        codexHome,
        runtimeRoot: install.activeRoot,
        bundleVersion: install.version,
        manifest: install.diagnostic.manifest
      }).reconcile()
      expect(installedSkills.copiedSkills.sort()).toEqual([...documentSkillNames].sort())
      const installedSkillsRoot = dirname(dirname(installedSkills.skillPaths[0]))
      for (const { path, sha256 } of install.diagnostic.manifest.bundledSkills) {
        const destination = join(installedSkillsRoot, path.slice('skills/'.length))
        expect(await sha256File(destination)).toBe(sha256)
        if (process.platform !== 'win32') {
          const source = await stat(join(install.activeRoot, path))
          expect((await stat(destination)).mode & 0o100).toBe(source.mode & 0o100)
        }
      }

      capabilities.updatePrimaryRuntimeState({ diagnostic, runtimePluginsSynchronized: true })
      const snapshot = await capabilities.snapshot()
      expect(snapshot.presentationsEligible).toBe(true)
      expect(snapshot.workspaceInstructionsEnabled).toBe(true)
      expect(snapshot.availableToolNames).toContain('load_workspace_dependencies')

      const result = await capabilities.dispatch({
        namespace: 'daswork_app',
        tool: 'load_workspace_dependencies',
        arguments: {},
        threadId: 'primary-runtime-real-smoke'
      })
      expect(result.success).toBe(true)
      expect(toolLoadCount).toBe(1)

      const text = result.contentItems.find((item) => item.type === 'inputText')?.text
      expect(text).toBeTruthy()
      const dependencies = await service.loadDependencies()
      expect(text).toBe(dependencies.text)
      expect(dependencies.bundleVersion).toBe(diagnostic.manifest?.bundleVersion)
      expect(dependencies.binaries.soffice).toBeTruthy()
      expect(text).toContain('Office workflow:')
      expect(text).toContain('set DASWORK_SOFFICE to the listed soffice path')
      expect(text).toContain('Set PYTHONPATH to the listed package directories')
      expect(dependencies).not.toHaveProperty('root')
      expect(dependencies).not.toHaveProperty('nodePackages')
      if (dependencies.node) expectRuntimePath(install.activeRoot, dependencies.node)
      if (dependencies.nodeModules) expectRuntimePath(install.activeRoot, dependencies.nodeModules)
      if (dependencies.python) expectRuntimePath(install.activeRoot, dependencies.python)
      for (const pythonPackages of dependencies.pythonPackages ?? []) {
        expectRuntimePath(install.activeRoot, pythonPackages)
      }
      for (const binary of Object.values(dependencies.binaries)) {
        expectRuntimePath(install.activeRoot, binary)
      }
      for (const font of Object.values(dependencies.fonts)) {
        expectRuntimePath(install.activeRoot, font)
      }

      const descriptors = await readPrimaryRuntimeBundledPluginDescriptors(diagnostic)
      expect(descriptors).toEqual([])
    },
    realRuntimeSmokeTimeoutMs
  )
})

function expectRuntimePath(runtimeRoot: string, candidate: string): void {
  expect(isAbsolute(candidate)).toBe(true)
  const difference = relative(runtimeRoot, candidate)
  expect(difference === '' || (!difference.startsWith('..') && !isAbsolute(difference))).toBe(true)
}

async function sha256File(path: string): Promise<string> {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

async function removeRuntimeCache(root: string): Promise<void> {
  await makeWritable(root)
  await rm(root, { recursive: true, force: true })
}

async function makeWritable(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      await makeWritable(path)
      await chmod(path, 0o700)
    } else if (entry.isFile()) {
      await chmod(path, 0o600)
    }
  }
  await chmod(root, 0o700).catch(() => undefined)
}
