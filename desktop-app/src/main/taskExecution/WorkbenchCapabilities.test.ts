// @vitest-environment node
import { mkdtemp, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindWorkbenchStores, workbenchCapabilitiesReader } from './WorkbenchCapabilities'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('Main account capability projection', () => {
  it('includes hook grants only from the user layer for isolated thread homes', async () => {
    const project = { hooks: { state: { fake: { trusted_hash: 'project-hash' } } } }
    const user = {
      hooks: {
        state: { approved: { trusted_hash: 'user-hash', enabled: true, command: 'discard' } }
      }
    }
    const readConfigForManagement = vi.fn().mockResolvedValue({
      config: project,
      layers: [
        { name: { type: 'project' }, config: project },
        { name: { type: 'user' }, config: user }
      ]
    })
    const capabilities = await workbenchCapabilitiesReader('/home', { readConfigForManagement })(
      '/repo',
      new AbortController().signal
    )
    expect(capabilities.plugins.hookState).toEqual({
      approved: { trusted_hash: 'user-hash', enabled: true }
    })
  })

  it('refreshes only native plugin, MCP and skill settings, retaining MCP secrets only in Main', async () => {
    const readConfigForManagement = vi.fn().mockResolvedValue({
      config: {
        model_provider: 'never-copy',
        model_providers: { secret: 'never-copy' },
        skills: { config: [{ name: 'demo', enabled: true }] },
        features: { plugins: true, apps: true, multi_agent: true },
        plugins: {
          'demo@local': {
            enabled: true,
            unknown: 'never-copy',
            mcp_servers: {
              docs: {
                enabled: true,
                default_tools_approval_mode: 'prompt',
                tools: { secret: { enabled: false } },
                command: 'never-copy'
              }
            }
          }
        },
        mcp_servers: {
          docs: {
            url: 'https://docs.invalid/mcp',
            http_headers: { Token: 'main-secret' },
            tool_timeout_sec: null
          }
        }
      }
    })
    const reader = workbenchCapabilitiesReader('/account/codex', { readConfigForManagement })
    const signal = new AbortController().signal
    const value = await reader('/repo', signal)
    expect(value).toEqual({
      skills: {
        extraRoots: ['/account/codex/skills'],
        settings: { config: [{ name: 'demo', enabled: true }] }
      },
      plugins: {
        root: '/account/codex/plugins',
        enabled: true,
        settings: {
          'demo@local': {
            enabled: true,
            mcp_servers: {
              docs: {
                enabled: true,
                default_tools_approval_mode: 'prompt',
                tools: { secret: { enabled: false } }
              }
            }
          }
        }
      },
      mcpServers: {
        docs: { url: 'https://docs.invalid/mcp', http_headers: { Token: 'main-secret' } }
      }
    })
    readConfigForManagement.mockResolvedValueOnce({
      config: {
        features: { plugins: false },
        skills: { config: [{ name: 'demo', enabled: false }] },
        plugins: { 'demo@local': { enabled: false } },
        mcp_servers: {}
      }
    })
    expect(await reader('/repo', signal)).toMatchObject({
      skills: { settings: { config: [{ name: 'demo', enabled: false }] } },
      plugins: { enabled: false, settings: { 'demo@local': { enabled: false } } },
      mcpServers: {}
    })
    expect(readConfigForManagement).toHaveBeenCalledTimes(2)
    expect(readConfigForManagement).toHaveBeenLastCalledWith({ cwd: '/repo' }, { signal })
    readConfigForManagement.mockRejectedValueOnce(new Error('catalog unavailable'))
    await expect(reader('/repo', signal)).rejects.toThrow('catalog unavailable')
  })

  it('shares only the selected account plugin store and rejects rebinding to a foreign store', async () => {
    const root = await mkdtemp(join(tmpdir(), 'workbench-plugin-store-'))
    roots.push(root)
    const home = join(root, 'native'),
      account = join(root, 'account', 'plugins'),
      foreign = join(root, 'foreign', 'plugins')
    await mkdir(home)
    await writeFile(join(home, 'config.toml'), 'immutable-provider')
    const plugins = { root: account, enabled: true }
    await bindWorkbenchStores(home, plugins)
    await bindWorkbenchStores(home, plugins)
    const store = join(root, 'account', '.credentials.json')
    const native = join(home, '.credentials.json')
    await writeFile(store, 'test-account')
    expect(await readFile(native, 'utf8')).toBe('test-account')
    if (process.platform !== 'win32') {
      await writeFile(store + '.tmp', 'reauthorized', { mode: 0o600 })
      await rename(store + '.tmp', store)
      expect(await readFile(native, 'utf8')).toBe('reauthorized')
    }
    expect(await realpath(join(home, 'plugins'))).toBe(await realpath(account))
    expect(await readFile(join(home, 'config.toml'), 'utf8')).toBe('immutable-provider')
    await expect(bindWorkbenchStores(home, { root: foreign, enabled: false })).rejects.toThrow(
      '归属不匹配'
    )
    await expect(bindWorkbenchStores(home, { root: foreign, enabled: true })).rejects.toThrow(
      '归属不匹配'
    )
    expect(await realpath(join(home, 'plugins'))).toBe(await realpath(account))
  })
})
