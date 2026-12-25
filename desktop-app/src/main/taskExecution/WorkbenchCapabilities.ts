import type { MarketSnapshot } from '../pluginCenter/enterprise/MarketRuntimes'
import { dirname, isAbsolute, join } from 'node:path'
import { lstat, mkdir, realpath, symlink } from 'node:fs/promises'
import { z } from 'zod'
import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import type { ConfigReadResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ConfigReadResponse'
import { bindWorkbenchMcpCredentials } from '../auth/workbenchMcpCredentials'
import type { PluginPageSources, PluginSourceSnapshot } from '../codexRun/PluginPageSources'
import { workbenchSkillsFromConfig, type WorkbenchSkills } from './WorkbenchSkills'

const approvalMode = z.enum(['auto', 'prompt', 'writes', 'approve'])
type Json = z.infer<ReturnType<typeof z.json>>

// config/read serializes absent MCP options as null. Thread config uses TOML:
// sending those nulls turns e.g. tool_timeout_sec into an invalid empty string.
function withoutNullOptions(value: Json): Json {
  if (Array.isArray(value)) return value.map(withoutNullOptions)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, option]) => option !== null)
        .map(([key, option]) => [key, withoutNullOptions(option)])
    )
  return value
}
const pluginSettings = z.record(
  z.string(),
  z.object({
    enabled: z.boolean().default(true),
    mcp_servers: z
      .record(
        z.string(),
        z.object({
          enabled: z.boolean().default(true),
          default_tools_approval_mode: approvalMode.optional(),
          enabled_tools: z.array(z.string()).optional(),
          disabled_tools: z.array(z.string()).optional(),
          tools: z
            .record(
              z.string(),
              z.object({ enabled: z.boolean().optional(), approval_mode: approvalMode.optional() })
            )
            .optional()
        })
      )
      .optional()
  })
)

const hookPreferences = z.object({
  state: z.record(
    z.string().min(1),
    z.object({ enabled: z.boolean().optional(), trusted_hash: z.string().optional() })
  )
})

/** Main-only projection. Saved MCP secrets never cross the preload boundary. */
export type WorkbenchCapabilities = {
  skills: WorkbenchSkills
  plugins: {
    enterprise?: MarketSnapshot
    root: string
    sources?: PluginSourceSnapshot
    settings: z.infer<typeof pluginSettings>
    enabled: boolean
    hookState?: z.infer<typeof hookPreferences>['state']
  }
  mcpServers: Record<string, z.infer<ReturnType<typeof z.json>>>
}

export type WorkbenchPluginConfig = Pick<
  WorkbenchCapabilities['plugins'],
  'settings' | 'enabled' | 'enterprise'
>

export function workbenchPluginConfig(config: ConfigReadResponse['config']): WorkbenchPluginConfig {
  const features = z.object({ plugins: z.boolean().optional() }).parse(config.features ?? {})
  return {
    settings: pluginSettings.parse(config.plugins ?? {}),
    enabled: features.plugins !== false
  }
}

export function workbenchCapabilitiesReader(
  codexHome: string,
  provider: Pick<CodexContextCatalogClient, 'readConfigForManagement'>,
  pageSources?: PluginPageSources,
  market?: { project(capabilities: WorkbenchCapabilities): Promise<void> }
): (cwd: string, signal: AbortSignal) => Promise<WorkbenchCapabilities> {
  if (!isAbsolute(codexHome)) throw new Error('工作台配置目录无效。')
  return async (cwd, signal) => {
    const sources = pageSources?.capture()
    const { config, layers } = await provider.readConfigForManagement({ cwd }, { signal })
    // Isolated thread homes use session overrides. Never promote a project-supplied grant
    // from the merged config into that trusted layer.
    const userConfig = layers?.find((layer) => layer.name.type === 'user')?.config
    const preferences = z.object({ hooks: hookPreferences }).safeParse(userConfig)
    const capabilities: WorkbenchCapabilities = {
      skills: workbenchSkillsFromConfig(codexHome, config.skills),
      plugins: {
        root: join(codexHome, 'plugins'),
        sources,
        ...workbenchPluginConfig(config),
        ...(preferences.success ? { hookState: preferences.data.hooks.state } : {})
      },
      mcpServers: z
        .record(z.string(), z.json())
        .parse(withoutNullOptions(z.json().parse(config.mcp_servers ?? {})))
    }
    await market?.project(capabilities)
    return capabilities
  }
}

/** Standalone MCP servers also use this account's OAuth store, even when plugins are off. */
export async function bindWorkbenchStores(
  home: string,
  { root, enabled }: Pick<WorkbenchCapabilities['plugins'], 'root' | 'enabled'>
): Promise<void> {
  if (!isAbsolute(home) || !isAbsolute(root)) throw new Error('工作台插件目录无效。')
  const accountHome = dirname(root)
  await mkdir(accountHome, { recursive: true, mode: 0o700 })
  await bindWorkbenchMcpCredentials(home, accountHome)
  if (!enabled) return

  await mkdir(root, { recursive: true, mode: 0o700 })
  if (!(await lstat(root)).isDirectory()) throw new Error('工作台插件目录无效。')
  const target = await realpath(root)
  const link = join(home, 'plugins')
  try {
    await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    if (!(await lstat(link)).isSymbolicLink() || (await realpath(link)) !== target)
      throw new Error('工作台插件目录归属不匹配。')
  }
}
