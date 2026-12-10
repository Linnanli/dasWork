// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkbenchExecutionRecovery } from '../../../shared/codexIpcApi'
import { WorkbenchRecoveryNotice } from './WorkbenchRecoveryNotice'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container: HTMLDivElement, root: Root
const status: WorkbenchExecutionRecovery = {
  phase: 'UNKNOWN',
  observation: 'CURRENT',
  closure: null,
  credentialCleanup: null,
  upstreamStopState: 'UNKNOWN',
  costSettlementState: 'UNKNOWN'
}
const interruptConversation = vi.fn(),
  onRefresh = vi.fn(),
  onCreateNewTask = vi.fn()
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  interruptConversation.mockReset().mockResolvedValue(undefined)
  onRefresh.mockReset().mockResolvedValue(undefined)
  onCreateNewTask.mockReset()
  Object.defineProperty(window, 'desktopApp', {
    configurable: true,
    value: { conversations: { interruptConversation } }
  })
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})
function button(label: string): HTMLButtonElement {
  return [...container.querySelectorAll('button')].find((item) => item.textContent === label)!
}
async function render(next = status): Promise<void> {
  await act(async () =>
    root.render(
      <WorkbenchRecoveryNotice
        status={next}
        conversationId="original-thread"
        onRefresh={onRefresh}
        onCreateNewTask={onCreateNewTask}
      />
    )
  )
}
it('stops through the existing conversation API and refreshes without claiming upstream cancellation or final cost', async () => {
  await render()
  expect(container.textContent).toContain('原调用结果未知')
  await act(async () => button('停止后续请求').click())
  expect(interruptConversation).toHaveBeenCalledWith({ conversationId: 'original-thread' })
  expect(onRefresh).toHaveBeenCalledTimes(1)
  await render({ ...status, phase: 'STOP_REQUESTED', credentialCleanup: 'CONFIRMED' })
  expect(button('已请求停止').disabled).toBe(true)
  expect(container.textContent).toContain('上游是否停止及最终费用尚未确认')
  expect(container.textContent).toContain('原凭据清理已确认')
  await act(async () => button('核对原状态').click())
  expect(interruptConversation).toHaveBeenCalledTimes(1)
  await act(async () => button('新建任务').click())
  expect(onCreateNewTask).toHaveBeenCalledTimes(1)
})
it('keeps a failed stop retryable and a stale original observation explicit', async () => {
  interruptConversation.mockRejectedValueOnce(new Error('Offline'))
  await render({ ...status, observation: 'UNAVAILABLE' })
  await act(async () => button('停止后续请求').click())
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('未能确认原任务状态')
  expect(button('停止后续请求').disabled).toBe(false)
  expect(onRefresh).not.toHaveBeenCalled()
  expect(container.textContent).toContain('暂时无法取得原请求的最新状态')
})
it('shows a session Stop as local cache cleanup without claiming shared Key revocation', async () => {
  await render({ ...status, phase: 'STOP_REQUESTED', localCacheState: 'CLEARED' })
  expect(button('已请求停止').disabled).toBe(true)
  expect(container.textContent).toContain('此对话的本地凭据缓存已清除')
  expect(container.textContent).not.toContain('原凭据清理已确认')
  expect(container.textContent).toContain('上游是否停止及最终费用尚未确认')
})

it('shows current native recovery without business closure or cost placeholders', async () => {
  await render({
    source: 'native',
    phase: 'UNKNOWN',
    observation: 'CURRENT',
    localCacheState: null
  })
  expect(container.textContent).toContain('原回合')
  expect(container.textContent).not.toContain('最终费用')
  expect(container.textContent).not.toContain('原凭据清理')
})
