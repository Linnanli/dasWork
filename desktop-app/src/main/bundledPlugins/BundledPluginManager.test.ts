import type { PluginInstalledResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/PluginInstalledResponse'
import type { PluginSummary } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/PluginSummary'
import { describe, expect, it, vi } from 'vitest'

import { BundledPluginManager, type BundledPluginCatalogClient } from './BundledPluginManager'
import type { BundledPluginDescriptor } from './BundledPluginDescriptors'

const descriptor: BundledPluginDescriptor = {
  marketplaceName: 'daswork-bundled',
  marketplaceRoot: '/app/resources/plugins/daswork-bundled',
  marketplacePath: '/app/resources/plugins/daswork-bundled/.agents/plugins/marketplace.json',
  pluginRoot: '/app/resources/plugins/daswork-bundled/plugins/daswork-app-tools',
  pluginName: 'daswork-app-tools',
  version: '0.1.0',
  installWhenMissing: true,
  internal: true,
  sourceKind: 'app-resource',
  owner: 'app-bundled'
}

describe('BundledPluginManager', () => {
  it('retires the exact old app plugin without disabling the official Codex plugin', async () => {
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () =>
        installedResponse([plugin({ installed: true, enabled: true })])
      )
    })
    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      retiredPluginIds: ['codex-app-tools@dascowork-bundled']
    }).reconcile()
    expect(result.status).toBe('ready')
    expect(client.setPluginEnabled).toHaveBeenCalledExactlyOnceWith({
      pluginId: 'codex-app-tools@dascowork-bundled',
      enabled: false
    })
    expect(client.setPluginEnabled).not.toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: 'codex-app-tools@openai-bundled'
      })
    )
  })
  it('installs a missing internal plugin and confirms the readback', async () => {
    const installed = [
      installedResponse([]),
      installedResponse([plugin({ installed: true, enabled: true })])
    ]
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installed.shift() ?? installed.at(-1)!)
    })
    const invalidateCaches = vi.fn()

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      invalidateCaches
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toMatchObject([
      { action: 'installed', pluginId: 'daswork-app-tools@daswork-bundled' }
    ])
    expect(client.installPlugin).toHaveBeenCalledWith({
      marketplacePath: descriptor.marketplacePath,
      pluginName: descriptor.pluginName,
      installAttemptId: expect.any(String)
    })
    expect(client.listInstalledPluginsForManagement).toHaveBeenCalledWith({
      cwd: descriptor.marketplaceRoot
    })
    expect(client.listSkillsForManagement).toHaveBeenCalledWith({ forceReload: true })
    expect(invalidateCaches).toHaveBeenCalled()
  })

  it('does not confuse the app bundle with Codex-managed openai-bundled plugins', async () => {
    const codexManaged = installedResponse(
      [
        {
          ...plugin({ installed: true, enabled: true, localVersion: '0.1.4' }),
          id: 'codex-app-tools@openai-bundled',
          name: 'codex-app-tools',
          source: {
            type: 'local',
            path: '/Users/test/.codex/.tmp/bundled-marketplaces/openai-bundled/plugins/codex-app-tools'
          }
        }
      ],
      '/Users/test/.codex/.tmp/bundled-marketplaces/openai-bundled/.agents/plugins/marketplace.json'
    )
    codexManaged.marketplaces[0]!.name = 'openai-bundled'
    const appBundled = installedResponse([plugin({ installed: true, enabled: true })])
    const installed = [
      codexManaged,
      {
        marketplaces: [...codexManaged.marketplaces, ...appBundled.marketplaces],
        marketplaceLoadErrors: []
      } satisfies PluginInstalledResponse
    ]
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installed.shift() ?? installed.at(-1)!)
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor]
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toMatchObject([
      { action: 'installed', pluginId: 'daswork-app-tools@daswork-bundled' }
    ])
    expect(client.installPlugin).toHaveBeenCalledWith({
      marketplacePath: descriptor.marketplacePath,
      pluginName: descriptor.pluginName,
      installAttemptId: expect.any(String)
    })
  })

  it('restores a disabled bundled plugin without reinstalling it', async () => {
    const installed = [
      installedResponse([plugin({ installed: true, enabled: false })]),
      installedResponse([plugin({ installed: true, enabled: true })])
    ]
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installed.shift() ?? installed.at(-1)!)
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      cwd: '/workspace'
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toMatchObject([{ action: 'enabled' }])
    expect(client.installPlugin).not.toHaveBeenCalled()
    expect(client.setPluginEnabled).toHaveBeenCalledWith({
      cwd: '/workspace',
      pluginId: 'daswork-app-tools@daswork-bundled',
      enabled: true
    })
  })

  it('reinstalls when the local version differs from the pinned descriptor', async () => {
    const installed = [
      installedResponse([plugin({ installed: true, enabled: true, localVersion: '0.0.9' })]),
      installedResponse([plugin({ installed: true, enabled: true })])
    ]
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installed.shift() ?? installed.at(-1)!)
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor]
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toMatchObject([{ action: 'updated' }])
    expect(client.installPlugin).toHaveBeenCalledOnce()
  })

  it('does not treat a plugin from an older runtime marketplace path as active', async () => {
    const oldRuntimeMarketplace = installedResponse(
      [plugin({ installed: true, enabled: true })],
      '/app/cache/primary-runtime/versions/old/plugins/presentation-skill'
    )
    oldRuntimeMarketplace.marketplaces[0]!.name = 'presentation-skill'
    const activeDescriptor: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'presentation-skill',
      marketplaceRoot: '/app/cache/primary-runtime/active/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/active/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/active/plugins/presentation-skill/plugins/presentation-skill',
      pluginName: 'presentation-skill',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:2026.09.10'
    }
    const installed = [
      oldRuntimeMarketplace,
      installedResponse(
        [
          {
            ...plugin({ installed: true, enabled: true }),
            id: 'presentation-skill@presentation-skill',
            name: 'presentation-skill'
          }
        ],
        activeDescriptor.marketplacePath
      )
    ]
    installed[1]!.marketplaces[0]!.name = 'presentation-skill'
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installed.shift() ?? installed.at(-1)!)
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [activeDescriptor],
      installAttempts: 1
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toMatchObject([{ action: 'installed' }])
    expect(client.installPlugin).toHaveBeenCalledWith(
      expect.objectContaining({ marketplacePath: activeDescriptor.marketplacePath })
    )
  })

  it('retires only an obsolete Runtime-owned plugin after committing the replacement desired set', async () => {
    const current: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'presentation-skill',
      marketplaceRoot: '/app/cache/primary-runtime/versions/new/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/new/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/new/plugins/presentation-skill/plugins/presentation-skill',
      pluginName: 'presentation-skill',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:2'
    }
    const retired: BundledPluginDescriptor = {
      ...current,
      marketplaceName: 'obsolete-skill',
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/obsolete-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/obsolete-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/old/plugins/obsolete-skill/plugins/obsolete-skill',
      pluginName: 'obsolete-skill',
      owner: 'primary-runtime:1'
    }
    let retiredEnabled = true
    const responseFor = (
      entry: BundledPluginDescriptor,
      enabled: boolean
    ): PluginInstalledResponse => {
      const response = installedResponse(
        [
          {
            ...plugin({ installed: true, enabled }),
            id: `${entry.pluginName}@${entry.marketplaceName}`,
            name: entry.pluginName
          }
        ],
        entry.marketplacePath
      )
      response.marketplaces[0]!.name = entry.marketplaceName
      return response
    }
    const order: string[] = []
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async ({ cwd } = {}) =>
        cwd === retired.marketplaceRoot
          ? responseFor(retired, retiredEnabled)
          : responseFor(current, true)
      ),
      listSkillsForManagement: vi.fn(async () => {
        order.push('reload')
        return []
      }),
      setPluginEnabled: vi.fn(async ({ pluginId, enabled }) => {
        order.push(`set-${pluginId}-${enabled}`)
        if (pluginId === 'obsolete-skill@obsolete-skill' && !enabled) retiredEnabled = false
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [current],
      retiredDescriptors: [retired]
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).toContainEqual(
      expect.objectContaining({ descriptor: retired, action: 'retired' })
    )
    expect(client.setPluginEnabled).toHaveBeenCalledWith({
      pluginId: 'obsolete-skill@obsolete-skill',
      enabled: false
    })
    expect(order).toEqual(['reload', 'set-obsolete-skill@obsolete-skill-false'])
  })

  it('reports when a retired Runtime-owned plugin cannot be restored after retirement fails', async () => {
    const current: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'officecli',
      marketplaceRoot: '/app/cache/primary-runtime/versions/new/plugins/officecli',
      marketplacePath:
        '/app/cache/primary-runtime/versions/new/plugins/officecli/.agents/plugins/marketplace.json',
      pluginRoot: '/app/cache/primary-runtime/versions/new/plugins/officecli/plugins/officecli',
      pluginName: 'officecli',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:2'
    }
    const retired: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'presentation-skill',
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/plugins/presentation-skill',
      pluginName: 'presentation-skill',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:1'
    }
    let retiredEnabled = true
    const responseFor = (
      entry: BundledPluginDescriptor,
      enabled: boolean
    ): PluginInstalledResponse => {
      const response = installedResponse(
        [
          {
            ...plugin({ installed: true, enabled }),
            id: `${entry.pluginName}@${entry.marketplaceName}`,
            name: entry.pluginName
          }
        ],
        entry.marketplacePath
      )
      response.marketplaces[0]!.name = entry.marketplaceName
      return response
    }
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async ({ cwd } = {}) =>
        cwd === retired.marketplaceRoot
          ? responseFor(retired, retiredEnabled)
          : responseFor(current, true)
      ),
      setPluginEnabled: vi.fn(async ({ pluginId, enabled }) => {
        if (pluginId === 'presentation-skill@presentation-skill') {
          if (enabled) throw new Error('restore enable failed')
          retiredEnabled = false
        }
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [current],
      retiredDescriptors: [retired],
      invalidateCaches: async () => {
        throw new Error('post-disable cache refresh failed')
      }
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [
        { stage: 'sync_plugins', message: 'post-disable cache refresh failed' },
        {
          stage: 'sync_plugins',
          message: 'Retired Primary Runtime plugin restore failed: restore enable failed'
        }
      ]
    })
    expect(client.setPluginEnabled).toHaveBeenCalledWith({
      pluginId: 'presentation-skill@presentation-skill',
      enabled: false
    })
    expect(client.setPluginEnabled).toHaveBeenCalledWith({
      pluginId: 'presentation-skill@presentation-skill',
      enabled: true
    })
  })

  it('reports when skill rollback reload fails after a reconcile failure', async () => {
    const rollback = vi.fn(async () => undefined)
    const client = catalogClient({
      listSkillsForManagement: vi.fn(async () => {
        throw new Error('reload still failed')
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      syncRuntimeSkills: async () => rollback
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [
        { stage: 'reload_skills', message: 'reload still failed' },
        {
          stage: 'reload_skills',
          message: 'Runtime-owned skill rollback reload failed: reload still failed'
        }
      ]
    })
    expect(rollback).toHaveBeenCalledOnce()
    expect(client.listSkillsForManagement).toHaveBeenCalledTimes(2)
  })

  it('restores earlier retired Runtime-owned plugins when a later retirement fails', async () => {
    const current: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'officecli',
      marketplaceRoot: '/app/cache/primary-runtime/versions/new/plugins/officecli',
      marketplacePath:
        '/app/cache/primary-runtime/versions/new/plugins/officecli/.agents/plugins/marketplace.json',
      pluginRoot: '/app/cache/primary-runtime/versions/new/plugins/officecli/plugins/officecli',
      pluginName: 'officecli',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:2'
    }
    const retiredOne: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'old-one',
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/old-one',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/old-one/.agents/plugins/marketplace.json',
      pluginRoot: '/app/cache/primary-runtime/versions/old/plugins/old-one/plugins/old-one',
      pluginName: 'old-one',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:1'
    }
    const retiredTwo: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'old-two',
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/old-two',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/old-two/.agents/plugins/marketplace.json',
      pluginRoot: '/app/cache/primary-runtime/versions/old/plugins/old-two/plugins/old-two',
      pluginName: 'old-two',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:1'
    }
    const enabled = new Map([
      ['old-one@old-one', true],
      ['old-two@old-two', true]
    ])
    const responseFor = (entry: BundledPluginDescriptor): PluginInstalledResponse => {
      const id = `${entry.pluginName}@${entry.marketplaceName}`
      const response = installedResponse(
        [
          {
            ...plugin({ installed: true, enabled: enabled.get(id) ?? true }),
            id,
            name: entry.pluginName
          }
        ],
        entry.marketplacePath
      )
      response.marketplaces[0]!.name = entry.marketplaceName
      return response
    }
    const order: string[] = []
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async ({ cwd } = {}) => {
        if (cwd === retiredOne.marketplaceRoot) return responseFor(retiredOne)
        if (cwd === retiredTwo.marketplaceRoot) return responseFor(retiredTwo)
        return responseFor(current)
      }),
      setPluginEnabled: vi.fn(async ({ pluginId, enabled: nextEnabled }) => {
        order.push(`${pluginId}:${nextEnabled}`)
        enabled.set(pluginId, nextEnabled)
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [current],
      retiredDescriptors: [retiredOne, retiredTwo],
      invalidateCaches: async () => {
        if (enabled.get('old-two@old-two') === false) {
          throw new Error('second cache refresh failed')
        }
      }
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [{ stage: 'sync_plugins', message: 'second cache refresh failed' }]
    })
    expect(order).toEqual([
      'old-one@old-one:false',
      'old-two@old-two:false',
      'old-two@old-two:true',
      'old-one@old-one:true'
    ])
  })

  it('does not retire a Runtime plugin when the active desired set replaced the same logical plugin', async () => {
    const current: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'presentation-skill',
      marketplaceRoot: '/app/cache/primary-runtime/versions/new/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/new/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/new/plugins/presentation-skill/plugins/presentation-skill',
      pluginName: 'presentation-skill',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:2'
    }
    const retiredSameLogicalPlugin: BundledPluginDescriptor = {
      ...current,
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/plugins/presentation-skill',
      version: '0.0.9',
      owner: 'primary-runtime:1'
    }
    const response = installedResponse(
      [
        {
          ...plugin({ installed: true, enabled: true }),
          id: 'presentation-skill@presentation-skill',
          name: 'presentation-skill'
        }
      ],
      current.marketplacePath
    )
    response.marketplaces[0]!.name = current.marketplaceName
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => response)
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [current],
      retiredDescriptors: [retiredSameLogicalPlugin]
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(result.reconciled).not.toContainEqual(
      expect.objectContaining({ descriptor: retiredSameLogicalPlugin, action: 'retired' })
    )
    expect(client.setPluginEnabled).not.toHaveBeenCalled()
  })

  it('fails degraded when install readback does not confirm the plugin', async () => {
    const client = catalogClient({
      listInstalledPluginsForManagement: vi.fn(async () => installedResponse([]))
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      installAttempts: 1
    }).reconcile()

    expect(result.status).toBe('degraded')
    expect(result.failures).toMatchObject([
      {
        descriptor,
        stage: 'sync_plugins',
        message: expect.stringContaining('was not installed after reconcile')
      }
    ])
  })

  it('reports unavailable when the catalog client cannot read installed plugins', async () => {
    const result = await new BundledPluginManager({
      catalogClient: catalogClient({
        listInstalledPluginsForManagement: vi.fn(async () => {
          throw new Error('app-server unavailable')
        })
      }),
      descriptors: [descriptor]
    }).reconcile()

    expect(result).toMatchObject({
      status: 'unavailable',
      failures: [{ stage: 'sync_plugins', message: 'app-server unavailable' }]
    })
  })

  it('does not report success when the required skill reload fails', async () => {
    const client = catalogClient({
      listSkillsForManagement: vi.fn(async () => {
        throw new Error('skills reload failed')
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor]
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [{ descriptor, stage: 'reload_skills', message: 'skills reload failed' }]
    })
  })

  it('synchronizes Runtime-owned skills after the marketplace and before the reload', async () => {
    const order: string[] = []
    const client = catalogClient({
      listSkillsForManagement: vi.fn(async () => {
        order.push('reload')
        return []
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      syncRuntimeSkills: async () => {
        order.push('sync-skills')
      }
    }).reconcile()

    expect(result.status).toBe('ready')
    expect(order).toEqual(['sync-skills', 'reload'])
  })

  it('does not reload or report ready when Runtime-owned skill sync fails', async () => {
    const client = catalogClient()

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      syncRuntimeSkills: async () => {
        throw new Error('legacy skill move failed')
      }
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [{ stage: 'sync_skills', message: 'legacy skill move failed' }]
    })
    expect(client.listSkillsForManagement).not.toHaveBeenCalled()
  })

  it('supports a Runtime that publishes standalone skills without Runtime-owned plugins', async () => {
    const order: string[] = []
    const client = catalogClient({
      listSkillsForManagement: vi.fn(async () => {
        order.push('reload')
        return []
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [],
      syncRuntimeSkills: async () => {
        order.push('sync-skills')
      }
    }).reconcile()

    expect(result).toMatchObject({ status: 'ready', reconciled: [], failures: [] })
    expect(order).toEqual(['sync-skills', 'reload'])
    expect(client.listInstalledPluginsForManagement).not.toHaveBeenCalled()
  })

  it('rolls Runtime-owned skills back and keeps old plugins enabled when reload fails', async () => {
    const retired: BundledPluginDescriptor = {
      ...descriptor,
      marketplaceName: 'presentation-skill',
      marketplaceRoot: '/app/cache/primary-runtime/versions/old/plugins/presentation-skill',
      marketplacePath:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/.agents/plugins/marketplace.json',
      pluginRoot:
        '/app/cache/primary-runtime/versions/old/plugins/presentation-skill/plugins/presentation-skill',
      pluginName: 'presentation-skill',
      sourceKind: 'primary-runtime',
      owner: 'primary-runtime:1'
    }
    const rollback = vi.fn(async () => undefined)
    const client = catalogClient({
      listSkillsForManagement: vi.fn(async () => {
        throw new Error('reload failed')
      })
    })

    const result = await new BundledPluginManager({
      catalogClient: client,
      descriptors: [descriptor],
      retiredDescriptors: [retired],
      syncRuntimeSkills: async () => rollback
    }).reconcile()

    expect(result).toMatchObject({
      status: 'degraded',
      failures: [
        { stage: 'reload_skills', message: 'reload failed' },
        {
          stage: 'reload_skills',
          message: 'Runtime-owned skill rollback reload failed: reload failed'
        }
      ]
    })
    expect(rollback).toHaveBeenCalledOnce()
    expect(client.listSkillsForManagement).toHaveBeenCalledTimes(2)
    expect(client.setPluginEnabled).not.toHaveBeenCalledWith(
      expect.objectContaining({ pluginId: 'presentation-skill@presentation-skill', enabled: false })
    )
  })

  it('exposes deterministic internal plugin ids for UI hiding', async () => {
    const manager = new BundledPluginManager({
      catalogClient: catalogClient(),
      descriptors: [descriptor]
    })

    expect(
      manager.internalPluginIds(installedResponse([plugin({ installed: true, enabled: true })]))
    ).toEqual(['daswork-app-tools@daswork-bundled'])
    expect(
      manager.isInternalPlugin({
        id: 'daswork-app-tools@daswork-bundled',
        marketplaceName: 'daswork-bundled'
      })
    ).toBe(true)
    expect(
      manager.isInternalPlugin({
        id: 'daswork-app-tools@third-party',
        name: 'daswork-app-tools'
      })
    ).toBe(false)
  })
})

function catalogClient(
  overrides: Partial<BundledPluginCatalogClient> = {}
): BundledPluginCatalogClient {
  return {
    listInstalledPluginsForManagement: vi.fn(async () =>
      installedResponse([plugin({ installed: true, enabled: true })])
    ),
    listSkillsForManagement: vi.fn(async () => []),
    installPlugin: vi.fn(async () => ({})),
    setPluginEnabled: vi.fn(async () => ({})),
    ...overrides
  }
}

function installedResponse(
  plugins: ReturnType<typeof plugin>[],
  marketplacePath = descriptor.marketplacePath
): PluginInstalledResponse {
  return {
    marketplaces: [
      {
        name: 'daswork-bundled',
        path: marketplacePath,
        interface: null,
        plugins
      }
    ],
    marketplaceLoadErrors: []
  } as PluginInstalledResponse
}

function plugin(
  overrides: Partial<{
    installed: boolean
    enabled: boolean
    localVersion: string
  }>
): PluginSummary {
  return {
    extensions: null,
    id: 'daswork-app-tools@daswork-bundled',
    remotePluginId: null,
    version: '0.1.0',
    localVersion: overrides.localVersion ?? '0.1.0',
    name: 'daswork-app-tools',
    shareContext: null,
    source: {
      type: 'local',
      path: '/app/resources/plugins/daswork-bundled/plugins/daswork-app-tools'
    },
    installed: overrides.installed ?? true,
    installedAt: 1,
    enabled: overrides.enabled ?? true,
    installPolicy: 'AVAILABLE',
    installPolicySource: null,
    mustShowInstallationInterstitial: null,
    authPolicy: 'ON_USE',
    availability: 'AVAILABLE',
    disabledReason: null,
    eligiblePlanTypes: null,
    interface: null,
    keywords: []
  }
}
