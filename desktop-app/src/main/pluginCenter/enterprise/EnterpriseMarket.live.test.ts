import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EnterpriseMarket } from './EnterpriseMarket'
import { beginApprovalTurn } from './testSupport/nativeApproval'
import { isolatedCodex } from './testSupport/isolatedCodex'
import {
  type WorkbenchCapabilities,
  workbenchCapabilitiesReader
} from '../../taskExecution/WorkbenchCapabilities'
import { pluginId } from './Installations'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { privateSessionSchema, type PrivateSession } from '../../auth/SessionStore'
import { credentials, Metadata, status, type StatusObject } from '@grpc/grpc-js'
import {
  DesktopControlClient,
  Outcome,
  type ServerFrame
} from '../../desktopControl/generated/desktop_control'
import { DesktopControl } from '../../desktopControl/DesktopControl'
import { MarketClient } from './MarketClient'

import { baseUrl, origin, password, request, relist, root, type Entry } from './testSupport/liveHub'

// These checks must only run in the disposable Skills Hub Compose project.
describe.skipIf(!origin)('Desktop market over the enterprise TLS ingress', () => {
  const sessions: PrivateSession[] = []
  const controllers: AbortController[] = []
  async function login(employee = 'hubmember'): Promise<PrivateSession> {
    const result = await request('/desktop/auth/login', undefined, { login: employee, password })
    const session = privateSessionSchema.parse({ ...(result as object), baseUrl })
    sessions.push(session)
    return session
  }

  function options(session: PrivateSession): {
    session: PrivateSession
    allowLoopback: boolean
    signal: AbortSignal
    version: string
  } {
    const controller = new AbortController()
    controllers.push(controller)
    return { session, allowLoopback: false, signal: controller.signal, version: '1.0.0' }
  }

  function atPeer(session: PrivateSession): PrivateSession {
    const peer = process.env.DASWORK_TEST_DESKTOP_HUB_PEER_TLS
    if (!peer) return session
    if (!/^https:\/\/127\.0\.0\.1:\d+$/.test(peer))
      throw new Error('Use a disposable loopback peer')
    return { ...session, baseUrl: peer + '/api' }
  }

  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.abort()
    for (const session of sessions.splice(0))
      await request('/desktop/auth/logout', session.token, {})
  })

  it('rejects Web, inference and expired credentials, including an already open stream after logout', async () => {
    const desktop = await login()
    const web = (await request('/enterprise/auth/login', undefined, {
      login: 'hubadmin',
      password
    })) as { token: string }
    const client = new DesktopControlClient(new URL(baseUrl).host, credentials.createSsl())
    const probe = (
      token: string
    ): {
      stream: ReturnType<DesktopControlClient['connect']>
      frames: ServerFrame[]
      finished: Promise<status>
    } => {
      const metadata = new Metadata()
      metadata.set('authorization', 'Bearer ' + token)
      const stream = client.connect(metadata, { deadline: Date.now() + 18000 })
      const frames: ServerFrame[] = []
      const finished = new Promise<status>((resolve) => {
        stream.on('data', (frame: ServerFrame) => frames.push(frame))
        stream.on('error', () => {
          /* gRPC also emits a final status. */
        })
        stream.once('status', (result: StatusObject) => resolve(result.code))
      })
      stream.write({
        body: { $case: 'hello', value: { version: '1.0.0', capabilities: ['market.disable.v1'] } }
      })
      return { stream, frames, finished }
    }
    try {
      if (desktop.modelCredential?.state !== 'READY')
        throw new Error('Missing fixture inference key')
      for (const token of [web.token, desktop.modelCredential.key, 'app-' + randomUUID()]) {
        const denied = probe(token)
        expect(await denied.finished).toBe(status.UNAUTHENTICATED)
        expect(denied.frames).toHaveLength(0)
      }
      const active = probe(desktop.token)
      await vi.waitFor(() => expect(active.frames[0]?.body?.$case).toBe('ready'), {
        timeout: 10000
      })
      await request('/desktop/auth/logout', desktop.token, {})
      sessions.splice(sessions.indexOf(desktop), 1)
      active.stream.write({
        body: {
          $case: 'checkPolicy',
          value: {
            requestId: randomUUID(),
            items: [{ itemId: 'missing-entry', revocationRevision: '0', releaseRef: '' }]
          }
        }
      })
      expect(await active.finished).toBe(status.UNAUTHENTICATED)
      expect(active.frames.some((frame) => frame.body?.$case === 'policySnapshot')).toBe(false)
      expect(await probe(desktop.token).finished).toBe(status.UNAUTHENTICATED)
    } finally {
      client.close()
      await request('/enterprise/auth/logout', web.token, {})
    }
  }, 95000)

  it('uses the desktop token for HTTPS and HTTP/2 and keeps admin routes inaccessible', async () => {
    const session = await login()
    const opts = options(session)
    const client = new MarketClient(opts)
    await request(root + '/unlisted', session.token, undefined, 403)
    const ready = vi.fn()
    const control = new DesktopControl(opts, {
      reconcile: ready,
      disable: vi.fn(),
      invalidate: vi.fn()
    })
    control.start()
    await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 16000 })
    const { items } = await client.list({
      version: 1,
      type: 'SKILL',
      query: '',
      tag: '',
      sort: 'updated_at',
      order: 'desc',
      page: 1,
      installed: false
    })
    const one = items[0]
    if (one) {
      const detail = await client.detail(one)
      const result = await control.check([
        {
          itemId: one.itemId,
          revocationRevision: detail.revocationRevision,
          releaseRef: detail.releaseRef
        }
      ])
      expect(result.decisions[0]).toMatchObject({ canUse: true, canInstall: true })
    }
    const { decisions } = await control.check([
      { itemId: 'missing-entry', revocationRevision: '0', releaseRef: '' }
    ])
    expect(decisions[0]).toMatchObject({ canUse: false, canInstall: false })
  }, 55000)

  it.skipIf(process.env.DASWORK_HUB_SEEDED !== 'true')(
    'paginates after approval, type and tag filtering on the desktop route',
    async () => {
      const client = new MarketClient(options(await login()))
      const filter = {
        version: 1,
        type: 'SKILL',
        query: 'paging-',
        tag: 'office',
        sort: 'name',
        order: 'asc',
        page: 1,
        installed: false
      } as const
      const first = await client.list(filter)
      const second = await client.list({ ...filter, page: 2 })
      expect(first).toMatchObject({ total: 21, more: true })
      expect(first.items).toHaveLength(20)
      expect(first.items[0].name).toBe('paging-01')
      expect(second).toMatchObject({ total: 21, more: false, items: [{ name: 'paging-21' }] })
      expect((await client.list({ ...filter, order: 'desc' })).items[0].name).toBe('paging-21')
      expect(await client.list({ ...filter, type: 'PLUGIN' })).toEqual({
        total: 0,
        more: false,
        items: []
      })
    },
    55000
  )

  it.skipIf(process.env.DASWORK_TEST_HUB_PAUSED !== 'true')(
    'retains browsing, policy and receipts during an installation pause',
    async () => {
      const admin = (await request('/enterprise/auth/login', undefined, {
        login: 'hubadmin',
        password
      })) as { token: string }
      const name = 'channel-editor'
      try {
        await relist(admin.token, name)
        const session = await login()
        const opts = options(session)
        const client = new MarketClient(opts)
        const ready = vi.fn()
        const control = new DesktopControl(opts, {
          reconcile: ready,
          disable: (event) => {
            control.report({
              operationId: event.operationId,
              revocationRevision: event.revocationRevision,
              sequence: 2,
              outcome: Outcome.NOT_INSTALLED,
              reasonCode: ''
            })
          },
          invalidate: vi.fn()
        })
        control.start()
        await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 16000 })
        const { items } = await client.list({
          version: 1,
          type: 'PLUGIN',
          query: name,
          tag: '',
          sort: 'name',
          order: 'asc',
          page: 1,
          installed: false
        })
        expect(items[0]?.name).toBe(name)
        const release = await client.detail(items[0])
        expect(release.installationPaused).toBe(true)
        expect((await client.serve(client.image(release, 'icon')!)).status).toBe(200)
        const { itemId, version, revocationRevision, releaseRef } = release
        await request(
          '/desktop/ai/skills-hub/market/' +
            name +
            '/download?' +
            new URLSearchParams({ itemId, version, releaseRef }),
          session.token,
          undefined,
          403
        )
        const prior = { itemId, revocationRevision, releaseRef }
        expect((await control.check([prior])).decisions[0]).toMatchObject({
          canUse: true,
          canInstall: false
        })
        const { updated_at } = (await request(root + '/market/' + name, admin.token)) as Entry
        const operationId = randomUUID()
        await request(root + '/revocations', admin.token, {
          itemId,
          name,
          operationId,
          expectedUpdatedAt: updated_at,
          reason: 'Rollout pause'
        })
        await vi.waitFor(
          async () => {
            const page = await request(root + '/revocations/' + operationId, admin.token)
            expect(page).toMatchObject({ total: 1, counts: { NOT_INSTALLED: 1 } })
          },
          { timeout: 12000, interval: 250 }
        )
        await relist(admin.token, name)
        expect((await control.check([prior])).decisions[0]).toMatchObject({
          canUse: false,
          canInstall: false
        })
      } finally {
        await relist(admin.token, name)
        await request('/enterprise/auth/logout', admin.token, {})
      }
    },
    90000
  )

  it.skipIf(process.env.DASWORK_TEST_HUB_IDLE !== 'true')(
    'keeps one idle stream through both reverse proxy read timeouts',
    async () => {
      const opens = vi.spyOn(DesktopControlClient.prototype, 'connect')
      const reconcile = vi.fn()
      const control = new DesktopControl(options(await login()), {
        reconcile,
        disable: vi.fn(),
        invalidate: vi.fn()
      })
      try {
        control.start()
        await vi.waitFor(() => expect(reconcile).toHaveBeenCalled(), { timeout: 16000 })
        // No installed items, catalog events or policy checks during this window.
        await new Promise((resolve) => setTimeout(resolve, 130000))
        expect(opens.mock.calls.length).toBe(1)
        expect(reconcile.mock.calls.length).toBeGreaterThanOrEqual(12)
        const { decisions } = await control.check([
          { itemId: 'missing-entry', revocationRevision: '0', releaseRef: '' }
        ])
        expect(decisions[0]).toMatchObject({ canInstall: false, canUse: false })
      } finally {
        opens.mockRestore()
      }
    },
    180000
  )

  it.skipIf(process.env.DASWORK_TEST_HUB_LOAD !== 'true')(
    'checks concurrent policy batches and re-establishes twenty streams together',
    async () => {
      // Authenticate one at a time. Only control-channel traffic is measured.
      const devices: PrivateSession[] = []
      for (let index = 1; index <= 20; index++) {
        devices.push(await login('hubload' + String(index).padStart(2, '0')))
      }
      const api = new MarketClient(options(devices[0]))
      const { items } = await api.list({
        version: 1,
        type: 'SKILL',
        query: 'channel-notes',
        tag: '',
        sort: 'name',
        order: 'asc',
        page: 1,
        installed: false
      })
      expect(items[0]?.name).toBe('channel-notes')
      const { itemId, revocationRevision, releaseRef } = await api.detail(items[0])
      const measure = async (size: number, reconnect: boolean): Promise<void> => {
        const batch = Array.from({ length: size }, (_, index) =>
          index === 0
            ? { itemId, revocationRevision, releaseRef }
            : { itemId: 'missing-entry-' + index, revocationRevision: '0', releaseRef: '' }
        )
        const timings = await Promise.all(
          devices.map(async (session, index) => {
            const start = performance.now()
            if (reconnect) {
              const opts = options(index % 2 ? session : atPeer(session))
              const connected = Promise.withResolvers<void>()
              const receiver = new DesktopControl(opts, {
                reconcile: () => connected.resolve(),
                disable: vi.fn(),
                invalidate: vi.fn()
              })
              active[index] = receiver
              const timeout = setTimeout(
                () => connected.reject(new Error('Connection timed out')),
                16000
              )
              try {
                receiver.start()
                await connected.promise
              } finally {
                clearTimeout(timeout)
              }
            }
            const { decisions } = await active[index].check(batch)
            const elapsed = performance.now() - start
            expect(decisions).toHaveLength(size)
            expect(decisions.find((d) => d.itemId === itemId)).toMatchObject({
              canUse: true,
              canInstall: true
            })
            expect(decisions.filter((d) => d.canUse || d.canInstall)).toHaveLength(1)
            return Math.round(elapsed)
          })
        )
        timings.sort((a, b) => a - b)
        console.info('Concurrent policy checks (ms)', {
          clients: timings.length,
          size,
          reconnect,
          p95: timings[Math.ceil(timings.length * 0.95) - 1],
          max: timings.at(-1)
        })
      }
      const active: DesktopControl[] = []
      await measure(1, true)
      await measure(32, false)
      await measure(256, false)
      for (const controller of controllers) controller.abort()
      await measure(256, true)
    },
    300000
  )

  it.skipIf(process.env.DASWORK_TEST_HUB_REVOKE !== 'true')(
    'checks approved bytes, online receipts, ordinary unlisting and explicit reinstall',
    async () => {
      const admin = (await request('/enterprise/auth/login', undefined, {
        login: 'hubadmin',
        password
      })) as { token: string }
      const lifecycle = (name: string): Promise<void> => relist(admin.token, name)
      const dir = await realpath(await mkdtemp(join(tmpdir(), 'daswork-market-live-')))
      const home = join(dir, 'codex')
      await mkdir(home)
      const provider = isolatedCodex(dir, home)
      const session = await login()
      const opts = options(session)
      const second = await login()
      const ready = vi.fn()
      const disconnected = vi.fn()
      const interrupt = new AbortController()
      let interruptedId: string | undefined
      const receiver = (
        session: PrivateSession,
        once = false,
        connected = ready
      ): DesktopControl => {
        const opts = options(session)
        const channel = new DesktopControl(
          {
            ...opts,
            signal: once ? AbortSignal.any([opts.signal, interrupt.signal]) : opts.signal
          },
          {
            reconcile: connected,
            disable: (e) => {
              if (once && e.operationId === interruptedId) {
                // Deliberately lose the first connection before sending any result.
                interrupt.abort()
                disconnected(e.operationId)
                return
              }
              channel.report({
                operationId: e.operationId,
                revocationRevision: e.revocationRevision,
                sequence: 2,
                outcome: Outcome.NOT_INSTALLED,
                reasonCode: ''
              })
            },
            invalidate: vi.fn()
          }
        )
        return channel
      }
      const other = receiver(atPeer(second), true)
      const market = new EnterpriseMarket({
        ...opts,
        home,
        provider,
        changed: vi.fn(),
        prompts: { confirm: async () => true, pickDirectory: async () => undefined }
      })
      const api = market.client
      const load = async (): Promise<WorkbenchCapabilities> =>
        workbenchCapabilitiesReader(home, provider, undefined, market.policy)(dir, opts.signal)
      let turn: Awaited<ReturnType<typeof beginApprovalTurn>> | undefined
      try {
        await market.start()
        other.start()
        await vi.waitFor(() => expect(ready).toHaveBeenCalled(), { timeout: 16000 })
        for (const [type, name] of [
          ['PLUGIN', 'channel-editor'],
          ['SKILL', 'channel-notes']
        ] as const) {
          const query = {
            version: 1,
            type,
            query: name,
            tag: '',
            sort: 'name',
            order: 'asc',
            page: 1,
            installed: false
          } as const
          await lifecycle(name)
          const [entry] = (await api.list(query)).items
          expect(entry?.name).toBe(name)
          const { itemId } = entry
          const target = { name, itemId, type }
          const release = await api.detail(target)
          const action = {
            ...target,
            version: 1,
            action: 'install',
            releaseRef: release.releaseRef
          } as const
          if (type === 'PLUGIN') {
            expect(release.skills).toContain('channel-doc')
            expect(release.display?.default_prompts).toEqual(['Format the report'])
            for (const image of [
              api.image(entry, 'icon'),
              api.image(release, 'icon'),
              api.image(release, 'screenshot')
            ]) {
              expect(image).toBeDefined()
              const response = await api.serve(image!)
              expect(response.status).toBe(200)
              expect(response.headers.get('cache-control')).toBe('no-store')
            }
          }
          expect((await api.list(query)).items[0].download_count).toBe(entry.download_count)
          expect(await market.act(action)).toEqual({ ok: true, cancelled: false })
          const original = market.policy.store.items.get(itemId)!
          expect(market.policy.status(original)).toBe('enabled')
          if (type === 'SKILL') expect(original.sourceSha256).not.toBe(original.downloadSha256)
          if (type === 'PLUGIN' && process.env.DASWORK_TEST_HUB_OUTAGE === 'true') {
            // Disruption and recovery are driven from outside the desktop process.
            console.info('HUB_OUTAGE_READY')
            await vi.waitFor(() => expect(market.policy.status(original)).toBe('checking'), {
              timeout: 55000,
              interval: 250
            })
            expect((await load()).plugins.settings[pluginId(name)]?.enabled).toBe(false)
            console.info('HUB_OUTAGE_RESTORE')
            await vi.waitFor(() => expect(market.policy.status(original)).toBe('enabled'), {
              timeout: 150000,
              interval: 500
            })
            expect((await load()).plugins.settings[pluginId(name)]?.enabled).toBe(true)
          }
          const before = (await request(root + '/market/' + name, admin.token)) as Entry
          await request(root + '/lifecycle/' + name + '/UNLIST', admin.token, {
            updated: before.updated_at
          })
          await market.policy.reconcile()
          expect(market.policy.status(original)).toBe('enabled')
          expect((await api.list(query)).total).toBe(0)
          await expect(api.download(release)).rejects.toThrow('已下架')
          await lifecycle(name)
          await expect(api.download(release)).rejects.toThrow('已变化')
          const selected = await api.detail(target)
          const { updated_at } = (await request(root + '/market/' + name, admin.token)) as Entry
          const offline = type === 'SKILL' ? await login() : undefined
          turn = await beginApprovalTurn(
            dir,
            type === 'PLUGIN' ? 'channel-doc' : name,
            await load()
          )
          const operationId = randomUUID()
          const revoke = {
            itemId,
            name,
            operationId,
            expectedUpdatedAt: updated_at,
            reason: 'Local acceptance'
          }
          type ReceiptPage = {
            total: number
            counts: Record<string, number>
            items: { session: string; employee: string }[]
          }
          const receipts = (): Promise<ReceiptPage> =>
            request(root + '/revocations/' + operationId, admin.token) as Promise<ReceiptPage>
          if (offline) interruptedId = operationId
          const start = performance.now()
          const commit = (await request(root + '/revocations', admin.token, revoke)) as {
            revocationRevision: string
            receiptsAvailable: boolean
          }
          expect(commit.receiptsAvailable).toBe(true)
          expect(BigInt(commit.revocationRevision)).toBe(BigInt(selected.revocationRevision) + 1n)
          await vi.waitFor(() => expect(market.policy.status(original)).toBe('revoked'), {
            timeout: 15000
          })
          console.info(
            'Revocation to blocked next use (ms)',
            type,
            Math.round(performance.now() - start)
          )
          await turn.checkPaused()
          const next = await load()
          if (type === 'PLUGIN') expect(next.plugins.settings[pluginId(name)]?.enabled).toBe(false)
          else expect(next.skills.extraRoots).not.toContain(market.policy.store.skillRoot(itemId))
          if (offline) {
            await vi.waitFor(() => expect(disconnected).toHaveBeenCalledWith(operationId), {
              timeout: 12000
            })
            await vi.waitFor(
              async () =>
                expect((await receipts()).counts).toMatchObject({ WAITING: 1, UNCONFIRMED: 1 }),
              { interval: 250, timeout: 12000 }
            )
            expect(await request(root + '/revocations', admin.token, revoke)).toEqual(commit)
            receiver(second).start()
          }
          await vi.waitFor(
            async () =>
              expect((await receipts()).counts).toMatchObject({ WAITING: 1, NOT_INSTALLED: 1 }),
            { interval: 250, timeout: 12000 }
          )
          const waiting = await receipts()
          expect(waiting.total).toBe(2)
          expect(new Set(waiting.items.map((i) => i.employee)).size).toBe(1)
          expect(new Set(waiting.items.map((i) => i.session)).size).toBe(2)
          await turn.finish()
          await vi.waitFor(
            async () =>
              expect((await receipts()).counts).toMatchObject({ DISABLED: 1, NOT_INSTALLED: 1 }),
            { interval: 250, timeout: 12000 }
          )
          await turn.resume(next)
          await turn.dispose()
          turn = undefined
          expect((await api.list(query)).total).toBe(0)
          await expect(api.detail(target)).rejects.toThrow('已下架')
          await expect(api.download(selected)).rejects.toThrow('已下架')
          if (type === 'PLUGIN')
            expect((await api.serve(api.image(selected, 'icon')!)).status).toBe(404)
          await lifecycle(name)
          await market.policy.reconcile()
          expect(market.policy.status(original)).toBe('revoked')
          expect(
            (
              await market.act({
                ...target,
                version: 1,
                action: 'enable',
                installationId: original.installationId
              })
            ).ok
          ).toBe(false)
          const restored = await api.detail(target)
          if (offline) {
            const online = vi.fn()
            const control = receiver(offline, false, online)
            control.start()
            await vi.waitFor(() => expect(online).toHaveBeenCalled(), { timeout: 16000 })
            const { decisions } = await control.check([
              {
                itemId,
                revocationRevision: release.revocationRevision,
                releaseRef: release.releaseRef
              }
            ])
            expect(decisions[0]).toMatchObject({
              canUse: false,
              canInstall: false,
              revocationRevision: commit.revocationRevision
            })
            await request(root + '/revocations', admin.token, revoke, 409)
            const roster = await receipts()
            expect(roster.total).toBe(2)
            expect(roster.items.map((i) => i.session).sort()).toEqual(
              waiting.items.map((i) => i.session).sort()
            )
          }
          expect(restored.sourceSha256).toBe(release.sourceSha256)
          expect(restored.revocationRevision).toBe(commit.revocationRevision)
          expect(await market.act({ ...action, releaseRef: restored.releaseRef })).toEqual({
            ok: true,
            cancelled: false
          })
          const installed = market.policy.store.items.get(itemId)!
          expect(installed.installationId).not.toBe(original.installationId)
          expect(market.policy.status(installed)).toBe('enabled')
          expect(
            (
              await market.act({
                ...target,
                version: 1,
                action: 'remove',
                installationId: installed.installationId
              })
            ).ok
          ).toBe(true)
        }
      } finally {
        await turn?.dispose()
        for (const controller of controllers) controller.abort()
        await provider.shutdown()
        await rm(dir, { force: true, recursive: true, maxRetries: 3 })
        await request('/enterprise/auth/logout', admin.token, {})
      }
    },
    process.env.DASWORK_TEST_HUB_OUTAGE === 'true' ? 420000 : 240000
  )
})
