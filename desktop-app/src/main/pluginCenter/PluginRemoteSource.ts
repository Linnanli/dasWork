import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { extract } from 'tar'
import { z } from 'zod'

export class PackageError extends Error {}

const run = promisify(execFile)
const gitDescriptor = z.object({
  source: z.enum(['url', 'git-subdir']),
  url: z.string().min(1),
  path: z.string().nullish(),
  ref: z.string().nullish(),
  sha: z
    .string()
    .regex(/^[a-f0-9]{4,40}$/iu)
    .nullish()
})
const npmDescriptor = z.object({
  source: z.literal('npm'),
  package: z.string().regex(/^(?:@[\w-][\w.-]*\/)?[a-z0-9][\w.-]{0,213}$/iu),
  version: z
    .string()
    .regex(/^[a-z0-9.*~^<>=+| -]{1,200}$/iu)
    .nullish(),
  registry: z.string().nullish()
})
const staleSource = '插件市场来源已变化，请刷新后重试。'

function https(value: string): URL {
  const url = URL.canParse(value) && new URL(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw new PackageError('仅支持不包含凭据的 HTTPS 插件来源。')
  return url
}

function gitUrl(raw: string): URL {
  const value = raw.trim()
  return https(
    /^[\w.-]+\/[\w.-]+$/u.test(value)
      ? 'https://github.com/' + value.replace(/\.git$/u, '') + '.git'
      : value
  )
}

// Git never checks out a tree. npm downloads only the published archive, without
// lifecycle scripts or a dependency install. Both go through the same extractor.
async function downloadArchive(
  dir: string,
  declared: unknown,
  source: Record<string, unknown>
): Promise<{ archive: string; label: string }> {
  const options = {
    cwd: dir,
    windowsHide: true,
    timeout: 120_000,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: dir,
      USERPROFILE: dir,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ALLOW_PROTOCOL: 'https',
      npm_config_prefix: dir,
      npm_config_globalconfig: join(dir, 'global.npmrc'),
      npm_config_cache: join(dir, 'cache'),
      npm_config_userconfig: join(dir, 'empty.npmrc')
    }
  }
  if (source.type === 'git') {
    const result = gitDescriptor.safeParse(declared)
    if (!result.success || typeof source.url !== 'string') throw new PackageError(staleSource)
    const git = result.data
    const url = gitUrl(git.url)
    const path = git.path?.replace(/^\.\//u, '').replace(/\/$/u, '') ?? ''
    if (
      gitUrl(source.url).href !== url.href ||
      (source.path ?? '') !== path ||
      (source.refName ?? '') !== (git.ref ?? '') ||
      (source.sha ?? '') !== (git.sha ?? '')
    )
      throw new PackageError(staleSource)
    const revision = git.sha?.length === 40 ? git.sha : git.ref || 'HEAD'
    if (
      !/^[a-z0-9_][\w./+-]*$/iu.test(revision) ||
      revision.includes('..') ||
      (path &&
        path
          .split('/')
          .some(
            (segment) =>
              !segment || segment === '..' || segment === '.' || /[\\:\p{C}]/u.test(segment)
          ))
    )
      throw new PackageError('Git 插件版本或子目录无效。')
    const archive = join(dir, 'plugin.tar')
    await run('git', ['init', '--bare', '--quiet'], options)
    await run('git', ['fetch', '--no-tags', '--depth=1', '--', url.href, revision], options)
    const commit = (
      await run('git', ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], options)
    ).stdout.trim()
    if (git.sha && !commit.startsWith(git.sha.toLowerCase())) throw new PackageError(staleSource)
    const tree = path ? commit + ':' + path : commit
    await run(
      'git',
      ['archive', '--format=tar', '--output=' + archive, '--prefix=package/', tree],
      options
    )
    return { archive, label: 'Git ' + url.host + ' · ' + commit.slice(0, 12) }
  }
  const result = npmDescriptor.safeParse(declared)
  if (source.type !== 'npm' || !result.success) throw new PackageError('该插件包来源暂不支持预检。')
  const npm = result.data
  if (
    npm.package !== source.package ||
    (npm.version ?? '') !== (source.version ?? '') ||
    (npm.registry ?? '') !== (source.registry ?? '')
  )
    throw new PackageError(staleSource)
  const registry = https(npm.registry || 'https://registry.npmjs.org/')
  const spec = npm.package + '@' + (npm.version || 'latest')
  const args = ['pack', '--ignore-scripts', '--registry=' + registry.href, '--', spec]
  if (process.platform === 'win32') {
    const cli = (process.env.PATH ?? '')
      .split(delimiter)
      .map((bin) => join(bin, 'node_modules/npm/bin/npm-cli.js'))
      .find(existsSync)
    if (!cli) throw new PackageError('找不到 npm，请安装 Node.js 后重试。')
    await run('node', [cli, ...args], options)
  } else await run('npm', args, options)
  const archives = (await readdir(dir)).filter((name) => name.endsWith('.tgz'))
  if (archives.length !== 1) throw new PackageError('npm 未返回预期的插件包。')
  return { archive: join(dir, archives[0]), label: 'npm ' + registry.host + ' · ' + npm.package }
}

export async function unpackMarketPlugin(
  work: string,
  content: string,
  declared: unknown,
  source: Record<string, unknown>
): Promise<string> {
  const dir = join(work, 'fetch')
  await mkdir(dir, { mode: 0o700 })
  try {
    const { archive, label } = await downloadArchive(dir, declared, source)
    await mkdir(content, { mode: 0o700 })
    let unsafe = false
    await extract({
      file: archive,
      cwd: content,
      strip: 1,
      strict: true,
      filter(path, entry) {
        if (
          !path.startsWith('package/') ||
          path.includes('\\') ||
          path.includes(':') ||
          path.split('/').includes('..') ||
          !('type' in entry) ||
          (entry.type !== 'File' && entry.type !== 'Directory')
        ) {
          unsafe = true
          return false
        }
        return true
      }
    })
    if (unsafe) throw new PackageError('插件包包含符号链接、特殊文件或不安全的路径。')
    if (source.type === 'npm') {
      const pkg = JSON.parse(await readFile(join(content, 'package.json'), 'utf8'))
      if (pkg.name !== source.package) throw new PackageError('npm 插件包名称与来源不一致。')
    }
    return label
  } catch (error) {
    if (error instanceof PackageError) throw error
    throw new PackageError(
      '无法下载或解包插件。请检查 Git 或 npm 是否可用，以及网络、版本和目录是否正确。'
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
