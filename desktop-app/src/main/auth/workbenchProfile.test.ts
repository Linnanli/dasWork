import { afterEach, expect, it } from 'vitest'
import {
  appendFile,
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workbenchMetadataLaunch } from './workbenchProfile'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'workbench-profile-'))
  roots.push(root)
  return root
}

it('preserves saved plugin, skill and MCP settings across account initialization', async () => {
  const root = await fixture()
  const first = await workbenchMetadataLaunch(root, { PATH: '/usr/bin', OPENAI_API_KEY: 'private' })
  const config = join(root, 'codex', 'config.toml')
  await appendFile(
    config,
    '\n[plugins."fixture@local"]\nenabled = true\n[mcp_servers.fixture]\ncommand = "fixture-command"\n[[skills.config]]\npath = "/fixture/SKILL.md"\nenabled = false\n'
  )
  const saved = await readFile(config, 'utf8')
  const next = await workbenchMetadataLaunch(root, { PATH: '/usr/bin', OPENAI_API_KEY: 'private' })
  expect(await readFile(config, 'utf8')).toBe(saved)
  expect(next.env?.CODEX_HOME).toBe(first.env?.CODEX_HOME)
  expect(next.env?.OPENAI_API_KEY).toBeUndefined()
  expect(next.args).toContain('mcp_oauth_credentials_store="file"')
  expect(next.args).toContain('model_provider="daswork_metadata"')
  expect(next.args).toContain('model_providers.daswork_metadata.base_url="http://127.0.0.1:9/v1"')
})

it('pins metadata settings at launch even when persisted configuration changes', async () => {
  const root = await fixture()
  await workbenchMetadataLaunch(root, {})
  const config = join(root, 'codex', 'config.toml')
  const saved = 'model_provider = "other"\n[plugins."saved@local"]\nenabled = false\n'
  await writeFile(config, saved)
  const launch = await workbenchMetadataLaunch(root, { CODEX_APP_SERVER_BIN: '/fixture/native' })
  expect(launch.command).toBe('/fixture/native')
  expect(launch.args).toContain('model_provider="daswork_metadata"')
  expect(launch.args).toContain('model_providers.daswork_metadata.requires_openai_auth=false')
  expect(await readFile(config, 'utf8')).toBe(saved)
})

it.skipIf(process.platform === 'win32')(
  'rejects public configuration without rewriting it',
  async () => {
    const root = await fixture()
    await workbenchMetadataLaunch(root, {})
    const config = join(root, 'codex', 'config.toml')
    await chmod(config, 0o644)
    const saved = await readFile(config, 'utf8')
    await expect(workbenchMetadataLaunch(root, {})).rejects.toThrow('private regular file')
    expect(await readFile(config, 'utf8')).toBe(saved)
  }
)

it.skipIf(process.platform === 'win32')(
  'rejects a symbolic config and leaves its target intact',
  async () => {
    const root = await fixture()
    await mkdir(join(root, 'codex'))
    const target = join(root, 'other.toml')
    await writeFile(target, 'unchanged', { mode: 0o600 })
    await symlink(target, join(root, 'codex', 'config.toml'))
    await expect(workbenchMetadataLaunch(root, {})).rejects.toThrow()
    expect(await readFile(target, 'utf8')).toBe('unchanged')
  }
)

it.skipIf(process.platform === 'win32')(
  'rejects a foreign symlink as the account OAuth store',
  async () => {
    const root = await fixture()
    await mkdir(join(root, 'codex'))
    const foreign = join(root, 'foreign')
    await writeFile(foreign, 'unchanged', { mode: 0o600 })
    await symlink(foreign, join(root, 'codex', '.credentials.json'))
    await expect(workbenchMetadataLaunch(root, {})).rejects.toThrow('私有文件')
    expect(await readFile(foreign, 'utf8')).toBe('unchanged')
  }
)
