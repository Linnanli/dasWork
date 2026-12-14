/* eslint-disable @typescript-eslint/explicit-function-return-type -- Node test fixtures are validated through their assertions. */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

const appRoot = resolve(import.meta.dirname, '..', '..')
const repoRoot = resolve(appRoot, '..')

test('verify-bundled-plugins accepts the pinned repository resources', () => {
  const result = spawnSync(process.execPath, ['scripts/verify-bundled-plugins.mjs'], {
    cwd: appRoot,
    encoding: 'utf8'
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Bundled plugin resources verified: 9 files/u)
})

test('sync-daswork-app-tools-bundle regenerates only the repository-owned lock', async () => {
  const lock = join(appRoot, 'resources/bundled-plugins/daswork-bundled/bundle-lock.json')
  const pinned = await readFile(lock, 'utf8')
  const regenerate = spawnSync(process.execPath, ['scripts/sync-daswork-app-tools-bundle.mjs'], {
    cwd: appRoot,
    encoding: 'utf8'
  })
  assert.equal(regenerate.status, 0, regenerate.stderr)
  assert.equal(await readFile(lock, 'utf8'), pinned)

  const externalSource = spawnSync(
    process.execPath,
    ['scripts/sync-daswork-app-tools-bundle.mjs', '--source', '/tmp/daswork-app-tools'],
    {
      cwd: appRoot,
      encoding: 'utf8'
    }
  )
  assert.notEqual(externalSource.status, 0)
  assert.match(externalSource.stderr, /external --source input is not supported/u)
})

test('verify-bundled-plugins fails closed for public release before independent review', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/verify-bundled-plugins.mjs', '--public-release'],
    {
      cwd: appRoot,
      encoding: 'utf8'
    }
  )
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /has not passed independent review/u)
})

test('verify-bundled-plugins rejects any allowlist drift', async () => {
  const tempRepo = await mkdtemp(join(tmpdir(), 'daswork-bundled-verifier-'))
  try {
    await copyFixtureDirectory(resolve(repoRoot, 'desktop-app'), join(tempRepo, 'desktop-app'))
    await writeFile(
      join(
        tempRepo,
        'desktop-app',
        'resources',
        'bundled-plugins',
        'daswork-bundled',
        'plugins',
        'daswork-app-tools',
        'unexpected.txt'
      ),
      'unexpected'
    )
    const result = spawnSync(process.execPath, ['scripts/verify-bundled-plugins.mjs'], {
      cwd: join(tempRepo, 'desktop-app'),
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Unexpected bundled plugin files/u)
  } finally {
    await rm(tempRepo, { recursive: true, force: true })
  }
})

test('verify-bundled-plugins rejects pinned SHA drift', async () => {
  const tempRepo = await mkdtemp(join(tmpdir(), 'daswork-bundled-verifier-'))
  try {
    await copyFixtureDirectory(resolve(repoRoot, 'desktop-app'), join(tempRepo, 'desktop-app'))
    await writeFile(
      join(
        tempRepo,
        'desktop-app',
        'resources',
        'bundled-plugins',
        'daswork-bundled',
        'plugins',
        'daswork-app-tools',
        'server.mjs'
      ),
      'tampered'
    )
    const result = spawnSync(process.execPath, ['scripts/verify-bundled-plugins.mjs'], {
      cwd: join(tempRepo, 'desktop-app'),
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /server\.mjs SHA mismatch/u)
  } finally {
    await rm(tempRepo, { recursive: true, force: true })
  }
})

test('verify-bundled-plugins rejects reference-project provenance', async () => {
  const tempRepo = await mkdtemp(join(tmpdir(), 'daswork-bundled-verifier-'))
  try {
    await copyFixtureDirectory(resolve(repoRoot, 'desktop-app'), join(tempRepo, 'desktop-app'))
    const lockPath = join(
      tempRepo,
      'desktop-app',
      'resources',
      'bundled-plugins',
      'daswork-bundled',
      'bundle-lock.json'
    )
    const lock = JSON.parse(await readFile(lockPath, 'utf8'))
    lock.plugins[0].provenance.sourcePath = 'desktop-app/reference-projects/daswork-app-tools'
    await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const result = spawnSync(process.execPath, ['scripts/verify-bundled-plugins.mjs'], {
      cwd: join(tempRepo, 'desktop-app'),
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /outside reference-projects/u)
  } finally {
    await rm(tempRepo, { recursive: true, force: true })
  }
})

test('verify-bundled-plugins rejects the known proprietary server digest', async () => {
  const tempRepo = await mkdtemp(join(tmpdir(), 'daswork-bundled-verifier-'))
  try {
    await copyFixtureDirectory(resolve(repoRoot, 'desktop-app'), join(tempRepo, 'desktop-app'))
    const lockPath = join(
      tempRepo,
      'desktop-app',
      'resources',
      'bundled-plugins',
      'daswork-bundled',
      'bundle-lock.json'
    )
    const lock = JSON.parse(await readFile(lockPath, 'utf8'))
    lock.plugins[0].files.find((file) => file.path === 'server.mjs').sha256 =
      '2a5a64f192b672261e9bb22ebf2a84d550714ba002f58e5a89eeeaca951da222'
    await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`)

    const result = spawnSync(process.execPath, ['scripts/verify-bundled-plugins.mjs'], {
      cwd: join(tempRepo, 'desktop-app'),
      encoding: 'utf8'
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /forbidden proprietary server digest/u)
  } finally {
    await rm(tempRepo, { recursive: true, force: true })
  }
})

/**
 * @param {string} sourceAppRoot
 * @param {string} targetAppRoot
 * @returns {Promise<void>}
 */
async function copyFixtureDirectory(sourceAppRoot, targetAppRoot) {
  const files = [
    'scripts/verify-bundled-plugins.mjs',
    'resources/bundled-plugins/daswork-bundled/bundle-lock.json',
    'resources/bundled-plugins/daswork-bundled/.agents/plugins/marketplace.json',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/.codex-plugin/plugin.json',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/.mcp.json',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/LICENSE',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/server.mjs',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/skills/browser-use/SKILL.md',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/scripts/launch_daswork_app_tools_mcp',
    'resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/scripts/launch_daswork_app_tools_mcp.cmd'
  ]
  for (const file of files) {
    const target = join(targetAppRoot, file)
    await mkdir(dirname(target), { recursive: true })
    await copyFile(join(sourceAppRoot, file), target)
  }
}
