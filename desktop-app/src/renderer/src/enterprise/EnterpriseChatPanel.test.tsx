// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  DesktopEnterpriseChatApi,
  EnterpriseChatSnapshot
} from '../../../shared/enterpriseChatApi'
import type { CodexChatStreamEvent } from '../../../shared/codexIpcApi'
import { EnterpriseChatPanel } from './EnterpriseChatPanel'

vi.mock('./EnterpriseComposerInput', () => ({
  EnterpriseComposerInput: ({
    value,
    disabled,
    onChange
  }: {
    value: string
    disabled: boolean
    onChange(value: string): void
  }) => (
    <textarea
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}))
vi.mock('@/components/render-units/AssistantMarkdown', () => ({
  AssistantMarkdown: ({ children }: { children: string }) => <p>{children}</p>
}))
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const id = '11111111-1111-4111-8111-111111111111',
  task = '22222222-2222-4222-8222-222222222222'
let api: DesktopEnterpriseChatApi,
  root: Root,
  container: HTMLDivElement,
  state: EnterpriseChatSnapshot
let receiver: Parameters<DesktopEnterpriseChatApi['attach']>[1], sequence: number
const detach = vi.fn(),
  revoked = vi.fn()
beforeEach(() => {
  sequence = 0
  detach.mockClear()
  revoked.mockClear()
  state = {
    requestId: id,
    clientTaskId: task,
    phase: 'CREATING',
    nativeTurnId: null,
    runtimeQualified: false,
    rejection: null,
    stop: null
  }
  api = {
    selectWorkspace: vi.fn().mockResolvedValue({ ok: true, selection: null }),
    list: vi.fn().mockResolvedValue({ ok: true, snapshots: [] }),
    history: vi.fn(async () => ({ ok: true as const, clientTaskId: task, snapshots: [state] })),
    continue: vi.fn(async () => ({ ok: false as const, code: 'NATIVE_UNAVAILABLE' as const })),
    start: vi.fn(async (input) => {
      state = { ...state, requestId: input.requestId }
      return { ok: true as const, snapshot: state }
    }),
    read: vi.fn(async () => ({ ok: true as const, snapshot: state })),
    recover: vi.fn(async () => ({
      ok: true as const,
      snapshot: state,
      replay: { state: 'AVAILABLE' as const, originalText: '原提问' }
    })),
    stop: vi.fn(async () => {
      throw new Error('secret backend')
    }),
    attach: vi.fn((_input, callbacks) => {
      receiver = callbacks
      sequence = 0
      return detach
    })
  }
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  Object.defineProperty(window, 'desktopApp', {
    value: {
      codex: new Proxy(
        {},
        {
          get: () => {
            throw new Error('Personal API must not be touched')
          }
        }
      )
    },
    configurable: true
  })
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})
async function mount(ready = true, strict = false): Promise<void> {
  await act(async () => {
    const panel = <EnterpriseChatPanel modelReady={ready} api={api} onSessionInvalid={revoked} />
    root.render(strict ? <StrictMode>{panel}</StrictMode> : panel)
    await Promise.resolve()
  })
}
async function click(text: string): Promise<void> {
  const button = [...container.querySelectorAll('button')].find((x) => x.textContent === text)
  expect(button, text).toBeDefined()
  await act(async () => button!.click())
}
async function fill(text: string): Promise<void> {
  await act(async () => {
    const input = container.querySelector('textarea')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function emit(event: CodexChatStreamEvent): Promise<void> {
  await act(async () => {
    receiver.onEvent({ runId: state.requestId, sequence: ++sequence, event })
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
}
it('requires fresh list and selected model, preserving the draft while catalog readiness changes', async () => {
  await mount(false)
  await fill('原提问')
  await click('开始调用')
  expect(api.start).not.toHaveBeenCalled()
  expect(container.querySelector('textarea')!.value).toBe('原提问')
  await mount(true)
  await click('开始调用')
  expect(api.start).toHaveBeenCalledOnce()
  expect(container.textContent).toContain('调用已登记')
  expect(container.textContent).not.toContain('任务成功')
})
it('blocks a new call after an unavailable list rather than assuming no original execution', async () => {
  vi.mocked(api.list).mockRejectedValue(new Error('secret'))
  await mount()
  await fill('原提问')
  await click('开始调用')
  expect(api.start).not.toHaveBeenCalled()
  expect(container.textContent).not.toContain('secret')
  expect(container.querySelector('textarea')!.value).toBe('原提问')
})
it('submits once after a lost acknowledgement and only checks the original immutable ID', async () => {
  vi.mocked(api.start).mockImplementation(async (input) => {
    state = { ...state, requestId: input.requestId }
    throw new Error('Bearer secret')
  })
  await mount()
  await fill('保留输入')
  await click('开始调用')
  await click('开始调用')
  expect(api.start).toHaveBeenCalledOnce()
  expect(container.querySelector('textarea')!.value).toBe('保留输入')
  await click('核对原调用')
  expect(api.read).toHaveBeenCalledWith({ requestId: state.requestId })
  expect(api.start).toHaveBeenCalledOnce()
  expect(container.textContent).not.toContain('Bearer')
})
it('reads existing original messages without resubmitting and unmount only detaches', async () => {
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  await mount()
  expect(api.start).not.toHaveBeenCalled()
  expect(api.recover).toHaveBeenCalledWith({ requestId: id })
  expect(container.querySelector('[data-role=user]')!.textContent).toBe('原提问')
  await emit({ type: 'chunk', chunk: { type: 'start', messageId: 'answer' } })
  await emit({ type: 'chunk', chunk: { type: 'text-start', id: 'text' } })
  await emit({ type: 'chunk', chunk: { type: 'text-delta', id: 'text', delta: '原回复' } })
  expect(container.querySelector('[data-role=assistant]')!.textContent).toContain('原回复')
  await act(async () => root.render(null))
  expect(detach).toHaveBeenCalledOnce()
  expect(api.stop).not.toHaveBeenCalled()
  expect(api.start).not.toHaveBeenCalled()
})
it('keeps cold UNKNOWN separate from missing body and provides only read-only recovery', async () => {
  state = { ...state, phase: 'UNKNOWN' }
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.recover).mockResolvedValue({
    ok: true,
    snapshot: state,
    replay: { state: 'UNAVAILABLE' }
  })
  await mount()
  expect(container.textContent).toContain('结果未知')
  expect(container.textContent).toContain('正文不可回放')
  await click('恢复原消息')
  expect(api.start).not.toHaveBeenCalled()
  expect(api.recover).toHaveBeenCalledTimes(2)
  expect(container.textContent).not.toContain('已取消')
})
it('does not resubmit a stop with lost reply, including after repeated clicks and list refresh', async () => {
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  await mount()
  await click('请求停止')
  await click('请求停止')
  await click('核对调用列表')
  await click('请求停止')
  expect(api.stop).toHaveBeenCalledOnce()
  expect(api.stop).toHaveBeenCalledWith({ requestId: expect.any(String), workflowRequestId: id })
  expect(container.textContent).toContain('回执尚未确认')
  await click('核对原调用')
  expect(api.read).toHaveBeenCalledOnce()
  expect(container.textContent).not.toContain('secret')
})
it('shows confirmed credential cleanup while upstream stop remains unknown', async () => {
  state = {
    ...state,
    phase: 'STOP_REQUESTED',
    stop: { requestId: task, credentialCleanupState: 'CONFIRMED', upstreamStopState: 'UNKNOWN' }
  }
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  await mount()
  expect(container.textContent).toContain('凭据清理回执：已确认')
  expect(container.textContent).toContain('上游停止结果未知')
  expect(container.textContent).not.toContain('已取消')
  await click('请求停止')
  expect(api.stop).not.toHaveBeenCalled()
})
it('purges draft, original reply and metadata on current authority failure and ignores late list', async () => {
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  await mount()
  vi.mocked(api.read).mockResolvedValue({ ok: false, code: 'AUTH_CHANGED' })
  await click('核对原调用')
  expect(revoked).toHaveBeenCalledOnce()
  expect(container.querySelector('[role=log]')).toBeNull()
  expect(container.textContent).not.toContain(id.slice(0, 8))
  expect(api.stop).not.toHaveBeenCalled()
  expect(detach).toHaveBeenCalledOnce()
})
it('does not submit existing recovered text or auto-switch a model on known preparation refusal', async () => {
  state = {
    ...state,
    phase: 'REJECTED',
    rejection: { stage: 'PREPARATION', reasonCode: 'MODEL_RESELECT_REQUIRED' }
  }
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  await mount()
  expect(container.textContent).toContain('原调用未获准')
  expect(container.textContent).toContain('需要重新选择')
  expect(api.start).not.toHaveBeenCalled()
  expect(api.stop).not.toHaveBeenCalled()
})
it('can discover originals in StrictMode without leaving a stale pending read', async () => {
  await mount(true, true)
  await fill('原提问')
  await click('开始调用')
  expect(api.start).toHaveBeenCalledOnce()
})
it('requires an observed original reservation before stopping a pending or lost start', async () => {
  let done!: (value: unknown) => void
  vi.mocked(api.start).mockImplementation((input) => {
    state = { ...state, requestId: input.requestId }
    return new Promise((resolve) => {
      done = resolve as never
    })
  })
  await mount()
  await fill('原提问')
  await click('开始调用')
  await click('请求停止')
  expect(api.stop).not.toHaveBeenCalled()
  await click('核对原调用')
  await click('请求停止')
  expect(api.stop).toHaveBeenCalledOnce()
  await act(async () => done({ ok: true, snapshot: state }))
  expect(api.start).toHaveBeenCalledOnce()
})

it.each([
  ['CLOSED', '任务结束已确认，本代计时已停止。'],
  ['UNCONFIRMED', '任务结束尚未确认，请核对原调用。'],
  ['REJECTED', '本次结束核对未通过，计时尚未确认停止。']
] as const)(
  'renders the original %s closure without claiming fee or upstream confirmation',
  async (status, text) => {
    state = {
      ...state,
      phase: 'COMPLETED',
      nativeTurnId: 'original',
      closure: {
        state: status,
        closedAt: status === 'CLOSED' ? '2026-10-17T00:00:00.000Z' : null,
        upstreamStopState: 'UNKNOWN',
        costSettlementState: 'UNKNOWN'
      }
    }
    vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
    await mount()
    await click('核对原调用')
    expect(container.textContent).toContain(text)
    expect(container.textContent).toContain('当前不提供费用结算回执')
    expect(api.start).not.toHaveBeenCalled()
    expect(api.stop).not.toHaveBeenCalled()
  }
)

const closed = (requestId = id): EnterpriseChatSnapshot => ({
  requestId,
  clientTaskId: task,
  phase: 'COMPLETED',
  nativeTurnId: 'turn-' + requestId,
  runtimeQualified: false,
  stop: null,
  closure: {
    state: 'CLOSED',
    closedAt: '2026-10-17T00:00:00.000Z',
    upstreamStopState: 'UNKNOWN',
    costSettlementState: 'UNKNOWN'
  }
})
it('submits explicit next input with the latest predecessor while retaining the preceding messages', async () => {
  state = closed()
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.continue).mockImplementation(async (input) => {
    state = {
      ...state,
      requestId: input.requestId,
      phase: 'CREATING',
      nativeTurnId: null,
      closure: null
    }
    return { ok: true, snapshot: state }
  })
  vi.mocked(api.recover).mockImplementation(async (input) => ({
    ok: true,
    snapshot: input.requestId === id ? closed() : state,
    replay: { state: 'AVAILABLE', originalText: input.requestId === id ? '原提问' : '第二轮提问' }
  }))
  await mount()
  await fill('第二轮提问')
  await click('继续对话')
  await click('继续对话')
  expect(api.continue).toHaveBeenCalledExactlyOnceWith({
    requestId: state.requestId,
    workflowRequestId: id,
    text: '第二轮提问'
  })
  expect(api.start).not.toHaveBeenCalled()
  expect([...container.querySelectorAll('[data-role=user]')].map((x) => x.textContent)).toEqual([
    '原提问',
    '第二轮提问'
  ])
  expect(container.querySelector('textarea')!.value).toBe('')
})
it('reopens all original rounds in order without any new execution request', async () => {
  const ids = [id, '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444']
  const snapshots = ids.map((value) => closed(value))
  state = snapshots[2]
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.history).mockResolvedValue({ ok: true, clientTaskId: task, snapshots })
  vi.mocked(api.recover).mockImplementation(async (input) => ({
    ok: true,
    snapshot: snapshots.find((x) => x.requestId === input.requestId)!,
    replay: { state: 'AVAILABLE', originalText: '原输入 ' + (ids.indexOf(input.requestId) + 1) }
  }))
  await mount()
  expect([...container.querySelectorAll('[data-role=user]')].map((x) => x.textContent)).toEqual([
    '原输入 1',
    '原输入 2',
    '原输入 3'
  ])
  expect(api.recover).toHaveBeenCalledTimes(3)
  await click('核对调用列表')
  expect(api.start).not.toHaveBeenCalled()
  expect(api.continue).not.toHaveBeenCalled()
  expect(api.stop).not.toHaveBeenCalled()
})
it('retains an uncertain successor input and only observes its original ID after a lost reply', async () => {
  state = closed()
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.continue).mockImplementation(async (input) => {
    state = closed(input.requestId)
    throw new Error('secret lost ack')
  })
  vi.mocked(api.recover).mockImplementation(async () => ({
    ok: true,
    snapshot: state,
    replay: { state: 'AVAILABLE', originalText: state.requestId === id ? '原提问' : '保留追问' }
  }))
  await mount()
  await fill('保留追问')
  await click('继续对话')
  await click('继续对话')
  expect(api.continue).toHaveBeenCalledOnce()
  expect(container.querySelector('textarea')!.value).toBe('保留追问')
  await click('核对原调用')
  await click('恢复原消息')
  expect(container.querySelector('textarea')!.value).toBe('')
  expect(api.continue).toHaveBeenCalledOnce()
  expect(api.read).toHaveBeenCalledWith({ requestId: state.requestId })
  expect(container.textContent).not.toContain('secret')
})
it.each(['UNKNOWN', 'ACTIVE', 'UNCONFIRMED', 'STOPPED', 'FAILED_WITHOUT_CLOSURE'])(
  'does not allow new input after %s regardless of draft or selected model',
  async (reason) => {
    state = closed()
    if (reason === 'UNKNOWN' || reason === 'ACTIVE')
      state = { ...state, phase: reason, closure: null }
    if (reason === 'UNCONFIRMED')
      state = { ...state, closure: { ...state.closure!, state: 'UNCONFIRMED', closedAt: null } }
    if (reason === 'STOPPED')
      state = {
        ...state,
        stop: { requestId: task, credentialCleanupState: 'CONFIRMED', upstreamStopState: 'UNKNOWN' }
      }
    if (reason === 'FAILED_WITHOUT_CLOSURE') state = { ...state, phase: 'FAILED', closure: null }
    vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
    await mount()
    await fill('不应发送')
    await click('继续对话')
    expect(api.continue).not.toHaveBeenCalled()
    expect(api.start).not.toHaveBeenCalled()
  }
)
it('requires original history discovery before enabling a follow-up and offers no synthetic empty round', async () => {
  state = closed()
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.history).mockResolvedValue({ ok: false, code: 'NATIVE_UNAVAILABLE' })
  await mount()
  expect(container.querySelector('[role=log]')).toBeNull()
  expect(container.querySelector('textarea')!.disabled).toBe(true)
  expect(api.continue).not.toHaveBeenCalled()
  expect(api.recover).not.toHaveBeenCalled()
})
it('can explicitly continue a confirmed cold original while representing its unavailable body honestly', async () => {
  state = closed()
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  vi.mocked(api.recover).mockResolvedValue({
    ok: true,
    snapshot: state,
    replay: { state: 'UNAVAILABLE' }
  })
  await mount()
  expect(container.querySelector('[data-role=user]')).toBeNull()
  expect(container.textContent).toContain('正文不可回放')
  expect(container.querySelector('textarea')!.disabled).toBe(false)
  expect(api.continue).not.toHaveBeenCalled()
})

it('refuses history from another task even if it reuses the selected request ID', async () => {
  state = closed()
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [state] })
  const foreignTask = '33333333-3333-4333-8333-333333333333'
  vi.mocked(api.history).mockResolvedValue({
    ok: true,
    clientTaskId: foreignTask,
    snapshots: [{ ...state, clientTaskId: foreignTask }]
  })
  await mount()
  expect(api.recover).not.toHaveBeenCalled()
  expect(container.querySelector('[role=log]')).toBeNull()
  expect(api.continue).not.toHaveBeenCalled()
})

it('keeps an explicit task selection while history is pending and the list refreshes', async () => {
  const secondId = '33333333-3333-4333-8333-333333333333',
    secondTask = '44444444-4444-4444-8444-444444444444'
  const first = closed(),
    second = { ...closed(secondId), clientTaskId: secondTask }
  vi.mocked(api.list).mockResolvedValue({ ok: true, snapshots: [first, second] })
  let resolveHistory!: (value: Awaited<ReturnType<DesktopEnterpriseChatApi['history']>>) => void
  vi.mocked(api.history).mockImplementation(async ({ requestId }) =>
    requestId === id
      ? { ok: true, clientTaskId: task, snapshots: [first] }
      : new Promise((resolve) => {
          resolveHistory = resolve
        })
  )
  vi.mocked(api.recover).mockImplementation(async ({ requestId }) => ({
    ok: true,
    snapshot: requestId === id ? first : second,
    replay: {
      state: 'AVAILABLE',
      originalText: requestId === id ? 'first original' : 'selected original'
    }
  }))
  await mount()
  const selected = [...container.querySelectorAll('nav button')].find((x) =>
    x.textContent!.startsWith('调用 ' + secondId.slice(0, 8))
  )! as HTMLButtonElement
  await act(async () => selected.click())
  await click('核对调用列表')
  expect(api.history).toHaveBeenCalledTimes(2)
  await act(async () => resolveHistory({ ok: true, clientTaskId: secondTask, snapshots: [second] }))
  expect(container.textContent).toContain('selected original')
  expect(api.continue).not.toHaveBeenCalled()
  expect(api.start).not.toHaveBeenCalled()
})

it('submits only the original Main workspace selection id and locks workspace after admission', async () => {
  const selection = { id, root: '/chosen/workspace', mode: 'READ_ONLY' as const }
  vi.mocked(api.selectWorkspace).mockResolvedValue({ ok: true, selection })
  await mount()
  await click('选择只读工作区')
  expect(api.selectWorkspace).toHaveBeenCalledWith({ mode: 'READ_ONLY' })
  expect(container.textContent).toContain('/chosen/workspace')
  await fill('hello')
  await click('开始调用')
  expect(api.start).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'hello', workspaceSelectionId: id })
  )
  expect(container.textContent).not.toContain('选择可写工作区')
})
it('workspace cancellation preserves text input and does not start a call', async () => {
  await mount()
  await fill('keep my draft')
  await click('选择可写工作区')
  expect(container.querySelector('textarea')!.value).toBe('keep my draft')
  expect(api.start).not.toHaveBeenCalled()
  expect(api.selectWorkspace).toHaveBeenCalledWith({ mode: 'READ_WRITE' })
})

it('clearing a chosen workspace revokes its pending Main selection', async () => {
  vi.mocked(api.selectWorkspace).mockResolvedValueOnce({
    ok: true,
    selection: { id, root: '/chosen', mode: 'READ_ONLY' }
  })
  await mount()
  await click('选择只读工作区')
  await click('取消工作区选择')
  expect(api.selectWorkspace).toHaveBeenLastCalledWith({ mode: null })
  expect(container.textContent).not.toContain('/chosen')
})
