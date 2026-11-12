// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  DesktopEnterpriseAuthApi,
  EnterpriseResult,
  EnterpriseState
} from '../../../shared/enterpriseAuthApi'
import { LoginGate } from './LoginGate'
import { useAccountSession } from './AccountSessionContext'
import { modelDiagnosticFailure } from '../../../shared/modelDiagnosticApi'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const signedOut: EnterpriseState = {
  status: 'signed-out',
  user: null,
  expiresAt: null,
  errorCode: null
}
const account: EnterpriseState = {
  ...signedOut,
  status: 'authenticated',
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  user: { id: '7', login: 'employee', name: '员工', role: 'EMPLOYEE', state: 'ACTIVE', version: 1 }
}
const result = (state: EnterpriseState): EnterpriseResult => ({ ok: true, state })
let root: Root, container: HTMLDivElement, api: DesktopEnterpriseAuthApi
const workbenchMounted = vi.fn()
const workbenchUnmounted = vi.fn()
function Workbench(): React.JSX.Element {
  const session = useAccountSession()
  useEffect(() => {
    workbenchMounted()
    return () => {
      workbenchUnmounted()
    }
  }, [])
  return (
    <>
      <p>原工作台</p>
      {session?.accountControl}
      <button onClick={session?.invalidateSession}>模拟会话失效</button>
    </>
  )
}
beforeEach(() => {
  workbenchMounted.mockReset()
  workbenchUnmounted.mockReset()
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
      enterprise: api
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
      <LoginGate>
        <Workbench />
      </LoginGate>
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

describe('login gate before the original workbench', () => {
  it('shows diagnostics only for an active administrator and removes the panel before logout settles', async () => {
    vi.mocked(api.getState).mockResolvedValue(
      result({ ...account, user: { ...account.user!, role: 'ENTERPRISE_ADMIN' } })
    )
    const unsubscribe = vi.fn()
    Object.defineProperty(window, 'desktopApp', {
      configurable: true,
      value: {
        enterprise: api,
        modelDiagnostics: {
          takeLaunch: vi.fn().mockResolvedValue(null),
          onLaunch: vi.fn().mockReturnValue(unsubscribe),
          start: vi.fn().mockResolvedValue(modelDiagnosticFailure('UNAVAILABLE')),
          read: vi.fn().mockResolvedValue(modelDiagnosticFailure('UNAVAILABLE')),
          cancel: vi.fn().mockResolvedValue(modelDiagnosticFailure('UNAVAILABLE'))
        }
      }
    })
    await mount()
    await click('模型检查')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    vi.mocked(api.logout).mockReturnValue(new Promise(() => undefined))
    await click('账户')
    await click('退出登录')
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it('mounts the original App only after a verified login', async () => {
    let resolve!: (value: EnterpriseResult) => void
    vi.mocked(api.getState).mockReturnValue(
      new Promise((resolveResult) => {
        resolve = resolveResult
      })
    )
    await mount()
    expect(workbenchMounted).not.toHaveBeenCalled()
    await act(async () => resolve(result(account)))
    expect(workbenchMounted).toHaveBeenCalledOnce()
    expect(container.textContent).toContain('原工作台')
  })
  it('keeps the workbench closed on a bridge failure', async () => {
    vi.mocked(api.getState).mockRejectedValue(new Error('Bearer secret backend path'))
    await mount()
    expect(workbenchMounted).not.toHaveBeenCalled()
    expect(container.textContent).toContain('暂时无法连接')
    expect(container.textContent).not.toContain('secret')
    expect(container.textContent).not.toContain('原工作台')
  })
  it.each(['SERVICE_UNAVAILABLE', 'INVALID_RESPONSE'] as const)(
    'rechecks the existing session after an account refresh returns %s',
    async (code) => {
      vi.mocked(api.getState)
        .mockResolvedValueOnce(result(account))
        .mockResolvedValueOnce({
          ok: false,
          state: { ...signedOut, status: 'unavailable', errorCode: code },
          error: { code, message: '核验失败' }
        })
        .mockResolvedValueOnce(result(account))
      await mount()
      await click('账户')
      await click('刷新账户')
      expect(workbenchUnmounted).toHaveBeenCalledOnce()
      expect(container.textContent).not.toContain('原工作台')
      await click('重新核验')
      expect(api.getState).toHaveBeenCalledTimes(3)
      expect(api.login).not.toHaveBeenCalled()
      expect(api.logout).not.toHaveBeenCalled()
      expect(workbenchMounted).toHaveBeenCalledTimes(2)
    }
  )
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
    expect(container.textContent).toContain('原工作台')
    expect(workbenchMounted).toHaveBeenCalledOnce()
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
    expect(container.textContent).not.toContain('已登录')
    expect(container.querySelector('input[type=password]')?.getAttribute('value')).toBe('')
    expect(workbenchMounted).not.toHaveBeenCalled()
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
    await click('账户')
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
    expect(workbenchUnmounted).toHaveBeenCalledOnce()
  })
  it('withholds the workbench until required password setup succeeds', async () => {
    vi.mocked(api.getState).mockResolvedValue(result({ ...account, status: 'password-change' }))
    await mount()
    expect(workbenchMounted).not.toHaveBeenCalled()
    await fill('新密码', 'synthetic')
    await fill('确认新密码', 'synthetic')
    await submit()
    expect(api.changePassword).toHaveBeenCalledWith(
      { password: 'synthetic', confirmPassword: 'synthetic' },
      { requestId: expect.any(String) }
    )
    expect(workbenchMounted).toHaveBeenCalledOnce()
  })
})

it('keeps the workbench and password form mounted while account refresh is pending', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  await mount()
  await click('账户')
  await click('修改密码')
  await fill('新密码', 'synthetic')
  let done!: (value: EnterpriseResult) => void
  vi.mocked(api.getState).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve
      })
  )
  await click('刷新账户')
  expect(container.textContent).toContain('原工作台')
  expect(workbenchUnmounted).not.toHaveBeenCalled()
  await act(async () => done(result(account)))
  expect(workbenchMounted).toHaveBeenCalledOnce()
  expect(container.querySelector('input[autocomplete="new-password"]')?.getAttribute('value')).toBe(
    'synthetic'
  )
})

it('ignores an earlier account refresh after a workbench operation loses authority', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  await mount()
  await click('账户')
  let done!: (value: EnterpriseResult) => void
  vi.mocked(api.getState).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve
      })
  )
  await click('刷新账户')
  const pending = vi.mocked(api.getState).mock.calls.at(-1)![0]!.requestId!
  await click('模拟会话失效')
  expect(api.cancel).toHaveBeenCalledWith(pending)
  expect(container.textContent).not.toContain('原工作台')
  await act(async () => done(result(account)))
  expect(container.textContent).not.toContain('原工作台')
  expect(container.textContent).toContain('会话已失效')
  expect(workbenchUnmounted).toHaveBeenCalledOnce()
})

it('shows a configuration error without login controls or an alternate workbench', async () => {
  vi.mocked(api.getState).mockResolvedValue({
    ok: false,
    state: { ...signedOut, status: 'unavailable', errorCode: 'NOT_CONFIGURED' },
    error: { code: 'NOT_CONFIGURED', message: 'private server details' }
  })
  await mount()
  expect(container.textContent).toContain('后台服务地址缺失或配置无效')
  expect(container.querySelector('form')).toBeNull()
  expect(container.textContent).not.toContain('private server details')
  expect(workbenchMounted).not.toHaveBeenCalled()
})

it('removes the workbench at the verified session expiry without waiting for a refresh', async () => {
  vi.useFakeTimers()
  vi.mocked(api.getState).mockResolvedValue(
    result({ ...account, expiresAt: new Date(Date.now() + 1000).toISOString() })
  )
  await mount()
  expect(workbenchMounted).toHaveBeenCalledOnce()
  await act(async () => {
    vi.advanceTimersByTime(1001)
  })
  expect(workbenchUnmounted).toHaveBeenCalledOnce()
  expect(container.textContent).toContain('会话已失效')
})

it('closes the workbench before a pending logout and discards late account views', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  vi.mocked(api.logout).mockReturnValue(new Promise(() => undefined))
  await mount()
  await click('账户')
  await click('退出登录')
  expect(workbenchUnmounted).toHaveBeenCalledOnce()
  expect(container.textContent).not.toContain('原工作台')
})
