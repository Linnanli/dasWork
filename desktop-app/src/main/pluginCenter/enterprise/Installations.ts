import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { marketHash, marketSummary } from '../../../shared/enterpriseMarketApi'
import { HUB, fingerprint } from '../ManagedPluginPackages'
import { MarketError, revision } from './MarketClient'

export { HUB, isHubPlugin, pluginId } from './MarketReferences'
export const versionSegment = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9._+-]{0,199}$/u)
const installed = marketSummary
  .extend({
    packageVersion: versionSegment.optional(),
    releaseRef: marketHash,
    sourceSha256: marketHash,
    downloadSha256: marketHash,
    revocationRevision: revision,
    fingerprint: marketHash,
    installationId: z.string().uuid(),
    enabled: z.boolean(),
    pending: z.boolean()
  })
  .strip()
const list = z
  .array(installed)
  .refine(
    (items) =>
      new Set(items.map((i) => i.itemId)).size === items.length &&
      new Set(items.map((i) => i.type + '/' + i.name)).size === items.length
  )
export type Installation = z.infer<typeof installed>
export const installation = (input: unknown): Installation => installed.parse(input)
export const changed = (): MarketError =>
  new MarketError('本机副本已被修改或存在同名目录，请先处理冲突。')

export async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false
      throw error
    }
  )
}

export class Installations {
  readonly items = new Map<string, Installation>()
  readonly root: string
  private readonly file: string
  private broken = false
  constructor(readonly home: string) {
    this.root = join(home, HUB)
    this.file = join(this.root, 'installations.json')
  }

  async open(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 })
      if (!(await lstat(this.root)).isDirectory()) throw changed()
      if (!(await exists(this.file))) return
      const stat = await lstat(this.file)
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw changed()
      for (const entry of list.parse(JSON.parse(await readFile(this.file, 'utf8'))))
        this.items.set(entry.itemId, entry)
    } catch {
      this.broken = true
      console.warn('[enterprise-market] INSTALLATIONS_UNREADABLE')
    }
  }

  assertReadable(): void {
    if (this.broken) throw new MarketError('无法核验企业安装记录，已暂停企业插件和技能。')
  }

  // The caller serializes local mutations. Persist pending before invoking
  // plugin/install, which can itself write enabled=true before returning.
  async save(id: string, entry?: Installation): Promise<void> {
    this.assertReadable()
    const values = new Map(this.items)
    if (entry) values.set(id, entry)
    else values.delete(id)
    const data = JSON.stringify(list.parse([...values.values()]))
    if (Buffer.byteLength(data) > 8 * 1024 * 1024 || !(await lstat(this.root)).isDirectory())
      throw changed()
    const temp = join(this.root, randomUUID() + '.tmp')
    try {
      await writeFile(temp, data, { mode: 0o600, flag: 'wx', flush: true })
      await rename(temp, this.file)
    } finally {
      await rm(temp, { force: true }).catch(() => undefined)
    }
    if (entry) this.items.set(id, entry)
    else this.items.delete(id)
  }

  skillWorkspace(id: string): string {
    return join(this.root, 'skill-' + id)
  }
  skillRoot(id: string): string {
    return join(this.skillWorkspace(id), '.agents', 'skills')
  }
  cache(name: string): string {
    return join(this.home, 'plugins', 'cache', HUB, name)
  }

  async matches(
    item: Installation,
    workspace = this.skillWorkspace(item.itemId)
  ): Promise<boolean> {
    try {
      // Verify the whole directory that will be moved or removed, including
      // the wrapper around the skill. Never follow a replaced parent link.
      if (item.type === 'SKILL') {
        for (const dir of [workspace, join(workspace, '.agents')]) {
          if (!(await lstat(dir)).isDirectory() || (await readdir(dir)).length !== 1) return false
        }
      }
      const root =
        item.type === 'PLUGIN' ? this.cache(item.name) : join(workspace, '.agents', 'skills')
      const name = item.type === 'PLUGIN' ? item.packageVersion : item.name
      if (!name || (await readdir(root)).length !== 1) return false
      const folder = join(root, name)
      if (
        (await realpath(folder)) !== join(await realpath(this.home), folder.slice(this.home.length))
      )
        return false
      return (await fingerprint(folder)) === item.fingerprint
    } catch {
      return false
    }
  }
}
