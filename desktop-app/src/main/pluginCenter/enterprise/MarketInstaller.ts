import { randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { MarketActionInput } from '../../../shared/enterpriseMarketApi'
import type { PluginCenterProvider } from '../PluginCenterService'
import type { PluginInstallPrompts } from '../PluginInstallPrompts'
import {
  confirmPlugin,
  fingerprint,
  ManagedPluginMarketplace,
  stagePlugin
} from '../ManagedPluginPackages'
import { verifyProjectSkill } from '../RecommendedSkillsService'
import {
  changed,
  exists,
  HUB,
  installation,
  type Installation,
  pluginId,
  versionSegment
} from './Installations'
import { extractMarketArchive } from './MarketArchive'
import { MarketClient, MarketError, type Release } from './MarketClient'
import { MarketPolicy } from './MarketPolicy'

const stale = (): MarketError => new MarketError('版本或安装状态已变化，请刷新后重试。')
const invalidSkill = (): MarketError =>
  new MarketError('Codex 无法识别此技能，请检查 SKILL.md 的名称、描述和目录。')
const unverified = (): MarketError =>
  new MarketError('无法确认本次安装成功，已暂停该副本，请重新安装。')

async function identity(path: string): Promise<string | undefined> {
  if (!(await exists(path))) return
  const stat = await lstat(path, { bigint: true })
  if (!stat.isDirectory()) throw changed()
  return [stat.dev, stat.ino, stat.birthtimeNs].join('/')
}

export class MarketInstaller {
  private busy = false
  private readonly market: ManagedPluginMarketplace
  constructor(
    private readonly provider: PluginCenterProvider,
    private readonly prompts: PluginInstallPrompts,
    private readonly client: MarketClient,
    private readonly policy: MarketPolicy
  ) {
    this.market = new ManagedPluginMarketplace(policy.store.home, HUB)
  }

  private async verifyOwnership(item: Installation): Promise<void> {
    const store = this.policy.store
    const path = item.type === 'PLUGIN' ? store.cache(item.name) : store.skillWorkspace(item.itemId)
    if (!(await exists(path))) return
    if (!(await store.matches(item))) throw changed()
    if (item.type === 'PLUGIN') {
      const entry = await this.market.current(item.name)
      if (entry && !item.pending && !(await this.market.cacheStillMatches(entry, item)))
        throw changed()
    }
  }

  async act(input: MarketActionInput, signal: AbortSignal): Promise<boolean> {
    if (this.busy) throw new MarketError('正在处理其他安装操作，请稍后重试。')
    const { store } = this.policy
    store.assertReadable()
    const old = store.items.get(input.itemId)
    if (old && (old.name !== input.name || old.type !== input.type)) throw changed()
    this.busy = true
    try {
      signal.throwIfAborted()
      if (input.action === 'install') {
        const release = await this.client.detail(input, signal)
        if (release.releaseRef !== input.releaseRef) throw stale()
        if (release.installationPaused) throw new MarketError('企业已暂停安装和更新。')
        if (old) this.policy.requireIdle(old)
        for (const other of store.items.values())
          if (other !== old && other.type === input.type && other.name === input.name)
            throw changed()
        const { bytes, downloadSha256 } = await this.client.download(release, signal)
        const work = await mkdtemp(join(store.home, 'market-install-'))
        try {
          const draft = {
            ...release,
            downloadSha256,
            installationId: randomUUID(),
            pending: true,
            enabled: true
          }
          if (release.type === 'PLUGIN') return await this.plugin(work, bytes, draft, old, signal)
          return await this.skill(work, bytes, draft, old, signal)
        } finally {
          await rm(work, { recursive: true, force: true }).catch(() =>
            console.warn('[enterprise-market] STAGING_CLEANUP_FAILED')
          )
        }
      }
      if (!old || old.installationId !== input.installationId) throw stale()
      if (input.action === 'remove') return await this.remove(old, signal)
      if (old.pending || !(await store.matches(old))) throw changed()
      const enabled = input.action === 'enable'
      if (enabled) await this.policy.authorize(old)
      signal.throwIfAborted()
      const updated = { ...old, enabled }
      await this.policy.replace(old, updated)
      if (enabled) await this.policy.commit(updated)
      else await this.policy.reconcile()
      return true
    } finally {
      this.busy = false
    }
  }

  private async plugin(
    work: string,
    bytes: Buffer,
    draft: Release & { downloadSha256: string },
    old: Installation | undefined,
    signal: AbortSignal
  ): Promise<boolean> {
    const { store } = this.policy
    const { name } = draft
    const source = join(work, 'plugin')
    await extractMarketArchive(bytes, source, 'PLUGIN', signal)
    const manifestPath = join(source, '.codex-plugin', 'plugin.json')
    const manifest = z
      .object({ name: z.literal(name), version: versionSegment.optional() })
      .passthrough()
      .parse(JSON.parse(await readFile(manifestPath, 'utf8')))
    if (draft.packageVersion && manifest.version !== draft.packageVersion) throw stale()
    const version = manifest.version ?? versionSegment.parse(draft.version)
    if (!manifest.version) await writeFile(manifestPath, JSON.stringify({ ...manifest, version }))
    const path = join(work, '.agents', 'plugins', 'marketplace.json')
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await writeFile(
      path,
      JSON.stringify({
        name: HUB,
        plugins: [{ name, source: { source: 'local', path: './plugin' } }]
      }),
      { flag: 'wx', mode: 0o600 }
    )
    const candidate = await stagePlugin(store.home, source, { name: HUB, path, pluginName: name })
    const item = installation({
      ...draft,
      packageVersion: version,
      fingerprint: candidate.fingerprint
    })
    const cache = store.cache(name)
    try {
      if (!old && ((await exists(cache)) || (await this.market.current(name)))) throw changed()
      if (old) await this.verifyOwnership(old)
      if (
        !(await confirmPlugin(
          candidate,
          this.provider,
          this.prompts,
          Boolean(old),
          old?.pending ? undefined : Boolean(old)
        ))
      )
        return false
      signal.throwIfAborted()
      await this.market.ensure()
      const registered = z
        .object({ marketplaceName: z.literal(HUB), installedRoot: z.string() })
        .parse(await this.provider.addMarketplace({ source: this.market.root }))
      if ((await realpath(registered.installedRoot)) !== (await realpath(this.market.root)))
        throw changed()
      await candidate.verify()
      if (old) await this.verifyOwnership(old)
      else if (await exists(cache)) throw changed()
      const target = join(cache, version)
      const before = await identity(target)
      await this.policy.replace(old, item)
      const request = { marketplacePath: candidate.marketplacePath, pluginName: name }
      try {
        await this.policy.authorize(item, draft.releaseRef)
        signal.throwIfAborted()
        await this.provider.installPlugin({ ...request, installAttemptId: item.installationId })
        signal.throwIfAborted()
        const after = await identity(target)
        if (!after || before === after || !(await store.matches(item))) throw unverified()
        await candidate.verify()
        const status = z
          .object({ summary: z.object({ id: z.string(), installed: z.boolean() }) })
          .parse(await this.provider.readPluginDetailForManagement!(request))
        if (!status.summary.installed || status.summary.id !== candidate.id) throw unverified()
        await this.market.replace(name, candidate)
        await this.policy.commit(item, draft)
        return true
      } catch (error) {
        // A lost RPC reply must never turn a pre-existing cache hit into a grant.
        await this.provider
          .setPluginEnabled({ pluginId: candidate.id, enabled: false })
          .catch(() => undefined)
        if (
          old &&
          !candidate.published &&
          (await store.matches(old)) &&
          before === (await identity(target))
        ) {
          await store.save(item.itemId, old)
          await this.policy.reconcile()
        } else if (!old && !(await exists(cache))) await store.save(item.itemId)
        if (error instanceof MarketError) throw error
        throw unverified()
      }
    } finally {
      if (!candidate.published) await candidate.discard()
    }
  }

  private async skill(
    work: string,
    bytes: Buffer,
    draft: Release & { downloadSha256: string },
    old: Installation | undefined,
    signal: AbortSignal
  ): Promise<boolean> {
    const { store } = this.policy
    const { name, itemId } = draft
    const source = join(work, 'project')
    const staged = join(source, '.agents', 'skills', name)
    const target = store.skillWorkspace(itemId)
    // Keep rollback data out of the auto-cleaned staging tree. If a user
    // modifies either copy mid-update, preserve both for manual recovery.
    const backup = join(store.root, 'previous-' + randomUUID())
    const local = join(store.home, 'skills', name)
    if ((await exists(local)) || (!old && (await exists(target)))) throw changed()
    await mkdir(dirname(staged), { recursive: true, mode: 0o700 })
    await extractMarketArchive(bytes, staged, 'SKILL', signal)
    if (!(await verifyProjectSkill(this.provider, source, name))) throw invalidSkill()
    const item = installation({ ...draft, fingerprint: await fingerprint(staged) })
    if (
      !(await this.prompts.confirm({
        action: old ? 'update' : 'install',
        source: '企业市场 · 独立技能',
        name,
        version: draft.version
      }))
    )
      return false
    signal.throwIfAborted()
    if (
      (await exists(local)) ||
      (!old && (await exists(target))) ||
      (await fingerprint(staged)) !== item.fingerprint
    )
      throw changed()
    if (old) await this.verifyOwnership(old)
    await this.policy.replace(old, item)
    let moved = false,
      placed = false
    try {
      await this.policy.authorize(item, draft.releaseRef)
      signal.throwIfAborted()
      if (old && (await exists(target))) {
        if (!(await store.matches(old))) throw changed()
        await rename(target, backup)
        moved = true
        if (!(await store.matches(old, backup))) throw changed()
      }
      await rename(source, target)
      placed = true
      if (!(await verifyProjectSkill(this.provider, target, name)) || !(await store.matches(item)))
        throw invalidSkill()
      signal.throwIfAborted()
      await this.policy.commit(item, draft)
      if (moved && old && (await store.matches(old, backup))) {
        await rm(backup, { recursive: true }).catch(() =>
          console.warn('[enterprise-market] BACKUP_CLEANUP_FAILED')
        )
      }
      return true
    } catch (error) {
      if (placed) {
        if (!(await store.matches(item))) throw changed()
        await rename(target, source)
      }
      if (moved) {
        if (await exists(target)) throw changed()
        await rename(backup, target)
      }
      await store.save(itemId, old)
      await this.policy.reconcile()
      throw error
    }
  }

  private async remove(item: Installation, signal: AbortSignal): Promise<boolean> {
    const { store } = this.policy
    this.policy.requireIdle(item)
    if (
      !(await this.prompts.confirm({
        action: 'uninstall',
        name: item.name,
        source: '企业市场',
        version: item.version
      }))
    )
      return false
    signal.throwIfAborted()
    await this.verifyOwnership(item)
    const pending = { ...item, enabled: false, pending: true }
    await this.policy.replace(item, pending)
    if (item.type === 'PLUGIN') {
      if (await exists(store.cache(item.name))) {
        await this.provider.uninstallPlugin({ pluginId: pluginId(item.name) })
        if (await exists(store.cache(item.name))) throw unverified()
      }
      if (await this.market.current(item.name)) await this.market.replace(item.name)
    } else if (await exists(store.skillWorkspace(item.itemId))) {
      const folder = store.skillWorkspace(item.itemId)
      const retiring = join(store.root, 'removing-' + randomUUID())
      await rename(folder, retiring)
      if (!(await store.matches(item, retiring))) {
        if (!(await exists(folder))) await rename(retiring, folder)
        throw changed()
      }
      await rm(retiring, { recursive: true })
    }
    await store.save(item.itemId)
    return true
  }
}
