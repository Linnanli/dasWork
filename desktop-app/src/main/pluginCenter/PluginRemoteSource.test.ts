// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { create } from 'tar'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stagePlugin } from './ManagedPluginPackages'

const { run } = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>()
  return {
    ...original,
    execFile: Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: run })
  }
})

describe('remote market package preflight', () => {
  let root: string
  let pkg: string
  let home: string
  const sha = 'a'.repeat(40)
  const npm = { source: 'npm', package: '@demo/sample', version: '^1.0.0' }
  const npmSource = { type: 'npm', package: npm.package, version: npm.version, registry: null }

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dw-remote-plugin-'))
    pkg = join(root, 'package')
    home = join(root, 'home')
    await mkdir(home)
    await mkdir(join(pkg, '.codex-plugin'), { recursive: true })
    await writeFile(
      join(pkg, '.codex-plugin/plugin.json'),
      JSON.stringify({ name: 'sample', version: '1.0.1' })
    )
    await writeFile(
      join(pkg, 'package.json'),
      JSON.stringify({ name: npm.package, version: '1.0.1' })
    )
    await writeFile(
      join(pkg, '.mcp.json'),
      JSON.stringify({ mcpServers: { one: { command: 'node', args: ['private'] } } })
    )
    run
      .mockReset()
      .mockImplementation(async (command: string, args: string[], options: { cwd: string }) => {
        if (args[0] === 'rev-parse') return { stdout: sha }
        const npmPack = command === 'npm' || command === 'node'
        if (npmPack || args[0] === 'archive')
          await create(
            {
              cwd: root,
              file: join(options.cwd, npmPack ? 'sample.tgz' : 'plugin.tar'),
              gzip: npmPack
            },
            ['package']
          )
        return { stdout: '' }
      })
  })
  afterEach(async () => rm(root, { recursive: true, force: true }))

  async function market(
    source: unknown
  ): Promise<{ name: string; path: string; pluginName: string }> {
    const path = join(root, 'marketplace.json')
    await writeFile(
      path,
      JSON.stringify({
        name: 'tools',
        plugins: [{ name: 'sample', source, policy: { authentication: 'ON_USE' } }]
      })
    )
    return { name: 'tools', path, pluginName: 'sample' }
  }

  it('reviews the exact Git subdirectory, retains policy and binds approval to the unchanged catalog', async () => {
    const entry = await market({
      source: 'git-subdir',
      url: 'demo/tools',
      ref: 'main',
      sha,
      path: 'plugins/sample'
    })
    const staged = await stagePlugin(
      home,
      {
        type: 'git',
        url: 'https://github.com/demo/tools.git',
        refName: 'main',
        sha,
        path: 'plugins/sample'
      },
      entry
    )
    expect(run.mock.calls[1][1]).toEqual([
      'fetch',
      '--no-tags',
      '--depth=1',
      '--',
      'https://github.com/demo/tools.git',
      sha
    ])
    expect(run.mock.calls[3][1].at(-1)).toBe(sha + ':plugins/sample')
    expect(staged.review).toMatchObject({ programs: ['node'], version: '1.0.1' })
    expect(JSON.stringify(staged.review)).not.toContain('private')
    const index = JSON.parse(await readFile(staged.marketplacePath, 'utf8'))
    expect(index.plugins[0]).toMatchObject({
      policy: { authentication: 'ON_USE' },
      source: { source: 'local', path: './content' }
    })
    await staged.verify()
    await writeFile(entry.path, '{}')
    await expect(staged.verify()).rejects.toThrow('市场条目')
  })

  it('packs registry packages without lifecycle scripts or inherited npm credentials', async () => {
    const staged = await stagePlugin(home, npmSource, await market(npm))
    expect(staged.review.source).toContain('npm registry.npmjs.org')
    expect(run.mock.calls[0][1]).toEqual(
      expect.arrayContaining(['pack', '--ignore-scripts', '@demo/sample@^1.0.0'])
    )
    expect(run.mock.calls[0][2].env).not.toHaveProperty('NPM_TOKEN')
    await staged.verify()
  })

  it('rejects mismatched selectors, unsafe URLs and path dependencies before downloading', async () => {
    await expect(
      stagePlugin(home, npmSource, await market({ ...npm, version: '1.2.3' }))
    ).rejects.toThrow('来源')
    await expect(
      stagePlugin(home, npmSource, await market({ ...npm, version: 'file:../' }))
    ).rejects.toThrow()
    await expect(
      stagePlugin(
        home,
        { type: 'git', url: 'file:///tmp/source' },
        await market({ source: 'url', url: 'file:///tmp/source' })
      )
    ).rejects.toThrow('HTTPS')
    expect(run).not.toHaveBeenCalled()
  })

  it('refuses links in a published package and removes the staging directory', async () => {
    await symlink(root, join(pkg, 'escape'), 'junction')
    await expect(stagePlugin(home, npmSource, await market(npm))).rejects.toThrow('链接')
    expect(await readdir(join(home, 'daswork-local'))).toEqual([])
  })
})
