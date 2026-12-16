import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AccountSessionContext } from './AccountSessionContext'
import {
  enterpriseMessages,
  type EnterpriseRequestOptions,
  type EnterpriseResult,
  type EnterpriseState
} from '../../../shared/enterpriseAuthApi'

type Request = (options: EnterpriseRequestOptions) => Promise<EnterpriseResult>
const inputClass = 'w-full rounded-md border bg-background px-3 py-2 text-sm'
const buttonClass = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'

/** Authentication owns account lifecycle; the caller owns the single workbench. */
export function LoginGate({ children }: { children: ReactNode }): React.JSX.Element {
  const [state, setState] = useState<EnterpriseState | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [accountMutation, setAccountMutation] = useState(false)
  const [resetLogin, setResetLogin] = useState(false)
  const [editPassword, setEditPassword] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [login, setLogin] = useState('')
  const [connection, setConnection] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [oldPassword, setOldPassword] = useState('')
  const activeRequest = useRef<string | null>(null)
  const mounted = useRef(false)
  const verifiedState = useRef<EnterpriseState | null>(null)
  const cancelling = useRef(false)

  const clearSecrets = useCallback(() => {
    setPassword('')
    setConfirmation('')
    setOldPassword('')
  }, [])

  const run = useCallback(
    async (request: Request, clearInput = true): Promise<void> => {
      if (activeRequest.current || cancelling.current) return
      const requestId = crypto.randomUUID()
      activeRequest.current = requestId
      setBusy(true)
      setAccountMutation(clearInput)
      setMessage(null)
      if (clearInput) clearSecrets()
      try {
        const result = await request({ requestId })
        if (!mounted.current || activeRequest.current !== requestId) return
        if (
          result.state.user?.id !== verifiedState.current?.user?.id ||
          result.state.status !== verifiedState.current?.status
        )
          clearSecrets()
        verifiedState.current = result.state
        setState(result.state)
        setMessage(result.ok ? null : enterpriseMessages[result.error.code])
        if (result.ok && clearInput) {
          setEditPassword(false)
          setAccountOpen(false)
        }
      } catch {
        if (mounted.current && activeRequest.current === requestId) {
          // A bridge failure closes the previously verified account view.
          clearSecrets()
          verifiedState.current = null
          setState(null)
          setMessage(enterpriseMessages.SERVICE_UNAVAILABLE)
        }
      } finally {
        if (mounted.current && activeRequest.current === requestId) {
          activeRequest.current = null
          setBusy(false)
        }
      }
    },
    [clearSecrets]
  )

  const refresh = useCallback(
    () => run((options) => window.desktopApp.enterprise.getState(options), false),
    [run]
  )

  useEffect(() => {
    mounted.current = true
    void Promise.resolve().then(() => {
      if (mounted.current) void refresh()
    })
    return () => {
      mounted.current = false
      const requestId = activeRequest.current
      activeRequest.current = null
      if (requestId) void window.desktopApp.enterprise.cancel(requestId).catch(() => undefined)
    }
  }, [refresh])

  useEffect(() => {
    if (!state?.user) return
    const recheck = (): void => {
      if (document.visibilityState === 'visible' && !activeRequest.current) void refresh()
    }
    const timer = window.setInterval(recheck, 60_000)
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('focus', recheck)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('focus', recheck)
    }
  }, [state?.user, refresh])

  const cancel = async (): Promise<void> => {
    const requestId = activeRequest.current
    if (!requestId) return
    cancelling.current = true
    activeRequest.current = null
    clearSecrets()
    try {
      await window.desktopApp.enterprise.cancel(requestId)
    } catch {
      if (mounted.current) {
        setState(null)
        setMessage(enterpriseMessages.SERVICE_UNAVAILABLE)
      }
      return
    } finally {
      cancelling.current = false
      if (mounted.current) setBusy(false)
    }
    if (mounted.current) await refresh()
  }

  const limited = state?.status === 'password-change'
  const authenticated = state?.status === 'authenticated'
  const account = limited || authenticated
  const invalidateSession = useCallback((): void => {
    const pending = activeRequest.current
    activeRequest.current = null
    if (pending) void window.desktopApp.enterprise.cancel(pending).catch(() => undefined)
    clearSecrets()
    verifiedState.current = null
    setState(null)
    setBusy(false)
    setMessage(enterpriseMessages.AUTH_REVOKED)
    setEditPassword(false)
    setAccountOpen(false)
  }, [clearSecrets])
  useEffect(() => {
    if (!state?.user || !state.expiresAt) return
    const expiry = Date.parse(state.expiresAt)
    let timer: number
    const checkExpiry = (): void => {
      const delay = expiry - Date.now()
      if (delay <= 0) invalidateSession()
      else timer = window.setTimeout(checkExpiry, Math.min(delay, 2_147_483_647))
    }
    timer = window.setTimeout(
      checkExpiry,
      Math.max(0, Math.min(expiry - Date.now(), 2_147_483_647))
    )
    return () => window.clearTimeout(timer)
  }, [state?.user, state?.expiresAt, invalidateSession])
  const showWorkbench = authenticated && !(busy && accountMutation)
  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      {showWorkbench && (
        <>
          <div key={state?.user?.id} className="min-h-0 flex-1">
            <AccountSessionContext.Provider
              value={{
                busy,
                invalidateSession,
                displayName: state?.user?.name,
                accountControl: (
                  <button
                    className={`${buttonClass} shrink-0 bg-background [-webkit-app-region:no-drag]`}
                    onClick={() => setAccountOpen((open) => !open)}
                    aria-expanded={accountOpen}
                  >
                    账户
                  </button>
                )
              }}
            >
              {children}
            </AccountSessionContext.Provider>
          </div>
        </>
      )}
      {(!showWorkbench || accountOpen) && (
        <div
          className={
            showWorkbench
              ? 'fixed right-2 top-12 z-50 w-80 rounded-xl border bg-background p-4 shadow-lg'
              : 'contents'
          }
        >
          {!showWorkbench && <div className="h-10 shrink-0 [-webkit-app-region:drag]" />}
          <main className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
            <section aria-label="账户" className="w-full max-w-sm space-y-5">
              <div>
                <h1 className="text-xl font-semibold">账户</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  {limited
                    ? '请先设置登录密码。'
                    : account
                      ? '已登录。'
                      : state?.errorCode === 'NOT_CONFIGURED'
                        ? '连接到企业服务后，即可使用分配给你的账号登录。'
                        : '使用分配给你的账号登录。'}
                </p>
                {state?.serverAddress && (
                  <p className="mt-2 break-all text-sm text-muted-foreground">
                    企业服务 {state.serverAddress}
                  </p>
                )}
              </div>
              {message && (
                <p role="alert" className="text-sm text-destructive">
                  {message}
                </p>
              )}
              {(!state ||
                state.errorCode === 'SERVICE_UNAVAILABLE' ||
                state.errorCode === 'INVALID_RESPONSE') && (
                <button className={buttonClass} disabled={busy} onClick={() => void refresh()}>
                  {busy ? '正在核验…' : '重新核验'}
                </button>
              )}
              {state?.errorCode === 'NOT_CONFIGURED' && (
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void run((options) =>
                      window.desktopApp.enterprise.connect({ connection }, options)
                    )
                  }}
                >
                  <label className="block space-y-1 text-sm">
                    企业连接信息
                    <input
                      className={inputClass}
                      autoComplete="off"
                      maxLength={255}
                      required
                      disabled={busy}
                      value={connection}
                      onChange={(event) => setConnection(event.target.value)}
                    />
                  </label>
                  <button className={buttonClass} type="submit" disabled={busy}>
                    连接企业服务
                  </button>
                </form>
              )}
              {state && !account && state.errorCode !== 'NOT_CONFIGURED' && (
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const input = { login, password }
                    void run((options) =>
                      resetLogin
                        ? window.desktopApp.enterprise.resetLogin(
                            { login: input.login, code: input.password },
                            options
                          )
                        : window.desktopApp.enterprise.login(input, options)
                    )
                  }}
                >
                  <label className="block space-y-1 text-sm">
                    账号
                    <input
                      className={inputClass}
                      autoComplete="username"
                      maxLength={64}
                      required
                      disabled={busy}
                      value={login}
                      onChange={(event) => setLogin(event.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 text-sm">
                    {resetLogin ? '重置码' : '密码'}
                    <input
                      className={inputClass}
                      type="password"
                      autoComplete="off"
                      maxLength={1024}
                      required
                      disabled={busy}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button className={buttonClass} type="submit" disabled={busy}>
                      登录
                    </button>
                    <button
                      className={buttonClass}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        clearSecrets()
                        setResetLogin((value) => !value)
                        setMessage(null)
                      }}
                    >
                      {resetLogin ? '使用密码登录' : '使用重置码'}
                    </button>
                  </div>
                  {state.status === 'unavailable' && (
                    <button
                      className={buttonClass}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run((options) => window.desktopApp.enterprise.logout(options))
                      }
                    >
                      重试退出原账户
                    </button>
                  )}
                </form>
              )}
              {account && state?.user && (
                <>
                  <p className="text-sm">
                    {state.user.name}（{state.user.login}）
                  </p>
                  {(limited || editPassword) && (
                    <form
                      className="space-y-4"
                      onSubmit={(event) => {
                        event.preventDefault()
                        if (password !== confirmation) {
                          setMessage('两次输入的密码不一致。')
                          return
                        }
                        const input = { password, confirmPassword: confirmation, oldPassword }
                        void run((options) =>
                          limited
                            ? window.desktopApp.enterprise.changePassword(
                                {
                                  password: input.password,
                                  confirmPassword: input.confirmPassword
                                },
                                options
                              )
                            : window.desktopApp.enterprise.ownPassword(
                                { oldPassword: input.oldPassword, password: input.password },
                                options
                              )
                        )
                      }}
                    >
                      {!limited && (
                        <label className="block space-y-1 text-sm">
                          当前密码
                          <input
                            className={inputClass}
                            type="password"
                            autoComplete="off"
                            required
                            maxLength={1024}
                            disabled={busy}
                            value={oldPassword}
                            onChange={(event) => setOldPassword(event.target.value)}
                          />
                        </label>
                      )}
                      <label className="block space-y-1 text-sm">
                        新密码
                        <input
                          className={inputClass}
                          type="password"
                          autoComplete="new-password"
                          required
                          maxLength={1024}
                          disabled={busy}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                        />
                      </label>
                      <label className="block space-y-1 text-sm">
                        确认新密码
                        <input
                          className={inputClass}
                          type="password"
                          autoComplete="new-password"
                          required
                          maxLength={1024}
                          disabled={busy}
                          value={confirmation}
                          onChange={(event) => setConfirmation(event.target.value)}
                        />
                      </label>
                      <button className={buttonClass} type="submit" disabled={busy}>
                        保存密码
                      </button>
                      {!limited && (
                        <button
                          className={`${buttonClass} ml-2`}
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            clearSecrets()
                            setEditPassword(false)
                            setMessage(null)
                          }}
                        >
                          放弃修改
                        </button>
                      )}
                    </form>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {authenticated && !editPassword && (
                      <button
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => {
                          clearSecrets()
                          setEditPassword(true)
                        }}
                      >
                        修改密码
                      </button>
                    )}
                    <button className={buttonClass} disabled={busy} onClick={() => void refresh()}>
                      刷新账户
                    </button>
                    <button
                      className={buttonClass}
                      disabled={busy}
                      onClick={() =>
                        void run((options) => window.desktopApp.enterprise.logout(options))
                      }
                    >
                      退出登录
                    </button>
                  </div>
                </>
              )}
              {busy && (
                <button className={buttonClass} onClick={() => void cancel()}>
                  取消操作
                </button>
              )}
            </section>
          </main>
        </div>
      )}
    </div>
  )
}
