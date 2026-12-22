// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  DesktopEnterpriseAuthApi,
  EnterpriseResult,
  EnterpriseState
} from '../../../shared/enterpriseAuthApi'
import { SidebarUserMenu } from '../sidebar/SidebarUserMenu'
import { LoginGate } from './LoginGate'
import { useAccountSession } from './AccountSessionContext'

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
      <SidebarUserMenu />
      <button onClick={session?.invalidateSession}>模拟会话失效</button>
    </>
  )
}
beforeEach(() => {
  workbenchMounted.mockReset()
  workbenchUnmounted.mockReset()
  api = {
    getState: vi.fn().mockResolvedValue(result(signedOut)),
    connect: vi.fn().mockResolvedValue(result(signedOut)),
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
  const element = [...document.querySelectorAll('label')]
    .find((node) => node.firstChild?.textContent === label)
    ?.querySelector('input')
  expect(element, label).toBeDefined()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
    element!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(text: string): Promise<void> {
  const element = [...document.querySelectorAll('button')].find((node) => node.textContent === text)
  expect(element, text).toBeDefined()
  await act(async () => element!.click())
}
async function openUserMenu(): Promise<void> {
  const trigger = container.querySelector('button[aria-label="员工，用户菜单"]')!
  await act(async () => {
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}
async function selectUserAction(label: string): Promise<void> {
  await openUserMenu()
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (node) => node.textContent === label
  )
  expect(item, label).toBeDefined()
  await act(async () => item!.click())
}
async function submit(): Promise<void> {
  await act(async () =>
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  )
}

describe('login gate before the original workbench', () => {
  it.each(['EMPLOYEE', 'ENTERPRISE_ADMIN'] as const)(
    'mounts the %s workbench only after a verified login',
    async (role) => {
      let resolve!: (value: EnterpriseResult) => void
      vi.mocked(api.getState).mockReturnValue(
        new Promise((resolveResult) => {
          resolve = resolveResult
        })
      )
      await mount()
      expect(workbenchMounted).not.toHaveBeenCalled()
      await act(async () => resolve(result({ ...account, user: { ...account.user!, role } })))
      expect(workbenchMounted).toHaveBeenCalledOnce()
      expect(container.textContent).toContain('原工作台')
      expect(container.textContent).not.toContain('模型检查')
    }
  )
  it('opens account details from the user menu and discards password edits on close', async () => {
    vi.mocked(api.getState).mockResolvedValue(result(account))
    await mount()
    expect(container.textContent).not.toContain('账户')
    await selectUserAction('账户')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    const panel = document.querySelector('[role="dialog"][aria-label="账户"]')
    expect(panel?.textContent).toContain('员工（employee）')
    await click('修改密码')
    await fill('当前密码', 'synthetic')
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="关闭账户"]')!.click()
    )
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await selectUserAction('账户')
    await click('修改密码')
    expect(document.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('')
    expect(workbenchMounted).toHaveBeenCalledOnce()
    expect(api.logout).not.toHaveBeenCalled()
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
      await selectUserAction('账户')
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
    expect(document.querySelectorAll('input[type=password]')).toHaveLength(0)
    expect(container.textContent).toContain('原工作台')
    expect(workbenchMounted).toHaveBeenCalledOnce()
    expect(localStorage.length).toBe(0)
  })
  it('clears passwords when switching login purpose', async () => {
    await mount()
    await fill('密码', 'synthetic')
    await click('使用重置码')
    expect(document.querySelector('input[type=password]')?.getAttribute('value')).toBe('')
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
    expect(document.querySelector('input[type=password]')?.getAttribute('value')).toBe('')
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
    await selectUserAction('账户')
    await click('修改密码')
    await fill('新密码', 'synthetic')
    await click('刷新账户')
    expect(
      [...document.querySelectorAll('input')].some((input) => input.value === 'synthetic')
    ).toBe(true)
    vi.mocked(api.getState).mockResolvedValue({
      ok: false,
      state: signedOut,
      error: { code: 'AUTH_REVOKED', message: '会话已失效' }
    })
    await click('刷新账户')
    expect(
      [...document.querySelectorAll('input')].some((input) => input.value === 'synthetic')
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
  await selectUserAction('账户')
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
  expect(document.querySelector('input[autocomplete="new-password"]')?.getAttribute('value')).toBe(
    'synthetic'
  )
})

it('ignores an earlier account refresh after a workbench operation loses authority', async () => {
  vi.mocked(api.getState).mockResolvedValue(result(account))
  await mount()
  await selectUserAction('账户')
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

it('asks for enterprise connection details before showing login controls', async () => {
  vi.mocked(api.getState).mockResolvedValue({
    ok: false,
    state: { ...signedOut, status: 'unavailable', errorCode: 'NOT_CONFIGURED' },
    error: { code: 'NOT_CONFIGURED', message: 'private server details' }
  })
  vi.mocked(api.connect).mockResolvedValue(
    result({ ...signedOut, serverAddress: 'https://10.20.30.40/api' })
  )
  await mount()
  expect(container.textContent).toContain('请从企业官网下载页复制连接信息')
  expect(document.querySelector('input[type="password"]')).toBeNull()
  expect(container.textContent).not.toContain('private server details')
  expect(workbenchMounted).not.toHaveBeenCalled()

  await fill('企业连接信息', 'signed-connection-fixture')
  await click('连接企业服务')
  expect(api.connect).toHaveBeenCalledWith(
    { connection: 'signed-connection-fixture' },
    { requestId: expect.any(String) }
  )
  expect(container.textContent).toContain('企业服务 https://10.20.30.40/api')
  expect(document.querySelector('input[type="password"]')).toBeTruthy()
  expect(api.login).not.toHaveBeenCalled()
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
  await selectUserAction('退出登录')
  expect(workbenchUnmounted).toHaveBeenCalledOnce()
  expect(container.textContent).not.toContain('原工作台')
})
