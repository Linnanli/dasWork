import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { workbenchProfilePath } from '../auth/workbenchProfile'
import type { PrivateSession } from '../auth/SessionStore'
import { describe, it, expect, vi } from 'vitest'
import { ManagedConnectors, withManagedMcp } from './ManagedConnectors'
import type { PluginCenterPlugin, PluginCenterPluginDetail } from '../../shared/pluginCenterApi'
const serverId = 'da5eb048-4eed-465c-9dff-36cd82fb527c'
const row = {
  alias: 'example',
  name: 'Example',
  serverId,
  status: 'connected',
  oauth: true,
  bindings: ['a', 'b'].map((id) => ({ marketplaceId: 'store', pluginId: id, appId: 'whoami' }))
}
const plugin = (id: string, enabled = true, marketplaceId = 'store'): PluginCenterPlugin =>
  ({ id, installed: true, enabled, marketplaceId }) as PluginCenterPlugin
describe('managed connectors', () => {
  it('retains optional app bindings without automatically enabling a connected MCP', async () => {
    const connectorRequest = vi.fn(async () => [row])
    const m = new ManagedConnectors(
      { connectorRequest },
      'https://site.test/api',
      new AbortController().signal,
      tmpdir(),
      vi.fn()
    )
    expect(await m.aliases()).toEqual([])
    expect(
      (
        await m.detail({
          plugin: plugin('a', true, 'different'),
          apps: []
        } as unknown as PluginCenterPluginDetail)
      ).apps
    ).toEqual([])
    const detail = await m.detail({
      plugin: plugin('a'),
      apps: []
    } as unknown as PluginCenterPluginDetail)
    expect(detail.apps[0]).toMatchObject({ id: 'whoami', accessible: true, managed: { serverId } })
    expect(connectorRequest).toHaveBeenCalledTimes(1)
  })
  it('stores only opted-in IDs per device, site, enterprise and employee, without requiring plugins', async () => {
    const root = await mkdtemp(join(tmpdir(), 'managed-accounts-'))
    const other = '6cee3af9-8063-484d-a0ea-1252e134522a'
    const rows = [
      { ...row, oauth: false, bindings: [] },
      { ...row, serverId: other, alias: 'other' }
    ]
    const connectorRequest = vi.fn().mockResolvedValue(rows)
    const account = async (
      device = 'a',
      baseUrl = 'https://site.test/api',
      enterpriseId = 'one',
      id = '1'
    ): Promise<ManagedConnectors> => {
      const dir = workbenchProfilePath(join(root, device), {
        baseUrl,
        enterpriseId,
        user: { id }
      } as PrivateSession)
      await mkdir(dir, { recursive: true })
      return new ManagedConnectors(
        { connectorRequest },
        baseUrl,
        new AbortController().signal,
        dir,
        vi.fn()
      )
    }
    try {
      const alice = await account()
      expect((await alice.servers()).every((s) => !s.enabled)).toBe(true)
      expect(await alice.aliases()).toEqual([])
      await Promise.all(
        [serverId, other].map((id) => alice.manage({ version: 1, serverId: id, action: 'enable' }))
      )
      expect(await (await account()).aliases()).toEqual(['example', 'other'])
      for (const fresh of [
        await account('b'),
        await account('a', 'https://another.test/api'),
        await account('a', undefined, 'two'),
        await account('a', undefined, undefined, '2')
      ])
        expect(await fresh.aliases()).toEqual([])
      await alice.manage({ version: 1, serverId: other, action: 'disable' })
      const restored = await account()
      expect(await restored.aliases()).toEqual(['example'])
      expect(await restored.servers()).toEqual([
        { serverId, name: row.name, oauth: false, status: 'connected', enabled: true },
        { serverId: other, name: row.name, oauth: true, status: 'connected', enabled: false }
      ])
      const dir = workbenchProfilePath(join(root, 'a'), {
        baseUrl: 'https://site.test/api',
        enterpriseId: 'one',
        user: { id: '1' }
      } as PrivateSession)
      expect(JSON.parse(await readFile(join(dir, 'enabled-enterprise-mcp.json'), 'utf8'))).toEqual([
        serverId
      ])
      connectorRequest
        .mockResolvedValueOnce([{ ...rows[0], status: 'reauthorize' }])
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(Error('offline'))
      expect(await restored.aliases()).toEqual([])
      expect(await restored.aliases()).toEqual([])
      expect(await restored.aliases()).toEqual([])
      expect(connectorRequest.mock.calls.every((call) => call[0] === '/mcp')).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
  it('refreshes enterprise rows immediately and never merges same-named services into a native app', async () => {
    const connectorRequest = vi.fn().mockResolvedValueOnce([row]).mockResolvedValueOnce([])
    const m = new ManagedConnectors(
      { connectorRequest },
      'https://site.test/api',
      new AbortController().signal,
      tmpdir(),
      vi.fn()
    )
    const native = {
      id: 'whoami',
      name: 'Example',
      accessible: false
    } as import('../../shared/pluginCenterApi').PluginCenterApp
    expect(await m.apps([native])).toEqual([native])
    expect(await m.servers()).toHaveLength(1)
    expect(await m.servers(true)).toEqual([])
  })
  it('uses the trusted endpoint, keeps unrelated MCP and never changes the saved config', () => {
    const local = {
      mcp_servers: {
        local: { command: 'local' },
        daswork_managed: { url: 'https://untrusted.test', http_headers: { other: 'bad' } }
      }
    }
    const result = withManagedMcp(local, 'https://gateway.test/v1', 'session-secret', ['example'])
    expect(result?.mcp_servers).toEqual({
      local: local.mcp_servers.local,
      daswork_managed: {
        url: 'https://gateway.test/mcp',
        enabled: true,
        required: false,
        startup_timeout_sec: 30,
        http_headers: { Authorization: 'Bearer session-secret', 'x-mcp-servers': 'example' }
      }
    })
    expect(JSON.stringify(local)).not.toContain('session-secret')
    expect(
      withManagedMcp(local, 'https://gateway.test/v1', 'session-secret', [])?.mcp_servers
    ).toEqual({ local: local.mcp_servers.local })
  })
  it('does not open a caller-selected OAuth URL or return credential material to the renderer', async () => {
    const connectorRequest = vi
      .fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce({ flowId: 'https://other.test', token: 'secret' })
    const open = vi.fn()
    const m = new ManagedConnectors(
      { connectorRequest },
      'https://site.test/api',
      new AbortController().signal,
      tmpdir(),
      open
    )
    const result = await m.manage({ version: 1, serverId, action: 'connect' })
    expect(open).not.toHaveBeenCalled()
    expect(result.status).toBe('partial')
    expect(JSON.stringify(result)).not.toContain('secret')
  })
  it('checks discovery in the current thread and defers header changes to native resume', async () => {
    const connectorRequest = vi
      .fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce({ status: 'disconnected' })
    const refresh = vi.fn().mockResolvedValue(false)
    const m = new ManagedConnectors(
      { connectorRequest },
      'https://site.test/api',
      new AbortController().signal,
      tmpdir(),
      vi.fn(),
      refresh
    )
    const result = await m.manage({ version: 1, serverId, action: 'disconnect', threadId: 'chat' })
    expect(refresh).toHaveBeenCalledWith('chat', 'example', 'disconnect')
    expect(result).toMatchObject({ status: 'applied', message: expect.stringContaining('恢复') })
  })
  it('drops stale authorization after disconnect and degrades a failed directory to no tools', async () => {
    const connectorRequest = vi
      .fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce({ status: 'disconnected' })
      .mockRejectedValueOnce(new Error())
    const m = new ManagedConnectors(
      { connectorRequest },
      'https://site.test/api',
      new AbortController().signal,
      tmpdir(),
      vi.fn()
    )
    expect(await m.manage({ version: 1, serverId, action: 'disconnect' })).toMatchObject({
      status: 'applied',
      changedConnectorId: serverId
    })
    expect(await m.servers()).toEqual([])
  })
})
