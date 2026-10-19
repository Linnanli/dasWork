// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  DesktopEnterpriseAuthApi,
  EnterpriseResult,
  EnterpriseState
} from '../../../shared/enterpriseAuthApi'
import { EnterpriseEntry } from './EnterpriseEntry'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const signedOut: EnterpriseState = {
  mode: 'enterprise',
  status: 'signed-out',
  user: null,
  expiresAt: null,
  errorCode: null
}
const account: EnterpriseState = {
  ...signedOut,
  status: 'authenticated',
  expiresAt: '2026-10-13T12:00:00Z',
  user: { id: '7', login: 'employee', name: '员工', role: 'EMPLOYEE', state: 'ACTIVE', version: 1 }
}
const result = (state: EnterpriseState): EnterpriseResult => ({ ok: true, state })
let root: Root, container: HTMLDivElement, api: DesktopEnterpriseAuthApi
const personalMounted = vi.fn()
function PersonalApp(): React.JSX.Element {
  useEffect(() => {
    personalMounted()
  }, [])
  return <p>个人聊天</p>
}
beforeEach(() => {
  personalMounted.mockReset()
  api = {
    getState: vi.fn().mockResolvedValue(result(signedOut)),
    login: vi.fn().mockResolvedValue(result(account)),
    resetLogin: vi.fn().mockResolvedValue(result({ ...account, status: 'password-change' })),
    changePassword: vi.fn().mockResolvedValue(result(account)),
    ownPassword: vi.fn().mockResolvedValue(result(account)),
    logout: vi.fn().mockResolvedValue(result(signedOut)),
    cancel: vi.fn().mockResolvedValue(undefined)
  }
  Object.defineProperty(window, 'desktopApp', {
    value: {
      enterprise: api,
      enterpriseChat: { list: vi.fn().mockResolvedValue({ ok: true, snapshots: [] }) },
      enterpriseCatalog: {
        refresh: vi.fn().mockResolvedValue({
          ok: true,
          catalog: { models: [] },
          selectedModelId: null,
          selection: 'UNSELECTED'
        })
      }
    },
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
async function mount(): Promise<void> {
  await act(async () => {
    root.render(
      <EnterpriseEntry>
        <PersonalApp />
      </EnterpriseEntry>
    )
    await Promise.resolve()
  })
}
async function fill(label: string, value: string): Promise<void> {
  const element = [...container.querySelectorAll('label')]
    .find((node) => node.firstChild?.textContent === label)
    ?.querySelector('input')
  expect(element, label).toBeDefined()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
    element!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(text: string): Promise<void> {
  const element = [...container.querySelectorAll('button')].find(
    (node) => node.textContent === text
  )
  expect(element, text).toBeDefined()
  await act(async () => element!.click())
}
async function submit(): Promise<void> {
  await act(async () =>
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  )
}

describe('enterprise entry before personal runtime UI', () => {
  it('mounts personal App only after explicit personal identity response', async () => {
    let resolve!: (value: EnterpriseResult) => void
    vi.mocked(api.getState).mockReturnValue(
      new Promise((resolveResult) => {
        resolve = resolveResult
      })
    )
    await mount()
    expect(personalMounted).not.toHaveBeenCalled()
    await act(async () => resolve(result({ ...signedOut, mode: 'personal', status: 'disabled' })))
    expect(personalMounted).toHaveBeenCalledOnce()
    expect(container.textContent).toContain('个人聊天')
  })
  it('keeps personal App unmounted for enterprise mode and bridge failure', async () => {
    vi.mocked(api.getState).mockRejectedValue(new Error('Bearer secret backend path'))
    await mount()
    expect(personalMounted).not.toHaveBeenCalled()
    expect(container.textContent).toContain('暂时无法连接')
    expect(container.textContent).not.toContain('secret')
    expect(container.textContent).not.toContain('个人聊天')
  })
  it('submits user credentials only through the enterprise API and clears inputs upon acceptance', async () => {
    await mount()
    await fill('账号', 'employee')
    await fill('密码', 'synthetic')
    await submit()
    expect(api.login).toHaveBeenCalledWith(
      { login: 'employee', password: 'synthetic' },
      { requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) }
    )
    expect(container.querySelectorAll('input[type=password]')).toHaveLength(0)
    expect(container.textContent).toContain('员工')
    expect(container.textContent).toContain('企业模型暂不可用')
    expect(personalMounted).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
  })
  it('clears passwords when switching login purpose', async () => {
    await mount()
    await fill('密码', 'synthetic')
    await click('使用重置码')
    expect(container.querySelector('input[type=password]')?.getAttribute('value')).toBe('')
    expect(container.textContent).toContain('重置码')
  })
  it('passes cancellation as a plain original request ID and ignores late accepted results', async () => {
    let resolve!: (value: EnterpriseResult) => void
    vi.mocked(api.login).mockReturnValue(
      new Promise((resolveResult) => {
        resolve = resolveResult
      })
    )
    await mount()
    await fill('账号', 'employee')
    await fill('密码', 'synthetic')
    await submit()
    const requestId = vi.mocked(api.login).mock.calls[0][1]!.requestId!
    await click('取消操作')
    expect(api.cancel).toHaveBeenCalledWith(requestId)
    await act(async () => resolve(result(account)))
    expect(container.textContent).not.toContain('已登录企业账户')
    expect(container.querySelector('input[type=password]')?.getAttribute('value')).toBe('')
    expect(personalMounted).not.toHaveBeenCalled()
  })
  it('cancels pending login on unmount', async () => {
    vi.mocked(api.login).mockReturnValue(new Promise(() => undefined))
    await mount()
    await fill('账号', 'employee')
    await fill('密码', 'synthetic')
    await submit()
    const requestId = vi.mocked(api.login).mock.calls[0][1]!.requestId
    await act(async () => root.unmount())
    expect(api.cancel).toHaveBeenCalledWith(requestId)
  })
  it('preserves an in-progress password form during successful account refresh and clears it after loss of session', async () => {
    vi.mocked(api.getState).mockResolvedValue(result(account))
    await mount()
    await click('修改密码')
    await fill('新密码', 'synthetic')
    await click('刷新账户')
    expect(
      [...container.querySelectorAll('input')].some((input) => input.value === 'synthetic')
    ).toBe(true)
    vi.mocked(api.getState).mockResolvedValue({
      ok: false,
      state: signedOut,
      error: { code: 'AUTH_REVOKED', message: '会话已失效' }
    })
    await click('刷新账户')
    expect(
      [...container.querySelectorAll('input')].some((input) => input.value === 'synthetic')
    ).toBe(false)
    expect(container.textContent).toContain('会话已失效')
    expect(personalMounted).not.toHaveBeenCalled()
  })
  it('shows restricted password setup without exposing ordinary personal model entry', async () => {
    vi.mocked(api.getState).mockResolvedValue(result({ ...account, status: 'password-change' }))
    await mount()
    await fill('新密码', 'synthetic')
    await fill('确认新密码', 'synthetic')
    await submit()
    expect(api.changePassword).toHaveBeenCalledWith(
      { password: 'synthetic', confirmPassword: 'synthetic' },
      { requestId: expect.any(String) }
    )
    expect(personalMounted).not.toHaveBeenCalled()
  })
})

it('keeps the original conversation mounted during a read-only account refresh and purges it on revoked chat authority', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  const detach = vi.fn()
  const snapshot = {
    requestId: '11111111-1111-4111-8111-111111111111',
    clientTaskId: '22222222-2222-4222-8222-222222222222',
    phase: 'ACTIVE',
    nativeTurnId: 'native-turn',
    runtimeQualified: false,
    rejection: null,
    stop: null
  } as const
  Object.assign(window.desktopApp.enterpriseChat, {
    list: vi.fn().mockResolvedValue({ ok: true, snapshots: [snapshot] }),
    history: vi
      .fn()
      .mockResolvedValue({ ok: true, clientTaskId: snapshot.clientTaskId, snapshots: [snapshot] }),
    recover: vi.fn().mockResolvedValue({
      ok: true,
      snapshot,
      replay: { state: 'AVAILABLE', originalText: '原提问保留' }
    }),
    read: vi.fn().mockResolvedValue({ ok: false, code: 'AUTH_CHANGED' }),
    attach: vi.fn(() => detach)
  })
  await mount()
  expect(container.textContent).toContain('原提问保留')
  let done!: (value: EnterpriseResult) => void
  vi.mocked(api.getState).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve
      })
  )
  await click('刷新账户')
  expect(container.textContent).toContain('原提问保留')
  expect(detach).not.toHaveBeenCalled()
  await act(async () => done(result(account)))
  expect(container.textContent).toContain('原提问保留')
  await click('核对原调用')
  expect(container.textContent).not.toContain('原提问保留')
  expect(container.textContent).toContain('会话已失效')
  expect(detach).toHaveBeenCalledOnce()
  expect(personalMounted).not.toHaveBeenCalled()
})
it('ignores an earlier account refresh after the current chat subscription loses authority', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  let unavailable!: (code: 'AUTH_CHANGED') => void
  const snapshot = {
    requestId: '11111111-1111-4111-8111-111111111111',
    clientTaskId: '22222222-2222-4222-8222-222222222222',
    phase: 'ACTIVE',
    nativeTurnId: 'native-turn',
    runtimeQualified: false,
    rejection: null,
    stop: null
  } as const
  Object.assign(window.desktopApp.enterpriseChat, {
    list: vi.fn().mockResolvedValue({ ok: true, snapshots: [snapshot] }),
    history: vi
      .fn()
      .mockResolvedValue({ ok: true, clientTaskId: snapshot.clientTaskId, snapshots: [snapshot] }),
    recover: vi.fn().mockResolvedValue({
      ok: true,
      snapshot,
      replay: { state: 'AVAILABLE', originalText: '旧正文' }
    }),
    attach: vi.fn((_input, callbacks) => {
      unavailable = callbacks.onUnavailable
      return vi.fn()
    })
  })
  await mount()
  expect(container.textContent).toContain('旧正文')
  let done!: (value: EnterpriseResult) => void
  vi.mocked(api.getState).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve
      })
  )
  await click('刷新账户')
  const pending = vi.mocked(api.getState).mock.calls.at(-1)![0]!.requestId!
  await act(async () => unavailable('AUTH_CHANGED'))
  expect(api.cancel).toHaveBeenCalledWith(pending)
  expect(container.textContent).not.toContain('旧正文')
  await act(async () => done(result(account)))
  expect(container.textContent).not.toContain('已登录企业账户')
  expect(container.textContent).toContain('会话已失效')
})
