#!/usr/bin/env node
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Test-only JSON-RPC peer. */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pinnedAppServerVersion } from './pinned-app-server-version.mjs'

if (process.argv.includes('--version')) {
  process.stdout.write(`codex-cli ${pinnedAppServerVersion}\n`)
  process.exit(0)
}

const statePath = process.env.DASWORK_E2E_PLUGIN_CENTER_STATE_PATH
const rpcLogPath = process.env.DASWORK_E2E_PLUGIN_CENTER_RPC_LOG_PATH
const pluginListDelayMs = nonNegativeInteger(process.env.DASWORK_E2E_PLUGIN_CENTER_LIST_DELAY_MS)
const oauthEnabled = process.env.DASWORK_E2E_PLUGIN_CENTER_OAUTH === '1'
const marketLifecycle = process.env.DASWORK_E2E_PLUGIN_CENTER_LIFECYCLE === '1'
const appReadUnsupported = process.env.DASWORK_E2E_PLUGIN_CENTER_APP_READ_UNSUPPORTED === '1'
const extraPluginCount = nonNegativeInteger(
  process.env.DASWORK_E2E_PLUGIN_CENTER_EXTRA_PLUGIN_COUNT
)
const mcpWriteDelayMs = nonNegativeInteger(process.env.DASWORK_E2E_PLUGIN_CENTER_MCP_WRITE_DELAY_MS)
let remainingMcpWriteFailures = nonNegativeInteger(
  process.env.DASWORK_E2E_PLUGIN_CENTER_MCP_WRITE_FAILURES
)

if (!statePath || !rpcLogPath) {
  throw new Error('Plugin Center E2E app-server requires state and RPC log paths.')
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })

input.on('line', (line) => {
  const message = JSON.parse(line)
  if (message.method) logRpc(message)

  if (message.method === 'initialize') {
    respond(message.id, { serverInfo: { name: 'e2e-plugin-center', version: '1.0.0' } })
    return
  }

  try {
    switch (message.method) {
      case 'plugin/list':
        respondDelayed(message.id, pluginList(loadState()), pluginListDelayMs)
        return
      case 'plugin/installed':
        respond(message.id, installedPlugins(loadState()))
        return
      case 'plugin/read':
        respond(message.id, { plugin: pluginDetail(message.params?.pluginName) })
        return
      case 'plugin/install':
        respond(message.id, installPlugin(message.params))
        return
      case 'skills/list':
        respond(message.id, skillsList())
        return
      case 'skills/config/write':
        respond(message.id, { status: 'ok' })
        return
      case 'app/list':
        respond(message.id, appsList())
        return
      case 'app/installed':
        respond(message.id, installedApps())
        return
      case 'app/read':
        if (appReadUnsupported) {
          emit({
            id: message.id,
            error: { code: -32_600, message: 'Invalid request: unknown variant `app/read`' }
          })
          return
        }
        respond(message.id, appsRead(message.params))
        return
      case 'mcpServer/oauth/login':
        if (!oauthEnabled || message.params?.name !== 'installed-plugin-mcp')
          throw new Error('Unexpected MCP login')
        respond(message.id, {
          authorizationUrl: 'https://auth.example.invalid/login?state=fixture-private-state'
        })
        waitForOAuthDecision()
        return
      case 'mcpServerStatus/list':
        respond(message.id, mcpServerStatus(loadState()))
        return
      case 'config/read':
        respond(message.id, configRead(loadState()))
        return
      case 'config/batchWrite':
        if (shouldFailMcpWrite(message.params)) {
          throw new Error('Injected MCP write failure')
        }
        respondDelayed(message.id, applyConfigWrite(message.params), mcpWriteDelayMs)
        return
      case 'config/mcpServer/reload':
        respond(message.id, {})
        return
      case 'hooks/list':
        respond(message.id, {
          data: [
            {
              cwd: message.params.cwds?.[0],
              errors: [],
              warnings: [],
              hooks: [
                {
                  source: 'plugin',
                  pluginId: 'installed-plugin',
                  eventName: 'preToolUse',
                  handlerType: 'command',
                  key: 'plugin:review',
                  enabled: true,
                  isManaged: false,
                  sourcePath: '/example/hooks.json',
                  currentHash: 'sha256:changed',
                  trustStatus: loadState().reviewed ? 'trusted' : 'modified',
                  command: 'echo reviewed'
                }
              ]
            }
          ]
        })
        return
      case 'marketplace/upgrade':
        respond(message.id, {
          selectedMarketplaces: [message.params.marketplaceName],
          upgradedRoots: ['/example'],
          errors: []
        })
        return
      case 'marketplace/remove': {
        const state = loadState()
        state.marketplaces = state.marketplaces.filter(
          (name) => name !== message.params.marketplaceName
        )
        saveState(state)
        respond(message.id, {
          marketplaceName: message.params.marketplaceName,
          installedRoot: null
        })
        return
      }
      case 'marketplace/add':
        respond(message.id, addMarketplace(message.params))
        return
      case 'thread/start':
        respond(message.id, { threadId: 'e2e-plugin-center-thread' })
        return
      case 'thread/resume':
        respond(message.id, { thread: { id: 'e2e-plugin-center-thread' } })
        return
      case 'turn/start':
        respond(message.id, { turnId: 'e2e-plugin-center-turn' })
        emit({
          method: 'turn/completed',
          params: {
            threadId: 'e2e-plugin-center-thread',
            turn: { id: 'e2e-plugin-center-turn', status: 'completed' }
          }
        })
        return
      default:
        if (message.id !== undefined) respond(message.id, {})
    }
  } catch (error) {
    emit({
      id: message.id,
      error: {
        code: -32_000,
        message: error instanceof Error ? error.message : String(error)
      }
    })
  }
})

function respond(id, result) {
  emit({ id, result })
}

function respondDelayed(id, result, delayMs) {
  if (delayMs <= 0) {
    respond(id, result)
    return
  }
  setTimeout(() => respond(id, result), delayMs)
}

function emit(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function logRpc(message) {
  appendFileSync(
    rpcLogPath,
    `${JSON.stringify({
      method: message.method,
      params: message.params ?? null
    })}\n`,
    'utf8'
  )
}

function defaultState() {
  return {
    availableInstalled: false,
    installedEnabled: true,
    e2eAppEnabled: false,
    e2eAppAccessible: true,
    marketplaces: marketLifecycle ? ['e2e-market', 'managed-example'] : ['e2e-market'],
    mcpServers: {
      local_tools: {
        command: 'npx',
        args: ['-y', '@assistant-ui/mcp-docs-server'],
        env: { EXISTING_TOKEN: 'secret' },
        env_vars: ['PATH'],
        cwd: '/tmp/e2e-plugin-center',
        enabled: true
      },
      remote_tools: {
        url: 'https://mcp.example.test/stream',
        bearer_token_env_var: 'REMOTE_MCP_TOKEN',
        http_headers: { Authorization: 'secret' },
        env_http_headers: { 'X-Trace-Id': 'TRACE_ID' },
        enabled: true
      }
    },
    readonlyMcpServers: {
      managed_tools: {
        command: 'managed-mcp',
        args: [],
        enabled: true
      }
    },
    configVersion: '1'
  }
}

function loadState() {
  if (!existsSync(statePath)) {
    const state = defaultState()
    saveState(state)
    return state
  }
  return JSON.parse(readFileSync(statePath, 'utf8'))
}

function saveState(state) {
  writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8')
}

function pluginList(state) {
  return {
    featuredPluginIds: ['available-plugin'],
    marketplaceLoadErrors: [],
    marketplaces: state.marketplaces.map((name) => ({
      name,
      path: name === 'managed-example' ? '/example/.agents/plugins/marketplace.json' : '',
      plugins: name === 'managed-example' ? [] : pluginsForState(state)
    }))
  }
}

function installedPlugins(state) {
  return {
    marketplaces: [
      {
        name: 'e2e-market',
        path: '',
        plugins: pluginsForState(state).filter((plugin) => plugin.installed)
      }
    ]
  }
}

function pluginsForState(state) {
  const plugins = [
    {
      id: 'available-plugin',
      name: 'available-plugin',
      version: '1.0.0',
      installed: state.availableInstalled,
      enabled: state.availableInstalled,
      availability: 'AVAILABLE',
      installPolicy: 'AVAILABLE',
      source: { type: 'remote' },
      keywords: ['e2e'],
      interface: {
        displayName: 'E2E Installable Plugin',
        shortDescription: 'Install target from the app-server fixture.',
        longDescription: 'Use the E2E fixture to inspect a repository.',
        category: 'Developer',
        developerName: 'DasWork E2E',
        capabilities: ['Repository access', 'Pull request review'],
        defaultPrompt: ['Review this repository'],
        websiteUrl: 'https://example.test/e2e-plugin',
        privacyPolicyUrl: 'https://example.test/privacy',
        termsOfServiceUrl: 'https://example.test/terms',
        brandColor: '#2463eb'
      }
    },
    {
      id: 'installed-plugin',
      name: 'installed-plugin',
      version: '2.0.0',
      installed: true,
      enabled: state.installedEnabled,
      availability: 'AVAILABLE',
      installPolicy: 'AVAILABLE',
      source: { type: 'remote' },
      keywords: ['manage'],
      interface: {
        displayName: 'E2E Installed Plugin',
        shortDescription: 'Manage target from the app-server fixture.',
        longDescription: 'Manage the installed E2E fixture plugin.',
        category: 'Developer',
        developerName: 'DasWork E2E',
        capabilities: ['Repository access'],
        defaultPrompt: ['Inspect the installed plugin'],
        websiteUrl: 'https://example.test/e2e-plugin',
        brandColor: '#2463eb'
      }
    }
  ]
  for (let index = 0; index < extraPluginCount; index += 1) {
    plugins.push({
      id: `bulk-plugin-${index}`,
      name: `bulk-plugin-${index}`,
      version: '1.0.0',
      installed: false,
      enabled: false,
      availability: 'AVAILABLE',
      installPolicy: 'AVAILABLE',
      source: { type: 'remote' },
      keywords: ['bulk'],
      interface: {
        displayName: `Bulk Plugin ${index}`,
        shortDescription: 'Bulk plugin for performance fixtures.',
        category: index % 2 === 0 ? 'Developer' : 'Productivity'
      }
    })
  }
  return plugins
}

function nonNegativeInteger(value) {
  const parsed = Number(value ?? 0)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.floor(parsed)
}

function pluginDetail(pluginName) {
  const state = loadState()
  const name = pluginName || 'installed-plugin'
  const summary = pluginsForState(state).find((plugin) => plugin.name === name)
  if (!summary) throw new Error(`Unknown fixture plugin: ${name}`)
  return {
    summary,
    description: 'Use the E2E fixture to inspect a repository.',
    apps: [
      {
        id: 'e2e-app',
        name: 'Fixture App',
        description: 'Find and reference emails from your inbox.',
        category: 'Developer',
        installUrl: 'https://example.test/fixture-app'
      }
    ],
    skills: [
      {
        name: `${name}:review`,
        path: `/plugins/${name}/skills/review/SKILL.md`,
        description: 'Review with the installed plugin.',
        enabled: true,
        interface: { displayName: `${name} review` }
      }
    ],
    // This remote fixture is a hosted connector. Runnable packages are tested
    // against the local package store in plugin-pages.e2e.ts.
    mcpServers: name === 'available-plugin' ? [] : [`${name}-mcp`],
    hooks:
      marketLifecycle && name === 'installed-plugin'
        ? [{ key: 'plugin:review', eventName: 'preToolUse' }]
        : [],
    appTemplates: marketLifecycle
      ? [{ templateId: 'demo', name: 'Workspace repository', materializedAppIds: ['e2e-app'] }]
      : []
  }
}

function installPlugin(params) {
  const state = loadState()
  if (params?.pluginName === 'available-plugin') state.availableInstalled = true
  saveState(state)
  return { status: 'installed' }
}

function skillsList() {
  const skills = [
    {
      name: 'alpha-personal',
      path: '/tmp/e2e-plugin-center/skills/alpha-personal/SKILL.md',
      shortDescription: 'Alpha Personal',
      description: 'Personal E2E skill Alpha.',
      scope: 'user',
      enabled: true
    },
    {
      name: 'beta-workspace',
      path: '/tmp/e2e-plugin-center/.codex/skills/beta-workspace/SKILL.md',
      shortDescription: 'Beta Workspace',
      description: 'Workspace E2E skill Beta.',
      scope: 'repo',
      enabled: true
    },
    {
      name: 'gamma-planner',
      path: '/tmp/e2e-plugin-center/skills/gamma-planner/SKILL.md',
      shortDescription: 'Gamma Planner',
      description: 'Personal E2E skill Gamma.',
      scope: 'user',
      enabled: true
    },
    {
      name: 'system-audit',
      path: '/tmp/e2e-plugin-center/system-skills/system-audit/SKILL.md',
      shortDescription: 'System Audit',
      description: 'System E2E skill Audit.',
      scope: 'system',
      enabled: true
    },
    {
      name: 'system-shell',
      path: '/tmp/e2e-plugin-center/system-skills/system-shell/SKILL.md',
      shortDescription: 'System Shell',
      description: 'System E2E skill Shell.',
      scope: 'system',
      enabled: true
    },
    {
      name: 'workspace-skill',
      path: '/tmp/e2e-plugin-center/.codex/skills/workspace-skill/SKILL.md',
      shortDescription: 'Workspace Skill',
      description: 'Skill returned by skills/list.',
      scope: 'repo',
      enabled: true
    },
    {
      name: 'workflows',
      path: '/tmp/e2e-plugin-center/skills/workflows/SKILL.md',
      shortDescription: 'Workflows',
      description: 'Personal E2E workflows skill.',
      scope: 'user',
      enabled: true
    },
    {
      name: 'writing',
      path: '/tmp/e2e-plugin-center/skills/writing/SKILL.md',
      shortDescription: 'Writing',
      description: 'Personal E2E writing skill.',
      scope: 'user',
      enabled: true
    },
    {
      name: 'zeta',
      path: '/tmp/e2e-plugin-center/skills/zeta/SKILL.md',
      shortDescription: 'Zeta',
      description: 'Personal E2E Zeta skill.',
      scope: 'user',
      enabled: true
    },
    {
      name: 'plugin-cache-skill',
      path: '/tmp/e2e-plugin-center/.codex/plugins/cache/official/fixture-plugin/skills/plugin-cache-skill/SKILL.md',
      shortDescription: 'Plugin Cache Skill',
      description: 'A plugin-provided skill that must not appear as standalone.',
      scope: 'user',
      enabled: true
    }
  ]
  const installedCuratedSkill = join(
    process.env.CODEX_HOME || '/tmp',
    'skills',
    'e2e-writer',
    'SKILL.md'
  )
  if (existsSync(installedCuratedSkill)) {
    skills.push({
      name: 'e2e-writer',
      path: installedCuratedSkill,
      shortDescription: 'E2E Curated Writer',
      description: 'Installed directly from the offline curated fixture.',
      scope: 'user',
      enabled: true
    })
  }
  return {
    data: [
      {
        cwd: '/tmp/e2e-plugin-center',
        skills
      }
    ]
  }
}

function appsList() {
  const state = loadState()
  return {
    data: [
      {
        id: 'e2e-app',
        name: 'E2E App',
        description: 'App returned by app/list.',
        installUrl: 'https://example.test/fixture-app',
        isEnabled: state.e2eAppEnabled,
        isAccessible: state.e2eAppAccessible,
        pluginDisplayNames: ['E2E Installed Plugin'],
        logoUrl: null,
        logoUrlDark: null
      }
    ],
    nextCursor: null
  }
}

function installedApps() {
  const state = loadState()
  return {
    apps: [
      {
        id: 'e2e-app',
        runtimeName: 'E2E App',
        enabled: state.e2eAppEnabled,
        callable: state.e2eAppAccessible
      }
    ]
  }
}

function appsRead(params) {
  const requestedIds = new Set(params?.appIds ?? [])
  return {
    apps: appsList()
      .data.filter((app) => requestedIds.has(app.id))
      .map((app) => ({
        ...app,
        name: 'E2E App from app/read',
        description: 'Short description returned by app/read.',
        ...(params?.includeTools
          ? {
              toolSummaries: [
                {
                  name: 'e2e.create_issue',
                  title: '创建议题',
                  description: '创建一个测试议题。',
                  isEnabled: true,
                  isReadOnly: false
                },
                {
                  name: 'e2e.search',
                  title: '搜索',
                  description: '搜索测试数据。',
                  isEnabled: true,
                  isReadOnly: true
                }
              ]
            }
          : {})
      })),
    missingAppIds: []
  }
}

function waitForOAuthDecision() {
  const state = loadState()
  const success = !state.authorized
  if (success && !existsSync(rpcLogPath + '.approve')) {
    setTimeout(waitForOAuthDecision, 50)
    return
  }
  if (success) saveState({ ...state, authorized: true })
  emit({
    method: 'mcpServer/oauthLogin/completed',
    params: {
      name: 'installed-plugin-mcp',
      threadId: null,
      success,
      ...(success ? {} : { error: 'fixture-private-state' })
    }
  })
}

function mcpServerStatus(state) {
  const data = Object.keys({ ...state.mcpServers, ...state.readonlyMcpServers }).map((name) => ({
    name,
    serverInfo: { name, version: '1.0.0' },
    authStatus: 'unsupported',
    tools: { ping: { name: 'ping' } }
  }))
  if (oauthEnabled)
    data.push({
      name: 'installed-plugin-mcp',
      pluginId: 'installed-plugin',
      httpOrigin: 'https://mcp.example.invalid',
      serverInfo: state.authorized ? { name: 'fixture', version: '1.0.0' } : null,
      authStatus: state.authorized ? 'oAuth' : 'notLoggedIn',
      tools: state.authorized ? { ping: { name: 'ping' } } : {}
    })
  return { data, nextCursor: null }
}

function configRead(state) {
  const mcpServers = { ...state.mcpServers, ...state.readonlyMcpServers }
  return {
    config: {
      apps: { 'e2e-app': { enabled: state.e2eAppEnabled } },
      mcp_servers: mcpServers
    },
    layers: [
      {
        name: { type: 'user' },
        version: state.configVersion,
        config: {
          apps: { 'e2e-app': { enabled: state.e2eAppEnabled } },
          marketplaces: marketLifecycle ? { 'managed-example': { source_type: 'git' } } : {},
          mcp_servers: state.mcpServers
        }
      }
    ],
    origins: {
      'apps."e2e-app".enabled': { name: { type: 'user' }, version: state.configVersion },
      'mcp_servers."managed_tools"': {
        name: { type: 'enterpriseManaged' },
        version: state.configVersion
      }
    }
  }
}

function shouldFailMcpWrite(params) {
  if (remainingMcpWriteFailures <= 0) return false
  const edits = Array.isArray(params?.edits) ? params.edits : []
  const mutatesServer = edits.some((edit) =>
    /^mcp_servers\.(".*"|[^.]+)$/.test(edit?.keyPath ?? '')
  )
  if (!mutatesServer) return false
  remainingMcpWriteFailures -= 1
  return true
}

function applyConfigWrite(params) {
  const state = loadState()
  for (const edit of params?.edits ?? []) {
    applyEdit(state, edit)
  }
  state.configVersion = String(Number(state.configVersion) + 1)
  saveState(state)
  return { status: 'ok' }
}

function applyEdit(state, edit) {
  const value = edit.value
  if (edit.keyPath === 'hooks.state."plugin:review".trusted_hash' && value === 'sha256:changed') {
    state.reviewed = true
    return
  }
  const appEnabledMatch = /^apps\.(".*"|[^.]+)\.enabled$/.exec(edit.keyPath)
  if (appEnabledMatch) {
    const appId = unquoteKeySegment(appEnabledMatch[1])
    if (appId === 'e2e-app') state.e2eAppEnabled = value
    return
  }
  const enabledMatch = /^mcp_servers\.(".*"|[^.]+)\.enabled$/.exec(edit.keyPath)
  if (enabledMatch) {
    const serverName = unquoteKeySegment(enabledMatch[1])
    state.mcpServers[serverName].enabled = value
    return
  }
  const serverMatch = /^mcp_servers\.(.+)$/.exec(edit.keyPath)
  if (serverMatch) {
    const serverName = unquoteKeySegment(serverMatch[1])
    if (value === null) delete state.mcpServers[serverName]
    else state.mcpServers[serverName] = value
    return
  }
  if (edit.keyPath === 'plugins.installed-plugin.enabled') {
    state.installedEnabled = value
  }
}

function unquoteKeySegment(value) {
  if (!value.startsWith('"')) return value
  return JSON.parse(value)
}

function addMarketplace(params) {
  const state = loadState()
  const source = params?.source || 'unknown-marketplace'
  const marketplaceName = source.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '')
  const alreadyAdded = state.marketplaces.includes(marketplaceName)
  if (!alreadyAdded) state.marketplaces.push(marketplaceName)
  saveState(state)
  return { marketplaceName, alreadyAdded }
}
