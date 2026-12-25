import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Mock, type MockInstance, afterEach, describe, expect, it, vi } from 'vitest'
import { Installations, type Installation, pluginId } from './Installations'
import { checkMarketInputs } from './MarketRuntimes'
import { MarketPolicy } from './MarketPolicy'
import type { ControlTransport, PolicyReply } from '../../desktopControl/DesktopControl'
import { Outcome, type Result } from '../../desktopControl/generated/desktop_control'
import { workbenchSkillsFromConfig } from '../../taskExecution/WorkbenchSkills'
import type { WorkbenchCapabilities } from '../../taskExecution/WorkbenchCapabilities'
import { WorkbenchPluginThread } from '../../codexRun/WorkbenchPluginThread'
import type { HostCodexConnection } from '../../codexRun/HostCodexConnection'
import { workbenchPluginThread } from '../../../shared/pluginPages'

const home = join(tmpdir(), 'mock-market')
const hash = '0'.repeat(64)
function entry(name = 'minutes', type: Installation['type'] = 'PLUGIN'): Installation {
  return {
    name,
    type,
    ...(type === 'PLUGIN' ? { packageVersion: '1.0.0' } : {}),
    itemId: randomUUID(),
    version: '1.0.0',
    tags: [],
    releaseRef: hash,
    sourceSha256: hash,
    downloadSha256: hash,
    fingerprint: hash,
    installationId: randomUUID(),
    enabled: true,
    pending: false,
    revocationRevision: '0'
  }
}
type WritePreference = (id: string, enabled: boolean) => Promise<void>
function setup(items = [entry()]): {
  store: Installations
  policy: MarketPolicy
  project(): Promise<WorkbenchCapabilities>
  item: Installation
  abort: AbortController
  matches: MockInstance<Installations['matches']>
  event: { itemId: string; operationId: string; revocationRevision: string }
  reports: Result[]
  setPlugin: Mock<WritePreference>
  check: Mock<ControlTransport['check']>
} {
  const store = new Installations(home)
  vi.spyOn(store, 'open').mockResolvedValue(undefined)
  const matches = vi.spyOn(store, 'matches').mockResolvedValue(true)
  const abort = new AbortController()
  const reports: Result[] = []
  const setPlugin = vi.fn<WritePreference>().mockResolvedValue(undefined)
  for (const item of items) store.items.set(item.itemId, item)
  const check = vi.fn<ControlTransport['check']>().mockImplementation(async (group) => ({
    decisions: group.map(({ itemId, revocationRevision }) => ({
      itemId,
      revocationRevision,
      canUse: true,
      canInstall: false,
      operationId: ''
    })),
    validUntil: performance.now() + 30000
  }))
  const policy = new MarketPolicy(
    store,
    { check, report: (result) => reports.push(result) },
    {
      signal: abort.signal,
      setPlugin,
      changed: vi.fn()
    }
  )
  const project = async (): Promise<WorkbenchCapabilities> => {
    const capabilities: WorkbenchCapabilities = {
      skills: workbenchSkillsFromConfig(home, undefined),
      plugins: {
        root: home,
        enabled: true,
        settings: { [pluginId('orphan')]: { enabled: true }, 'other@personal': { enabled: true } }
      },
      mcpServers: {}
    }
    await policy.project(capabilities)
    return capabilities
  }
  const item = items[0]
  const event = { itemId: item.itemId, operationId: randomUUID(), revocationRevision: '1' }
  return { store, policy, project, item, abort, matches, event, reports, setPlugin, check }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Keep mock signatures inferred.
function workbench({ policy, item, abort }: ReturnType<typeof setup>) {
  const id = pluginId(item.name)
  const saved = { [id]: { enabled: true }, 'other@personal': { enabled: true } }
  const diagnostics = { physicalConnectionActive: true, generation: 1 }
  const unsubscribe = vi.fn(async () => ({ status: 'unsubscribed' }))
  const release = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  let sequence = 0
  const start = vi.fn(async () => ({ thread: { id: 'page-' + ++sequence, ephemeral: true } }))
  const request = vi.fn(async (method: string) => {
    if (method === 'config/read') return { config: { plugins: saved } }
    if (method === 'thread/start') return start()
    if (method === 'thread/unsubscribe') return unsubscribe()
    throw new Error('Unexpected request ' + method)
  })
  const acquireLease = vi.fn(async () => ({
    client: { request, onTransportTermination: () => vi.fn() },
    release
  }))
  const host = { acquireLease, diagnostics: () => diagnostics } as unknown as HostCodexConnection
  const pages = new WorkbenchPluginThread(host, abort.signal, undefined, policy)
  const open = (): Promise<string> =>
    pages.withPluginThread(workbenchPluginThread, async ({ client }) => client.threadId)
  return { id, pages, open, acquireLease, request, diagnostics, start, unsubscribe, release }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('per-account enterprise permissions', () => {
  it('does not grant access before the first check or after a timed-out lease, even with a live heartbeat', async () => {
    vi.useFakeTimers()
    const { policy, project, item, check, abort } = setup()
    expect((await project()).plugins.enterprise).toBeUndefined()
    await policy.reconcile()
    const { plugins } = await project()
    expect(plugins.settings[pluginId('orphan')].enabled).toBe(false)
    expect(plugins.settings['other@personal'].enabled).toBe(true)
    const close = vi.fn(async () => undefined)
    const prepared = plugins.enterprise!.attach(close)
    await vi.advanceTimersByTimeAsync(10000)
    check.mockRejectedValue(new Error('offline'))
    await policy.reconcile()
    expect(policy.status(item)).toBe('enabled')
    vi.setSystemTime(Date.now() - 3_600_000)
    await vi.advanceTimersByTimeAsync(20000)
    expect(policy.status(item)).toBe('checking')
    expect(close).toHaveBeenCalledOnce()
    expect(() => prepared.submit()).toThrow()
    expect((await project()).plugins.enterprise).toBeUndefined()
    abort.abort()
  })

  it('ignores late responses after sleep or logout, including a local file check in progress', async () => {
    const { policy, item, abort, matches, setPlugin } = setup()
    const delayed = Promise.withResolvers<boolean>()
    matches.mockReturnValueOnce(delayed.promise)
    const first = policy.reconcile()
    await vi.waitFor(() => expect(matches).toHaveBeenCalledOnce())
    policy.suspend()
    delayed.resolve(true)
    await first
    expect(policy.status(item)).toBe('checking')
    expect(setPlugin).not.toHaveBeenCalled()
    await policy.reconcile()
    expect(policy.status(item)).toBe('enabled')
    abort.abort()
    expect(policy.status(item)).toBe('checking')
  })

  it('waits for all affected owners, discards stale grants and preserves unrelated capabilities', async () => {
    const skill = entry('daily', 'SKILL')
    const { policy, project, check, item, event, reports, abort } = setup([entry(), skill])
    await policy.reconcile()
    const delayed = Promise.withResolvers<PolicyReply>()
    check.mockReturnValueOnce(delayed.promise)
    const job = policy.reconcile()
    const { plugins } = await project()
    const close = vi.fn(async () => undefined)
    const pause = vi.fn(async () => undefined)
    const first = plugins.enterprise!.attach(close)
    const second = plugins.enterprise!.attach(close)
    const prepared = plugins.enterprise!.attach(close)
    first.submit(pause)
    second.submit()
    policy.disable(event)
    policy.disable(event)
    first.settle()
    expect(() => prepared.submit()).toThrow()
    delayed.resolve({
      validUntil: performance.now() + 30000,
      decisions: [
        { ...event, operationId: '', revocationRevision: '0', canUse: true, canInstall: false }
      ]
    })
    await job
    expect(policy.status(item)).toBe('revoked')
    expect(pause).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledTimes(2)
    expect(reports.every((r) => r.outcome === Outcome.WAITING)).toBe(true)
    const future = await project()
    expect(future.skills.extraRoots).toContain(policy.store.skillRoot(skill.itemId))
    expect(future.plugins.settings[pluginId(item.name)]?.enabled).toBeFalsy()
    expect(() => first.submit()).toThrow()
    second.settle()
    await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.DISABLED))
    expect(close).toHaveBeenCalledTimes(3)
    policy.disable(event)
    expect(reports.at(-1)).toEqual(reports.at(-2))
    abort.abort()
  })

  it('checks explicit mentions and skill paths at dispatch, including stale queued input and steering', async () => {
    const plugin = entry()
    const skill = entry('brief', 'SKILL')
    const { store, policy, project, event, abort } = setup([plugin, skill])
    await policy.reconcile()
    const run = (await project()).plugins.enterprise!.attach(async () => undefined)
    const mention = { type: 'mention', path: 'plugin://' + pluginId(plugin.name) }
    const nested = {
      type: 'skill',
      path: join(store.cache(plugin.name), '1.0.0', 'skills', 'nested', 'SKILL.md')
    }
    const solo = {
      type: 'skill',
      path: join(store.skillRoot(skill.itemId), skill.name, 'SKILL.md')
    }
    expect(() => checkMarketInputs([mention, nested, solo], run)).not.toThrow()
    expect(() => checkMarketInputs([mention])).toThrow()
    expect(() =>
      checkMarketInputs([{ ...nested, path: nested.path.replace('1.0.0', '0.9.0') }], run)
    ).toThrow()
    expect(() =>
      checkMarketInputs(
        [
          {
            ...solo,
            path: join(
              tmpdir(),
              'other',
              'daswork-hub',
              'skill-' + skill.itemId,
              '.agents',
              'skills',
              skill.name,
              'SKILL.md'
            )
          }
        ],
        run
      )
    ).toThrow()
    run.submit()
    policy.disable(event)
    expect(() => checkMarketInputs([mention], run)).toThrow()
    expect(() => checkMarketInputs([nested], run)).toThrow()
    expect(() => checkMarketInputs([solo], run)).not.toThrow()
    expect(() => checkMarketInputs([solo, mention], run)).toThrow()
    expect(() =>
      checkMarketInputs(
        [{ type: 'text' }, { type: 'mention', path: 'plugin://local@personal' }],
        run
      )
    ).not.toThrow()
    run.settle()
    const next = (await project()).plugins.enterprise!.attach(async () => undefined)
    expect(() => checkMarketInputs([solo], next)).not.toThrow()
    expect(() => checkMarketInputs([nested], next)).toThrow()
    abort.abort()
    expect(() => checkMarketInputs([solo], next)).toThrow()
  })

  it('only steers into the original still-authorized plugin after another grant is revoked', async () => {
    const other = entry('reports')
    const { store, policy, project, event, abort } = setup([entry(), other])
    await policy.reconcile()
    const run = (await project()).plugins.enterprise!.attach(async () => undefined)
    const refs = [
      { type: 'mention', path: 'plugin://' + pluginId(other.name) },
      { type: 'skill', path: join(store.cache(other.name), '1.0.0', 'skills', 'foo', 'SKILL.md') }
    ]
    run.submit()
    policy.disable(event)
    expect(() => checkMarketInputs(refs, run)).not.toThrow()
    expect(() => run.submit()).toThrow()
    store.items.set(other.itemId, { ...other, installationId: randomUUID() })
    await policy.reconcile()
    for (const ref of refs) expect(() => checkMarketInputs([ref], run)).toThrow()
    run.settle()
    abort.abort()
  })

  it('blocks an offline installation after relisting identical bytes and protects an in-flight replacement', async () => {
    const old = entry()
    const pending = { ...entry('next', 'SKILL'), pending: true }
    const { policy, check, abort, reports, event } = setup([old, pending])
    check.mockResolvedValue({
      decisions: [{ ...event, canUse: false, canInstall: false }],
      validUntil: performance.now() + 30000
    })
    await policy.reconcile()
    expect(policy.status(old)).toBe('revoked')
    expect(check.mock.calls[0][0]).toHaveLength(1)
    await expect(policy.authorize(old)).rejects.toThrow('许可')
    policy.disable({ ...event, itemId: pending.itemId, operationId: randomUUID() })
    await vi.waitFor(() =>
      expect(reports).toContainEqual(
        expect.objectContaining({ outcome: Outcome.FAILED, reasonCode: 'INSTALL_CONFLICT' })
      )
    )
    expect(policy.status(pending)).toBe('revoked')
    abort.abort()
  })

  it('reuses the account host and waits for page detachment while masking a stale preference', async () => {
    const account = setup([entry(), entry('brief', 'SKILL')])
    const { policy, event, reports, abort, setPlugin } = account
    await policy.reconcile()
    const { id, pages, open, acquireLease, request, unsubscribe, release } = workbench(account)
    const detached = Promise.withResolvers<{ status: string }>()
    unsubscribe.mockReturnValueOnce(detached.promise)
    const stop = await pages.withPluginThread(workbenchPluginThread, async (connection) =>
      connection.retainSubscription!()
    )
    expect(await open()).toBe('page-1')
    expect(acquireLease).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith('thread/start', {
      ephemeral: true,
      permissions: ':read-only',
      threadSource: 'mcp_extension_host',
      config: { plugins: { [id]: { enabled: true } } }
    })
    const write = Promise.withResolvers<void>()
    setPlugin.mockReturnValueOnce(write.promise)
    policy.disable(event)
    expect(await open()).toBe('page-2')
    expect(acquireLease).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenCalledWith(
      'thread/start',
      expect.objectContaining({
        config: { plugins: { [id]: { enabled: false } } }
      })
    )
    expect(unsubscribe).not.toHaveBeenCalled()
    write.resolve()
    stop()
    expect(request).toHaveBeenLastCalledWith('thread/unsubscribe', { threadId: 'page-1' }, 2000)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(release).not.toHaveBeenCalled()
    expect(reports).toEqual([])
    detached.resolve({ status: 'unsubscribed' })
    await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.DISABLED))
    expect(release).toHaveBeenCalledOnce()
    expect(await open()).toBe('page-2')
    expect(acquireLease).toHaveBeenCalledTimes(2)
    abort.abort()
  })

  it('never lends a late thread that was starting when the plugin was revoked', async () => {
    const account = setup()
    const { policy, event, reports, abort } = account
    await policy.reconcile()
    const { open, start, unsubscribe, request } = workbench(account)
    const late = Promise.withResolvers<Awaited<ReturnType<typeof start>>>()
    start.mockReturnValueOnce(late.promise)
    const opening = open()
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
    policy.disable(event)
    const fresh = await open()
    expect(reports).toEqual([])
    unsubscribe.mockResolvedValueOnce({ status: 'notLoaded' })
    late.resolve({ thread: { id: 'late', ephemeral: true } })
    expect(await opening).toBe(fresh)
    expect(request).toHaveBeenCalledWith('thread/unsubscribe', { threadId: 'late' }, 2000)
    await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.DISABLED))
    abort.abort()
  })

  it('does not treat a lost thread/start reply as proof of detachment', async () => {
    const account = setup()
    const { policy, event, reports, abort } = account
    await policy.reconcile()
    const { open, start, diagnostics, release } = workbench(account)
    start.mockImplementationOnce(async () => {
      policy.disable(event)
      diagnostics.physicalConnectionActive = false
      throw new Error('transport lost')
    })
    await expect(open()).rejects.toThrow('transport lost')
    expect(release).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(reports).toHaveLength(1))
    expect(reports[0]).toMatchObject({ outcome: Outcome.FAILED, reasonCode: 'RUNTIME_UNVERIFIED' })
    abort.abort()
  })

  it.each(['unsubscribe', 'release', 'reconnect'])(
    'keeps a failed page detachment visible after %s',
    async (failure) => {
      const account = setup()
      const { policy, event, reports, abort } = account
      await policy.reconcile()
      const { open, unsubscribe, release, diagnostics } = workbench(account)
      await open()
      if (failure === 'unsubscribe') unsubscribe.mockRejectedValueOnce(new Error('timeout'))
      if (failure === 'release') release.mockRejectedValueOnce(new Error('release failed'))
      if (failure === 'reconnect') diagnostics.generation++
      policy.disable(event)
      await vi.waitFor(() =>
        expect(reports.at(-1)).toMatchObject({
          outcome: Outcome.FAILED,
          reasonCode: 'RUNTIME_UNVERIFIED'
        })
      )
      expect(unsubscribe).toHaveBeenCalledTimes(failure === 'reconnect' ? 0 : 1)
      expect(release).toHaveBeenCalledOnce()
      policy.disable(event)
      expect(reports.at(-1)).toEqual(reports.at(-2))
      abort.abort()
    }
  )

  it('rechecks a timed-out page on the next change without rewriting the failed receipt', async () => {
    const other = entry('reports')
    const account = setup([entry(), other])
    const { policy, store, event, reports, abort } = account
    const save = vi.spyOn(store, 'save').mockResolvedValue(undefined)
    await policy.reconcile()
    const { open, unsubscribe, request, release } = workbench(account)
    await open()
    unsubscribe.mockRejectedValueOnce(new Error('timeout'))
    policy.disable(event)
    await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.FAILED))
    const original = reports.at(-1)
    policy.disable(event)
    expect(unsubscribe).toHaveBeenCalledOnce()
    unsubscribe.mockRejectedValueOnce(new Error('still unavailable'))
    await expect(policy.replace(other)).rejects.toThrow('未能确认')
    expect(save).not.toHaveBeenCalled()
    unsubscribe.mockResolvedValueOnce({ status: 'notSubscribed' })
    release.mockRejectedValueOnce(new Error('release failed'))
    await expect(policy.replace(other)).rejects.toThrow('未能确认')
    // The subscription is gone. Only releasing the outstanding lease is left.
    await policy.replace(other)
    expect(save).toHaveBeenCalledOnce()
    expect(request).toHaveBeenLastCalledWith('thread/unsubscribe', { threadId: 'page-1' }, 2000)
    expect(unsubscribe).toHaveBeenCalledTimes(3)
    policy.disable(event)
    expect(reports.at(-1)).toEqual(original)
    abort.abort()
  })

  it.each(['release', 'reconnect'])(
    'can replace the old installation after verifying a previous %s failure',
    async (failure) => {
      const account = setup()
      const { policy, item, store, event, reports, abort } = account
      const save = vi.spyOn(store, 'save').mockResolvedValue(undefined)
      await policy.reconcile()
      const { open, unsubscribe, release, diagnostics } = workbench(account)
      await open()
      if (failure === 'release') release.mockRejectedValueOnce(new Error('release failed'))
      else diagnostics.generation++
      policy.disable(event)
      await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.FAILED))
      await policy.replace(item)
      expect(save).toHaveBeenCalledOnce()
      expect(unsubscribe).toHaveBeenCalledTimes(failure === 'release' ? 1 : 0)
      if (failure === 'release') expect(release).toHaveBeenCalledTimes(2)
      policy.disable(event)
      expect(reports.at(-1)?.outcome).toBe(Outcome.FAILED)
      abort.abort()
    }
  )

  it('never reports successful disablement if the old runtime cannot be verified closed', async () => {
    const { policy, project, event, reports, abort } = setup()
    await policy.reconcile()
    const instance = (await project()).plugins.enterprise!.attach(async () => {
      throw new Error('lost ack')
    })
    instance.submit()
    policy.disable(event)
    instance.settle()
    await vi.waitFor(() =>
      expect(reports.at(-1)).toMatchObject({
        outcome: Outcome.FAILED,
        reasonCode: 'RUNTIME_UNVERIFIED'
      })
    )
    abort.abort()
  })

  it('remembers a failed cleanup across suspension, reconnect and repeated disable commands', async () => {
    const { policy, project, event, reports, abort } = setup()
    await policy.reconcile()
    const close = vi.fn().mockRejectedValue(new Error('process exit timed out'))
    const owner = (await project()).plugins.enterprise!.attach(close)
    policy.suspend()
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
    await policy.reconcile()
    policy.disable(event)
    await vi.waitFor(() =>
      expect(reports.at(-1)).toMatchObject({
        outcome: Outcome.FAILED,
        reasonCode: 'RUNTIME_UNVERIFIED'
      })
    )
    policy.disable(event)
    expect(reports.at(-1)).toEqual(reports.at(-2))
    expect(close).toHaveBeenCalledOnce()
    owner.closed()
    policy.disable({ ...event, operationId: randomUUID(), revocationRevision: '2' })
    await vi.waitFor(() => expect(reports.at(-1)?.outcome).toBe(Outcome.DISABLED))
    abort.abort()
  })

  it('batches by 256 and serializes writes to the shared native plugin preference file', async () => {
    const items = [
      entry(),
      entry('next'),
      ...Array.from({ length: 255 }, (_, i) => entry('s' + i, 'SKILL'))
    ]
    const { policy, check, setPlugin, abort } = setup(items)
    let writing = 0
    let concurrent = 0
    setPlugin.mockImplementation(async () => {
      concurrent = Math.max(concurrent, ++writing)
      await Promise.resolve()
      writing--
    })
    await policy.initialize()
    await policy.reconcile()
    expect(check.mock.calls.map(([group]) => group.length)).toEqual([256, 1])
    expect(concurrent).toBe(1)
    abort.abort()
  })
})
