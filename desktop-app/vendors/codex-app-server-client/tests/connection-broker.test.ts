import { describe, expect, it } from 'vitest'

import { AppServerClient } from '../src/client/app-server-client'
import { CodexAppServerConnection } from '../src/client/app-server-connection'
import type {
  CodexTransport,
  CodexTransportEventMap,
  JsonRpcMessage
} from '../src/client/transport'
import { planAssertionsForTest } from './helpers/plan-assertion'

class MemoryTransport implements CodexTransport {
  readonly sentMessages: JsonRpcMessage[] = []
  readonly listeners = {
    message: new Set<CodexTransportEventMap['message']>(),
    error: new Set<CodexTransportEventMap['error']>(),
    close: new Set<CodexTransportEventMap['close']>()
  }

  async connect(): Promise<void> {}

  async disconnect(): Promise<void> {}

  sendMessage(message: JsonRpcMessage): Promise<void> {
    this.sentMessages.push(message)
    return Promise.resolve()
  }

  async sendNotification(_method: string, _params?: unknown): Promise<void> {}

  on<K extends keyof CodexTransportEventMap>(
    event: K,
    listener: CodexTransportEventMap[K]
  ): () => void {
    const listeners = this.listeners[event] as Set<CodexTransportEventMap[K]>
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  emit(message: JsonRpcMessage): void {
    for (const listener of this.listeners.message) {
      listener(message)
    }
  }
}

describe('CodexAppServerConnection', () => {
  it.each(['v1', 'v2'])(
    'only dispatches the live %s child turn to its creating owner',
    async (mode) => {
      const physical = new MemoryTransport()
      const connection = new CodexAppServerConnection({ transportFactory: () => physical })
      const client = new AppServerClient(connection.createTransport({ threadId: 'p' }))
      await client.connect()
      const signals: AbortSignal[] = []
      client.onChildToolCall((params, parent) => {
        expect(parent).toMatchObject({ threadId: 'p', turnId: 'pt' })
        signals.push(parent.signal)
        return Promise.resolve(params.turnId)
      })
      const start = (threadId: string, id: string): void =>
        physical.emit({
          method: 'turn/started',
          params: { threadId, turn: { id, status: 'inProgress' } }
        })
      const end = (threadId: string, id: string): void =>
        physical.emit({
          method: 'turn/completed',
          params: { threadId, turn: { id, status: 'completed' } }
        })
      const spawn = (child: string, turnId = 'pt'): void =>
        physical.emit({
          method: 'item/completed',
          params: {
            threadId: 'p',
            turnId,
            item:
              mode === 'v1'
                ? {
                    id: 'spawn',
                    type: 'collabAgentToolCall',
                    tool: 'spawnAgent',
                    status: 'completed',
                    receiverThreadIds: [child]
                  }
                : { id: 'spawn', type: 'subAgentActivity', kind: 'started', agentThreadId: child }
          }
        })
      const call = async (threadId: string, turnId: string, id: number): Promise<void> => {
        physical.emit({
          id,
          method: 'item/tool/call',
          params: { threadId, turnId, callId: 'c' + id, tool: 'test' }
        })
        await new Promise<void>((resolve) => setImmediate(resolve))
      }
      start('p', 'pt')
      start('a', 'a1')
      spawn('a', 'wrong')
      await call('a', 'a1', 1)
      spawn('a')
      spawn('b')
      start('b', 'b1')
      await call('a', 'b1', 2)
      await call('a', 'a1', 3)
      await call('b', 'b1', 4)
      end('a', 'a1')
      expect(signals.map((s) => s.aborted)).toEqual([true, false])
      spawn('a')
      start('a', 'a2')
      await call('a', 'a2', 5)
      start('late', 'retired')
      end('late', 'retired')
      spawn('late')
      start('late', 'another')
      await call('late', 'another', 7)
      end('p', 'pt')
      await call('b', 'b1', 6)
      expect(signals.map((s) => s.aborted)).toEqual([true, true])
      const denied = { error: { code: -32001 } }
      expect(physical.sentMessages).toMatchObject([
        denied,
        denied,
        { id: 3, result: 'a1' },
        { id: 4, result: 'b1' },
        denied,
        denied,
        denied
      ])
      await client.disconnect()
      await connection.shutdown()
    }
  )

  it('G08 isolates five concurrent logical channels and one cancelled request', async () => {
    const assertG08 = planAssertionsForTest('G08')
    const physical = new MemoryTransport()
    let physicalConnections = 0
    const connection = new CodexAppServerConnection({
      transportFactory: () => {
        physicalConnections += 1
        return physical
      }
    })
    const channels = Array.from({ length: 5 }, (_, index) =>
      connection.createTransport({ threadId: `thread-${index + 1}` })
    )
    const received = channels.map(() => [] as JsonRpcMessage[])

    await Promise.all(channels.map((channel) => channel.connect()))
    channels.forEach((channel, index) => {
      channel.on('message', (message) => received[index]?.push(message))
    })
    await Promise.all(
      channels.map((channel, index) =>
        channel.sendMessage({
          id: 100 + index,
          method: 'thread/read',
          params: { threadId: `thread-${index + 1}`, secret: `secret-${index + 1}` }
        })
      )
    )

    await assertG08('跨对话与信任边界隔离', () => {
      expect(physicalConnections).toBe(1)
      expect(connection.getDiagnostics()).toMatchObject({
        physicalConnectionActive: true,
        logicalChannelCount: 5,
        pendingRequestCount: 5,
        threadOwnerCount: 5,
        activeLeaseCount: 5
      })
    })

    channels[4]?.cancelRequest(104)
    for (const message of physical.sentMessages) {
      if ('id' in message && message.id !== undefined) {
        physical.emit({ id: message.id, result: { wireId: message.id } })
      }
    }

    expect(received.slice(0, 4)).toEqual([
      [{ id: 100, result: { wireId: 1 } }],
      [{ id: 101, result: { wireId: 2 } }],
      [{ id: 102, result: { wireId: 3 } }],
      [{ id: 103, result: { wireId: 4 } }]
    ])
    expect(received[4]).toEqual([])
    const diagnostics = connection.getDiagnostics()
    await assertG08('诊断可关联而不泄露密钥', () => {
      expect(typeof diagnostics.generation).toBe('number')
      expect(diagnostics.pendingRequestCount).toBe(0)
      expect(diagnostics.cancelledRequestCount).toBe(1)
      expect(diagnostics.lateResponseCount).toBe(1)
      expect(JSON.stringify(diagnostics)).not.toContain('secret-')
      expect(JSON.stringify(diagnostics)).not.toContain('thread-')
    })

    await Promise.all(channels.map((channel) => channel.disconnect()))
    await assertG08('资源、并发和终态无残留', () => {
      expect(connection.getDiagnostics()).toMatchObject({
        logicalChannelCount: 0,
        pendingRequestCount: 0,
        threadOwnerCount: 0,
        turnOwnerCount: 0,
        continuationCount: 0,
        activeLeaseCount: 0
      })
    })
    await connection.shutdown()
  })

  it('keeps turn approvals on the execution channel during and after a history lease', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    const threadId = 'thread-running'
    const turnId = 'turn-running'
    const execution = connection.createTransport()
    const history = connection.createTransport({ threadId })
    await execution.connect()
    const executionPackets: JsonRpcMessage[] = []
    const historyPackets: JsonRpcMessage[] = []

    await execution.sendMessage({ id: 'start', method: 'turn/start', params: { threadId } })
    const start = await waitForSentRequest(physical, 'turn/start')
    physical.emit({ id: start.id, result: { turn: { id: turnId } } })
    execution.on('message', (message) => executionPackets.push(message))

    await history.connect()
    history.on('message', (message) => historyPackets.push(message))
    const started = { method: 'turn/started', params: { threadId, turn: { id: turnId } } }
    const firstApproval = {
      id: 'approval-during-read',
      method: 'item/commandExecution/requestApproval',
      params: { threadId, turnId }
    }
    const nextApproval = { ...firstApproval, id: 'approval-after-read' }
    physical.emit(started)
    physical.emit(firstApproval)
    await history.disconnect()
    physical.emit(nextApproval)

    await execution.disconnect()
    await connection.shutdown()

    expect(historyPackets).toEqual([started])
    expect(executionPackets).toEqual([started, firstApproval, nextApproval])
  })

  it('keeps tool requests on the running turn while a history reader attaches and disconnects', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({ transportFactory: () => physical })
    const threadId = 'current'
    const turnId = 'turn-1'
    const run = connection.createTransport({ threadId })
    const history = connection.createTransport({ threadId })
    const calls: JsonRpcMessage[] = []
    const reads: JsonRpcMessage[] = []
    run.on('message', (message) => calls.push(message))
    history.on('message', (message) => reads.push(message))
    await run.connect()
    await run.sendMessage({ id: 1, method: 'turn/start', params: { threadId } })
    physical.emit({ id: 1, result: { turn: { id: turnId } } })
    await history.connect()
    await history.sendMessage({ id: 1, method: 'thread/read', params: { threadId } })
    physical.emit({ method: 'turn/started', params: { threadId, turn: { id: turnId } } })
    const request = {
      id: 90,
      method: 'item/tool/call',
      params: { threadId, turnId, tool: 'browser_use' }
    }
    physical.emit(request)
    expect(reads).not.toContainEqual(request)
    expect(calls).toContainEqual(request)
    await history.disconnect()
    physical.emit({ ...request, id: 91 })
    expect(calls.at(-1)).toEqual({ ...request, id: 91 })
    expect(connection.getDiagnostics()).toMatchObject({ threadOwnerCount: 1, turnOwnerCount: 1 })
    await run.disconnect()
    await connection.shutdown()
  })

  it('routes registered host requests before thread owners while catalog requests remain pending', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    const unregister = connection.registerHostRequestHandler('currentTime/read', () => ({
      currentTimeAt: 1_800_000_000
    }))
    const catalogChannel = connection.createTransport()
    const threadChannel = connection.createTransport({ threadId: 'thread-owned' })
    const catalogReceived: JsonRpcMessage[] = []
    const threadReceived: JsonRpcMessage[] = []

    await Promise.all([catalogChannel.connect(), threadChannel.connect()])
    catalogChannel.on('message', (message) => catalogReceived.push(message))
    threadChannel.on('message', (message) => threadReceived.push(message))
    await catalogChannel.sendMessage({ id: 'local-catalog', method: 'plugin/installed' })

    const catalogWireRequest = physical.sentMessages.find(
      (message): message is Extract<JsonRpcMessage, { id: string | number; method: string }> =>
        'method' in message && message.method === 'plugin/installed'
    )
    expect(catalogWireRequest).toBeDefined()

    physical.emit({
      id: 'server-current-time',
      method: 'currentTime/read',
      params: { threadId: 'thread-owned' }
    })
    await Promise.resolve()

    expect(
      physical.sentMessages.find(
        (message) => 'id' in message && message.id === 'server-current-time'
      )
    ).toEqual({
      id: 'server-current-time',
      result: { currentTimeAt: 1_800_000_000 }
    })
    expect(threadReceived).toEqual([])
    expect(catalogReceived).toEqual([])

    physical.emit({ id: catalogWireRequest!.id, result: { plugins: [] } })
    expect(catalogReceived).toEqual([{ id: 'local-catalog', result: { plugins: [] } }])

    unregister()
    await Promise.all([catalogChannel.disconnect(), threadChannel.disconnect()])
    await connection.shutdown()
  })

  it('rejects registered host requests for inactive thread ids without invoking the handler', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    let calls = 0
    const unregister = connection.registerHostRequestHandler('currentTime/read', () => {
      calls += 1
      return { currentTimeAt: 1 }
    })
    const channel = connection.createTransport()

    await channel.connect()
    physical.emit({
      id: 'server-current-time',
      method: 'currentTime/read',
      params: { threadId: 'missing-thread' }
    })
    await Promise.resolve()

    expect(calls).toBe(0)
    expect(
      physical.sentMessages.find(
        (message) => 'id' in message && message.id === 'server-current-time'
      )
    ).toEqual({
      id: 'server-current-time',
      error: {
        code: -32002,
        message: 'Host capability request references an inactive thread.'
      }
    })

    unregister()
    await channel.disconnect()
    await connection.shutdown()
  })

  it('returns method-not-found for untargeted unregistered server requests', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    const channel = connection.createTransport()

    await channel.connect()
    physical.emit({ id: 'server-auth', method: 'account/chatgptAuthTokens/refresh' })
    await Promise.resolve()

    expect(
      physical.sentMessages.find((message) => 'id' in message && message.id === 'server-auth')
    ).toEqual({
      id: 'server-auth',
      error: {
        code: -32601,
        message: 'Method not found: account/chatgptAuthTokens/refresh'
      }
    })

    await channel.disconnect()
    await connection.shutdown()
  })

  it('does not attach a pre-aborted logical transport', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    const controller = new AbortController()
    controller.abort()
    const channel = connection.createTransport({ signal: controller.signal })

    await expect(channel.connect()).rejects.toThrow(/aborted/u)
    expect(connection.getDiagnostics()).toMatchObject({
      logicalChannelCount: 0,
      activeLeaseCount: 0,
      pendingRequestCount: 0
    })
    await connection.shutdown()
  })

  it('aborts an attached logical transport and tracks the cancelled late response once', async () => {
    const physical = new MemoryTransport()
    const connection = new CodexAppServerConnection({
      transportFactory: () => physical
    })
    const controller = new AbortController()
    const client = new AppServerClient(connection.createTransport({ signal: controller.signal }))

    await client.connect()
    const pending = client.request('plugin/installed')
    const outbound = await waitForSentRequest(physical, 'plugin/installed')
    expect(outbound).toBeDefined()

    controller.abort()
    await expect(pending).rejects.toThrow(/aborted/u)
    expect(connection.getDiagnostics()).toMatchObject({
      logicalChannelCount: 0,
      activeLeaseCount: 0,
      pendingRequestCount: 0,
      cancelledRequestCount: 1,
      lateResponseCount: 0
    })

    physical.emit({ id: outbound.id, result: { plugins: [] } })
    expect(connection.getDiagnostics()).toMatchObject({
      cancelledRequestCount: 1,
      lateResponseCount: 1
    })

    await client.disconnect()
    await connection.shutdown()
  })
})

async function waitForSentRequest(
  transport: MemoryTransport,
  method: string
): Promise<Extract<JsonRpcMessage, { id: string | number; method: string }>> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const outbound = transport.sentMessages.find(
      (message): message is Extract<JsonRpcMessage, { id: string | number; method: string }> =>
        'method' in message && message.method === method
    )
    if (outbound) {
      return outbound
    }
    await Promise.resolve()
  }
  throw new Error(`Timed out waiting for ${method}`)
}
