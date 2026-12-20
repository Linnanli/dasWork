import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createCodexContextCatalogClient } from '@daswork/codex-app-server-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PluginCenterService } from './PluginCenterService'
import { createPluginInstallPrompts, type PluginInstallReview } from './PluginInstallPrompts'
import { LOCAL_MARKETPLACE, stagePlugin } from './ManagedPluginPackages'

const context = { version: 1 as const }
const name = 'sample'
const id = name + '@' + LOCAL_MARKETPLACE
const plugin = { id, marketplaceId: LOCAL_MARKETPLACE }

describe('independent plugin packages', () => {
  let root: string
  let home: string
  let directory: string
  let provider: ReturnType<typeof createCodexContextCatalogClient>

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'daswork-local-plugin-')))
    home = join(root, 'codex')
    directory = join(root, 'source')
    await mkdir(home)
    await createPlugin('1.0.0')
    provider = createCodexContextCatalogClient({
      experimentalApi: true,
      transport: {
        type: 'stdio',
        stdio: {
          command: process.execPath,
          args: [
            resolve('node_modules/@openai/codex/bin/codex.js'),
            'app-server',
            '--listen',
            'stdio://',
            '-c',
            'features.remote_plugin=false'
          ],
          cwd: root,
          env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, CODEX_HOME: home }
        }
      }
    })
  })

  afterEach(async () => {
    await provider.shutdown()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  })

  async function createPlugin(version: string, pluginName = name): Promise<void> {
    await mkdir(join(directory, '.codex-plugin'), { recursive: true })
    await writeFile(
      join(directory, '.codex-plugin/plugin.json'),
      JSON.stringify({ name: pluginName, version, description: 'Fixture' })
    )
    await mkdir(join(directory, 'skills', 'hello'), { recursive: true })
    await writeFile(
      join(directory, 'skills', 'hello', 'SKILL.md'),
      '---\nname: hello\ndescription: Say hello\n---\nHello ' + version
    )
  }

  function setup(
    confirm = vi.fn<(review: PluginInstallReview) => Promise<boolean>>().mockResolvedValue(true)
  ): {
    service: PluginCenterService
    confirm: typeof confirm
    onPluginInvalidated: ReturnType<typeof vi.fn>
  } {
    const onPluginInvalidated = vi.fn()
    const service = new PluginCenterService({
      provider,
      codexHome: home,
      defaultCwd: () => root,
      installPrompts: { pickDirectory: async () => directory, confirm },
      onPluginInvalidated
    })
    return { service, confirm, onPluginInvalidated }
  }

  // Explicit local checkout only. No dependency on the user's own Codex state or a remote marketplace.
  const checkout = process.env.DASWORK_TEST_OPENAI_PLUGINS_DIR
  if (checkout) {
    it.each([
      { pluginName: 'github', version: '0.1.12', skills: 0 },
      { pluginName: 'figma', version: '2.0.20', skills: 12 }
    ])(
      'manages the unmodified $pluginName package from both sources',
      async ({ pluginName, version, skills }) => {
        const index = '.agents/plugins/marketplace.json'
        const catalog = JSON.parse(await readFile(join(checkout, index), 'utf8'))
        const entry = catalog.plugins.find((item: { name: string }) => item.name === pluginName)
        expect(entry.source).toEqual({ source: 'local', path: './plugins/' + pluginName })
        directory = join(root, 'plugins', pluginName)
        await cp(join(checkout, 'plugins', pluginName), directory, { recursive: true })
        await mkdir(join(root, '.agents/plugins'), { recursive: true })
        await writeFile(join(root, index), JSON.stringify({ name: 'validation', plugins: [entry] }))
        const { service, confirm } = setup()
        confirm.mockImplementation(
          async (review) =>
            review.version === version &&
            !review.accountLinked &&
            !review.hasHooks &&
            !review.programs?.length
        )
        for (const marketplaceId of ['validation', LOCAL_MARKETPLACE]) {
          const id = pluginName + '@' + marketplaceId
          const target = { ...context, plugin: { id, marketplaceId } }
          const install =
            marketplaceId === LOCAL_MARKETPLACE
              ? await service.installLocalPlugin(context)
              : await service.installPlugin(target)
          expect(install).toMatchObject({ status: 'applied', changedItemId: id })
          const result = await service.getPluginDetail(target)
          if (result.status !== 'ready') throw new Error('Missing installed plugin detail')
          expect(result.detail.plugin).toMatchObject({ enabled: true, versionLabel: version })
          expect(result.detail.skills).toHaveLength(skills)
          expect(result.detail.mcpServers).toHaveLength(1)
          for (const enabled of [false, true]) {
            expect(
              await service.setPluginEnabled({ ...context, plugin: { id }, enabled })
            ).toMatchObject({ status: 'applied' })
          }
          expect(await service.uninstallPlugin(target)).toMatchObject({ status: 'applied' })
        }
        service.dispose()
      },
      30000
    )
  }

  it('uses native hook digests, prompts in Main and requires a fresh review after an update', async () => {
    const confirmHooks = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const service = new PluginCenterService({
      provider,
      codexHome: home,
      defaultCwd: () => root,
      installPrompts: {
        pickDirectory: async () => directory,
        confirm: async () => true,
        confirmHooks
      }
    })
    const setHook = async (version: string): Promise<void> => {
      await createPlugin(version)
      await mkdir(join(directory, 'hooks'), { recursive: true })
      await writeFile(
        join(directory, 'hooks/hooks.json'),
        JSON.stringify({
          hooks: {
            PreToolUse: [
              {
                matcher: 'Bash',
                hooks: [{ type: 'command', command: 'echo private-hook-' + version }]
              }
            ]
          }
        })
      )
    }
    const getHook = async (): Promise<
      NonNullable<import('../../shared/pluginCenterApi').PluginCenterPluginDetail['hooks']>[number]
    > => {
      const detail = await service.getPluginDetail({ ...context, plugin, forceRefresh: true })
      if (detail.status !== 'ready' || !detail.detail.hooks?.length)
        throw new Error('Expected a plugin hook')
      expect(JSON.stringify(detail.detail.hooks)).not.toContain('private-hook')
      return detail.detail.hooks[0]
    }
    await setHook('1.0.0')
    expect(await service.installLocalPlugin(context)).toMatchObject({ status: 'applied' })
    const hook = await getHook()
    expect(hook).toMatchObject({ event: 'preToolUse', trust: 'untrusted' })
    const approval = { ...context, plugin, hookIds: [hook.id] }
    expect(await service.trustPluginHooks(approval)).toMatchObject({ status: 'cancelled' })
    expect((await getHook()).trust).toBe('untrusted')
    expect(await service.trustPluginHooks(approval)).toMatchObject({ status: 'applied' })
    expect(confirmHooks).toHaveBeenLastCalledWith(id, [
      expect.objectContaining({ command: 'echo private-hook-1.0.0' })
    ])
    expect((await getHook()).trust).toBe('trusted')
    await setHook('2.0.0')
    expect(await service.installLocalPlugin({ ...context, updatePluginId: id })).toMatchObject({
      status: 'applied'
    })
    const changed = await getHook()
    expect(changed.id).not.toBe(hook.id)
    expect(changed.trust).toBe('modified')
    expect(await service.trustPluginHooks(approval)).toMatchObject({ status: 'partial' })
    expect(confirmHooks).toHaveBeenCalledTimes(2)
    expect(await service.trustPluginHooks({ ...approval, hookIds: [changed.id] })).toMatchObject({
      status: 'applied'
    })
    expect((await getHook()).trust).toBe('trusted')
  }, 30_000)

  it('removes registered local markets only, preserving their source and rejecting Git updates', async () => {
    const market = join(root, 'market')
    const index = join(market, '.agents/plugins/marketplace.json')
    await mkdir(join(market, '.agents/plugins'), { recursive: true })
    await cp(directory, join(market, 'sample'), { recursive: true })
    const contents = JSON.stringify({
      name: 'sample-market',
      plugins: [{ name, source: { source: 'local', path: './sample' } }]
    })
    await writeFile(index, contents)
    const { service, onPluginInvalidated } = setup()
    expect(
      await service.addMarketplace({ ...context, source: market, sparsePaths: [] })
    ).toMatchObject({ status: 'applied' })
    const target = { ...context, marketplaceId: 'sample-market' }
    const list = async (): Promise<string[]> =>
      (await service.getSnapshot({ ...context, sections: ['plugins'] })).snapshot.marketplaces
        .filter((m) => m.management === 'local')
        .map((m) => m.id)
    expect(await list()).toContain('sample-market')
    expect(await service.changeMarketplace({ ...target, action: 'upgrade' })).toMatchObject({
      status: 'partial'
    })
    const installedId = name + '@sample-market'
    expect(await service.installPlugin({ ...context, plugin: { id: installedId } })).toMatchObject({
      status: 'applied'
    })
    expect(await service.changeMarketplace({ ...target, action: 'remove' })).toMatchObject({
      status: 'applied'
    })
    expect(onPluginInvalidated).toHaveBeenLastCalledWith(installedId, 'updated')
    expect(await list()).not.toContain('sample-market')
    expect(await readFile(index, 'utf8')).toBe(contents)
    expect(await service.changeMarketplace({ ...target, action: 'remove' })).toMatchObject({
      status: 'partial'
    })
  }, 20_000)

  it('runs a full install, restart, disabled update and uninstall against the pinned app-server', async () => {
    const { service, onPluginInvalidated } = setup()
    const installed = await service.installLocalPlugin(context)
    expect(installed).toMatchObject({ status: 'applied', changedItemId: id })
    expect(onPluginInvalidated).toHaveBeenCalledWith(id, 'installed')
    await rm(directory, { recursive: true })
    await provider.shutdown()
    const catalog = vi.spyOn(provider, 'listPluginCatalog')
    const restarted = setup()
    const list = await restarted.service.getInstalledPlugins(context)
    expect(list.plugins).toEqual([
      expect.objectContaining({
        id,
        enabled: true,
        canUpdateFromDirectory: true,
        versionLabel: '1.0.0'
      })
    ])
    const detail = await restarted.service.getPluginDetail({ ...context, plugin })
    expect(detail).toMatchObject({
      status: 'ready',
      detail: { plugin: { id }, skills: [expect.objectContaining({ name: 'sample:hello' })] }
    })
    expect(JSON.stringify(detail)).not.toContain(directory)
    expect(
      await restarted.service.setPluginEnabled({ ...context, plugin: { id }, enabled: false })
    ).toMatchObject({ status: 'applied' })
    expect(restarted.onPluginInvalidated).toHaveBeenCalledWith(id, 'disabled')
    await createPlugin('2.0.0')
    const update = { ...context, updatePluginId: id }
    restarted.confirm.mockResolvedValueOnce(false)
    expect(await restarted.service.installLocalPlugin(update)).toMatchObject({
      status: 'cancelled'
    })
    expect(
      (await restarted.service.getInstalledPlugins({ ...context, forceRefresh: true })).plugins[0]
    ).toMatchObject({ versionLabel: '1.0.0', enabled: false })
    expect(await restarted.service.installLocalPlugin(update)).toMatchObject({ status: 'applied' })
    expect(restarted.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'update', version: '2.0.0' })
    )
    expect(restarted.onPluginInvalidated).toHaveBeenCalledWith(id, 'updated')
    expect(await restarted.service.getPluginDetail({ ...context, plugin })).toMatchObject({
      status: 'ready',
      detail: { plugin: { id, enabled: true, versionLabel: '2.0.0' } }
    })
    await rm(directory, { recursive: true })
    await provider.shutdown()
    const final = setup()
    expect((await final.service.getInstalledPlugins(context)).plugins[0]).toMatchObject({
      versionLabel: '2.0.0',
      enabled: true
    })
    expect(await final.service.uninstallPlugin({ ...context, plugin })).toMatchObject({
      status: 'applied'
    })
    expect(final.onPluginInvalidated).toHaveBeenCalledWith(id, 'uninstalled')
    expect((await final.service.getInstalledPlugins(context)).plugins).toEqual([])
    expect(catalog).not.toHaveBeenCalled()
  }, 30_000)

  it('binds the confirmation to the managed copy even when the original marketplace source is edited', async () => {
    const market = join(root, '.agents', 'plugins')
    await mkdir(market, { recursive: true })
    await writeFile(
      join(market, 'marketplace.json'),
      JSON.stringify({
        name: 'example',
        plugins: [
          {
            name,
            source: { source: 'local', path: './source' },
            policy: { authentication: 'ON_USE' }
          }
        ]
      })
    )
    const { service, confirm } = setup()
    confirm.mockImplementationOnce(async () => {
      await createPlugin('2.0.0')
      return true
    })
    const target = { ...context, plugin: { id: name + '@example', marketplaceId: 'example' } }
    expect(await service.installPlugin(target)).toMatchObject({ status: 'applied' })
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ source: '插件市场 example', version: '1.0.0' })
    )
    const cache = join(home, 'plugins', 'cache', 'example', name, '1.0.0')
    expect(await readFile(join(cache, 'skills/hello/SKILL.md'), 'utf8')).toContain('Hello 1.0.0')
    expect(await service.installLocalPlugin(context)).toMatchObject({
      status: 'applied',
      changedItemId: id
    })
    expect((await service.getInstalledPlugins(context)).plugins.map((p) => p.id).sort()).toEqual([
      id,
      name + '@example'
    ])
  }, 20_000)

  it('does not install a program after cancellation or account disposal, and keeps arguments private', async () => {
    const { service, confirm } = setup()
    await writeFile(
      join(directory, '.mcp.json'),
      JSON.stringify({
        mcpServers: {
          args: { command: 'node', args: ['--token', 'SECRET'], env: { TOKEN: 'SECRET' } },
          url: { command: 'python3' },
          env: { command: 'sh' }
        }
      })
    )
    const read = vi.spyOn(provider, 'readPluginDetailForManagement')
    const install = vi.spyOn(provider, 'installPlugin')
    confirm.mockResolvedValueOnce(false)
    expect(await service.installLocalPlugin(context)).toMatchObject({ status: 'cancelled' })
    expect(read).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        programs: ['node', 'python3', 'sh'],
        credentials: true,
        network: false
      })
    )
    expect(JSON.stringify(confirm.mock.calls)).not.toContain('SECRET')
    confirm.mockImplementationOnce(async () => {
      service.dispose()
      return true
    })
    expect(await service.installLocalPlugin(context)).toMatchObject({ status: 'cancelled' })
    expect(install).not.toHaveBeenCalled()
    await expect(
      readFile(join(home, LOCAL_MARKETPLACE, '.agents/plugins/marketplace.json'))
    ).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('refuses native services missing from the reviewed package', async () => {
    const { service, confirm } = setup()
    const read = provider.readPluginDetailForManagement.bind(provider)
    vi.spyOn(provider, 'readPluginDetailForManagement').mockImplementationOnce(async (input) => ({
      ...(await read(input)),
      mcpServers: ['unreviewed']
    }))
    const install = vi.spyOn(provider, 'installPlugin')
    expect(await service.installLocalPlugin(context)).toMatchObject({
      status: 'partial',
      message: expect.stringContaining('原生服务列表')
    })
    expect(confirm).not.toHaveBeenCalled()
    expect(install).not.toHaveBeenCalled()
  })

  it('shows the account requirement for OAuth without disclosing the configuration', async () => {
    await writeFile(
      join(directory, '.mcp.json'),
      JSON.stringify({
        mcpServers: { demo: { url: 'https://example.org', oauth: { client_id: 'PRIVATE_CLIENT' } } }
      })
    )
    const staged = await stagePlugin(home, directory)
    expect(staged.review).toMatchObject({ credentials: true, network: true })
    expect(JSON.stringify(staged.review)).not.toContain('PRIVATE_CLIENT')
    await staged.discard()
  })

  it('rejects links, entrypoint escapes, mismatched update targets, and a modified staging directory', async () => {
    const { service, confirm } = setup()
    await symlink(home, join(directory, 'external'), 'junction')
    expect(await service.installLocalPlugin(context)).toMatchObject({ status: 'partial' })
    await rm(join(directory, 'external'))
    await writeFile(
      join(directory, '.codex-plugin/plugin.json'),
      JSON.stringify({ name, mcpServers: './../config.json' })
    )
    expect(await service.installLocalPlugin(context)).toMatchObject({ status: 'partial' })
    await createPlugin('2.0.0')
    expect(
      await service.installLocalPlugin({ ...context, updatePluginId: 'other@daswork-local' })
    ).toMatchObject({ status: 'partial' })
    expect(confirm).not.toHaveBeenCalled()
    const staged = await stagePlugin(home, directory)
    await writeFile(join(home, LOCAL_MARKETPLACE, staged.entry.source.path, 'extra.txt'), 'changed')
    await expect(staged.verify()).rejects.toThrow('内容')
  })

  it('distinguishes a lost receipt from a failed update and never retries the native write', async () => {
    const { service } = setup()
    const install = provider.installPlugin.bind(provider)
    const write = vi.spyOn(provider, 'installPlugin').mockImplementationOnce(async (request) => {
      await install(request)
      throw new Error('lost-reply')
    })
    const partial = await service.installLocalPlugin(context)
    expect(partial).toMatchObject({
      status: 'partial',
      message: expect.stringContaining('已安装并启用')
    })
    expect(write).toHaveBeenCalledOnce()
    expect((await service.getInstalledPlugins(context)).plugins[0]).toMatchObject({
      id,
      versionLabel: '1.0.0'
    })
    await createPlugin('2.0.0')
    write.mockRejectedValueOnce(new Error('not-committed'))
    expect(await service.installLocalPlugin({ ...context, updatePluginId: id })).toMatchObject({
      status: 'partial',
      message: expect.stringContaining('原有副本已保留')
    })
    expect(write).toHaveBeenCalledTimes(2)
    expect(
      (await service.getInstalledPlugins({ ...context, forceRefresh: true })).plugins[0]
    ).toMatchObject({ id, versionLabel: '1.0.0' })
  }, 20_000)

  it('keeps the native confirmation opt-in and excludes control characters', async () => {
    const dialog = {
      showOpenDialog: vi.fn(),
      showMessageBox: vi.fn().mockResolvedValue({ response: 0 })
    }
    const prompts = createPluginInstallPrompts(dialog)
    await expect(
      prompts.confirm({
        name: 'demo',
        version: '1.0',
        source: 'example\nforged',
        action: 'install',
        programs: ['node']
      })
    ).resolves.toBe(false)
    expect(dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        cancelId: 0,
        defaultId: 0,
        buttons: ['取消', '安装并启用'],
        detail: expect.stringContaining('example forged')
      })
    )
  })
})
