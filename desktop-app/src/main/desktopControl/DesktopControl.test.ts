import { randomUUID } from 'node:crypto'
import { Server, ServerCredentials, type ServerDuplexStream } from '@grpc/grpc-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopControl } from './DesktopControl'
import type { PrivateSession } from '../auth/SessionStore'
import {
  DesktopControlService,
  Outcome,
  type DesktopControlServer,
  type ClientFrame,
  type ServerFrame
} from './generated/desktop_control'

const revision = '9007199254740993'
const item = { itemId: 'installed', releaseRef: '', revocationRevision: revision }
const servers: Server[] = []
const sessions: AbortController[] = []
afterEach(() => {
  for (const session of sessions.splice(0)) session.abort()
  for (const server of servers.splice(0)) server.forceShutdown()
})

async function fixture(
  allowLoopback = true,
  acknowledge: 'echo' | 'drop' = 'echo'
): Promise<{
  frames: ClientFrame[]
  streams: ServerDuplexStream<ClientFrame, ServerFrame>[]
  controller: AbortController
  events: Record<'disable' | 'reconcile' | 'invalidate', ReturnType<typeof vi.fn>>
  session: PrivateSession
  control: DesktopControl
}> {
  const server = new Server()
  servers.push(server)
  const streams: ServerDuplexStream<ClientFrame, ServerFrame>[] = []
  const frames: ClientFrame[] = []
  const handler: DesktopControlServer = {
    connect(stream) {
      streams.push(stream)
      const generation = randomUUID()
      stream.on('error', () => {})
      stream.on('data', (frame: ClientFrame) => {
        frames.push(frame)
        if (frame.body?.$case === 'heartbeat' && acknowledge === 'echo')
          stream.write({ body: { $case: 'heartbeatAck', value: frame.body.value } })
        if (frame.body?.$case === 'hello')
          stream.write({
            body: { $case: 'ready', value: { generation, heartbeatSeconds: 1, leaseSeconds: 4 } }
          })
      })
    }
  }
  server.addService(DesktopControlService, handler)
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', ServerCredentials.createInsecure(), (e, p) =>
      e ? reject(e) : resolve(p)
    )
  )
  const session = {
    baseUrl: 'http://127.0.0.1:' + port + '/api',
    token: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 60000).toISOString()
  } as PrivateSession
  const controller = new AbortController()
  sessions.push(controller)
  const events = { disable: vi.fn(), reconcile: vi.fn(), invalidate: vi.fn() }
  const control = new DesktopControl(
    { allowLoopback, signal: controller.signal, version: '1.0.0', session },
    events
  )
  control.start()
  if (allowLoopback)
    await vi.waitFor(() => expect(events.reconcile).toHaveBeenCalled(), { timeout: 5000 })
  return { frames, streams, controller, events, session, control }
}

describe('desktop control stream', () => {
  it('binds checks to the desktop session and preserves uint64 revisions without leaking a credential into protobuf', async () => {
    const { session, streams, events, frames, control } = await fixture()
    const server = streams[0]
    expect(server.metadata.get('authorization')).toEqual(['Bearer ' + session.token])
    expect(frames[0].body).toEqual({
      $case: 'hello',
      value: { version: '1.0.0', capabilities: ['market.disable.v1'] }
    })
    const checked = control.check([item])
    await vi.waitFor(() => expect(frames[1]?.body?.$case).toBe('checkPolicy'))
    const query = frames[1].body
    if (query?.$case !== 'checkPolicy') throw new Error('expected a check')
    expect(query.value.items).toEqual([item])
    const decision = {
      itemId: item.itemId,
      canUse: true,
      canInstall: false,
      revocationRevision: revision,
      operationId: ''
    }
    server.write({
      body: {
        $case: 'policySnapshot',
        value: { requestId: query.value.requestId, items: [decision] }
      }
    })
    expect((await checked).decisions).toEqual([decision])
    server.write({ body: { $case: 'catalogChanged', value: { itemId: item.itemId } } })
    const event = { itemId: item.itemId, revocationRevision: revision, operationId: randomUUID() }
    server.write({ body: { $case: 'disable', value: event } })
    await vi.waitFor(() => expect(events.disable).toHaveBeenCalledWith(event))
    expect(events.invalidate).toHaveBeenCalledWith(item.itemId)
    await vi.waitFor(() => expect(frames.some((f) => f.body?.$case === 'heartbeat')).toBe(true), {
      timeout: 3500
    })
    expect(JSON.stringify(frames)).not.toContain(session.token)
  }, 12000)

  it('keeps an acknowledged idle stream open but reconnects if the downstream is silent', async () => {
    const idle = await fixture()
    const silent = await fixture(true, 'drop')
    await vi.waitFor(() => expect(silent.streams.length).toBeGreaterThan(1), { timeout: 12000 })
    expect(idle.streams).toHaveLength(1)
    expect(idle.frames.filter((f) => f.body?.$case === 'heartbeat').length).toBeGreaterThan(1)
    expect(idle.frames.some((f) => f.body?.$case === 'checkPolicy')).toBe(false)
    expect(idle.events.disable).not.toHaveBeenCalled()
  }, 20000)

  it('resends only the newest pending receipt on reconnect, and ignores late or mismatched ACKs', async () => {
    const { streams, frames, control, events } = await fixture()
    const operationId = randomUUID()
    const ack = { operationId, revocationRevision: revision, sequence: 2 }
    const done = { ...ack, reasonCode: '', outcome: Outcome.DISABLED }
    control.report({ ...done, sequence: 1, outcome: Outcome.WAITING })
    control.report(done)
    const count = (): number => frames.filter((f) => f.body?.$case === 'result').length
    await vi.waitFor(() => expect(count()).toBe(2))
    streams[0].write({ body: { $case: 'resultAck', value: { ...ack, sequence: 1 } } })
    streams[0].write({ body: { $case: 'resultAck', value: { ...ack, revocationRevision: '1' } } })
    streams[0].end()
    await vi.waitFor(() => expect(count()).toBeGreaterThanOrEqual(3), { timeout: 6000 })
    expect(streams.length).toBe(2)
    expect(frames.filter((f) => f.body?.$case === 'result').at(-1)?.body?.value).toEqual(done)
    streams[1].write({ body: { $case: 'resultAck', value: ack } })
    streams[1].write({ body: { $case: 'catalogChanged', value: { itemId: 'after-ack' } } })
    await vi.waitFor(() => expect(events.invalidate).toHaveBeenCalledWith('after-ack'))
    const total = count()
    control.resume()
    await vi.waitFor(() => expect(streams.length).toBe(3), { timeout: 5000 })
    await vi.waitFor(() => expect(frames.at(-1)?.body?.$case).toBe('heartbeat'), { timeout: 4500 })
    expect(count()).toBe(total)
  }, 18000)

  it('rejects incomplete policy replies, rejects duplicate requests and clears state on logout', async () => {
    const { streams, control, controller, frames } = await fixture()
    await expect(control.check([item, item])).rejects.toThrow()
    const latest = expect(control.check([item])).rejects.toThrow()
    await vi.waitFor(() => expect(frames[1]?.body?.$case).toBe('checkPolicy'))
    const query = frames[1].body
    if (query?.$case !== 'checkPolicy') throw new Error('expected a check')
    streams[0].write({
      body: { $case: 'policySnapshot', value: { requestId: query.value.requestId, items: [] } }
    })
    await latest
    controller.abort()
    control.resume()
    await expect(control.check([item])).rejects.toThrow()
    expect(streams.length).toBe(1)
  }, 9000)

  it('rejects plaintext without the explicit development loopback option', async () => {
    const { control, streams, controller } = await fixture(false)
    await expect(control.check([item])).rejects.toThrow()
    controller.abort()
    expect(streams).toHaveLength(0)
  })
})
