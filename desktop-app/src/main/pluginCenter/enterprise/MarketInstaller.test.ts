import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isolatedCodex } from './testSupport/isolatedCodex'
import { MarketInstaller } from './MarketInstaller'
import { Installations, exists, pluginId } from './Installations'
import { type MarketClient, type Release } from './MarketClient'
import { MarketPolicy } from './MarketPolicy'
import { EnterpriseMarket, writePluginPreference } from './EnterpriseMarket'
import { PluginCenterService } from '../PluginCenterService'
import { PluginMcpOAuth } from '../PluginMcpOAuth'
import { ManagedPluginMarketplace } from '../ManagedPluginPackages'
import type { PrivateSession } from '../../auth/SessionStore'
import {
  type WorkbenchCapabilities,
  workbenchCapabilitiesReader
} from '../../taskExecution/WorkbenchCapabilities'
import { DesktopControl, type ControlTransport } from '../../desktopControl/DesktopControl'
import { Outcome } from '../../desktopControl/generated/desktop_control'

vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  return { ...fs, createReadStream: vi.fn(fs.createReadStream) }
})

const sha = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')
const skill = '---\nname: minutes\ndescription: A meeting notes example.\n---\nOutline'
const plugin = (text: string, version = '1.0.0'): Record<string, string> => ({
  '.codex-plugin/plugin.json': JSON.stringify({
    name: 'minutes',
    description: 'standalone fixture',
    version,
    skills: './skills/'
  }),
  'skills/minutes/SKILL.md': skill + text
})

describe('enterprise packages in the pinned native app server', () => {
  let provider: ReturnType<typeof isolatedCodex>
  let home: string,
    root: string,
    store: Installations,
    policy: MarketPolicy,
    installer: MarketInstaller,
    release: Release,
    archive: Buffer
  let current: string, visible: boolean
  let session: AbortController, signal: AbortSignal
  const report = vi.fn<ControlTransport['report']>()
  const confirm = vi.fn<() => Promise<boolean>>()
  const set = (type: Release['type'], name: string, bytes: Buffer): void => {
    archive = bytes
    release = {
      itemId: 'fixture-1',
      name,
      type,
      tags: [],
      version: '1.0.0',
      sourceSha256: sha(bytes),
      revocationRevision: current,
      releaseRef: sha(sha(bytes) + current),
      ...(type === 'PLUGIN' ? { packageVersion: '1.0.0' } : {})
    }
  }
  const fixture = async (type: Release['type'], files: Record<string, string>): Promise<void> => {
    const zip = new JSZip()
    for (const [path, value] of Object.entries(files)) zip.file(path, value)
    set(type, 'minutes', await zip.generateAsync({ type: 'nodebuffer' }))
  }
  const install = (): Promise<boolean> =>
    installer.act(
      {
        version: 1,
        type: release.type,
        itemId: release.itemId,
        name: release.name,
        action: 'install',
        releaseRef: release.releaseRef
      },
      signal
    )
  const local = (action: 'enable' | 'disable' | 'remove'): Promise<boolean> =>
    installer.act(
      {
        version: 1,
        type: release.type,
        itemId: release.itemId,
        name: release.name,
        action,
        installationId: store.items.get(release.itemId)!.installationId
      },
      signal
    )
  const capabilities = (): Promise<WorkbenchCapabilities> =>
    workbenchCapabilitiesReader(home, provider, undefined, policy)(root, signal)
  beforeEach(async () => {
    session = new AbortController()
    signal = session.signal
    root = await realpath(await mkdtemp(join(tmpdir(), 'daswork-enterprise-test-')))
    home = join(root, 'codex')
    await mkdir(home)
    provider = isolatedCodex(root, home)
    current = '0'
    visible = true
    confirm.mockReset().mockResolvedValue(true)
    report.mockReset()
    store = new Installations(home)
    policy = new MarketPolicy(
      store,
      {
        check: async (items) => ({
          decisions: items.map((item) => ({
            ...item,
            operationId: '',
            canUse: item.revocationRevision === current,
            canInstall:
              visible &&
              item.releaseRef === release.releaseRef &&
              current === item.revocationRevision,
            revocationRevision: current
          })),
          validUntil: performance.now() + 30000
        }),
        report
      },
      {
        signal,
        changed: () => undefined,
        setPlugin: (id, enabled) => writePluginPreference(provider, id, enabled)
      }
    )
    await policy.initialize()
    installer = new MarketInstaller(
      provider,
      { confirm, pickDirectory: async () => undefined },
      {
        detail: async () => release,
        download: async () => ({ bytes: archive, downloadSha256: sha(archive) })
      } as unknown as MarketClient,
      policy
    )
  })
  afterEach(async () => {
    session.abort()
    vi.restoreAllMocks()
    await provider.shutdown()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  })

  it('rechecks a rollout pause before downloading or prompting for an install', async () => {
    await fixture('PLUGIN', plugin('paused'))
    release = { ...release, installationPaused: true }
    await expect(install()).rejects.toThrow('企业已暂停安装和更新')
    expect(confirm).not.toHaveBeenCalled()
    expect(store.items.size).toBe(0)
  })

  it('keeps pages and OAuth active on a cancelled removal or a rejected action', async () => {
    await fixture('PLUGIN', plugin('open'))
    await install()
    const { name, itemId, revocationRevision } = release
    const target = { version: 1, name, itemId, type: 'PLUGIN' } as const
    const remove = {
      ...target,
      action: 'remove',
      installationId: store.items.get(itemId)!.installationId
    } as const
    vi.spyOn(DesktopControl.prototype, 'check').mockResolvedValue({
      decisions: [{ itemId, revocationRevision, canUse: true, canInstall: false, operationId: '' }],
      validUntil: performance.now() + 30000
    })
    const changed = vi.fn((id?: string) => service.enterpriseChanged(id))
    const enterprise = new EnterpriseMarket({
      home,
      provider,
      signal,
      version: '1.0.0',
      allowLoopback: false,
      session: { purpose: 'NORMAL', baseUrl: 'https://example.invalid/api' } as PrivateSession,
      prompts: { confirm, pickDirectory: async () => undefined },
      changed
    })
    const invalidatePage = vi.fn()
    const service = new PluginCenterService({
      provider,
      enterprise,
      defaultCwd: () => root,
      onPluginInvalidated: invalidatePage
    })
    await enterprise.policy.store.open()
    await enterprise.policy.reconcile()
    expect(enterprise.policy.references().allowsPlugin(pluginId(name))).toBe(true)
    changed.mockClear()
    invalidatePage.mockClear()
    const invalidateOAuth = vi.spyOn(PluginMcpOAuth.prototype, 'invalidatePlugin')
    const answer = Promise.withResolvers<boolean>()
    confirm.mockReturnValueOnce(answer.promise)
    const pending = service.changeEnterpriseItem(remove)
    const busy = await service.changeEnterpriseItem({
      ...target,
      action: 'install',
      releaseRef: release.releaseRef
    })
    expect(busy).toMatchObject({ ok: false, message: expect.stringContaining('正在处理') })
    answer.resolve(false)
    await expect(pending).resolves.toEqual({ ok: true, cancelled: true })
    await expect(
      service.changeEnterpriseItem({ ...remove, installationId: randomUUID() })
    ).resolves.toMatchObject({ ok: false })
    expect.soft(invalidatePage).not.toHaveBeenCalled()
    expect.soft(invalidateOAuth).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    await expect(service.changeEnterpriseItem(remove)).resolves.toEqual({
      ok: true,
      cancelled: false
    })
    expect(invalidatePage).toHaveBeenCalledExactlyOnceWith(pluginId(name), 'disabled')
    expect(invalidateOAuth).toHaveBeenCalledExactlyOnceWith(pluginId(name))
    expect(changed).toHaveBeenLastCalledWith()
    service.dispose()
  }, 30000)

  it('reads the old cache once per check and rejects an indexed source changed during confirmation', async () => {
    await fixture('PLUGIN', plugin('before'))
    await install()
    const market = new ManagedPluginMarketplace(home, 'daswork-hub')
    const previous = await market.current('minutes')
    const cached = join(store.cache('minutes'), '1.0.0/skills/minutes/SKILL.md')
    const reads = vi.mocked(createReadStream).mockClear()
    const cacheReads = (): number => reads.mock.calls.filter(([path]) => path === cached).length
    await fixture('PLUGIN', plugin('after'))
    confirm.mockImplementationOnce(async () => {
      expect(cacheReads()).toBe(1)
      await writeFile(
        join(market.root, previous!.source.path, 'skills/minutes/SKILL.md'),
        'modified'
      )
      return true
    })
    await expect(install()).rejects.toThrow('本机副本已被修改')
    expect(cacheReads()).toBe(2)
    expect(await readFile(cached, 'utf8')).toBe(skill + 'before')
  }, 30000)

  it('opens native permissions from the managed catalog and refuses generic mutations', async () => {
    await fixture('PLUGIN', plugin('permissions'))
    await install()
    const service = new PluginCenterService({
      provider,
      codexHome: home,
      defaultCwd: () => root,
      enterprise: { policy } as EnterpriseMarket
    })
    const marketplaceId = 'daswork-hub'
    const request = { version: 1 as const, plugin: { id: pluginId('minutes'), marketplaceId } }
    const detail = await service.getPluginDetail(request)
    if (detail.status !== 'ready') throw new Error('Expected a native plugin detail')
    const nestedSkill = detail.detail.skills[0]
    expect(
      await service.getSkillContents({
        ...request,
        skill: { id: nestedSkill.id, name: nestedSkill.name }
      })
    ).toMatchObject({ status: 'ready', contents: skill + 'permissions' })
    const catalog = await service.getSnapshot({ version: 1, sections: ['plugins', 'skills'] })
    const installed = await service.getInstalledPlugins({ version: 1 })
    expect(catalog.snapshot.marketplaces?.some((market) => market.id === marketplaceId)).toBe(false)
    expect(catalog.snapshot.plugins.some((item) => item.id === request.plugin.id)).toBe(false)
    expect(installed.plugins.some((item) => item.id === request.plugin.id)).toBe(false)
    expect(catalog.snapshot.skills.some((item) => item.id.includes(marketplaceId))).toBe(false)
    expect(await service.installPlugin(request)).toMatchObject({ status: 'partial' })
    expect(await service.uninstallPlugin(request)).toMatchObject({ status: 'partial' })
    expect(await service.setPluginEnabled({ ...request, enabled: false })).toMatchObject({
      status: 'partial'
    })
    expect(
      await service.changeMarketplace({ version: 1, marketplaceId, action: 'remove' })
    ).toMatchObject({ status: 'partial' })
    await local('disable')
    expect(await service.getPluginDetail(request)).toMatchObject({ status: 'missing' })
    expect(
      await service.getSkillContents({
        ...request,
        skill: { id: nestedSkill.id, name: nestedSkill.name }
      })
    ).toMatchObject({ status: 'missing' })
    expect(
      await service.setSkillEnabled({ version: 1, skill: { id: nestedSkill.id }, enabled: true })
    ).toMatchObject({ status: 'partial' })
    expect(await service.trustPluginHooks({ ...request, hookIds: ['old'] })).toMatchObject({
      status: 'partial',
      message: expect.stringContaining('停用')
    })
    expect(await service.setPluginEnabled({ ...request, enabled: true })).toMatchObject({
      status: 'partial'
    })
    expect((await capabilities()).plugins.settings[request.plugin.id].enabled).toBe(false)
  }, 30000)

  it('verifies the native result and replaces same-version bytes only after a fresh user action', async () => {
    await fixture('PLUGIN', plugin('one'))
    expect(await install()).toBe(true)
    const id = pluginId('minutes')
    const file = join(store.cache('minutes'), '1.0.0/skills/minutes/SKILL.md')
    expect(await readFile(file, 'utf8')).toBe(skill + 'one')
    expect((await capabilities()).plugins.settings[id].enabled).toBe(true)
    await local('disable')
    expect((await capabilities()).plugins.settings[id].enabled).toBe(false)
    await local('enable')
    await fixture('PLUGIN', plugin('two'))
    expect(await install()).toBe(true)
    expect(await readFile(file, 'utf8')).toBe(skill + 'two')
    const active = await capabilities()
    const close = vi.fn(async () => undefined)
    const run = active.plugins.enterprise!.attach(close)
    const pause = vi.fn(async () => undefined)
    run.submit(pause)
    await expect(install()).rejects.toThrow('当前轮')
    current = '1'
    const notice = {
      itemId: release.itemId,
      operationId: randomUUID(),
      revocationRevision: current
    }
    policy.disable(notice)
    expect(pause).toHaveBeenCalledOnce()
    expect(report.mock.lastCall?.[0].outcome).toBe(Outcome.WAITING)
    expect(close).not.toHaveBeenCalled()
    expect((await capabilities()).plugins.settings[id].enabled).toBe(false)
    expect(() => run.submit()).toThrow()
    run.settle()
    await vi.waitFor(() => expect(report.mock.lastCall?.[0].outcome).toBe(Outcome.DISABLED))
    expect(close).toHaveBeenCalledOnce()
    await expect(local('enable')).rejects.toThrow()
    await fixture('PLUGIN', plugin('two'))
    expect(await install()).toBe(true)
    expect((await capabilities()).plugins.settings[id].enabled).toBe(true)
    expect(await local('remove')).toBe(true)
    expect(store.items.size).toBe(0)
  }, 30000)

  it('blocks a revocation between the native version change and commit until an explicit reinstall', async () => {
    await fixture('PLUGIN', plugin('one'))
    await install()
    await fixture('PLUGIN', plugin('two', '2.0.0'))
    release = { ...release, version: '2.0.0', packageVersion: '2.0.0' }
    const { itemId } = release
    const id = pluginId('minutes')
    const nativeInstall = provider.installPlugin.bind(provider)
    const call = vi.spyOn(provider, 'installPlugin').mockImplementationOnce(async (params) => {
      const result = await nativeInstall(params)
      // Codex has already enabled the new version in its own configuration.
      expect((await capabilities()).plugins.settings[id].enabled).toBe(false)
      current = '1'
      policy.disable({ itemId, revocationRevision: current, operationId: randomUUID() })
      return result
    })
    await expect(install()).rejects.toThrow('许可')
    expect(call).toHaveBeenCalledOnce()
    expect(store.items.get(itemId)?.pending).toBe(true)
    await vi.waitFor(() =>
      expect(report.mock.lastCall?.[0]).toMatchObject({
        outcome: Outcome.FAILED,
        reasonCode: 'INSTALL_CONFLICT'
      })
    )
    await policy.reconcile()
    expect((await capabilities()).plugins.settings[id].enabled).toBe(false)
    await expect(local('enable')).rejects.toThrow()
    release = { ...release, revocationRevision: current, releaseRef: sha(sha(archive) + current) }
    expect(await install()).toBe(true)
    expect((await capabilities()).plugins.settings[id].enabled).toBe(true)
    expect(await readdir(store.cache('minutes'))).toEqual(['2.0.0'])
    expect(store.items.get(itemId)).toMatchObject({
      version: '2.0.0',
      revocationRevision: current,
      pending: false
    })
  }, 30000)

  it('does not infer success from a previous same-version cache or a lost install reply', async () => {
    await fixture('PLUGIN', plugin('one'))
    await install()
    const previous = store.items.get(release.itemId)
    vi.spyOn(provider, 'installPlugin').mockRejectedValueOnce(new Error('transport'))
    await expect(install()).rejects.toThrow('无法确认')
    expect(store.items.get(release.itemId)).toEqual(previous)
    vi.spyOn(provider, 'installPlugin').mockResolvedValueOnce({
      authPolicy: 'ON_INSTALL',
      appsNeedingAuth: []
    })
    await expect(install()).rejects.toThrow('无法确认')
  }, 20000)

  it('validates isolated skills, rolls back a failed update and never replaces local edits', async () => {
    await fixture('SKILL', { 'SKILL.md': skill })
    expect(await install()).toBe(true)
    const path = join(store.skillRoot(release.itemId), 'minutes', 'SKILL.md')
    expect((await capabilities()).skills.extraRoots).toContain(store.skillRoot(release.itemId))
    visible = false
    await policy.reconcile()
    expect((await capabilities()).skills.extraRoots).toContain(store.skillRoot(release.itemId))
    await expect(install()).rejects.toThrow('许可')
    visible = true
    const original = provider.listSkillsForManagement.bind(provider)
    const read = vi
      .spyOn(provider, 'listSkillsForManagement')
      .mockImplementation(async (input) =>
        input.cwd === store.skillWorkspace(release.itemId) ? [] : original(input)
      )
    await fixture('SKILL', { 'SKILL.md': skill + 'next' })
    await expect(install()).rejects.toThrow('识别此技能')
    read.mockRestore()
    expect(await readFile(path, 'utf8')).toBe(skill)
    expect(await install()).toBe(true)
    await writeFile(path, 'local changes')
    await expect(install()).rejects.toThrow('冲突')
    expect(await readFile(path, 'utf8')).toBe('local changes')
    expect((await capabilities()).skills.extraRoots).not.toContain(store.skillRoot(release.itemId))
  }, 20000)

  it('preserves both copies if an edit prevents rollback after the native check', async () => {
    await fixture('SKILL', { 'SKILL.md': skill })
    await install()
    const target = store.skillWorkspace(release.itemId)
    const original = provider.listSkillsForManagement.bind(provider)
    vi.spyOn(provider, 'listSkillsForManagement').mockImplementation(async (input) => {
      if (input.cwd !== target) return original(input)
      await writeFile(join(target, 'personal.txt'), 'local edit')
      return []
    })
    await fixture('SKILL', { 'SKILL.md': skill + 'new' })
    await expect(install()).rejects.toThrow('冲突')
    expect(await readFile(join(target, 'personal.txt'), 'utf8')).toBe('local edit')
    const previous = (await readdir(store.root)).find((name) => name.startsWith('previous-'))
    expect(
      await readFile(
        join(store.root, previous!, '.agents', 'skills', 'minutes', 'SKILL.md'),
        'utf8'
      )
    ).toBe(skill)
    expect((await capabilities()).skills.extraRoots).not.toContain(store.skillRoot(release.itemId))
    expect(store.items.get(release.itemId)?.pending).toBe(true)
  }, 20000)

  it('preserves a same-name local skill, rejects invalid frontmatter and honors cancel', async () => {
    await fixture('SKILL', { 'SKILL.md': '# bad' })
    await expect(install()).rejects.toThrow()
    await fixture('SKILL', { 'SKILL.md': skill })
    confirm.mockResolvedValueOnce(false)
    expect(await install()).toBe(false)
    expect(await exists(store.skillWorkspace(release.itemId))).toBe(false)
    await mkdir(join(home, 'skills', 'minutes'), { recursive: true })
    await expect(install()).rejects.toThrow('冲突')
    expect(store.items.size).toBe(0)
  })

  const samples = process.env.DASWORK_TEST_SKILLS_HUB_DIR
  if (samples)
    it('installs local Skills Hub fixtures and removes the replaced hook', async () => {
      for (const [filename, type, name] of [
        ['01-meeting-minutes.zip', 'SKILL', 'meeting-minutes'],
        ['02-team-writing.zip', 'PLUGIN', 'team-writing'],
        ['03-hook-review-demo.zip', 'PLUGIN', 'hook-review-demo'],
        ['04-hook-review-demo-fixed.zip', 'PLUGIN', 'hook-review-demo']
      ] as const) {
        set(type, name, await readFile(join(samples, filename)))
        release.itemId = name
        expect(await install()).toBe(true)
        if (name === 'hook-review-demo')
          expect(await exists(join(store.cache(name), '1.0.0/hooks/hooks.json'))).toBe(
            filename.startsWith('03')
          )
      }
    }, 30000)
})
