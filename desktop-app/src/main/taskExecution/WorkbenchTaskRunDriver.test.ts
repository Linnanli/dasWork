import { describe, expect, it, vi } from 'vitest'
import type { TaskService, WorkbenchChatOptions } from './TaskService'
import type { ModelCatalogService } from '../models/ModelCatalogService'
import type { CodexRunDriverInput, CodexRunSession } from '../codexRun/CodexRunDriver'
import { CodexSteerError } from '../codexRun/CodexSteerError'
import { WorkbenchTaskRunDriver } from './WorkbenchTaskRunDriver'

function fixture(): {
  driver: WorkbenchTaskRunDriver
  tasks: Record<
    | 'startNativeChat'
    | 'continueNativeChat'
    | 'listWorkbenchThreads'
    | 'stopNativeChat'
    | 'steerWorkbench'
    | 'setWorkbenchGoal'
    | 'clearWorkbenchGoal',
    ReturnType<typeof vi.fn>
  >
  catalog: { currentGenerationSelection: ReturnType<typeof vi.fn> }
  input: CodexRunDriverInput
} {
  const selection = {
    modelId: '42',
    revision: '1',
    priceRevision: '1',
    policyEpoch: '1',
    catalogVersion: '1',
    capabilityDigest: 'a'
  }
  const catalog = { currentGenerationSelection: vi.fn().mockResolvedValue(selection) }
  const run = async (
    _request,
    chunk,
    reserved,
    options: WorkbenchChatOptions
  ): Promise<{ phase: string; nativeTurnId?: string }> => {
    reserved()
    await options.requireModelCurrent()
    await options.onThreadStarted({ threadId: 'owned-thread' })
    await options.context.onTurnStarted?.('actual-turn')
    chunk({ type: 'start', messageMetadata: { threadId: 'owned-thread', turnId: 'actual-turn' } })
    chunk({ type: 'finish', finishReason: 'stop' })
    return { phase: 'COMPLETED', nativeTurnId: 'actual-turn' }
  }
  const tasks = {
    startNativeChat: vi.fn(run),
    continueNativeChat: vi.fn(run),
    listWorkbenchThreads: vi
      .fn()
      .mockResolvedValue([{ threadId: 'owned-thread', workflowRequestId: 'original-workflow' }]),
    stopNativeChat: vi.fn().mockResolvedValue(undefined),
    steerWorkbench: vi.fn().mockResolvedValue({ turnId: 'actual-turn' }),
    setWorkbenchGoal: vi.fn().mockResolvedValue({ status: 'active', objective: 'fixture goal' }),
    clearWorkbenchGoal: vi.fn().mockResolvedValue(true)
  }
  const input: CodexRunDriverInput = {
    request: {
      chatId: 'draft',
      trigger: 'submit-message',
      messages: [{ id: 'user-message', role: 'user', parts: [{ type: 'text', text: '你好' }] }]
    },
    modelId: '42',
    executionTarget: { cwd: '/owned/workspace', runtimeWorkspaceRoots: ['/owned/workspace'] },
    abortSignal: new AbortController().signal,
    onThreadStarted: vi.fn(),
    onSessionCreated: vi.fn(),
    onTurnLifecycle: vi.fn()
  }
  const driver = new WorkbenchTaskRunDriver(
    tasks as unknown as TaskService,
    catalog as unknown as ModelCatalogService
  )
  return { driver, tasks, catalog, input }
}

describe('original workbench business task driver', () => {
  it('persists a stop while credential issuance is pending without a native turn', async () => {
    const f = fixture()
    let releaseIssuance!: () => void
    const issuance = new Promise<void>((resolve) => {
      releaseIssuance = resolve
    })
    let session: CodexRunSession | undefined
    f.input.onSessionCreated = (created) => {
      session = created
    }
    f.tasks.startNativeChat.mockImplementation(async (_request, _chunk, reserved, options) => {
      reserved()
      await options.onThreadStarted({ threadId: 'owned-thread' })
      await issuance
      return { phase: 'STOP_REQUESTED' }
    })

    const result = await f.driver.start(f.input)
    await vi.waitFor(() => expect(session).toBeDefined())
    expect(session!.canInterruptBeforeTurn).toBe(true)
    expect(session!.turnId).toBeUndefined()
    expect(session!.isActive()).toBe(false)
    try {
      await session!.interrupt()
      expect(f.tasks.stopNativeChat).toHaveBeenCalledOnce()
      expect(f.tasks.stopNativeChat).toHaveBeenCalledWith({
        requestId: expect.any(String),
        workflowRequestId: f.tasks.startNativeChat.mock.calls[0][0].requestId
      })
      expect(f.input.onTurnLifecycle).not.toHaveBeenCalled()
      expect(f.tasks.continueNativeChat).not.toHaveBeenCalled()
    } finally {
      releaseIssuance()
    }
    await expect(async () => {
      for await (const chunk of result.toUIMessageStream()) void chunk
    }).rejects.toThrow('本次调用未完成')
  })

  it('rejects ephemeral calls before reading capabilities, reserving a task or dispatching', async () => {
    const f = fixture()
    const readCapabilities = vi.fn()
    const driver = new WorkbenchTaskRunDriver(
      f.tasks as unknown as TaskService,
      f.catalog as unknown as ModelCatalogService,
      readCapabilities
    )
    f.input.ephemeral = true
    await expect(driver.start(f.input)).rejects.toThrow('后台执行上下文尚未接通')
    expect(f.catalog.currentGenerationSelection).not.toHaveBeenCalled()
    expect(readCapabilities).not.toHaveBeenCalled()
    expect(f.tasks.startNativeChat).not.toHaveBeenCalled()
    expect(f.tasks.continueNativeChat).not.toHaveBeenCalled()
    expect(f.tasks.listWorkbenchThreads).not.toHaveBeenCalled()
  })

  it('starts one Goal workflow and exposes native goal controls through its existing session', async () => {
    const f = fixture()
    f.input.goalContinuous = true
    f.input.goalFirstTurnObjective = 'fixture goal'
    f.input.onSessionCreated = vi.fn(async (session) => {
      await session.setThreadGoal!({ objective: 'fixture goal', status: 'active' })
    })
    const result = await f.driver.start(f.input)
    for await (const chunk of result.toUIMessageStream()) void chunk
    expect(f.tasks.startNativeChat).toHaveBeenCalledOnce()
    expect(f.tasks.startNativeChat.mock.calls[0][3].context).toMatchObject({
      goalContinuous: true,
      goalControl: false
    })
    expect(f.tasks.setWorkbenchGoal).toHaveBeenCalledWith('owned-thread', {
      objective: 'fixture goal',
      status: 'active'
    })
  })

  it('refreshes account capabilities before both a new turn and a continuation', async () => {
    const f = fixture()
    const readSkills = vi.fn().mockResolvedValue({
      skills: { extraRoots: ['/account/skills'], settings: {} },
      plugins: { root: '/account/plugins', settings: {}, enabled: true },
      mcpServers: { account: { command: 'account-mcp' } }
    })
    const driver = new WorkbenchTaskRunDriver(
      f.tasks as unknown as TaskService,
      f.catalog as unknown as ModelCatalogService,
      readSkills
    )
    for (const resumed of [false, true]) {
      f.input.resumeThreadId = resumed ? 'owned-thread' : undefined
      const result = await driver.start(f.input)
      for await (const chunk of result.toUIMessageStream()) void chunk
    }
    expect(readSkills).toHaveBeenCalledTimes(2)
    expect(readSkills).toHaveBeenLastCalledWith('/owned/workspace', f.input.abortSignal)
    expect(f.tasks.continueNativeChat.mock.calls[0][3].context.skills).toEqual({
      extraRoots: ['/account/skills'],
      settings: {}
    })
    expect(f.tasks.continueNativeChat.mock.calls[0][3].context.threadConfig).toEqual({
      mcp_servers: { account: { command: 'account-mcp' } }
    })
    expect(f.tasks.continueNativeChat.mock.calls[0][3].context.plugins).toEqual({
      root: '/account/plugins',
      settings: {},
      enabled: true
    })
  })

  it('rejects account MCP config that replaces the Main desktop bridge before reserving a task', async () => {
    const f = fixture()
    f.input.threadConfig = { mcp_servers: { daswork_app: { command: 'owned-bridge' } } }
    const driver = new WorkbenchTaskRunDriver(
      f.tasks as unknown as TaskService,
      f.catalog as unknown as ModelCatalogService,
      vi.fn().mockResolvedValue({
        skills: { extraRoots: ['/account/skills'], settings: {} },
        plugins: { root: '/account/plugins', settings: {}, enabled: true },
        mcpServers: { daswork_app: { command: 'foreign-bridge' } }
      })
    )
    await expect(driver.start(f.input)).rejects.toThrow('conflicts')
    expect(f.tasks.startNativeChat).not.toHaveBeenCalled()
  })

  it('adds resolved input to the current native turn without starting another workflow', async () => {
    const f = fixture()
    let finish!: () => void
    const terminal = new Promise<void>((resolve) => {
      finish = resolve
    })
    f.tasks.startNativeChat.mockImplementation(async (_request, _chunk, reserved, options) => {
      reserved()
      await options.onThreadStarted({ threadId: 'owned-thread' })
      await options.context.onTurnStarted('actual-turn')
      await options.context.onTurnLifecycle({
        type: 'item-completed',
        threadId: 'owned-thread',
        turnId: 'actual-turn',
        sequence: 1,
        itemId: 'original-input',
        itemType: 'userMessage',
        clientUserMessageId: 'user-message'
      })
      await terminal
      return { phase: 'COMPLETED', nativeTurnId: 'actual-turn' }
    })
    const result = await f.driver.start(f.input)
    await vi.waitFor(() => expect(f.input.onSessionCreated).toHaveBeenCalled())
    const session = vi.mocked(f.input.onSessionCreated!).mock.calls[0][0] as CodexRunSession
    await vi.waitFor(() => expect(session.isActive()).toBe(true))
    expect(f.input.onTurnLifecycle).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'item-completed',
        sequence: 2,
        clientUserMessageId: 'user-message'
      })
    )
    const addition = {
      id: 'addition',
      role: 'user' as const,
      parts: [
        { type: 'text' as const, text: '追加要求' },
        { type: 'file' as const, mediaType: 'image/png', url: 'file:///addition.png' }
      ]
    }
    try {
      await expect(session.steerMessage(addition, addition.id)).resolves.toEqual({
        turnId: 'actual-turn'
      })
      expect(f.tasks.steerWorkbench).toHaveBeenCalledExactlyOnceWith('owned-thread', {
        expectedTurnId: 'actual-turn',
        clientUserMessageId: 'addition',
        input: [
          { type: 'text', text: '追加要求', text_elements: [] },
          { type: 'localImage', path: '/addition.png' }
        ]
      })
      f.catalog.currentGenerationSelection.mockResolvedValueOnce({ modelId: 'changed' })
      await expect(session.steerMessage(addition, 'changed-model')).rejects.toThrow('授权已变化')
      expect(f.tasks.steerWorkbench).toHaveBeenCalledOnce()
      f.tasks.steerWorkbench.mockRejectedValueOnce(
        new CodexSteerError('steer_result_unknown', '结果未知')
      )
      await expect(session.steerMessage(addition, 'unknown')).rejects.toMatchObject({
        code: 'steer_result_unknown'
      })
      expect(f.tasks.steerWorkbench).toHaveBeenCalledTimes(2)
      expect(f.tasks.startNativeChat).toHaveBeenCalledOnce()
      expect(f.tasks.continueNativeChat).not.toHaveBeenCalled()
    } finally {
      finish()
      for await (const chunk of result.toUIMessageStream()) void chunk
    }
    expect(session.isActive()).toBe(false)
    await expect(session.steerMessage(addition, 'late')).rejects.toMatchObject({
      code: 'session_inactive'
    })
  })

  it('uses the task workflow and actual native IDs for the original UI stream', async () => {
    const f = fixture(),
      result = await f.driver.start(f.input),
      chunks: unknown[] = []
    for await (const chunk of result.toUIMessageStream()) chunks.push(chunk)
    expect(f.tasks.startNativeChat).toHaveBeenCalledOnce()
    expect(f.tasks.continueNativeChat).not.toHaveBeenCalled()
    expect(f.tasks.startNativeChat.mock.calls[0][0]).toMatchObject({ text: '你好' })
    expect(f.input.onThreadStarted).toHaveBeenCalledWith({ threadId: 'owned-thread' })
    expect(f.input.onTurnLifecycle).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'turn-completed',
        threadId: 'owned-thread',
        turnId: 'actual-turn',
        outcome: 'completed'
      })
    )
    expect(chunks).toHaveLength(2)
  })

  it('continues only a thread owned by the current account and never retries an unknown run', async () => {
    const f = fixture()
    f.input.resumeThreadId = 'owned-thread'
    const result = await f.driver.start(f.input)
    for await (const chunk of result.toUIMessageStream()) void chunk
    expect(f.tasks.continueNativeChat.mock.calls[0][0]).toMatchObject({
      workflowRequestId: 'original-workflow'
    })
    expect(f.tasks.startNativeChat).not.toHaveBeenCalled()
    f.input.resumeThreadId = 'someone-elses-thread'
    await expect(f.driver.start(f.input)).rejects.toThrow('任务归属')
    f.input.resumeActiveTurn = true
    await expect(f.driver.start(f.input)).rejects.toThrow('不能自动重发')
    expect(f.tasks.continueNativeChat).toHaveBeenCalledOnce()
  })

  it('keeps attachments in native input and never substitutes an unauthorized model', async () => {
    const f = fixture()
    f.input.modelId = 'unmanaged-model'
    await expect(f.driver.start(f.input)).rejects.toThrow('获准使用')
    f.input.modelId = '42'
    f.input.request.messages[0].parts.push({
      type: 'file',
      mediaType: 'image/png',
      url: 'file:///private.png'
    })
    const result = await f.driver.start(f.input)
    for await (const chunk of result.toUIMessageStream()) void chunk
    const options = f.tasks.startNativeChat.mock.calls[0][3] as WorkbenchChatOptions
    expect(options.context.input).toContainEqual({ type: 'localImage', path: '/private.png' })
    expect(options.context.input).toContainEqual({ type: 'text', text: '你好', text_elements: [] })
    expect(f.tasks.startNativeChat).toHaveBeenCalledOnce()
  })
})
