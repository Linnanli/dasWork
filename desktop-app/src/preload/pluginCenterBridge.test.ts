import { beforeEach, describe, expect, it, vi } from 'vitest'

import { pluginCenterIpcChannels } from '../main/pluginCenter/registerPluginCenterIpc'
import { PLUGIN_CENTER_API_VERSION } from '../shared/pluginCenterApi'
import { createPluginCenterBridge } from './pluginCenterBridge'

const VALID_CONTEXT = { version: PLUGIN_CENTER_API_VERSION, cwd: '/repo' } as const

const EMPTY_SNAPSHOT = {
  version: PLUGIN_CENTER_API_VERSION,
  generatedAt: '2026-08-24T00:00:00.000Z',
  plugins: [],
  skills: [],
  apps: [],
  mcp: { userServers: [], pluginServers: [] },
  marketplaces: []
} as const

const SNAPSHOT_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  snapshot: EMPTY_SNAPSHOT
} as const

const MUTATION_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  status: 'applied',
  changedSections: []
} as const

const PRIMARY_RUNTIME_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  runtime: {
    state: 'missing',
    message: 'Primary Runtime 尚未安装。',
    recovery: '可以安装或修复。',
    canInstallOrRepair: true,
    canRunUpdate: true,
    canCancel: false
  }
} as const

const INSTALLED_PLUGINS_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  generatedAt: '2026-08-24T00:00:00.000Z',
  plugins: []
} as const

const PLUGIN_DETAIL_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  status: 'missing',
  missingReason: 'not_found'
} as const

const APP_TOOLS_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  status: 'ready',
  app: { id: 'app-a' },
  tools: [
    {
      name: 'create_issue',
      title: 'Create issue',
      description: 'Creates an issue',
      enabled: false,
      disabledReason: 'disabled_by_admin',
      readOnly: false,
      restriction: {
        source: 'enterprise',
        kind: 'admin',
        message: '被管理员禁用',
        editable: false
      }
    }
  ]
} as const

const SKILL_CONTENTS_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  status: 'ready',
  plugin: { id: 'plugin-a', marketplaceId: 'market-main' },
  skill: { id: 'plugin:plugin-a:skill-a', name: 'skill-a' },
  contents: '# Skill A',
  localPath: '/trusted/skill-a/SKILL.md'
} as const

const RECOMMENDED_SKILLS_RESULT = {
  version: PLUGIN_CENTER_API_VERSION,
  fetchedAt: '2026-08-30T00:00:00.000Z',
  source: 'cache',
  skills: [
    {
      id: 'writer',
      name: 'Writer',
      description: 'Write docs',
      repoPath: 'skills/.curated/writer'
    }
  ]
} as const

const MARKETPLACE_RESULT = {
  ...MUTATION_RESULT,
  marketplace: {
    id: 'market-main',
    name: 'Main marketplace',
    source: 'https://example.com/plugins.git',
    sparsePaths: []
  },
  alreadyAdded: false
} as const

type BridgeMethod =
  | 'listEnterpriseMarket'
  | 'getEnterpriseDetail'
  | 'changeEnterpriseItem'
  | 'getSnapshot'
  | 'getInstalledPlugins'
  | 'getPluginDetail'
  | 'getAppTools'
  | 'getSkillContents'
  | 'getRecommendedSkills'
  | 'changeMarketplace'
  | 'trustPluginHooks'
  | 'addMarketplace'
  | 'installPlugin'
  | 'installLocalPlugin'
  | 'installRecommendedSkill'
  | 'uninstallPlugin'
  | 'uninstallSkill'
  | 'setPluginEnabled'
  | 'setSkillEnabled'
  | 'setAppEnabled'
  | 'manageConnector'
  | 'loginMcpServer'
  | 'setMcpServerEnabled'
  | 'upsertMcpServer'
  | 'removeMcpServer'

type Case = {
  method: BridgeMethod
  channel: (typeof pluginCenterIpcChannels)[keyof typeof pluginCenterIpcChannels]
  input: unknown
  expectedPayload: unknown
  invalidInput: unknown
  result: unknown
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve
    reject = innerReject
  })
  return { promise, resolve, reject }
}

const cases: Case[] = [
  {
    method: 'listEnterpriseMarket',
    channel: pluginCenterIpcChannels.listEnterpriseMarket,
    input: {
      version: 1,
      type: 'PLUGIN',
      page: 1,
      sort: 'updated_at',
      order: 'desc',
      query: '',
      tag: '',
      installed: false
    },
    expectedPayload: {
      version: 1,
      type: 'PLUGIN',
      page: 1,
      sort: 'updated_at',
      order: 'desc',
      query: '',
      tag: '',
      installed: false
    },
    invalidInput: {
      ...{
        version: 1,
        type: 'PLUGIN',
        page: 1,
        sort: 'updated_at',
        order: 'desc',
        query: '',
        tag: '',
        installed: false
      },
      baseUrl: 'https://invalid.test'
    },
    result: { ok: true, items: [], more: false, total: 0 }
  },
  {
    method: 'getEnterpriseDetail',
    channel: pluginCenterIpcChannels.getEnterpriseDetail,
    input: { version: 1, name: 'fixture', itemId: 'one', type: 'PLUGIN' },
    expectedPayload: { version: 1, name: 'fixture', itemId: 'one', type: 'PLUGIN' },
    invalidInput: {
      ...{ version: 1, name: 'fixture', itemId: 'one', type: 'PLUGIN' },
      path: '/private'
    },
    result: { ok: false, message: '已下架' }
  },
  {
    method: 'changeEnterpriseItem',
    channel: pluginCenterIpcChannels.changeEnterpriseItem,
    input: {
      version: 1,
      name: 'fixture',
      itemId: 'one',
      type: 'SKILL',
      releaseRef: 'a'.repeat(64),
      action: 'install'
    },
    expectedPayload: {
      version: 1,
      name: 'fixture',
      itemId: 'one',
      type: 'SKILL',
      releaseRef: 'a'.repeat(64),
      action: 'install'
    },
    invalidInput: {
      ...{
        version: 1,
        name: 'fixture',
        itemId: 'one',
        type: 'SKILL',
        releaseRef: 'a'.repeat(64),
        action: 'install'
      },
      revocationRevision: '0'
    },
    result: { ok: true, cancelled: true }
  },
  {
    method: 'installLocalPlugin',
    channel: pluginCenterIpcChannels.installLocalPlugin,
    input: { version: 1, updatePluginId: 'a@daswork-local' },
    expectedPayload: { version: 1, updatePluginId: 'a@daswork-local' },
    invalidInput: { version: 1, path: '/untrusted/path' },
    result: MUTATION_RESULT
  },
  {
    method: 'getSnapshot',
    channel: pluginCenterIpcChannels.getSnapshot,
    input: { ...VALID_CONTEXT, forceRefresh: true },
    expectedPayload: { ...VALID_CONTEXT, forceRefresh: true },
    invalidInput: { version: 2 },
    result: SNAPSHOT_RESULT
  },
  {
    method: 'getInstalledPlugins',
    channel: pluginCenterIpcChannels.getInstalledPlugins,
    input: VALID_CONTEXT,
    expectedPayload: VALID_CONTEXT,
    invalidInput: { ...VALID_CONTEXT, threadId: 'thread-a' },
    result: INSTALLED_PLUGINS_RESULT
  },
  {
    method: 'getPluginDetail',
    channel: pluginCenterIpcChannels.getPluginDetail,
    input: { ...VALID_CONTEXT, plugin: { id: 'plugin-a', marketplaceId: 'market-main' } },
    expectedPayload: { ...VALID_CONTEXT, plugin: { id: 'plugin-a', marketplaceId: 'market-main' } },
    invalidInput: { ...VALID_CONTEXT, plugin: { id: '' } },
    result: PLUGIN_DETAIL_RESULT
  },
  {
    method: 'getAppTools',
    channel: pluginCenterIpcChannels.getAppTools,
    input: { ...VALID_CONTEXT, threadId: 'thread-a', app: { id: 'app-a' } },
    expectedPayload: { ...VALID_CONTEXT, threadId: 'thread-a', app: { id: 'app-a' } },
    invalidInput: { ...VALID_CONTEXT, app: { id: 'app-a' }, includeTools: true },
    result: APP_TOOLS_RESULT
  },
  {
    method: 'getSkillContents',
    channel: pluginCenterIpcChannels.getSkillContents,
    input: {
      ...VALID_CONTEXT,
      plugin: { id: 'plugin-a', marketplaceId: 'market-main' },
      skill: { id: 'plugin:plugin-a:skill-a', name: 'skill-a' }
    },
    expectedPayload: {
      ...VALID_CONTEXT,
      plugin: { id: 'plugin-a', marketplaceId: 'market-main' },
      skill: { id: 'plugin:plugin-a:skill-a', name: 'skill-a' }
    },
    invalidInput: {
      ...VALID_CONTEXT,
      plugin: { id: 'plugin-a' },
      skill: { id: 'skill-a', name: 'skill-a', path: '/private/SKILL.md' }
    },
    result: SKILL_CONTENTS_RESULT
  },
  {
    method: 'getRecommendedSkills',
    channel: pluginCenterIpcChannels.getRecommendedSkills,
    input: { ...VALID_CONTEXT, forceRefresh: true },
    expectedPayload: { ...VALID_CONTEXT, forceRefresh: true },
    invalidInput: { ...VALID_CONTEXT, forceRefresh: 'true' },
    result: RECOMMENDED_SKILLS_RESULT
  },
  {
    method: 'changeMarketplace',
    channel: pluginCenterIpcChannels.changeMarketplace,
    input: { ...VALID_CONTEXT, action: 'upgrade', marketplaceId: 'core' },
    expectedPayload: { ...VALID_CONTEXT, action: 'upgrade', marketplaceId: 'core' },
    invalidInput: { ...VALID_CONTEXT, action: 'remove', marketplaceId: 'core', path: 'x' },
    result: MUTATION_RESULT
  },
  {
    method: 'trustPluginHooks',
    channel: pluginCenterIpcChannels.trustPluginHooks,
    input: { ...VALID_CONTEXT, plugin: { id: 'one' }, hookIds: ['a'.repeat(64)] },
    expectedPayload: { ...VALID_CONTEXT, plugin: { id: 'one' }, hookIds: ['a'.repeat(64)] },
    invalidInput: {
      ...VALID_CONTEXT,
      plugin: { id: 'one' },
      hookIds: ['arbitrary-hash'],
      key: 'secret'
    },
    result: MUTATION_RESULT
  },
  {
    method: 'addMarketplace',
    channel: pluginCenterIpcChannels.addMarketplace,
    input: {
      ...VALID_CONTEXT,
      source: 'https://example.com/plugins.git',
      refName: 'main',
      sparsePaths: ['plugins/core', 'plugins/core']
    },
    expectedPayload: {
      ...VALID_CONTEXT,
      source: 'https://example.com/plugins.git',
      refName: 'main',
      sparsePaths: ['plugins/core']
    },
    invalidInput: { ...VALID_CONTEXT, source: '' },
    result: MARKETPLACE_RESULT
  },
  {
    method: 'installPlugin',
    channel: pluginCenterIpcChannels.installPlugin,
    input: { ...VALID_CONTEXT, plugin: { id: 'plugin-a', marketplaceId: 'market-main' } },
    expectedPayload: { ...VALID_CONTEXT, plugin: { id: 'plugin-a', marketplaceId: 'market-main' } },
    invalidInput: { ...VALID_CONTEXT, plugin: { id: '' } },
    result: MUTATION_RESULT
  },
  {
    method: 'installRecommendedSkill',
    channel: pluginCenterIpcChannels.installRecommendedSkill,
    input: { ...VALID_CONTEXT, id: 'writer', repoPath: 'skills/.curated/writer' },
    expectedPayload: { ...VALID_CONTEXT, id: 'writer', repoPath: 'skills/.curated/writer' },
    invalidInput: { ...VALID_CONTEXT, id: 'writer', repoPath: '../writer' },
    result: MUTATION_RESULT
  },
  {
    method: 'uninstallPlugin',
    channel: pluginCenterIpcChannels.uninstallPlugin,
    input: { ...VALID_CONTEXT, plugin: { id: 'plugin-a' } },
    expectedPayload: { ...VALID_CONTEXT, plugin: { id: 'plugin-a' } },
    invalidInput: { ...VALID_CONTEXT, plugin: { id: '' } },
    result: MUTATION_RESULT
  },
  {
    method: 'uninstallSkill',
    channel: pluginCenterIpcChannels.uninstallSkill,
    input: { ...VALID_CONTEXT, skill: { id: '/skills/writer/SKILL.md', name: 'writer' } },
    expectedPayload: {
      ...VALID_CONTEXT,
      skill: { id: '/skills/writer/SKILL.md', name: 'writer' }
    },
    invalidInput: { ...VALID_CONTEXT, skill: { id: '/skills/writer/SKILL.md' } },
    result: MUTATION_RESULT
  },
  {
    method: 'setPluginEnabled',
    channel: pluginCenterIpcChannels.setPluginEnabled,
    input: { ...VALID_CONTEXT, plugin: { id: 'plugin-a' }, enabled: false },
    expectedPayload: { ...VALID_CONTEXT, plugin: { id: 'plugin-a' }, enabled: false },
    invalidInput: { ...VALID_CONTEXT, plugin: { id: 'plugin-a' }, enabled: 'false' },
    result: MUTATION_RESULT
  },
  {
    method: 'setSkillEnabled',
    channel: pluginCenterIpcChannels.setSkillEnabled,
    input: { ...VALID_CONTEXT, skill: { id: 'skill-a' }, enabled: true },
    expectedPayload: { ...VALID_CONTEXT, skill: { id: 'skill-a' }, enabled: true },
    invalidInput: { ...VALID_CONTEXT, skill: { id: 'skill-a' }, enabled: 'true' },
    result: MUTATION_RESULT
  },
  {
    method: 'setAppEnabled',
    channel: pluginCenterIpcChannels.setAppEnabled,
    input: { ...VALID_CONTEXT, app: { id: 'app-a' }, enabled: true },
    expectedPayload: { ...VALID_CONTEXT, app: { id: 'app-a' }, enabled: true },
    invalidInput: { ...VALID_CONTEXT, app: { id: 'app-a' }, enabled: 1 },
    result: MUTATION_RESULT
  },
  {
    method: 'manageConnector',
    channel: pluginCenterIpcChannels.manageConnector,
    input: {
      ...VALID_CONTEXT,
      action: 'connect',
      serverId: 'da5eb048-4eed-465c-9dff-36cd82fb527c'
    },
    expectedPayload: {
      ...VALID_CONTEXT,
      action: 'connect',
      serverId: 'da5eb048-4eed-465c-9dff-36cd82fb527c'
    },
    invalidInput: {
      ...VALID_CONTEXT,
      action: 'connect',
      serverId: 'bad',
      url: 'https://invalid.test'
    },
    result: MUTATION_RESULT
  },
  {
    method: 'loginMcpServer',
    channel: pluginCenterIpcChannels.loginMcpServer,
    input: { ...VALID_CONTEXT, server: { id: 'server-a' }, pluginId: 'figma@openai' },
    expectedPayload: { ...VALID_CONTEXT, server: { id: 'server-a' }, pluginId: 'figma@openai' },
    invalidInput: {
      ...VALID_CONTEXT,
      server: { id: 'server-a' },
      authorizationUrl: 'https://example.com'
    },
    result: MUTATION_RESULT
  },
  {
    method: 'setMcpServerEnabled',
    channel: pluginCenterIpcChannels.setMcpServerEnabled,
    input: { ...VALID_CONTEXT, server: { id: 'server-a' }, enabled: false },
    expectedPayload: { ...VALID_CONTEXT, server: { id: 'server-a' }, enabled: false },
    invalidInput: { ...VALID_CONTEXT, server: { id: 'server-a' }, enabled: null },
    result: MUTATION_RESULT
  },
  {
    method: 'upsertMcpServer',
    channel: pluginCenterIpcChannels.upsertMcpServer,
    input: {
      ...VALID_CONTEXT,
      serverId: 'server-a',
      displayName: 'Server A',
      server: {
        transport: 'streamable-http',
        url: 'https://example.com/mcp',
        bearerTokenEnvVar: 'MCP_TOKEN',
        httpHeaders: [{ name: 'Authorization', value: { action: 'keep' } }],
        envHttpHeaders: [{ name: 'X-Workspace', envVarName: 'WORKSPACE_ID' }]
      }
    },
    expectedPayload: {
      ...VALID_CONTEXT,
      serverId: 'server-a',
      displayName: 'Server A',
      server: {
        transport: 'streamable-http',
        url: 'https://example.com/mcp',
        bearerTokenEnvVar: 'MCP_TOKEN',
        httpHeaders: [{ name: 'Authorization', value: { action: 'keep' } }],
        envHttpHeaders: [{ name: 'X-Workspace', envVarName: 'WORKSPACE_ID' }]
      }
    },
    invalidInput: {
      ...VALID_CONTEXT,
      server: { transport: 'stdio', command: '' }
    },
    result: MUTATION_RESULT
  },
  {
    method: 'removeMcpServer',
    channel: pluginCenterIpcChannels.removeMcpServer,
    input: { ...VALID_CONTEXT, server: { id: 'server-a' } },
    expectedPayload: { ...VALID_CONTEXT, server: { id: 'server-a' } },
    invalidInput: { ...VALID_CONTEXT, server: { id: '' } },
    result: MUTATION_RESULT
  }
]

describe('createPluginCenterBridge', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('uses the fixed plugin center channel map', () => {
    expect(pluginCenterIpcChannels).toEqual({
      listEnterpriseMarket: 'codex:plugin-center:enterprise-list',
      getEnterpriseDetail: 'codex:plugin-center:enterprise-detail',
      changeEnterpriseItem: 'codex:plugin-center:enterprise-change',
      getSnapshot: 'codex:plugin-center:get-snapshot',
      getPrimaryRuntimeStatus: 'codex:plugin-center:get-primary-runtime-status',
      installOrRepairPrimaryRuntime: 'codex:plugin-center:install-or-repair-primary-runtime',
      runPrimaryRuntimeUpdate: 'codex:plugin-center:run-primary-runtime-update',
      cancelPrimaryRuntime: 'codex:plugin-center:cancel-primary-runtime',
      getInstalledPlugins: 'codex:plugin-center:get-installed-plugins',
      getPluginDetail: 'codex:plugin-center:get-plugin-detail',
      getAppTools: 'codex:plugin-center:get-app-tools',
      getSkillContents: 'codex:plugin-center:get-skill-contents',
      getRecommendedSkills: 'codex:plugin-center:get-recommended-skills',
      changeMarketplace: 'codex:plugin-center:change-marketplace',
      trustPluginHooks: 'codex:plugin-center:trust-plugin-hooks',
      addMarketplace: 'codex:plugin-center:add-marketplace',
      installPlugin: 'codex:plugin-center:install-plugin',
      installLocalPlugin: 'codex:plugin-center:install-local-plugin',
      installRecommendedSkill: 'codex:plugin-center:install-recommended-skill',
      uninstallPlugin: 'codex:plugin-center:uninstall-plugin',
      uninstallSkill: 'codex:plugin-center:uninstall-skill',
      setPluginEnabled: 'codex:plugin-center:set-plugin-enabled',
      setSkillEnabled: 'codex:plugin-center:set-skill-enabled',
      setAppEnabled: 'codex:plugin-center:set-app-enabled',
      manageConnector: 'codex:plugin-center:manage-connector',
      loginMcpServer: 'codex:plugin-center:login-mcp-server',
      setMcpServerEnabled: 'codex:plugin-center:set-mcp-server-enabled',
      upsertMcpServer: 'codex:plugin-center:upsert-mcp-server',
      removeMcpServer: 'codex:plugin-center:remove-mcp-server',
      cancelRequest: 'codex:plugin-center:cancel-request'
    })
  })

  it('forwards only fixed Primary Runtime recovery actions', async () => {
    const invoke = vi.fn(async (...args: [string, unknown]) => {
      void args
      return PRIMARY_RUNTIME_RESULT
    })
    const bridge = createPluginCenterBridge(invoke)
    const input = { version: PLUGIN_CENTER_API_VERSION } as const

    await expect(bridge.getPrimaryRuntimeStatus(input)).resolves.toEqual(PRIMARY_RUNTIME_RESULT)
    await expect(bridge.installOrRepairPrimaryRuntime(input)).resolves.toEqual(
      PRIMARY_RUNTIME_RESULT
    )
    await expect(bridge.runPrimaryRuntimeUpdate(input)).resolves.toEqual(PRIMARY_RUNTIME_RESULT)
    await expect(bridge.cancelPrimaryRuntime(input)).resolves.toEqual(PRIMARY_RUNTIME_RESULT)
    expect(invoke.mock.calls.map(([channel]) => channel)).toEqual([
      pluginCenterIpcChannels.getPrimaryRuntimeStatus,
      pluginCenterIpcChannels.installOrRepairPrimaryRuntime,
      pluginCenterIpcChannels.runPrimaryRuntimeUpdate,
      pluginCenterIpcChannels.cancelPrimaryRuntime
    ])
    await expect(
      bridge.getPrimaryRuntimeStatus({
        version: PLUGIN_CENTER_API_VERSION,
        path: '/private'
      } as never)
    ).rejects.toThrow()
  })

  it.each(cases)(
    'validates the $method request before invoking its fixed channel',
    async ({ method, channel, input, expectedPayload, result }) => {
      const invoke = vi.fn(async () => result)
      const bridge = createPluginCenterBridge(invoke)

      await expect(bridge[method](input as never)).resolves.toEqual(result)
      expect(invoke).toHaveBeenCalledTimes(1)
      expect(invoke).toHaveBeenCalledWith(channel, {
        requestId: expect.any(String),
        payload: expectedPayload
      })
    }
  )

  it.each(cases)(
    'rejects an invalid $method request before invoking ipcRenderer',
    async ({ method, invalidInput }) => {
      const invoke = vi.fn(async () => MUTATION_RESULT)
      const bridge = createPluginCenterBridge(invoke)

      await expect(bridge[method](invalidInput as never)).rejects.toThrow()
      expect(invoke).not.toHaveBeenCalled()
    }
  )

  it.each(cases)(
    'rejects an invalid $method result from ipcRenderer',
    async ({ method, input }) => {
      const invoke = vi.fn(async () => ({ version: PLUGIN_CENTER_API_VERSION }))
      const bridge = createPluginCenterBridge(invoke)

      await expect(bridge[method](input as never)).rejects.toThrow()
      expect(invoke).toHaveBeenCalledTimes(1)
    }
  )

  it.each(cases)('propagates $method invoke errors', async ({ method, input }) => {
    const error = new Error(`${method} failed`)
    const invoke = vi.fn(async () => {
      throw error
    })
    const bridge = createPluginCenterBridge(invoke)

    await expect(bridge[method](input as never)).rejects.toBe(error)
  })

  it('sends a single cancel message for an aborted in-flight request', async () => {
    const pending = deferred<typeof SNAPSHOT_RESULT>()
    let capturedPayload: unknown
    const invoke = vi.fn(async (_channel: string, payload: unknown) => {
      capturedPayload = payload
      return pending.promise
    })
    const send = vi.fn()
    const bridge = createPluginCenterBridge(invoke, send)
    const controller = new AbortController()

    const promise = bridge.getSnapshot(VALID_CONTEXT, { signal: controller.signal })
    await Promise.resolve()
    const envelope = capturedPayload as { requestId: string }

    controller.abort()
    controller.abort()
    pending.resolve(SNAPSHOT_RESULT)

    await expect(promise).resolves.toEqual(SNAPSHOT_RESULT)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(pluginCenterIpcChannels.cancelRequest, {
      requestId: envelope.requestId
    })
  })

  it('uses the renderer request id and tolerates a context-bridge-cloned signal', async () => {
    const invoke = vi.fn(async () => SNAPSHOT_RESULT)
    const send = vi.fn()
    const bridge = createPluginCenterBridge(invoke, send)
    const requestId = 'renderer-request-id-1234'

    await expect(
      bridge.getSnapshot(VALID_CONTEXT, {
        requestId,
        signal: {} as AbortSignal
      })
    ).resolves.toEqual(SNAPSHOT_RESULT)

    expect(invoke).toHaveBeenCalledWith(pluginCenterIpcChannels.getSnapshot, {
      requestId,
      payload: VALID_CONTEXT
    })
    bridge.cancelRequest(requestId)
    expect(send).toHaveBeenCalledWith(pluginCenterIpcChannels.cancelRequest, { requestId })
  })

  it('does not cancel a mutation after it has been dispatched', async () => {
    const pending = deferred<typeof MUTATION_RESULT>()
    const invoke = vi.fn(async () => pending.promise)
    const send = vi.fn()
    const bridge = createPluginCenterBridge(invoke, send)
    const controller = new AbortController()

    const promise = bridge.installPlugin(
      { ...VALID_CONTEXT, plugin: { id: 'plugin-a', marketplaceId: 'market-main' } },
      { signal: controller.signal }
    )
    await Promise.resolve()
    controller.abort()
    pending.resolve(MUTATION_RESULT)

    await expect(promise).resolves.toEqual(MUTATION_RESULT)
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(send).not.toHaveBeenCalled()
  })

  it('does not invoke ipcRenderer when the signal is already aborted', async () => {
    const invoke = vi.fn(async () => SNAPSHOT_RESULT)
    const send = vi.fn()
    const bridge = createPluginCenterBridge(invoke, send)
    const controller = new AbortController()
    controller.abort()

    await expect(bridge.getSnapshot(VALID_CONTEXT, { signal: controller.signal })).rejects.toThrow(
      'Plugin Center request was cancelled'
    )
    expect(invoke).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})
