import {
  registerNativeServerRequestHandlers,
  routeNativeServerRequest
} from './NativeServerRequestRouter'
import { access } from 'node:fs/promises'

import { AppServerClient } from '@daswork/codex-app-server-client'
import type { UIMessage } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import { NativeCodexRunDriver, NativeCodexRunSession } from './NativeCodexRunDriver'
import { Installations } from '../pluginCenter/enterprise/Installations'
import { MarketReferences } from '../pluginCenter/enterprise/MarketReferences'
import { MarketPermissionChanged, MarketRuntime } from '../pluginCenter/enterprise/MarketRuntimes'

type ServerRequestRouter = {
  routeServerRequest(
    request: { method: string; id: number; params: unknown },
    input: {
      ephemeral?: boolean
      onApprovalRequest?: (kind: string, params: unknown) => Promise<unknown>
      onDynamicToolCall?: (params: unknown) => Promise<unknown>
      onTurnActivity?: (event: { threadId: string; turnId: string }) => void | Promise<void>
    }
  ): Promise<unknown>
}

function router(): ServerRequestRouter {
  return { routeServerRequest: routeNativeServerRequest } as ServerRequestRouter
}

function request(method: string): { method: string; id: number; params: { marker: string } } {
  return { method, id: 1, params: { marker: method } }
}

type FakeRequest = (method: string, params: unknown) => Promise<unknown>

class FakeAppServerClient {
  readonly request: ReturnType<typeof vi.fn<FakeRequest>>
  readonly disconnect = vi.fn(async () => undefined)
  private readonly anyNotificationHandlers: Array<
    (method: string, params: unknown) => void | Promise<void>
  > = []
  private readonly transportTerminationHandlers: Array<(error: Error) => void> = []

  constructor(requestImpl: FakeRequest) {
    this.request = vi.fn(requestImpl)
  }

  onAnyNotification(
    handler: (method: string, params: unknown) => void | Promise<void>
  ): () => void {
    this.anyNotificationHandlers.push(handler)
    return () => undefined
  }

  onNotification(): () => void {
    return () => undefined
  }

  onRequest(): () => void {
    return () => undefined
  }

  onTransportTermination(handler: (error: Error) => void): () => void {
    this.transportTerminationHandlers.push(handler)
    return () => undefined
  }

  async emitNotification(method: string, params: unknown): Promise<void> {
    for (const handler of this.anyNotificationHandlers) await handler(method, params)
  }

  terminate(error: Error): void {
    for (const handler of this.transportTerminationHandlers) handler(error)
  }
}

function driverWithClient(client: FakeAppServerClient): NativeCodexRunDriver {
  return new NativeCodexRunDriver(
    {
      command: '/test/codex',
      args: ['app-server', '--listen', 'stdio://'],
      displayBinary: '/test/codex app-server --listen stdio://'
    },
    {
      acquire: vi.fn(async () => client),
      shutdown: vi.fn(async () => undefined)
    } as never
  )
}

function userMessage(parts: UIMessage['parts']): UIMessage {
  return { id: 'message-1', role: 'user', parts }
}

async function drain(events: AsyncIterable<unknown>): Promise<void> {
  for await (const event of events) {
    // Drain until the driver reaches a terminal state.
    void event
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve
  })
  return { promise, resolve }
}

describe('NativeCodexRunDriver server-request routing', () => {
  it('dispatches an immediate user-input request after observing its turn', async () => {
    const sendMessage = vi.fn(async () => undefined)
    const client = new AppServerClient({
      connect: async () => undefined,
      disconnect: async () => undefined,
      sendMessage,
      sendNotification: async () => undefined,
      on: () => () => undefined
    })
    const completeObservation = deferred<void>()
    let recordedTurnId: string | undefined
    client.onNotification('turn/started', async () => {
      await completeObservation.promise
      recordedTurnId = 'turn-1'
    })
    registerNativeServerRequestHandlers(client, async (request) => {
      if ((request.params as { turnId?: string }).turnId !== recordedTurnId) {
        throw new Error('Turn has not been observed')
      }
      return { answers: {} }
    })
    const start = client.dispatchMessage({
      method: 'turn/started',
      params: { threadId: 'thread-1', turn: { id: 'turn-1', status: 'inProgress' } }
    })
    const input = client.dispatchMessage({
      id: 42,
      method: 'item/tool/requestUserInput',
      params: { threadId: 'thread-1', turnId: 'turn-1', itemId: 'item-1', questions: [] }
    })
    completeObservation.resolve()
    await Promise.all([start, input])

    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ id: 42, result: { answers: {} } })
  })

  it('returns an empty turn-scoped permission grant when no approval handler is available', async () => {
    await expect(
      router().routeServerRequest(request('item/permissions/requestApproval'), {})
    ).resolves.toEqual({ permissions: {}, scope: 'turn' })
  })

  it.each([
    ['item/commandExecution/requestApproval', 'command'],
    ['item/fileChange/requestApproval', 'file-change'],
    ['item/tool/requestUserInput', 'tool-user-input'],
    ['mcpServer/elicitation/request', 'mcp-elicitation'],
    ['item/permissions/requestApproval', 'permission-request']
  ])('routes %s through the renderer-safe %s approval handler', async (method, kind) => {
    const onApprovalRequest = vi.fn(async (receivedKind: string) => ({ receivedKind }))

    await expect(
      router().routeServerRequest(request(method), { onApprovalRequest })
    ).resolves.toEqual(
      method === 'item/commandExecution/requestApproval' ||
        method === 'item/fileChange/requestApproval'
        ? { decision: { receivedKind: kind } }
        : { receivedKind: kind }
    )
    expect(onApprovalRequest).toHaveBeenCalledWith(
      kind,
      expect.objectContaining({ marker: method })
    )
  })

  it('routes dynamic tools only through the main-owned handler', async () => {
    const onDynamicToolCall = vi.fn(async () => ({ success: true, contentItems: [] }))
    const onTurnActivity = vi.fn()

    await expect(
      router().routeServerRequest(
        {
          method: 'item/tool/call',
          id: 1,
          params: {
            threadId: 'thread-tool',
            turnId: 'turn-tool',
            callId: 'dynamic-tool-call'
          }
        },
        { onDynamicToolCall, onTurnActivity }
      )
    ).resolves.toEqual({ success: true, contentItems: [] })
    expect(onTurnActivity).toHaveBeenCalledWith({ threadId: 'thread-tool', turnId: 'turn-tool' })
  })

  it.each([
    'account/chatgptAuthTokens/refresh',
    'attestation/generate',
    'currentTime/read',
    'applyPatchApproval',
    'execCommandApproval',
    'future/server/request'
  ])('fails closed for %s', async (method) => {
    await expect(router().routeServerRequest(request(method), {})).rejects.toThrow(
      /Unsupported Codex server request/u
    )
  })

  it('never forwards approvals or dynamic tools from an ephemeral run', async () => {
    const onApprovalRequest = vi.fn(async () => 'approved')
    const onDynamicToolCall = vi.fn(async () => ({ success: true }))

    await expect(
      router().routeServerRequest(request('item/commandExecution/requestApproval'), {
        ephemeral: true,
        onApprovalRequest,
        onDynamicToolCall
      })
    ).rejects.toThrow(/ephemeral\/item\/commandExecution/u)
    expect(onApprovalRequest).not.toHaveBeenCalled()
    expect(onDynamicToolCall).not.toHaveBeenCalled()
  })
})

describe('NativeCodexRunDriver dynamic tool publication', () => {
  it('publishes the immutable native snapshot only during thread/start', async () => {
    let threadStartParams: Record<string, unknown> | undefined
    const client = new FakeAppServerClient(async (method, params) => {
      if (method === 'thread/start') {
        threadStartParams = params as Record<string, unknown>
        return { thread: { id: 'thread-1' } }
      }
      if (method === 'turn/start') return { turnId: 'turn-1' }
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'use a desktop tool' }])],
      modelId: 'test-model',
      dynamicTools: [
        {
          type: 'namespace',
          name: 'daswork_app',
          description: 'Desktop tools',
          tools: []
        }
      ],
      signal: new AbortController().signal
    })
    const drained = drain(run.events).catch(() => undefined)
    await run.session

    expect(threadStartParams?.dynamicTools).toEqual([
      { type: 'namespace', name: 'daswork_app', description: 'Desktop tools', tools: [] }
    ])
    expect(threadStartParams?.historyMode).toBe('paginated')
    client.terminate(new Error('test complete'))
    await drained
  })

  it('uses an empty dynamic-tool list for ephemeral work', async () => {
    let threadStartParams: Record<string, unknown> | undefined
    const client = new FakeAppServerClient(async (method, params) => {
      if (method === 'thread/start') {
        threadStartParams = params as Record<string, unknown>
        return { thread: { id: 'thread-1' } }
      }
      if (method === 'turn/start') return { turnId: 'turn-1' }
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'utility work' }])],
      modelId: 'test-model',
      ephemeral: true,
      dynamicTools: [
        {
          type: 'namespace',
          name: 'daswork_app',
          description: 'Desktop tools',
          tools: []
        }
      ],
      signal: new AbortController().signal
    })
    const drained = drain(run.events).catch(() => undefined)
    await run.session

    expect(threadStartParams?.dynamicTools).toEqual([])
    expect(threadStartParams?.historyMode).toBeUndefined()
    client.terminate(new Error('test complete'))
    await drained
  })

  it('keeps the main-owned MCP configuration on a fresh thread', async () => {
    let threadStartParams: Record<string, unknown> | undefined
    const client = new FakeAppServerClient(async (method, params) => {
      if (method === 'thread/start') {
        threadStartParams = params as Record<string, unknown>
        return { thread: { id: 'thread-1' } }
      }
      if (method === 'turn/start') return { turnId: 'turn-1' }
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'use the installed desktop tools' }])],
      modelId: 'test-model',
      threadConfig: {
        mcp_servers: {
          daswork_app: {
            command: '/bundle/scripts/launch_daswork_app_tools_mcp',
            env: { DASWORK_APP_TOOLS_PIPE_PATH: '/private/tmp/daswork-app-tools.sock' }
          }
        }
      },
      signal: new AbortController().signal
    })
    const drained = drain(run.events).catch(() => undefined)
    await run.session

    expect(threadStartParams?.config).toEqual({
      mcp_servers: {
        daswork_app: {
          command: '/bundle/scripts/launch_daswork_app_tools_mcp',
          env: { DASWORK_APP_TOOLS_PIPE_PATH: '/private/tmp/daswork-app-tools.sock' }
        }
      }
    })
    client.terminate(new Error('test complete'))
    await drained
  })

  it('does not publish browser tools or reapply desktop MCP configuration when resuming an old thread', async () => {
    let threadResumeParams: Record<string, unknown> | undefined
    const client = new FakeAppServerClient(async (method, params) => {
      if (method === 'thread/resume') {
        threadResumeParams = params as Record<string, unknown>
        return { thread: { id: 'thread-1' } }
      }
      if (method === 'turn/start') return { turnId: 'turn-1' }
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'continue with the existing thread' }])],
      modelId: 'test-model',
      resumeThreadId: 'thread-1',
      developerInstructions: 'Current desktop tools are available.',
      dynamicTools: [
        {
          type: 'namespace',
          name: 'daswork_app',
          description: 'Desktop tools',
          tools: [
            {
              type: 'function',
              name: 'browser_use',
              description: 'Read the referenced tab',
              inputSchema: { type: 'object' }
            }
          ]
        }
      ],
      threadConfig: {
        mcp_servers: {
          daswork_app: {
            command: '/bundle/scripts/launch_daswork_app_tools_mcp',
            env: { DASWORK_APP_TOOLS_PIPE_PATH: '/private/tmp/daswork-app-tools.sock' }
          }
        }
      },
      signal: new AbortController().signal
    })
    const drained = drain(run.events).catch(() => undefined)
    await run.session

    expect(threadResumeParams).not.toHaveProperty('dynamicTools')
    expect(threadResumeParams?.config).toBeUndefined()
    expect(threadResumeParams?.developerInstructions).toBeUndefined()
    client.terminate(new Error('test complete'))
    await drained
  })
})

describe('managed MCP discovery before the first turn', () => {
  function launch(earlyReady = false): {
    bound: Promise<NativeCodexRunSession>
    submitted: Promise<NativeCodexRunSession>
    notify(status: string, threadId?: string, name?: string): Promise<void>
    requests(): string[]
    close(): Promise<void>
  } {
    const bound = deferred<NativeCodexRunSession>()
    const notify = (
      status: string,
      threadId = 'thread-1',
      name = 'daswork_managed'
    ): Promise<void> =>
      client.emitNotification('mcpServer/startupStatus/updated', { threadId, name, status })
    const client: FakeAppServerClient = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') {
        await notify('ready', 'unrelated')
        await notify('starting')
        if (earlyReady) await notify('ready')
        return { thread: { id: 'thread-1' } }
      }
      if (method === 'turn/start') return { turnId: 'managed-turn' }
      throw new Error(method)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'use the enterprise connector' }])],
      modelId: 'test-model',
      threadConfig: {
        mcp_servers: {
          daswork_managed: { enabled: true, startup_timeout_sec: 15, required: false }
        }
      },
      signal: new AbortController().signal,
      onSessionCreated: bound.resolve
    })
    const drained = drain(run.events).catch(() => undefined)
    return {
      bound: bound.promise,
      submitted: run.session,
      notify,
      requests: () => client.request.mock.calls.map(([method]) => method),
      close: () => {
        client.terminate(new Error('test complete'))
        return drained
      }
    }
  }

  it.each(['ready', 'failed', 'cancelled'])(
    'waits only for this gateway and continues on %s',
    async (status) => {
      const run = launch()
      await run.bound
      await run.notify('ready', 'thread-1', 'local')
      await run.notify('ready', 'unrelated')
      expect(run.requests()).toEqual(['thread/start'])
      await run.notify(status)
      await run.submitted
      expect(run.requests()).toEqual(['thread/start', 'turn/start'])
      await run.close()
    }
  )

  it.each(['failed', 'cancelled', 'ready'])(
    'waits for the replacement when the first of two overlapping startups is %s',
    async (status) => {
      const run = launch()
      await run.bound
      await run.notify('starting')
      await run.notify(status)
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(run.requests()).toEqual(['thread/start'])
      await run.notify('ready')
      await run.submitted
      expect(run.requests()).toEqual(['thread/start', 'turn/start'])
      await run.close()
    }
  )

  it('accepts readiness before the thread identity arrives', async () => {
    const run = launch(true)
    await run.submitted
    expect(run.requests()).toEqual(['thread/start', 'turn/start'])
    await run.close()
  })

  it('continues chat when no terminal event arrives within the startup timeout', async () => {
    vi.useFakeTimers()
    try {
      const run = launch()
      await run.bound
      await vi.advanceTimersByTimeAsync(14_999)
      expect(run.requests()).toEqual(['thread/start'])
      await vi.advanceTimersByTimeAsync(1)
      await run.submitted
      expect(run.requests()).toEqual(['thread/start', 'turn/start'])
      await run.close()
    } finally {
      vi.useRealTimers()
    }
  })

  it('allows Stop during discovery without ever submitting a model request', async () => {
    const run = launch()
    const session = await run.bound
    await run.notify('starting')
    await session.interrupt()
    await run.submitted
    await run.notify('ready')
    expect(run.requests()).toEqual(['thread/start'])
    await run.close()
  })
})

describe('NativeCodexRunDriver turn activity', () => {
  it('publishes model activity without treating turn metadata as progress', async () => {
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') return { thread: { id: 'thread-activity' } }
      if (method === 'turn/start') return { turnId: 'turn-activity' }
      throw new Error(`Unexpected request: ${method}`)
    })
    const onTurnActivity = vi.fn()
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'identify yourself' }])],
      modelId: 'test-model',
      signal: new AbortController().signal,
      onTurnActivity
    })
    const drained = drain(run.events)
    await run.session

    await client.emitNotification('turn/started', {
      threadId: 'thread-activity',
      turn: { id: 'turn-activity', status: 'inProgress', items: [] }
    })
    await client.emitNotification('thread/tokenUsage/updated', {
      threadId: 'thread-activity',
      turnId: 'turn-activity'
    })
    expect(onTurnActivity).not.toHaveBeenCalled()

    await client.emitNotification('item/agentMessage/delta', {
      threadId: 'thread-activity',
      turnId: 'turn-activity',
      itemId: 'assistant-message',
      delta: 'I am Codex.'
    })
    expect(onTurnActivity).toHaveBeenCalledOnce()
    expect(onTurnActivity).toHaveBeenCalledWith({
      threadId: 'thread-activity',
      turnId: 'turn-activity'
    })

    await client.emitNotification('turn/completed', {
      threadId: 'thread-activity',
      turn: { id: 'turn-activity', status: 'completed', items: [] }
    })
    await drained
  })

  it('coalesces explicit and abort-triggered interruption while releasing the local stream', async () => {
    const interruptResponse = deferred<unknown>()
    const abortController = new AbortController()
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') return { thread: { id: 'thread-interrupt' } }
      if (method === 'turn/start') return { turnId: 'turn-interrupt' }
      if (method === 'turn/interrupt') return interruptResponse.promise
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'wait' }])],
      modelId: 'test-model',
      signal: abortController.signal
    })
    const session = await run.session
    const draining = drain(run.events)
    let streamReleased = false
    void draining.then(() => {
      streamReleased = true
    })
    const interrupting = session.interrupt()

    try {
      await vi.waitFor(() =>
        expect(
          client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
        ).toHaveLength(1)
      )
      abortController.abort()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))

      expect(
        client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
      ).toHaveLength(1)
      expect(streamReleased).toBe(true)
      expect(session.isActive()).toBe(false)
    } finally {
      interruptResponse.resolve({})
      await interrupting.catch(() => undefined)
      await client.emitNotification('turn/completed', {
        threadId: 'thread-interrupt',
        turn: { id: 'turn-interrupt', status: 'interrupted', items: [] }
      })
      await draining
    }
  })
})

describe('NativeCodexRunDriver Goal lifecycle', () => {
  it('does not finish Goal control on the stale goal snapshot emitted by thread/resume', async () => {
    const goalResponse = deferred<{
      goal: {
        threadId: string
        objective: string
        status: 'active'
        tokenBudget: null
        tokensUsed: number
        timeUsedSeconds: number
        createdAt: number
        updatedAt: number
      }
    }>()
    const goal = {
      threadId: 'thread-existing',
      objective: '继续现有任务',
      status: 'active' as const,
      tokenBudget: null,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 1
    }
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/resume') return { thread: { id: 'thread-existing' } }
      if (method === 'thread/goal/set') return goalResponse.promise
      throw new Error(`Unexpected request: ${method}`)
    })
    const observedGoals: unknown[] = []
    const run = driverWithClient(client).start({
      messages: [],
      modelId: 'test-model',
      resumeThreadId: 'thread-existing',
      goalControl: true,
      goalContinuous: true,
      signal: new AbortController().signal,
      onThreadGoalUpdated: ({ goal: nextGoal }) => {
        observedGoals.push(nextGoal)
      },
      onSessionCreated: async (session) => {
        await session.setThreadGoal({ objective: goal.objective, status: 'active' })
      }
    })
    let streamReleased = false
    const draining = drain(run.events).then(() => {
      streamReleased = true
    })

    await vi.waitFor(() =>
      expect(client.request.mock.calls.some(([method]) => method === 'thread/goal/set')).toBe(true)
    )
    await client.emitNotification('thread/goal/cleared', { threadId: 'thread-existing' })
    expect(streamReleased).toBe(false)

    goalResponse.resolve({ goal })
    await run.session
    await client.emitNotification('thread/goal/cleared', { threadId: 'thread-existing' })
    await draining

    expect(observedGoals).toEqual([null, null])
    expect(streamReleased).toBe(true)
  })

  it('starts the framed first turn before setting a fresh Goal and unwraps the response', async () => {
    const methods: string[] = []
    const turnInputs: unknown[] = []
    const goal = {
      threadId: 'thread-1',
      objective: '完成迁移',
      status: 'active' as const,
      tokenBudget: null,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 1
    }
    const client = new FakeAppServerClient(async (method, params) => {
      methods.push(method)
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') {
        turnInputs.push(...((params as { input: unknown[] }).input ?? []))
        return { turnId: 'turn-1' }
      }
      if (method === 'thread/goal/set') return { goal }
      throw new Error(`Unexpected request: ${method}`)
    })
    let appliedGoal: unknown
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: '原始可见目标文本' }])],
      modelId: 'test-model',
      goalFirstTurnObjective: goal.objective,
      goalContinuous: true,
      signal: new AbortController().signal,
      onSessionCreated: async (session) => {
        appliedGoal = await session.setThreadGoal({ objective: goal.objective, status: 'active' })
      }
    })
    const drained = drain(run.events).catch(() => undefined)

    const session = await run.session

    expect(methods).toEqual(['thread/start', 'turn/start', 'thread/goal/set'])
    expect(turnInputs).toEqual([
      {
        type: 'text',
        text: 'Begin working toward this long-running goal.\n\nGoal:\n完成迁移',
        text_elements: []
      }
    ])
    expect(session.turnId).toBe('turn-1')
    expect(appliedGoal).toEqual(goal)

    client.terminate(new Error('test complete'))
    await drained
  })
  it('publishes fresh Goal control before a late first-turn ID and interrupts only that turn', async () => {
    const firstTurn = deferred<{ turnId: string }>()
    const methods: string[] = []
    const client = new FakeAppServerClient(async (method, params) => {
      methods.push(method)
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') return firstTurn.promise
      if (method === 'turn/interrupt') {
        expect(params).toEqual({ threadId: 'thread-1', turnId: 'late-goal-turn' })
        return {}
      }
      throw new Error(`Unexpected request: ${method}`)
    })
    let control: NativeCodexRunSession | undefined
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'fresh Goal' }])],
      modelId: 'test-model',
      goalFirstTurnObjective: 'fresh Goal',
      goalContinuous: true,
      signal: new AbortController().signal,
      onSessionCreated: async (session) => {
        control = session
        await session.setThreadGoal({ objective: 'fresh Goal', status: 'active' })
      }
    })
    const drained = drain(run.events)
    await vi.waitFor(() => expect(methods).toContain('turn/start'))
    expect(control!.turnId).toBeUndefined()
    await control!.interrupt()
    firstTurn.resolve({ turnId: 'late-goal-turn' })
    await run.session
    expect(methods).toEqual(['thread/start', 'turn/start', 'turn/interrupt'])
    await client.emitNotification('turn/completed', {
      threadId: 'thread-1',
      turn: { id: 'late-goal-turn', status: 'interrupted' }
    })
    await drained
  })
})

describe('NativeCodexRunDriver input cleanup', () => {
  it('removes inline image files when turn/start fails', async () => {
    let temporaryPath: string | undefined
    const client = new FakeAppServerClient(async (method, params) => {
      if (method === 'thread/start') return { thread: { id: 'thread-1' } }
      if (method === 'turn/start') {
        const inputs = (params as { input: Array<Record<string, unknown>> }).input
        temporaryPath = inputs.find((input) => input.type === 'localImage')?.path as
          | string
          | undefined
        throw new Error('turn start failed')
      }
      throw new Error(`Unexpected request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [
        userMessage([
          { type: 'text', text: 'inspect image' },
          {
            type: 'file',
            mediaType: 'image/png',
            url: 'data:image/png;base64,aW1hZ2U='
          }
        ])
      ],
      modelId: 'test-model',
      signal: new AbortController().signal
    })
    const drained = drain(run.events)

    await expect(run.session).rejects.toThrow('turn start failed')
    await expect(drained).rejects.toThrow('turn start failed')
    expect(temporaryPath).toBeTypeOf('string')
    await expect.poll(async () => fileExists(temporaryPath!)).toBe(false)
  })
})

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

describe('enterprise revocation at the native Goal boundary', () => {
  it.each([true, false])(
    'orders pause after a pending activation and leaves the running turn intact (pause accepted: %s)',
    async (accepted) => {
      const activation = deferred<unknown>()
      const close = vi.fn(async () => undefined)
      const failed = vi.fn(async () => undefined)
      const runtime = new MarketRuntime(
        new Set(['item']),
        new MarketReferences(new Installations('/isolated'), []),
        () => true,
        close,
        () => undefined
      )
      const client = new FakeAppServerClient(async (method, params) => {
        if (method !== 'thread/goal/set') throw new Error('No interrupts or extra turns')
        if ((params as { status: string }).status === 'active') return activation.promise
        if (!accepted) throw new Error('Pause was refused')
        return { goal: { status: 'paused' } }
      })
      const session = new NativeCodexRunSession({
        client: client as never,
        threadId: 'thread',
        inputAdapter: {} as never,
        runInput: {} as never,
        marketRuntime: runtime,
        requireCurrent: async () => undefined,
        beforeExecution: async () => undefined,
        onStop: async () => undefined,
        onTurnId: () => undefined,
        onThreadGoalSet: () => undefined,
        onGoalPauseFailed: failed
      })
      session.markSubmitted()
      const goal = { objective: 'Continue', status: 'active' as const }
      const pending = session.setThreadGoal(goal)
      await vi.waitFor(() => expect(client.request).toHaveBeenCalledOnce())
      const retiring = runtime.retire()
      expect(client.request).toHaveBeenCalledOnce()
      activation.resolve({ goal })
      await pending
      await vi.waitFor(() =>
        expect(client.request).toHaveBeenLastCalledWith('thread/goal/set', {
          threadId: 'thread',
          status: 'paused'
        })
      )
      await expect(session.setThreadGoal(goal)).rejects.toBeInstanceOf(MarketPermissionChanged)
      expect(client.request).toHaveBeenCalledTimes(2)
      expect(close).not.toHaveBeenCalled()
      expect(session.stopRequested).toBe(false)
      if (!accepted) {
        expect(await retiring).toBe('GOAL_PAUSE_FAILED')
        expect(failed).toHaveBeenCalledOnce()
      }
      runtime.settle()
      if (accepted) expect(await retiring).toBeUndefined()
      expect(close).toHaveBeenCalledOnce()
    }
  )
})

describe('native Stop before a trustworthy turn ID', () => {
  it.each([0, 1])(
    'pins Stop to connection generation 0 when the current generation is %i',
    async (generation) => {
      let currentGeneration = 0
      const requireConnection = vi.fn(() => {
        if (currentGeneration !== 0) throw new Error('original connection lost')
      })
      const client = new FakeAppServerClient(async () => ({}))
      const onStop = vi.fn(async () => undefined)
      const session = new NativeCodexRunSession({
        client: client as never,
        threadId: 'original-thread',
        inputAdapter: {} as never,
        runInput: { context: { requireConnection } } as never,
        requireCurrent: async () => {
          throw new Error('authority expired')
        },
        beforeExecution: async () => undefined,
        onStop,
        onTurnId: () => undefined,
        onThreadGoalSet: () => undefined
      })
      session.setTurnId('original-turn')
      currentGeneration = generation
      const results = await Promise.allSettled([session.interrupt(), session.interrupt()])
      expect(onStop).toHaveBeenCalledOnce()
      expect(requireConnection).toHaveBeenCalledOnce()
      expect(session.stopRequested).toBe(true)
      expect(results.map((result) => result.status)).toEqual(
        generation === 0 ? ['fulfilled', 'fulfilled'] : ['rejected', 'rejected']
      )
      if (generation === 0)
        expect(client.request.mock.calls).toEqual([
          ['turn/interrupt', { threadId: 'original-thread', turnId: 'original-turn' }, 1_000]
        ])
      else expect(client.request).not.toHaveBeenCalled()
    }
  )

  it('sends no model request when Stop arrives before submission', async () => {
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') return { thread: { id: 'early-thread' } }
      throw new Error(`Unexpected model request: ${method}`)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'wait' }])],
      modelId: 'test',
      signal: new AbortController().signal,
      onSessionCreated: async (session) => {
        await session.interrupt()
        await session.interrupt()
      }
    })
    await drain(run.events)
    expect(client.request.mock.calls.map(([method]) => method)).toEqual(['thread/start'])
  })

  it('retains a late original turn/start reply and interrupts its exact turn once', async () => {
    const reply = deferred<unknown>()
    let session: Awaited<ReturnType<NativeCodexRunDriver['start']>['session']> | undefined
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') return { thread: { id: 'late-thread' } }
      if (method === 'turn/start') return reply.promise
      if (method === 'turn/interrupt') return {}
      throw new Error(method)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'wait' }])],
      modelId: 'test',
      signal: new AbortController().signal,
      onSessionCreated: (value) => {
        session = value
      }
    })
    let ended = false
    const done = drain(run.events).then(() => {
      ended = true
    })
    await vi.waitFor(() =>
      expect(client.request.mock.calls.some(([method]) => method === 'turn/start')).toBe(true)
    )
    await session!.interrupt()
    await session!.interrupt()
    expect(ended).toBe(false)
    expect(
      client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
    ).toHaveLength(0)
    reply.resolve({ turn: { id: 'late-turn', status: 'inProgress' } })
    await run.session
    await vi.waitFor(() =>
      expect(
        client.request.mock.calls.filter(([method]) => method === 'turn/interrupt')
      ).toHaveLength(1)
    )
    expect(client.request).toHaveBeenCalledWith(
      'turn/interrupt',
      { threadId: 'late-thread', turnId: 'late-turn' },
      1_000
    )
    expect(ended).toBe(false)
    await client.emitNotification('turn/completed', {
      threadId: 'late-thread',
      turn: { id: 'late-turn', status: 'interrupted', items: [] }
    })
    await done
    expect(client.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
  })

  it('releases an unknown start at the caller reconciliation deadline without a second submission', async () => {
    const reply = deferred<unknown>(),
      controller = new AbortController()
    const client = new FakeAppServerClient(async (method) => {
      if (method === 'thread/start') return { thread: { id: 'unknown-thread' } }
      if (method === 'turn/start') return reply.promise
      throw new Error(method)
    })
    const run = driverWithClient(client).start({
      messages: [userMessage([{ type: 'text', text: 'wait' }])],
      modelId: 'test',
      signal: controller.signal
    })
    const done = drain(run.events)
    await vi.waitFor(() =>
      expect(client.request.mock.calls.some(([method]) => method === 'turn/start')).toBe(true)
    )
    controller.abort()
    await done
    expect(client.disconnect).toHaveBeenCalledOnce()
    expect(client.request.mock.calls.filter(([method]) => method === 'turn/start')).toHaveLength(1)
    reply.resolve({ turn: { id: 'too-late', status: 'inProgress' } })
  })
})
