import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { browserManageSchema, linkTarget } from '../../shared/browserWorkspaceApi'
import { BrowserPermissionStore } from './BrowserPermissionStore'

it('upgrades account rules without losing exceptions, saves only individual preferences and keeps the folder in Main', async () => {
  const root = await mkdtemp(join(tmpdir(), 'browser-prefs-'))
  try {
    const old = {
      defaults: { notifications: 'block', geolocation: 'ask' },
      exceptions: [{ origin: 'https://example.test', permission: 'notifications', decision: 'ask' }]
    }
    await writeFile(join(root, 'browser-permissions.json'), JSON.stringify(old))
    const store = new BrowserPermissionStore(root)
    expect(await store.read()).toMatchObject({
      ...old,
      preferences: { enabled: true, fullUrl: false, screenshots: 'always', askLocation: false }
    })
    const pref = { action: 'preference', patch: { fullUrl: true } } as const
    await Promise.all([
      store.update(pref),
      store.update({ action: 'preference', patch: { localTarget: 'system' } }),
      store.update({ action: 'directory', path: root }),
      store.update({ action: 'restricted', host: 'example.test', remove: false })
    ])
    const restarted = new BrowserPermissionStore(root)
    const rules = await restarted.read()
    expect(rules).toMatchObject({
      ...old,
      preferences: { fullUrl: true, localTarget: 'system' },
      ai: { restricted: ['example.test'] }
    })
    expect(restarted.directory).toBe(root)
    expect(JSON.stringify(rules)).not.toContain(root)
    await restarted.update(pref)
    expect(restarted.current).toBe(rules)
    await restarted.update({ action: 'directory' })
    expect(restarted.directory).toBeUndefined()
    const other = await new BrowserPermissionStore(join(root, 'other')).read()
    expect(other?.preferences.fullUrl).toBe(false)
    expect(other?.ai.restricted).toEqual([])
    await restarted.update({ action: 'aiDefault', permission: 'uploads', decision: 'allow' })
    await expect(
      restarted.update({
        action: 'aiException',
        origin: 'https://example.test',
        permission: 'uploads',
        decision: 'ask'
      })
    ).rejects.toThrow('全局')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
it('coalesces aliases on disk, at IPC and on removal, without widening an old grant', async () => {
  const root = await mkdtemp(join(tmpdir(), 'browser-alias-'))
  try {
    const origin = 'https://example.test'
    const alias = 'https://EXAMPLE.TEST.:443'
    const grant = { origin, permission: 'access', decision: 'allow' } as const
    const file = {
      defaults: { notifications: 'ask', geolocation: 'ask' },
      exceptions: [],
      ai: {
        defaults: { access: 'ask', downloads: 'ask', uploads: 'ask' },
        restricted: [],
        exceptions: [
          grant,
          { ...grant, origin: alias, decision: 'block' },
          { ...grant, permission: 'downloads' },
          { ...grant, permission: 'downloads', origin: alias }
        ]
      }
    }
    await writeFile(join(root, 'browser-permissions.json'), JSON.stringify(file))
    const store = new BrowserPermissionStore(root)
    expect((await store.read())?.ai.exceptions).toEqual([{ ...grant, decision: 'block' }])
    const command = { action: 'aiException', ...grant, origin: alias } as const
    expect(browserManageSchema.parse({ version: 1, command }).command).toEqual({
      ...command,
      origin
    })
    for (const malformed of [origin + '..', origin + '/path', 'https://user@example.test'])
      expect(
        browserManageSchema.safeParse({ version: 1, command: { ...command, origin: malformed } })
          .success
      ).toBe(false)
    await store.update(command)
    await store.update({ ...command, origin, decision: 'block' })
    expect(store.current?.ai.exceptions).toEqual([{ ...grant, decision: 'block' }])
    await store.update({ ...command, decision: 'default' })
    expect((await new BrowserPermissionStore(root).read())?.ai.exceptions).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
it('normalizes exact host restrictions and rejects arbitrary save paths and invalid patches at IPC', () => {
  const parse = (command: unknown): ReturnType<typeof browserManageSchema.safeParse> =>
    browserManageSchema.safeParse({ version: 1, command })
  const base = { action: 'restricted', remove: false }
  expect(parse({ ...base, host: 'EXAMPLE.com.' }).data?.command).toEqual({
    ...base,
    host: 'example.com'
  })
  for (const host of ['*.test', 'a:443', 'a:123', 'https://a', 'name@host', 'a/path', 'a#1', 'a?b'])
    expect(parse({ ...base, host }).success).toBe(false)
  for (const patch of [
    {},
    { webTarget: 'internal', enabled: false },
    { path: '~/Desktop' },
    { enabled: 'false' }
  ])
    expect(parse({ action: 'preference', patch }).success).toBe(false)
  expect(parse({ action: 'directory', reset: false, path: '/tmp/other' }).success).toBe(false)
})
it('keeps local development URLs independent of public links', () => {
  for (const url of [
    'http://localhost:8123',
    'https://app.localhost',
    'http://127.2.3.4:8888/test',
    'http://[::1]:5173'
  ])
    expect(linkTarget(url)).toBe('internal')
  for (const url of [
    'https://localhost.test',
    'https://127.0.0.1.example',
    'http://example.org:123'
  ])
    expect(linkTarget(url)).toBe('system')
})

it('serializes account rules, restores on restart and accepts only exact origins', async () => {
  const root = await mkdtemp(join(tmpdir(), 'browser-rules-'))
  try {
    const a = new BrowserPermissionStore(root)
    const permission = 'notifications'
    const origin = 'https://docs.test'
    const change = { action: 'siteException', permission, decision: 'ask', origin } as const
    for (const input of [
      'https://user@docs.test',
      'https://docs.test/page',
      'file:///tmp',
      'about:blank',
      'https://docs.test?token=hidden'
    ]) {
      expect(
        browserManageSchema.safeParse({ version: 1, command: { ...change, origin: input } }).success
      ).toBe(false)
    }
    await Promise.all([
      a.update({ action: 'siteDefault', permission, decision: 'block' }),
      a.update(change)
    ])
    const b = new BrowserPermissionStore(root)
    await b.read()
    expect(b.canAsk(origin, permission)).toBe(true)
    expect(b.canAsk(origin + ':8443', permission)).toBe(false)
    expect(b.canAsk(origin, 'geolocation')).toBe(true)
    const other = new BrowserPermissionStore(join(root, 'other'))
    await other.read()
    expect(other.canAsk(origin + ':8443', permission)).toBe(true)
    await b.update({ ...change, decision: 'default' })
    expect(b.canAsk(origin, permission)).toBe(false)
    await writeFile(join(root, 'browser-permissions.json'), 'invalid')
    const invalid = new BrowserPermissionStore(root)
    expect(await invalid.read()).toBeUndefined()
    expect(invalid.canAsk(origin, permission)).toBe(false)
    await expect(invalid.update(change)).rejects.toThrow('不可用')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
