import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { extractMarketArchive } from './MarketArchive'
import { MarketError } from './MarketClient'

describe('enterprise ZIP staging', () => {
  let work: string
  let root: string
  const bytes = (zip: JSZip): Promise<Buffer> =>
    zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' })
  const extract = (data: Buffer, kind: 'PLUGIN' | 'SKILL' = 'PLUGIN'): Promise<void> =>
    extractMarketArchive(data, root, kind, new AbortController().signal)
  const plugin = (): JSZip => new JSZip().file('plugin.json', '{"name":"minutes"}')

  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'hub-archive-'))
    root = join(work, 'staging')
  })
  afterEach(async () => {
    await rm(work, { recursive: true, force: true })
  })

  it.each([
    '../escape',
    '/absolute',
    'file:stream',
    'NUL.txt',
    'folder./file',
    'a\\b',
    'path/../escape',
    'plugin.JSON',
    '.codex-plugin/plugin.json',
    'SKILL.md'
  ])('rejects ambiguous or out-of-scope entries before writing %s', async (name) => {
    const zip = plugin().file(name, 'bad', { createFolders: false })
    await expect(extract(await bytes(zip))).rejects.toBeInstanceOf(MarketError)
    expect(await readdir(work)).toEqual([])
  })

  it('rejects links, normalization collisions and an inconsistent checksum', async () => {
    const link = plugin().file('shortcut', '../escape', { unixPermissions: 0o120777 })
    await expect(extract(await bytes(link))).rejects.toBeInstanceOf(MarketError)
    const alias = plugin().file('café.txt', 'a').file('cafe\u0301.txt', 'b')
    await expect(extract(await bytes(alias))).rejects.toBeInstanceOf(MarketError)
    const data = await bytes(plugin())
    const start = data.indexOf('minutes')
    expect(start).toBeGreaterThan(0)
    data[start] = 0
    await expect(extract(data)).rejects.toBeInstanceOf(MarketError)
    expect(await readdir(root)).toEqual([])
  })

  it('refuses a second skill or files outside a single managed root', async () => {
    for (const name of ['b/SKILL.md', 'outside', 'a/.codex-plugin/plugin.json']) {
      const zip = new JSZip().file('a/SKILL.md', 'skill').file(name, 'bad')
      await expect(extract(await bytes(zip), 'SKILL')).rejects.toBeInstanceOf(MarketError)
    }
    expect(await readdir(work)).toEqual([])
  })

  it('refuses overlarge archives without allocating the claimed expanded size', async () => {
    const data = await bytes(plugin())
    const directory = data.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    expect(directory).toBeGreaterThan(0)
    data.writeUInt16LE(8, directory + 10)
    data.writeUInt32LE(50 * 1024 * 1024 + 1, directory + 24)
    await expect(extract(data)).rejects.toBeInstanceOf(MarketError)
    expect(await readdir(work)).toEqual([])
  })

  it('preserves a single standalone skill and its resources', async () => {
    const zip = new JSZip()
      .file('minutes/SKILL.md', 'content')
      .file('minutes/docs/summary', 'notes')
    await extract(await bytes(zip), 'SKILL')
    expect(await readFile(join(root, 'SKILL.md'), 'utf8')).toBe('content')
    expect(await readFile(join(root, 'docs/summary'), 'utf8')).toBe('notes')
  })
})
