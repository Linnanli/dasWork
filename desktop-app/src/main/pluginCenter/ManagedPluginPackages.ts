import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'

import { PackageError, unpackMarketPlugin } from './PluginRemoteSource'
import type { PluginInstallReview } from './PluginInstallPrompts'
import { copyDirectoryWithoutLinks } from './RecommendedSkillsService'

import { HUB } from './enterprise/MarketReferences'

export { HUB }
export const LOCAL_MARKETPLACE = 'daswork-local'
const manifestPath = '.codex-plugin/plugin.json'
const indexPath = '.agents/plugins/marketplace.json'
const segment = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9._+-]{0,199}$/u)
const manifestSchema = z.object({
  name: segment,
  version: segment.optional(),
  skills: z.unknown().optional(),
  mcpServers: z.unknown().optional(),
  hooks: z.unknown().optional(),
  apps: z.unknown().optional(),
  extensions: z.unknown().optional()
})
const managedEntry = z.object({
  name: segment,
  source: z.object({
    source: z.literal('local'),
    path: z.string().regex(/^\.\/item-[A-Za-z0-9_-]+\/content$/u)
  })
})
const indexSchema = z.object({
  name: z.enum([LOCAL_MARKETPLACE, HUB]),
  plugins: z.array(managedEntry)
})
type ManagedEntry = z.infer<typeof managedEntry>
const sourceIndex = z.object({
  name: segment,
  plugins: z.array(z.object({ name: z.string(), source: z.unknown() }).passthrough())
})

export { PackageError }

function inside(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

async function readOptional(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function configPath(root: string, path: string): string {
  const file = resolve(root, path)
  if (!path.startsWith('./') || path.split(/[\\/]/u).includes('..') || !inside(root, file)) {
    throw new PackageError('插件配置必须引用包内的相对路径。')
  }
  return file
}

// Both native MCP document shapes have a map of arbitrary server names. Only
// keys inside one descriptor have meaning as transport or policy fields.
const serverMap = z.record(z.string(), z.record(z.string(), z.unknown()))
async function pluginServers(
  root: string,
  declaration: unknown
): Promise<Map<string, Record<string, unknown>>> {
  let document: unknown = declaration
  if (declaration == null || typeof declaration === 'string') {
    const path = configPath(root, declaration ?? './.mcp.json')
    try {
      if ((await realpath(path)) !== path || !(await lstat(path)).isFile())
        throw new PackageError('无法核对插件的 MCP 配置文件。')
      document = JSON.parse(await readFile(path, 'utf8'))
    } catch (error) {
      if (declaration == null && (error as NodeJS.ErrnoException).code === 'ENOENT')
        return new Map()
      throw error
    }
  }
  const map = z.record(z.string(), z.unknown()).parse(document)
  return new Map(
    Object.entries(serverMap.parse(Object.hasOwn(map, 'mcpServers') ? map.mcpServers : map))
  )
}

/** Project only the installed package selected by the native loader. Never execute its config. */
export async function installedPluginServers(
  home: string,
  id: string
): Promise<{
  installation: string
  servers: Map<string, Record<string, unknown>>
  extensions: unknown
}> {
  const [name, market, ...extra] = id.split('@')
  if (extra.length || !segment.safeParse(name).success || !segment.safeParse(market).success)
    throw new PackageError('无法核对插件标识。')
  const base = join(await realpath(home), 'plugins', 'cache', market, name)
  const versions = (await readdir(base, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && segment.safeParse(entry.name).success
  )
  // Native installs remove old versions. Never guess which version is active during replacement.
  if (versions.length !== 1) throw new PackageError('无法核对已启用的插件版本。')
  const version = versions[0].name
  const root = join(base, version)
  const path = join(root, manifestPath)
  if ((await realpath(path)) !== path) throw new PackageError('无法核对插件目录。')
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')))
  if (manifest.name !== name) throw new PackageError('插件名称不匹配。')
  // Reinstalling the same version can replace the program without changing its command line.
  const { ino, birthtimeMs } = await lstat(root)
  return {
    installation: JSON.stringify([version, ino, birthtimeMs]),
    servers: await pluginServers(root, manifest.mcpServers),
    extensions: manifest.extensions
  }
}

async function reviewConfig(
  root: string,
  manifest: z.infer<typeof manifestSchema>,
  servers: Map<string, Record<string, unknown>>
): Promise<Partial<PluginInstallReview>> {
  const programs = new Set<string>()
  let credentials = false
  let network = false
  function inspect(value: unknown): void {
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      if (key === 'command' && typeof child === 'string') {
        const executable = basename(child.trim().split(/\s/u)[0].replaceAll('\\', '/'))
        programs.add(/^[\w.+-]{1,80}$/u.test(executable) ? executable : '自定义命令')
      } else if (
        /^(?:env|env_vars|envVars|headers|http_headers|env_http_headers|bearer_token_env_var|oauth|oauth_resource|client_secret)$/iu.test(
          key
        )
      ) {
        credentials = true
      } else if (key === 'url') {
        network = true
      } else if (key !== 'args') {
        inspect(child)
      }
    }
  }
  async function inspectConfig(value: unknown, fallback: string): Promise<boolean> {
    if (value == null) {
      const raw = await readOptional(join(root, fallback))
      if (raw === undefined) return false
      inspect(JSON.parse(raw))
    } else {
      for (const entry of Array.isArray(value) ? value : [value]) {
        inspect(
          typeof entry === 'string'
            ? JSON.parse(await readFile(configPath(root, entry), 'utf8'))
            : entry
        )
      }
    }
    return true
  }
  for (const skill of [manifest.skills].flat()) {
    if (typeof skill === 'string') configPath(root, skill)
  }
  for (const server of servers.values()) inspect(server)
  const hasHooks = await inspectConfig(manifest.hooks, 'hooks/hooks.json')
  const apps = await inspectConfig(manifest.apps, '.app.json')
  return { programs: [...programs], credentials, network, hasHooks, apps }
}

export async function fingerprint(root: string): Promise<string> {
  const digest = createHash('sha256')
  async function walk(path: string): Promise<void> {
    const stat = await lstat(path)
    if (stat.isDirectory()) {
      for (const entry of (await readdir(path)).sort()) await walk(join(path, entry))
      return
    }
    if (!stat.isFile()) throw new PackageError('插件目录只能包含普通文件和子目录。')
    digest.update(JSON.stringify([relative(root, path), stat.size, stat.mode & 0o111]))
    for await (const data of createReadStream(path)) digest.update(data)
  }
  await walk(root)
  return digest.digest('hex')
}

// This build ships a disabled stdio service. Neither a marketplace name nor a
// self-declared version can authorize the client to send PR links to a package.
const reviewDigest = '16b9d1e32cf99a18e1028389efa86e3efde55abaf4a89b64bc59525bbdb1f9ef'
export async function verifiedReviewPackage(
  home: string,
  id: string,
  version: string | null
): Promise<boolean> {
  const [name, market, ...extra] = id.split('@')
  if (
    version !== '26.1007.30912' ||
    name !== 'code-review' ||
    extra.length ||
    !segment.safeParse(market).success
  )
    return false
  try {
    return (
      (await fingerprint(join(home, 'plugins', 'cache', market, name, version))) === reviewDigest
    )
  } catch {
    return false
  }
}

export type StagedPlugin = {
  fingerprint: string
  entry: ManagedEntry
  serverNames: Set<string>
  published?: boolean
  review: PluginInstallReview
  id: string
  marketplacePath: string
  verify(): Promise<void>
  cacheMatches(): Promise<boolean>
  discard(): Promise<void>
}

export async function confirmPlugin(
  candidate: StagedPlugin,
  provider: Pick<
    import('./PluginCenterService').PluginCenterProvider,
    'readPluginDetailForManagement'
  >,
  prompts: import('./PluginInstallPrompts').PluginInstallPrompts | undefined,
  updating: boolean,
  expectedInstalled?: boolean
): Promise<boolean> {
  if (!prompts || !provider.readPluginDetailForManagement)
    throw new PackageError('当前工作台无法核对插件内容。')
  const detail = z
    .object({
      mcpServers: z.array(z.string()).optional(),
      summary: z.object({
        id: z.string(),
        installed: z.boolean().optional(),
        installPolicy: z.string().optional(),
        availability: z.string().optional()
      })
    })
    .parse(
      await provider.readPluginDetailForManagement({
        marketplacePath: candidate.marketplacePath,
        pluginName: candidate.entry.name
      })
    )
  if (detail.mcpServers?.some((name) => !candidate.serverNames.has(name)))
    throw new PackageError('原生服务列表与已核对的插件配置不一致，请检查插件来源。')
  const summary = detail.summary
  if (
    summary.id !== candidate.id ||
    summary.installPolicy === 'NOT_AVAILABLE' ||
    (summary.availability && summary.availability !== 'AVAILABLE') ||
    (expectedInstalled !== undefined && Boolean(summary.installed) !== expectedInstalled)
  )
    throw new PackageError('插件标识、安装状态或市场策略已变化，请刷新后重试。')
  return prompts.confirm({ ...candidate.review, action: updating ? 'update' : 'install' })
}

export async function stagePlugin(
  home: string,
  source: string | Record<string, unknown>,
  market?: { name: string; path: string; pluginName: string }
): Promise<StagedPlugin> {
  const name = market?.name ?? LOCAL_MARKETPLACE
  const account = await realpath(home)
  const root = join(account, name === HUB ? HUB : LOCAL_MARKETPLACE)
  if (!segment.safeParse(name).success) throw new PackageError('插件市场名称无效。')
  let directory: string | undefined
  if (typeof source === 'string') {
    directory = await realpath(source)
    if (
      inside(directory, root) ||
      inside(join(account, HUB), directory) ||
      inside(join(account, 'plugins', 'cache', HUB), directory) ||
      inside(join(homedir(), '.codex', 'plugins'), directory) ||
      inside(root, directory) ||
      !(await lstat(source)).isDirectory()
    ) {
      throw new PackageError('请选择独立的插件目录，不要选择个人 Codex 目录或符号链接。')
    }
    // Validate the manifest before copying an unrelated, potentially very large directory.
    if (
      !(await lstat(join(directory, '.codex-plugin'))).isDirectory() ||
      !(await lstat(join(directory, manifestPath))).isFile()
    ) {
      throw new PackageError('所选目录缺少 .codex-plugin/plugin.json。')
    }
  }
  const original = market && (await readFile(market.path, 'utf8'))
  const originalIndex = original ? sourceIndex.parse(JSON.parse(original)) : undefined
  const entries = originalIndex?.plugins.filter((item) => item.name === market?.pluginName)
  const originalEntry = entries?.[0]
  if (market && (originalIndex?.name !== name || entries?.length !== 1))
    throw new PackageError('插件市场条目已变更，请刷新后重试。')
  if (market && directory) {
    const declared = originalEntry?.source
    const path =
      typeof declared === 'string'
        ? declared
        : z
            .object({
              source: z.literal('local'),
              path: z.string()
            })
            .parse(declared).path
    const indexFolder = dirname(market.path)
    const origin = resolve(indexFolder, basename(indexFolder) === '.claude-plugin' ? '..' : '../..')
    if (
      !inside(await realpath(origin), directory) ||
      (await realpath(configPath(origin, path))) !== directory
    ) {
      throw new PackageError('插件市场条目已变更，请刷新后重试。')
    }
  }
  await mkdir(root, { recursive: true, mode: 0o700 })
  const work = await mkdtemp(join(root, 'item-'))
  const content = join(work, 'content')
  const discard = (): Promise<void> => rm(work, { recursive: true, force: true })
  try {
    let remoteLabel: string | undefined
    if (directory) await copyDirectoryWithoutLinks(directory, content)
    else if (market && typeof source !== 'string')
      remoteLabel = await unpackMarketPlugin(work, content, originalEntry?.source, source)
    else throw new PackageError('缺少可信市场来源。')
    const digest = await fingerprint(content)
    const manifest = manifestSchema.parse(
      JSON.parse(await readFile(join(content, manifestPath), 'utf8'))
    )
    if (market && market.pluginName !== manifest.name)
      throw new PackageError('插件名称与市场条目不一致。')
    const servers = await pluginServers(content, manifest.mcpServers)
    const review: PluginInstallReview = {
      action: 'install',
      name: manifest.name,
      version: manifest.version,
      ...(digest === reviewDigest ? { enableReview: true } : {}),
      source: market
        ? '插件市场 ' + name + (remoteLabel ? ' · ' + remoteLabel : '')
        : '本地目录 ' + basename(directory!),
      ...(await reviewConfig(content, manifest, servers))
    }
    // The private submission index is never registered. Preserve the source market's install policy.
    const marketplacePath = join(work, indexPath)
    const submission = JSON.stringify({
      name,
      plugins: [
        { ...originalEntry, name: manifest.name, source: { source: 'local', path: './content' } }
      ]
    })
    await mkdir(dirname(marketplacePath), { recursive: true })
    await writeFile(marketplacePath, submission, { mode: 0o600 })
    return {
      review,
      fingerprint: digest,
      serverNames: new Set(servers.keys()),
      id: manifest.name + '@' + name,
      marketplacePath,
      entry: {
        name: manifest.name,
        source: { source: 'local', path: './' + basename(work) + '/content' }
      },
      async verify() {
        if (
          (market && (await readFile(market.path, 'utf8')) !== original) ||
          (await readFile(marketplacePath, 'utf8')) !== submission ||
          (await fingerprint(content)) !== digest
        ) {
          throw new PackageError('已确认的插件内容或市场条目发生变化，请重新选择。')
        }
      },
      async cacheMatches() {
        if (!manifest.version) return false
        return (
          (await fingerprint(
            join(home, 'plugins', 'cache', name, manifest.name, manifest.version)
          )) === digest
        )
      },
      discard
    }
  } catch (error) {
    await discard()
    throw error
  }
}

// This native marketplace index is the sole persistent directory-to-package mapping.
export class ManagedPluginMarketplace {
  readonly root: string
  readonly path: string
  constructor(
    home: string,
    private readonly name: typeof LOCAL_MARKETPLACE | typeof HUB = LOCAL_MARKETPLACE
  ) {
    this.root = join(home, name)
    this.path = join(this.root, indexPath)
  }

  private async read(): Promise<ManagedEntry[]> {
    const source = await readOptional(this.path)
    if (source === undefined) return []
    const index = indexSchema.parse(JSON.parse(source))
    if (index.name !== this.name) throw new PackageError('插件市场目录归属不匹配。')
    return index.plugins
  }

  private async write(plugins: ManagedEntry[]): Promise<void> {
    const temp = this.path + '.' + randomUUID()
    await writeFile(temp, JSON.stringify({ name: this.name, plugins }), {
      flag: 'wx',
      mode: 0o600
    })
    try {
      await rename(temp, this.path)
    } finally {
      await rm(temp, { force: true })
    }
  }

  async ensure(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    if ((await readOptional(this.path)) === undefined) await this.write([])
  }

  async current(name: string): Promise<ManagedEntry | undefined> {
    return (await this.read()).find((plugin) => plugin.name === name)
  }

  async cacheStillMatches(
    previous: ManagedEntry,
    verifiedCache?: { packageVersion?: string; fingerprint: string }
  ): Promise<boolean> {
    const source = join(this.root, previous.source.path)
    const { name, version } = manifestSchema.parse(
      JSON.parse(await readFile(join(source, manifestPath), 'utf8'))
    )
    if (!version || name !== previous.name) return false
    if (verifiedCache)
      return (
        version === verifiedCache.packageVersion &&
        (await fingerprint(source)) === verifiedCache.fingerprint
      )
    const cache = join(dirname(this.root), 'plugins', 'cache', this.name, name, version)
    return (await fingerprint(source)) === (await fingerprint(cache))
  }

  async replace(name: string, candidate?: StagedPlugin): Promise<void> {
    const entry = candidate?.entry
    const plugins = await this.read()
    const old = plugins.find((p) => p.name === name)
    const next = plugins.filter((p) => p.name !== name)
    if (entry) next.push(entry)
    await this.write(next)
    if (candidate) candidate.published = true
    if (old && old.source.path !== entry?.source.path) {
      await rm(dirname(join(this.root, old.source.path)), { recursive: true, force: true })
    }
  }
}
