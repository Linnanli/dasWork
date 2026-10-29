// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticPanel } from './NativeDiagnosticPanel'
import { AccountSessionContext } from './AccountSessionContext'
import {
  modelDiagnosticFailure,
  type DesktopModelDiagnosticApi,
  type ModelDiagnosticResult
} from '../../../shared/modelDiagnosticApi'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const passed: ModelDiagnosticResult = {
  ok: true,
  view: {
    operationId,
    checkId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    state: 'PASSED',
    startedAt: '2026-10-21T10:00:00Z',
    completedAt: '2026-10-21T10:00:01Z',
    runtimeClosed: true,
    recoveryRequired: false,
    resultSubmission: 'CONFIRMED',
    providerStopped: 'UNKNOWN',
    costState: 'NOT_EVALUATED',
    productionQualified: false,
    cases: [{ caseId: 'chinese', state: 'PASSED', reason: 'EXACT_RESPONSE_MATCH' }]
  }
}
let root: Root, container: HTMLDivElement, api: DesktopModelDiagnosticApi
let launch: { operationId: string } | null, listener: (() => void) | undefined
const invalidateSession = vi.fn(),
  unsubscribe = vi.fn()
beforeEach(() => {
  launch = { operationId }
  listener = undefined
  invalidateSession.mockReset()
  unsubscribe.mockReset()
  api = {
    takeLaunch: vi.fn(async () => {
      const value = launch
      launch = null
      return value
    }),
    onLaunch: vi.fn((callback) => {
      listener = callback
      return unsubscribe
    }),
    start: vi.fn().mockResolvedValue(passed),
    read: vi.fn().mockResolvedValue(passed),
    cancel: vi.fn().mockResolvedValue(passed)
  }
  Object.defineProperty(window, 'desktopApp', {
    value: { modelDiagnostics: api },
    configurable: true
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
})
async function mount(strict = false): Promise<void> {
  const content = (
    <AccountSessionContext.Provider value={{ busy: false, invalidateSession }}>
      <NativeDiagnosticPanel />
    </AccountSessionContext.Provider>
  )
  await act(async () => root.render(strict ? <StrictMode>{content}</StrictMode> : content))
}
async function click(text: string): Promise<void> {
  const button = [...container.querySelectorAll('button')].find(
    (value) => value.textContent === text
  )
  expect(button, text).toBeDefined()
  await act(async () => button!.click())
}

describe('administrator diagnostic confirmation', () => {
  it('survives StrictMode and opens the original ID without automatically calling the model', async () => {
    await mount(true)
    expect(container.querySelector('input')?.value).toBe(operationId)
    expect(api.start).not.toHaveBeenCalled()
    expect(api.read).not.toHaveBeenCalled()
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
  })
  it('starts once on explicit confirmation, displays only business results and uses read for refresh', async () => {
    await mount()
    await click('启动原检查')
    await click('启动原检查')
    await click('查询原结果')
    expect(api.start).toHaveBeenCalledExactlyOnceWith({ operationId })
    expect(api.read).toHaveBeenCalledExactlyOnceWith({ operationId })
    expect(container.textContent).toContain('中文：通过')
    expect(container.textContent).toContain('服务端已接收')
    expect(container.textContent).toContain('最终费用仍待核验')
    await click('关闭面板')
    expect(api.cancel).not.toHaveBeenCalled()
  })
  it('does not repeat start after a lost response, and queries the original operation', async () => {
    vi.mocked(api.start).mockRejectedValueOnce(new Error('private backend details'))
    await mount()
    await click('启动原检查')
    await click('启动原检查')
    await click('查询原结果')
    expect(api.start).toHaveBeenCalledOnce()
    expect(api.read).toHaveBeenCalledOnce()
    expect(container.textContent).not.toContain('private backend details')
  })
  it('polls by read and cancels the same running operation only after a click', async () => {
    vi.useFakeTimers()
    vi.mocked(api.start).mockResolvedValue({
      ok: true,
      view: {
        ...passed.view!,
        state: 'RUNNING',
        runtimeClosed: false,
        resultSubmission: 'NOT_SUBMITTED'
      }
    } as ModelDiagnosticResult)
    vi.mocked(api.read).mockResolvedValueOnce({
      ok: true,
      view: {
        ...passed.view!,
        state: 'RUNNING',
        runtimeClosed: false,
        resultSubmission: 'NOT_SUBMITTED'
      }
    } as ModelDiagnosticResult)
    await mount()
    await click('启动原检查')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500)
    })
    expect(api.read).toHaveBeenCalledExactlyOnceWith({ operationId })
    expect(api.start).toHaveBeenCalledOnce()
    expect(api.cancel).not.toHaveBeenCalled()
    await click('停止本机检查')
    expect(api.cancel).toHaveBeenCalledExactlyOnceWith({ operationId })
  })
  it('invalidates a revoked account and drops late replies after account unmount', async () => {
    vi.mocked(api.read).mockResolvedValueOnce(modelDiagnosticFailure('FORBIDDEN'))
    await mount()
    await click('查询原结果')
    expect(invalidateSession).toHaveBeenCalledOnce()
    let resolve!: (value: ModelDiagnosticResult) => void
    vi.mocked(api.read).mockReturnValue(
      new Promise((value) => {
        resolve = value
      })
    )
    await click('查询原结果')
    await act(async () => root.render(<p>新账户</p>))
    await act(async () => resolve(passed))
    expect(container.textContent).toBe('新账户')
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it('receives a later navigation notification without executing it', async () => {
    launch = null
    await mount()
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    launch = { operationId }
    await act(async () => listener!())
    expect(container.querySelector('input')?.value).toBe(operationId)
    expect(api.start).not.toHaveBeenCalled()
  })
})
