import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import JSZip from 'jszip'
import {
  officeFontConfigFile,
  officeSkillNames,
  officeWorkflowFile,
  pythonPackageMetadataPath,
  requiredPythonPackages
} from '../../../../primary-runtime/bundle-manifest.mjs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  PrimaryRuntimeActivePointer,
  sha256File,
  versionDirectoryForArchive
} from './PrimaryRuntimeActivePointer'
import { PrimaryRuntimeDiagnostics } from './PrimaryRuntimeDiagnostics'
import { PrimaryRuntimeLocator } from './PrimaryRuntimeLocator'
import { parsePrimaryRuntimeManifest } from './PrimaryRuntimeManifest'
import { PrimaryRuntimePostInstallError } from './PrimaryRuntimePostInstallError'
import {
  PrimaryRuntimeService,
  type PrimaryRuntimeInstallCallError,
  type PrimaryRuntimeTelemetryEvent
} from './PrimaryRuntimeService'
import type { PrimaryRuntimeManifest, PrimaryRuntimeReleaseDescriptor } from './primaryRuntimeTypes'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map(removeFixtureDirectory))
})

describe('PrimaryRuntime manifest parsing', () => {
  it('rejects absolute and traversing paths before diagnostics run', () => {
    expect(() =>
      parsePrimaryRuntimeManifest({
        ...manifest(),
        node: { path: '/usr/bin/node' }
      })
    ).toThrow()
    expect(() =>
      parsePrimaryRuntimeManifest({
        ...manifest(),
        nodePackages: [{ name: 'pptxgenjs', path: '../pptxgenjs' }]
      })
    ).toThrow()
  })

  it('only accepts the fixed repository-owned synthetic marker and package name', () => {
    expect(
      parsePrimaryRuntimeManifest({
        ...manifest(),
        nodePackages: [
          ...manifest().nodePackages,
          {
            name: '@daswork/test-artifact-tool',
            version: '0.0.0-synthetic',
            path: 'node_modules/@daswork/test-artifact-tool'
          }
        ],
        syntheticTestOnly: {
          kind: 'daswork-primary-runtime-synthetic-test.v1',
          requiredNodePackage: '@daswork/test-artifact-tool'
        }
      })
    ).toMatchObject({
      syntheticTestOnly: { requiredNodePackage: '@daswork/test-artifact-tool' }
    })
    expect(() =>
      parsePrimaryRuntimeManifest({
        ...manifest(),
        syntheticTestOnly: {
          kind: 'daswork-primary-runtime-synthetic-test.v1',
          requiredNodePackage: '@oai/artifact-tool'
        }
      })
    ).toThrow()
  })
})

describe('PrimaryRuntimeLocator', () => {
  it('prefers an explicit development root, then a valid active pointer', async () => {
    const developmentRoot = await fixtureRuntime()
    const cacheRoot = await fixtureDirectory()
    const cachedRoot = await publishFixtureRuntime(cacheRoot, 'cached-runtime')

    const allowed = new PrimaryRuntimeLocator({
      env: { DASWORK_PRIMARY_RUNTIME_ROOT: developmentRoot },
      allowDevelopmentRoot: true,
      appCacheRoot: cacheRoot
    })
    await expect(allowed.locate()).resolves.toMatchObject({
      kind: 'development',
      path: developmentRoot
    })

    const disallowed = new PrimaryRuntimeLocator({
      env: { DASWORK_PRIMARY_RUNTIME_ROOT: developmentRoot },
      allowDevelopmentRoot: false,
      appCacheRoot: cacheRoot
    })
    await expect(disallowed.locate()).resolves.toMatchObject({
      kind: 'active-cache',
      path: cachedRoot
    })
  })

  it('does not resolve a cache path when the pointer is malformed or escapes versions', async () => {
    const cacheRoot = await fixtureDirectory()
    await writeFile(join(cacheRoot, 'active.json'), '{"directory":"../outside"}\n')
    await expect(
      new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }).locate()
    ).resolves.toBeNull()
  })
})

describe('PrimaryRuntimeService', () => {
  it('returns a safe disabled status when no trusted release provider is configured', async () => {
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => null },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    await expect(service.getUserStatus()).resolves.toEqual({
      state: 'disabled',
      message: '此版本尚未配置 Primary Runtime 发布服务。',
      recovery: '请联系管理员配置受信任的 Runtime 发布服务。',
      canInstallOrRepair: false,
      canRunUpdate: false,
      canCancel: false
    })
  })

  it('returns ready state without exposing the active Runtime root', async () => {
    const root = await fixtureRuntime()
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      cacheRoot: await fixtureDirectory(),
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => ({
          version: '2026.9.7-target',
          archiveFormat: 'zip',
          archiveSizeBytes: 1,
          archiveSha256: '0'.repeat(64)
        }),
        downloadArchive: vi.fn()
      }
    })

    const status = await service.getUserStatus()

    expect(status).toMatchObject({
      state: 'ready',
      currentVersion: '2026.9.6-fixture',
      canInstallOrRepair: true,
      canRunUpdate: true,
      canCancel: false
    })
    expect(JSON.stringify(status)).not.toContain(root)
  })

  it('does not install on an unsupported target', async () => {
    const diagnostics = new PrimaryRuntimeDiagnostics()
    const root = await fixtureRuntime()
    vi.spyOn(diagnostics, 'diagnose').mockResolvedValue({
      status: 'unsupported',
      root,
      manifest: manifest(),
      issues: [{ code: 'unsupported-target', message: 'fixture target mismatch' }]
    })
    const downloadArchive = vi.fn()
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      cacheRoot: await fixtureDirectory(),
      diagnostics,
      releaseProvider: {
        getRelease: async () => ({
          version: '2026.9.7-target',
          archiveFormat: 'zip',
          archiveSizeBytes: 1,
          archiveSha256: '0'.repeat(64)
        }),
        downloadArchive
      }
    })

    await expect(service.updateIfAvailable()).resolves.toBeUndefined()
    expect(downloadArchive).not.toHaveBeenCalled()
  })

  it('surfaces a renderer-safe update-check failure without retaining its raw detail', async () => {
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => null },
      cacheRoot: await fixtureDirectory(),
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => {
          throw new Error('TLS certificate rejected')
        },
        downloadArchive: vi.fn()
      }
    })

    await expect(service.updateIfAvailable()).rejects.toThrow('TLS certificate rejected')
    const status = await service.getUserStatus()
    expect(status).toMatchObject({
      state: 'failed',
      failureKind: 'network',
      failureCategory: 'network_fetch_failed',
      failureStage: 'resolve_manifest',
      failureDomain: 'network',
      errorCode: 'primary_runtime_tls_validation_failed',
      retryable: true,
      runtimeActive: false,
      pluginReady: false
    })
    expect(JSON.stringify(status)).not.toContain('private.example.test')
    expect(JSON.stringify(status)).not.toContain('token=hidden')
  })

  it('loads stable workspace dependency text from a healthy local fixture runtime', async () => {
    const root = await fixtureRuntime()
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    const result = await service.loadDependencies()

    expect(result.node).toBe(join(root, 'bin', 'node'))
    expect(result.nodeModules).toBe(join(root, 'node_modules'))
    expect(result.python).toBe(join(root, 'bin', 'python'))
    expect(result.pythonPackages).toEqual([join(root, 'python-packages')])
    expect(result.binaries).toMatchObject({ soffice: join(root, 'bin', 'soffice') })
    expect(result.fonts).toMatchObject({
      'noto-sans-cjk-sc': join(root, 'fonts', 'NotoSansCJKsc-Regular.otf')
    })
    expect(result).not.toHaveProperty('root')
    expect(result).not.toHaveProperty('nodePackages')
    expect(result.text).toContain('Use only the following verified Primary Runtime paths.')
    expect(result.text).toContain('Runtime Python packages:')
    expect(result.text).toContain(
      `Office workflow: ${join(root, 'python-packages', officeWorkflowFile)}`
    )
    expect(result.text).toContain('Runtime fonts:')
    expect(result.text).not.toContain('Primary Runtime root:')
  })

  it('refuses workspace dependency paths when LibreOffice is missing', async () => {
    const root = await fixtureRuntime()
    await rm(join(root, 'bin', 'soffice'), { force: true })
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    await expect(new PrimaryRuntimeDiagnostics().diagnose(root)).resolves.toMatchObject({
      status: 'broken',
      issues: expect.arrayContaining([expect.objectContaining({ code: 'missing-file' })])
    })
    await expect(service.loadDependencies()).rejects.toMatchObject({
      name: 'PrimaryRuntimeUnavailableError',
      status: 'broken',
      issues: expect.arrayContaining([expect.objectContaining({ code: 'missing-file' })])
    })
  })

  it('refuses workspace dependency paths when an Office skill is missing or altered', async () => {
    const root = await fixtureRuntime()
    await rm(join(root, 'skills', 'office-pptx', 'SKILL.md'), { force: true })
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    await expect(service.loadDependencies()).rejects.toMatchObject({
      name: 'PrimaryRuntimeUnavailableError',
      status: 'broken',
      issues: expect.arrayContaining([expect.objectContaining({ code: 'missing-file' })])
    })

    const alteredRoot = await fixtureRuntime()
    await writeFile(join(alteredRoot, 'skills', 'office-pptx', 'SKILL.md'), '# altered\n')
    const alteredService = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: alteredRoot }) },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    await expect(alteredService.loadDependencies()).rejects.toMatchObject({
      name: 'PrimaryRuntimeUnavailableError',
      status: 'broken',
      issues: expect.arrayContaining([
        expect.objectContaining({ code: 'bundled-skill-digest-mismatch' })
      ])
    })
  })

  it('accepts locked non-executable Node packages in the Runtime dependency closure', async () => {
    const root = await fixtureRuntime()
    const typePackageRoot = join(root, 'node_modules', '@types', 'node')
    const metadataPackageRoot = join(root, 'node_modules', 'https')
    await mkdir(typePackageRoot, { recursive: true })
    await mkdir(metadataPackageRoot, { recursive: true })
    await writeFile(
      join(typePackageRoot, 'package.json'),
      JSON.stringify({ name: '@types/node', version: '22.19.17', types: 'index.d.ts' })
    )
    await writeFile(join(typePackageRoot, 'index.d.ts'), 'export {}\n')
    await writeFile(
      join(metadataPackageRoot, 'package.json'),
      JSON.stringify({ name: 'https', version: '1.0.0', main: 'index.js' })
    )
    await writeFile(
      join(root, 'runtime.json'),
      JSON.stringify(
        manifest({
          nodePackages: [
            { name: 'pptxgenjs', version: '4.0.1', path: 'node_modules/pptxgenjs' },
            { name: '@types/node', version: '22.19.17', path: 'node_modules/@types/node' },
            { name: 'https', version: '1.0.0', path: 'node_modules/https', entryRequired: false }
          ]
        }),
        null,
        2
      )
    )

    await expect(new PrimaryRuntimeDiagnostics().diagnose(root)).resolves.toMatchObject({
      status: 'ready',
      dependencies: {
        nodePackages: expect.arrayContaining([
          expect.objectContaining({ name: '@types/node', path: typePackageRoot }),
          expect.objectContaining({ name: 'https', path: metadataPackageRoot })
        ])
      }
    })
  })

  it('rejects synthetic Runtime manifests unless this explicit test lane is enabled', async () => {
    const root = await fixtureRuntime()
    const syntheticManifest = manifest({
      nodePackages: [
        ...manifest().nodePackages,
        {
          name: '@daswork/test-artifact-tool',
          version: '0.0.0-synthetic',
          path: 'node_modules/@daswork/test-artifact-tool'
        }
      ],
      syntheticTestOnly: {
        kind: 'daswork-primary-runtime-synthetic-test.v1',
        requiredNodePackage: '@daswork/test-artifact-tool'
      }
    })
    await mkdir(join(root, 'node_modules', '@daswork', 'test-artifact-tool'), { recursive: true })
    await writeFile(
      join(root, 'node_modules', '@daswork', 'test-artifact-tool', 'package.json'),
      JSON.stringify({
        name: '@daswork/test-artifact-tool',
        version: '0.0.0-synthetic',
        main: './index.js'
      })
    )
    await writeFile(
      join(root, 'node_modules', '@daswork', 'test-artifact-tool', 'index.js'),
      'export {}\n'
    )
    await writeFile(join(root, 'runtime.json'), JSON.stringify(syntheticManifest, null, 2))

    await expect(new PrimaryRuntimeDiagnostics().diagnose(root)).resolves.toMatchObject({
      status: 'broken',
      issues: [expect.objectContaining({ code: 'synthetic-test-runtime-disallowed' })]
    })
    await expect(
      new PrimaryRuntimeDiagnostics({ allowSyntheticTestRuntime: true }).diagnose(root)
    ).resolves.toMatchObject({ status: 'ready' })
  })

  it('fails closed when a manifest path escapes through a symlink', async () => {
    const outside = await fixtureDirectory()
    await mkdir(join(outside, 'pptxgenjs'), { recursive: true })
    const root = await fixtureRuntime()
    await rm(join(root, 'node_modules', 'pptxgenjs'), { recursive: true, force: true })
    await symlink(join(outside, 'pptxgenjs'), join(root, 'node_modules', 'pptxgenjs'))
    const service = new PrimaryRuntimeService({
      locator: { locate: async () => ({ kind: 'development', path: root }) },
      diagnostics: new PrimaryRuntimeDiagnostics()
    })

    await expect(service.loadDependencies()).rejects.toMatchObject({
      name: 'PrimaryRuntimeUnavailableError',
      status: 'broken',
      issues: expect.arrayContaining([expect.objectContaining({ code: 'path-escape' })])
    })
  })

  it('publishes only a complete immutable version through an atomic pointer', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: '2026.9.7-fixture' })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    const result = await service.install()
    const versionRoot = releaseRoot(cacheRoot, archive.descriptor)
    const pointer = await new PrimaryRuntimeActivePointer(cacheRoot).read()

    expect(result).toMatchObject({
      status: 'installed',
      version: '2026.9.7-fixture',
      activeRoot: versionRoot
    })
    expect(pointer).toMatchObject({
      version: '2026.9.7-fixture',
      archiveSha256: archive.descriptor.archiveSha256,
      directory: versionDirectoryForArchive(archive.descriptor.archiveSha256)
    })
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: '2026.9.7-fixture',
      node: join(versionRoot, 'bin', 'node')
    })
    expect((await readdir(cacheRoot)).some((entry) => entry === 'active')).toBe(false)
    expect((await readdir(cacheRoot)).some((entry) => entry.startsWith('.staging-'))).toBe(false)
    await expect(writeFile(join(versionRoot, 'runtime.json'), '{}')).rejects.toMatchObject({
      code: expect.stringMatching(/EACCES|EPERM/u)
    })
  })

  it('does not copy long release versions into the installed Runtime path', async () => {
    const cacheRoot = await fixtureDirectory()
    const bundleVersion = `${'c'.repeat(40)}-win32-x64-p1a-5`
    const archive = await releaseArchive({ bundleVersion })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    const result = await service.install()

    expect(result.activeRoot).toBe(join(cacheRoot, 'versions', archive.descriptor.archiveSha256))
    expect(result.activeRoot).not.toContain(bundleVersion)
  })

  it('freezes every file when a Runtime tree spans multiple filesystem batches', async () => {
    const cacheRoot = await fixtureDirectory()
    const extraFiles = Array.from({ length: 32 }, (_, index) => ({
      path: `data/batch-${index}.txt`,
      content: `fixture-${index}\n`
    }))
    const archive = await releaseArchive({
      bundleVersion: 'immutable-batches',
      extraFiles
    })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    await expect(service.install()).resolves.toMatchObject({
      status: 'installed',
      version: 'immutable-batches'
    })
    const versionRoot = releaseRoot(cacheRoot, archive.descriptor)
    await Promise.all(
      extraFiles.map(({ path }) =>
        expect(writeFile(join(versionRoot, path), 'changed')).rejects.toMatchObject({
          code: expect.stringMatching(/EACCES|EPERM/u)
        })
      )
    )
  })

  it('restores an audited executable mode outside a bin directory', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({
      bundleVersion: 'macos-bundle-executable',
      manifestOverrides: {
        binaries: [
          ...manifest().binaries.filter((binary) => binary.name !== 'soffice'),
          {
            name: 'soffice',
            required: true,
            path: 'dependencies/native/libreoffice/LibreOffice.app/Contents/MacOS/soffice'
          }
        ]
      },
      extraFiles: [
        {
          path: 'dependencies/native/libreoffice/LibreOffice.app/Contents/MacOS/soffice',
          content: '#!/bin/sh\n',
          mode: 0o755
        }
      ]
    })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    await expect(service.install()).resolves.toMatchObject({
      status: 'installed',
      version: 'macos-bundle-executable'
    })
  })

  it('keeps the existing pointer when a download is truncated or tampered', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({ bundleVersion: 'new-runtime' })
    const service = runtimeServiceWithRelease(cacheRoot, {
      descriptor: {
        ...archive.descriptor,
        archiveSizeBytes: archive.bytes.byteLength + 1
      },
      bytes: archive.bytes
    })

    await expect(service.install()).rejects.toThrow('final file verification')
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'old-healthy'
    })
  })

  it('maps integrity failures to a safe recovery message', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'tampered-runtime' })
    const service = runtimeServiceWithRelease(cacheRoot, {
      descriptor: { ...archive.descriptor, archiveSizeBytes: archive.bytes.byteLength + 1 },
      bytes: archive.bytes
    })

    await expect(service.installOrRepair()).rejects.toThrow('final file verification')
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'failed',
      targetVersion: 'tampered-runtime',
      failureKind: 'integrity',
      callId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
      ),
      operationId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
      ),
      failureCategory: 'checksum_mismatch',
      failureStage: 'verify_checksum',
      failureDomain: 'archive',
      errorCode: 'primary_runtime_checksum_mismatch',
      retryable: false,
      runtimeActive: false,
      pluginReady: false,
      message: '下载的 Primary Runtime 未通过安全校验，未启用该版本。',
      canInstallOrRepair: true,
      canCancel: false
    })
  })

  it('preserves the precise safe stage when skill catalog reload fails', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({ bundleVersion: 'skill-reload-failure' })
    const diagnostics = new PrimaryRuntimeDiagnostics()
    const diagnose = vi.spyOn(diagnostics, 'diagnose')
    const getRelease = vi.fn(async () => archive.descriptor)
    const postActivation = vi
      .fn()
      .mockRejectedValueOnce(
        new PrimaryRuntimePostInstallError('reload_skills', 'Skills catalog reload failed.')
      )
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics,
      releaseProvider: {
        getRelease,
        downloadArchive: (descriptor, destinationPath) =>
          writeFixtureArchive(descriptor, archive.bytes, destinationPath)
      },
      postActivation
    })

    await expect(service.install()).rejects.toThrow('Skills catalog reload failed')
    const activeRoot = releaseRoot(cacheRoot, archive.descriptor)
    expect(diagnose.mock.calls.filter(([path]) => path === activeRoot)).toHaveLength(1)
    const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
    const selected = await pointer.read()
    expect(selected).toMatchObject({
      archiveSha256: archive.descriptor.archiveSha256,
      previous: { version: 'old-healthy' }
    })
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'failed',
      currentVersion: 'skill-reload-failure',
      targetVersion: 'skill-reload-failure',
      failureCategory: 'post_install_failed',
      failureStage: 'reload_skills',
      failureDomain: 'post_install',
      runtimeActive: true,
      pluginReady: false
    })

    getRelease.mockRejectedValue(new Error('feed offline'))
    await expect(service.repair()).resolves.toMatchObject({
      activeRoot,
      archiveSha256: archive.descriptor.archiveSha256
    })
    expect(getRelease).toHaveBeenCalledTimes(1)
    expect(postActivation).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeRoot, version: 'skill-reload-failure' })
    )
    expect(await pointer.read()).toEqual(selected)
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'ready',
      currentVersion: 'skill-reload-failure',
      pluginReady: true
    })
  })

  it('clears the Skill failure when reconnect reconciles the current Runtime', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'skill-reconnect-repair' })
    const service = runtimeServiceWithRelease(cacheRoot, archive)
    const reconcile = vi.fn(async () => {
      throw new PrimaryRuntimePostInstallError('reload_skills', 'Connection lost during reload.')
    })
    const isSkillReady = vi.fn(() => false)
    service.setPostActivationHook(reconcile, isSkillReady)
    await expect(service.install()).rejects.toThrow('Connection lost during reload')
    const diagnostic = await service.diagnoseDependencies()

    service.notifySkillStatusChanged(diagnostic)
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'failed',
      failureStage: 'reload_skills',
      pluginReady: false
    })

    isSkillReady.mockReturnValue(true)
    service.notifySkillStatusChanged(diagnostic)
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'ready',
      currentVersion: 'skill-reconnect-repair',
      pluginReady: true
    })
    await expect(service.getUpdateStatus()).resolves.toMatchObject({ status: 'idle' })
  })

  it('maps missing authorization or provenance to a non-bypassable recovery path', async () => {
    const cacheRoot = await fixtureDirectory()
    const telemetry: PrimaryRuntimeTelemetryEvent[] = []
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => {
          throw new Error('Runtime provenance is awaiting an authorized source record.')
        },
        downloadArchive: vi.fn()
      },
      onTelemetry: (event) => {
        telemetry.push(event)
      }
    })

    await expect(service.installOrRepair()).rejects.toThrow('authorized source')
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'failed',
      callId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
      ),
      operationId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
      ),
      failureKind: 'provenance',
      message: 'Primary Runtime 的授权来源或供应链证明尚未满足要求。',
      recovery: '请联系管理员提供已授权、可审计的 Runtime 发布版本；不会安装替代依赖。'
    })
    expect(telemetry).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'primary_runtime_install_operation_failed',
          safe: expect.objectContaining({
            callId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
            operationId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
            trigger: 'repair',
            release: null,
            target: `${process.platform}-${process.arch}`,
            bundleVersion: null,
            failureCategory: 'invalid_manifest',
            failureStage: 'resolve_manifest',
            failureDomain: 'metadata',
            errorCode: 'primary_runtime_invalid_manifest',
            retryable: false
          }),
          sensitive: {
            redactionApplied: true,
            errorFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/u)
          }
        })
      ])
    )
    expect(JSON.stringify(telemetry)).not.toContain('authorized source')
  })

  it.each([
    [
      'expired manifest',
      'Primary Runtime manifest has expired.',
      'Primary Runtime manifest 已过期。',
      '请等待发布服务刷新 manifest 后重试；当前已启用的 Runtime 不受影响。'
    ],
    [
      'invalid manifest signature',
      'Primary Runtime manifest signature is invalid.',
      'Primary Runtime manifest 签名无法验证。',
      '请联系管理员检查 manifest 签名密钥和发布配置；应用不会安装该候选版本。'
    ],
    [
      'trust conflict',
      'Primary Runtime manifest metadata equivocation was detected.',
      'Primary Runtime 发布元数据与本机已接受的信任记录冲突。',
      '请联系管理员检查发布源和签名记录；应用会保留当前已启用的 Runtime。'
    ]
  ])(
    'surfaces %s feed failures with actionable plugin-center status',
    async (_label, failureMessage, expectedMessage, expectedRecovery) => {
      const cacheRoot = await fixtureDirectory()
      const service = new PrimaryRuntimeService({
        locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
        cacheRoot,
        diagnostics: new PrimaryRuntimeDiagnostics(),
        releaseProvider: {
          getRelease: async () => {
            throw new Error(failureMessage)
          },
          downloadArchive: vi.fn()
        }
      })

      await expect(service.installOrRepair()).rejects.toThrow(failureMessage)
      await expect(service.getUserStatus()).resolves.toMatchObject({
        state: 'failed',
        message: expectedMessage,
        recovery: expectedRecovery
      })
    }
  )

  it('keeps the existing pointer when archive diagnostics fail before publication', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({
      bundleVersion: 'broken-new-runtime',
      manifestOverrides: { nodePackages: [] }
    })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    await expect(service.repair()).rejects.toMatchObject({
      name: 'PrimaryRuntimeInstallValidationError'
    })
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'old-healthy'
    })
  })

  it('keeps prior immutable versions available after an update', async () => {
    const cacheRoot = await fixtureDirectory()
    const previousRoot = await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({ bundleVersion: 'new-healthy' })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    await expect(service.runUpdateNow()).resolves.toMatchObject({
      status: 'installed',
      version: 'new-healthy'
    })
    await expect(new PrimaryRuntimeDiagnostics().diagnose(previousRoot)).resolves.toMatchObject({
      status: 'ready',
      manifest: expect.objectContaining({ bundleVersion: 'old-healthy' })
    })
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'new-healthy'
    })
  })

  it('surfaces checking and update-available states without activating a candidate', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({ bundleVersion: 'new-healthy' })
    let releaseReads = 0
    let resolveRelease!: () => void
    const releaseGate = new Promise<void>((resolve) => {
      resolveRelease = resolve
    })
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => {
          releaseReads += 1
          await releaseGate
          return archive.descriptor
        },
        downloadArchive: vi.fn()
      }
    })

    const check = service.checkForUpdate()
    const concurrentCheck = service.checkForUpdate()
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'checking',
      canInstallOrRepair: false,
      canRunUpdate: false
    })
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'old-healthy'
    })

    resolveRelease()
    await expect(Promise.all([check, concurrentCheck])).resolves.toEqual([
      { available: true, activeVersion: 'old-healthy', version: 'new-healthy' },
      { available: true, activeVersion: 'old-healthy', version: 'new-healthy' }
    ])
    expect(releaseReads).toBe(1)
    await expect(service.getUserStatus()).resolves.toMatchObject({
      state: 'update-available',
      currentVersion: 'old-healthy',
      targetVersion: 'new-healthy',
      canRunUpdate: true
    })
  })

  it('does not install a descriptor above the configured size limit', async () => {
    const cacheRoot = await fixtureDirectory()
    const downloadArchive = vi.fn()
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => ({
          version: 'oversized',
          archiveFormat: 'zip',
          archiveSizeBytes: 3 * 1024 * 1024 * 1024,
          archiveSha256: '0'.repeat(64)
        }),
        downloadArchive
      }
    })

    await expect(service.install()).rejects.toThrow('size limit')
    expect(downloadArchive).not.toHaveBeenCalled()
  })

  it('rejects installation before download when free disk space is insufficient', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'no-space-runtime' })
    const downloadArchive = vi.fn()
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      installerOptions: { availableDiskBytes: async () => 1 },
      releaseProvider: {
        getRelease: async () => archive.descriptor,
        downloadArchive
      }
    })

    await expect(service.install()).rejects.toThrow('enough free disk space')
    expect(downloadArchive).not.toHaveBeenCalled()
  })

  it('preflights only extraction when retrying with an already verified archive', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({
      bundleVersion: 'cached-archive',
      extraFiles: [{ path: 'resource.bin', content: 'x'.repeat(128 * 1024) }]
    })
    const availableDiskBytes = vi
      .fn(async () => Number.MAX_SAFE_INTEGER)
      .mockResolvedValueOnce(Number.MAX_SAFE_INTEGER)
      .mockResolvedValueOnce(0)
    const downloadArchive = vi.fn((descriptor, destinationPath) =>
      writeFixtureArchive(descriptor, archive.bytes, destinationPath)
    )
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      installerOptions: { availableDiskBytes },
      releaseProvider: { getRelease: async () => archive.descriptor, downloadArchive }
    })

    await expect(service.install()).rejects.toThrow('enough free disk space')
    expect(availableDiskBytes).toHaveBeenCalledTimes(2)
    await expect(service.repair()).resolves.toMatchObject({ version: 'cached-archive' })
    expect(availableDiskBytes).toHaveBeenCalledTimes(3)
    expect(downloadArchive).toHaveBeenCalledTimes(1)
  })

  it('preserves the previous Runtime and discards the partial download after ENOSPC', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({ bundleVersion: 'disk-full-during-write' })
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => archive.descriptor,
        downloadArchive: async (_descriptor, destinationPath) => {
          await mkdir(dirname(destinationPath), { recursive: true })
          await writeFile(destinationPath, archive.bytes.slice(0, 16))
          throw Object.assign(new Error('Disk full during download'), { code: 'ENOSPC' })
        }
      }
    })

    await expect(service.install()).rejects.toThrow('Disk full during download')
    await expect(readdir(join(cacheRoot, 'downloads'))).resolves.toEqual([])
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'old-healthy'
    })
  })

  it('rejects unsafe archive paths and preserves the active pointer', async () => {
    const cacheRoot = await fixtureDirectory()
    await publishFixtureRuntime(cacheRoot, 'old-healthy')
    const archive = await releaseArchive({
      bundleVersion: 'unsafe-runtime',
      extraFiles: [{ path: '../escape.txt', content: 'bad' }]
    })
    const service = runtimeServiceWithRelease(cacheRoot, archive)

    await expect(service.install()).rejects.toThrow(/unsafe path|invalid relative path/u)
    await expect(service.loadDependencies()).resolves.toMatchObject({
      bundleVersion: 'old-healthy'
    })
  })

  it('single-flights concurrent installs and exposes in-progress status', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'single-flight-runtime' })
    archive.descriptor.manifestSequence = 9
    let releaseReads = 0
    let releaseDownloads = 0
    let finishDownload!: () => void
    const downloadGate = new Promise<void>((resolve) => {
      finishDownload = resolve
    })
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => {
          releaseReads += 1
          return archive.descriptor
        },
        downloadArchive: async (descriptor, destinationPath, _signal, onProgress) => {
          releaseDownloads += 1
          onProgress?.({
            downloadedBytes: Math.floor(descriptor.archiveSizeBytes / 2),
            totalBytes: descriptor.archiveSizeBytes
          })
          await downloadGate
          return writeFixtureArchive(descriptor, archive.bytes, destinationPath)
        }
      }
    })

    const first = service.install()
    const second = service.install()
    let operationId: string | undefined
    await vi.waitFor(async () => {
      const status = await service.getUserStatus()
      operationId = status.operationId
      expect(status).toMatchObject({
        state: 'downloading',
        targetVersion: 'single-flight-runtime',
        operationId: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
        ),
        downloadedBytes: Math.floor(archive.descriptor.archiveSizeBytes / 2),
        downloadSizeBytes: archive.descriptor.archiveSizeBytes,
        manifestSequence: 9,
        canCancel: true
      })
    })
    await expect(service.getUpdateStatus()).resolves.toEqual({
      status: 'installing',
      version: 'single-flight-runtime'
    })
    finishDownload()

    const results = await Promise.all([first, second])
    expect(results).toHaveLength(2)
    expect(results.map((result) => result.callId)).toEqual([
      expect.stringMatching(/^[0-9a-f-]{36}$/u),
      expect.stringMatching(/^[0-9a-f-]{36}$/u)
    ])
    expect(results[0].callId).not.toBe(results[1].callId)
    expect(results.map((result) => result.operationId)).toEqual([operationId, operationId])
    expect(releaseReads).toBe(1)
    expect(releaseDownloads).toBe(1)
  })

  it('preserves AggregateError details and Error cause for each joined caller', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'correlated-failure-runtime' })
    const activationEntered = deferred()
    const releaseActivation = deferred()
    const innerFailure = new Error('candidate sync failed')
    const rootCause = new Error('rollback restore failed')
    const diagnostics = new PrimaryRuntimeDiagnostics()
    const diagnose = vi.spyOn(diagnostics, 'diagnose')
    const aggregate = new AggregateError([innerFailure], 'post activation failed')
    Object.defineProperty(aggregate, 'cause', {
      value: rootCause,
      configurable: true,
      writable: true
    })
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics,
      postActivation: async () => {
        activationEntered.resolve()
        await releaseActivation.promise
        throw aggregate
      },
      releaseProvider: {
        getRelease: async () => archive.descriptor,
        downloadArchive: (descriptor, destination) =>
          writeFixtureArchive(descriptor, archive.bytes, destination)
      }
    })

    const first = service.install().catch((error: unknown) => error)
    await activationEntered.promise
    expect(diagnose).toHaveBeenCalledTimes(1)
    const status = { state: 'configuring', canCancel: false, runtimeActive: true }
    await expect(service.getUserStatus()).resolves.toMatchObject(status)
    await service.cancelInstall()
    await expect(service.getUserStatus()).resolves.toMatchObject(status)
    const second = service.install().catch((error: unknown) => error)
    releaseActivation.resolve()
    const errors = await Promise.all([first, second])

    for (const error of errors) {
      expect(error).toBeInstanceOf(PrimaryRuntimePostInstallError)
      const { cause } = error as PrimaryRuntimePostInstallError
      expect(cause).toBeInstanceOf(AggregateError)
      expect((cause as AggregateError).errors).toEqual([innerFailure])
      expect((cause as AggregateError).cause).toBe(rootCause)
      expect(error).toMatchObject({
        callId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
        operationId: expect.stringMatching(/^[0-9a-f-]{36}$/u)
      })
    }
    expect(errors[0]).not.toBe(errors[1])
    expect((errors[0] as PrimaryRuntimeInstallCallError).callId).not.toBe(
      (errors[1] as PrimaryRuntimeInstallCallError).callId
    )
    expect((errors[0] as PrimaryRuntimeInstallCallError).operationId).toBe(
      (errors[1] as PrimaryRuntimeInstallCallError).operationId
    )
  })

  it('cancels an in-flight download and removes its incomplete file', async () => {
    const cacheRoot = await fixtureDirectory()
    const archive = await releaseArchive({ bundleVersion: 'cancelled-runtime' })
    let finishDownload!: () => void
    const downloadGate = new Promise<void>((resolve) => {
      finishDownload = resolve
    })
    const service = new PrimaryRuntimeService({
      locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
      cacheRoot,
      diagnostics: new PrimaryRuntimeDiagnostics(),
      releaseProvider: {
        getRelease: async () => archive.descriptor,
        downloadArchive: async (descriptor, destinationPath, signal) => {
          await downloadGate
          if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
          return writeFixtureArchive(descriptor, archive.bytes, destinationPath)
        }
      }
    })

    const installing = service.install()
    await service.cancelInstall()
    finishDownload()

    await expect(installing).rejects.toMatchObject({
      name: 'AbortError',
      callId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      operationId: expect.stringMatching(/^[0-9a-f-]{36}$/u)
    })
    await expect(service.getUpdateStatus()).resolves.toMatchObject({
      status: 'failed',
      cleanedStagingCount: 0
    })
    expect(await readdir(join(cacheRoot, 'downloads')).catch(() => [])).toEqual([])
  })
})

function deferred(): {
  promise: Promise<void>
  resolve(): void
} {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function fixtureDirectory(): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'daswork-primary-runtime-')))
  directories.push(directory)
  return directory
}

async function removeFixtureDirectory(directory: string): Promise<void> {
  await makeFixtureTreeWritable(directory)
  await rm(directory, { recursive: true, force: true })
}

async function makeFixtureTreeWritable(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      await makeFixtureTreeWritable(path)
      await chmod(path, 0o700)
    } else if (entry.isFile()) {
      await chmod(path, 0o600)
    }
  }
  await chmod(root, 0o700).catch(() => undefined)
}

async function fixtureRuntime(
  targetRoot?: string,
  overrides: Partial<PrimaryRuntimeManifest> = {}
): Promise<string> {
  const root = targetRoot ?? (await fixtureDirectory())
  if (targetRoot) await mkdir(root, { recursive: true })

  for (const file of fixtureRuntimeFiles()) {
    const path = join(root, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, file.content, { mode: file.mode })
  }
  await writeFile(join(root, 'runtime.json'), JSON.stringify(manifest(overrides), null, 2))
  return root
}

const fixtureSkill = '# Runtime-owned Office Skill\n'
const fixtureSource = 'runtime source lock\n'

function manifest(overrides: Partial<PrimaryRuntimeManifest> = {}): PrimaryRuntimeManifest {
  return {
    bundleFormatVersion: 4,
    bundleVersion: '2026.9.6-fixture',
    target: { platform: process.platform, arch: process.arch },
    node: { path: 'bin/node', version: '22.0.0' },
    nodePackages: [{ name: 'pptxgenjs', version: '4.0.1', path: 'node_modules/pptxgenjs' }],
    python: {
      path: 'bin/python',
      version: '3.12.0',
      packages: requiredPythonPackages.map((name) => ({
        name,
        version: '1.0.0',
        path: 'python-packages'
      }))
    },
    binaries: ['soffice', 'pdfinfo', 'pdftoppm'].map((name) => ({
      name,
      path: `bin/${name}`,
      required: true
    })),
    fonts: [{ name: 'noto-sans-cjk-sc', path: 'fonts/NotoSansCJKsc-Regular.otf' }],
    bundledSkills: officeSkillNames.map((name) => ({
      path: `skills/${name}/SKILL.md`,
      sha256: createHash('sha256').update(fixtureSkill).digest('hex'),
      sizeBytes: Buffer.byteLength(fixtureSkill)
    })),
    sourceDigests: [
      {
        path: 'sources.json',
        sha256: createHash('sha256').update(fixtureSource).digest('hex')
      }
    ],
    ...overrides
  }
}

function fixtureRuntimeFiles(): Array<{ path: string; content: string; mode?: number }> {
  const fixture = manifest()
  return [
    ...[fixture.node, fixture.python, ...fixture.binaries].map(({ path }) => ({
      path,
      content: '#!/bin/sh\n',
      mode: 0o755
    })),
    {
      path: 'node_modules/pptxgenjs/package.json',
      content: JSON.stringify({ name: 'pptxgenjs', version: '4.0.1', main: './index.js' })
    },
    { path: 'node_modules/pptxgenjs/index.js', content: 'export {}\n' },
    ...fixture.python.packages.map((entry) => ({
      path: pythonPackageMetadataPath(entry),
      content: `Name: ${entry.name}\nVersion: ${entry.version}\n`
    })),
    { path: fixture.fonts[0].path, content: 'font-fixture\n' },
    { path: `fonts/${officeFontConfigFile}`, content: '<fontconfig/>\n' },
    ...fixture.bundledSkills.map(({ path }) => ({ path, content: fixtureSkill })),
    { path: `python-packages/${officeWorkflowFile}`, content: '# fixture\n' },
    { path: fixture.sourceDigests[0].path, content: fixtureSource }
  ]
}

async function publishFixtureRuntime(cacheRoot: string, bundleVersion: string): Promise<string> {
  const archiveSha256 = createHash('sha256').update(bundleVersion).digest('hex')
  const directory = versionDirectoryForArchive(archiveSha256)
  const root = await fixtureRuntime(join(cacheRoot, directory), { bundleVersion })
  await new PrimaryRuntimeActivePointer(cacheRoot).activate(
    {
      version: bundleVersion,
      archiveSha256,
      manifestSha256: await sha256File(join(root, 'runtime.json')),
      directory
    },
    root
  )
  return root
}

function releaseRoot(cacheRoot: string, descriptor: PrimaryRuntimeReleaseDescriptor): string {
  return join(cacheRoot, versionDirectoryForArchive(descriptor.archiveSha256))
}

function runtimeServiceWithRelease(
  cacheRoot: string,
  archive: { descriptor: PrimaryRuntimeReleaseDescriptor; bytes: Uint8Array }
): PrimaryRuntimeService {
  return new PrimaryRuntimeService({
    locator: new PrimaryRuntimeLocator({ appCacheRoot: cacheRoot }),
    cacheRoot,
    diagnostics: new PrimaryRuntimeDiagnostics(),
    releaseProvider: {
      getRelease: async () => archive.descriptor,
      downloadArchive: (descriptor, destinationPath) =>
        writeFixtureArchive(descriptor, archive.bytes, destinationPath)
    }
  })
}

async function writeFixtureArchive(
  _descriptor: PrimaryRuntimeReleaseDescriptor,
  bytes: Uint8Array,
  destinationPath: string
): Promise<{ path: string; sizeBytes: number; sha256: string }> {
  await mkdir(dirname(destinationPath), { recursive: true })
  await writeFile(destinationPath, bytes, { mode: 0o400 })
  return {
    path: destinationPath,
    sizeBytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex')
  }
}

async function releaseArchive({
  bundleVersion,
  manifestOverrides = {},
  extraFiles = []
}: {
  bundleVersion: string
  manifestOverrides?: Partial<PrimaryRuntimeManifest>
  extraFiles?: Array<{ path: string; content: string; mode?: number }>
}): Promise<{ descriptor: PrimaryRuntimeReleaseDescriptor; bytes: Uint8Array }> {
  const zip = new JSZip()
  const runtimeManifest = manifest({ bundleVersion, ...manifestOverrides })
  zip.file('runtime.json', JSON.stringify(runtimeManifest))
  for (const extraFile of [...fixtureRuntimeFiles(), ...extraFiles]) {
    zip.file(extraFile.path, extraFile.content, { unixPermissions: extraFile.mode })
  }
  const bytes = await zip.generateAsync({ type: 'uint8array', platform: 'UNIX' })
  return {
    bytes,
    descriptor: {
      version: bundleVersion,
      archiveFormat: 'zip',
      archiveSizeBytes: bytes.byteLength,
      archiveSha256: createHash('sha256').update(bytes).digest('hex')
    }
  }
}
