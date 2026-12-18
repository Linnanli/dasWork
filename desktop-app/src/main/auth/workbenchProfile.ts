import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  resolveCodexAppServerLaunchOptions,
  type CodexAppServerLaunchOptions
} from '../codexAppServerLaunch'
import { prepareWorkbenchMcpCredentials } from './workbenchMcpCredentials'
import type { PrivateSession } from './SessionStore'

export function workbenchProfilePath(root: string, session: PrivateSession): string {
  const owner = createHash('sha256')
    .update(JSON.stringify([session.baseUrl, session.enterpriseId, session.user.id]))
    .digest('hex')
  return join(root, 'accounts', owner)
}

/** Catalogs and local tools have an isolated home with no inference credential. */
export async function workbenchMetadataLaunch(
  root: string,
  inherited: NodeJS.ProcessEnv
): Promise<CodexAppServerLaunchOptions> {
  const home = join(root, 'codex')
  const profile = join(root, 'home')
  await mkdir(home, { recursive: true, mode: 0o700 })
  await mkdir(profile, { recursive: true, mode: 0o700 })
  await prepareWorkbenchMcpCredentials(home)
  const metadataSettings = {
    mcp_oauth_credentials_store: 'file',
    model_provider: 'daswork_metadata',
    'model_providers.daswork_metadata.name': 'DasWork Metadata',
    'model_providers.daswork_metadata.base_url': 'http://127.0.0.1:9/v1',
    'model_providers.daswork_metadata.wire_api': 'responses',
    'model_providers.daswork_metadata.requires_openai_auth': false
  }
  const configPath = join(home, 'config.toml')
  await writeFile(
    configPath,
    [
      'model_provider = "daswork_metadata"',
      '[model_providers.daswork_metadata]',
      'name = "DasWork Metadata"',
      'base_url = "http://127.0.0.1:9/v1"',
      'wire_api = "responses"',
      'requires_openai_auth = false',
      ''
    ].join('\n'),
    { mode: 0o600, flag: 'wx' }
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })
  const config = await open(configPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await config.stat()
    if (!stat.isFile() || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0))
      throw new Error('Workbench configuration is not a private regular file')
  } finally {
    await config.close()
  }
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    ['PATH', 'TMPDIR', 'SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'CODEX_APP_SERVER_BIN'].flatMap(
      (key) => (inherited[key] ? [[key, inherited[key]]] : [])
    )
  )
  Object.assign(env, {
    HOME: profile,
    USERPROFILE: profile,
    CODEX_HOME: home,
    // Resolve through the same process PATH as other node-based MCP plugins.
    CODEX_MCP_NODE_PATH: 'node',
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1'
  })
  const launch = resolveCodexAppServerLaunchOptions({ env })
  // Metadata remains unable to infer, without overwriting saved plugin, skill or MCP preferences.
  launch.args.push(
    ...Object.entries(metadataSettings).flatMap(([key, value]) => [
      '-c',
      `${key}=${JSON.stringify(value)}`
    ])
  )
  return launch
}
