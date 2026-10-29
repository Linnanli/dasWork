import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  modelDiagnosticInputSchema,
  modelDiagnosticMessages,
  type ModelDiagnosticView
} from '../../../shared/modelDiagnosticApi'
import { useAccountSession } from './AccountSessionContext'

const buttonClass = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
const states: Record<ModelDiagnosticView['state'], string> = {
  PREPARING: '准备中',
  RUNNING: '检查中',
  PASSED: '功能通过',
  FAILED: '功能失败',
  CANCELLED: '已取消',
  EXPIRED: '已到期',
  UNKNOWN: '原结果待核对'
}
const cases: Record<string, string> = {
  connection: '连接',
  chinese: '中文',
  tools_request: '工具请求',
  tools_result: '工具结果',
  multi_turn_first: '多轮首轮',
  multi_turn_second: '多轮续轮',
  streaming: '流式',
  input_limit: '输入超限拒绝'
}
const caseStates: Record<string, string> = {
  PENDING: '等待',
  RUNNING: '执行中',
  PASSED: '通过',
  FAILED: '失败',
  CANCELLED: '已取消',
  EXPIRED: '已到期',
  UNKNOWN: '待核对',
  NOT_RUN: '未执行'
}

/** Links open a confirmation panel. Only an explicit click may call start. */
export function NativeDiagnosticPanel(): React.JSX.Element {
  const account = useAccountSession()
  const [open, setOpen] = useState(false)
  const [operationId, setOperationId] = useState('')
  const [view, setView] = useState<ModelDiagnosticView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [polling, setPolling] = useState(false)
  const alive = useRef(false),
    request = useRef(0),
    pending = useRef(false)
  const [started, setStarted] = useState<ReadonlySet<string>>(() => new Set())
  const api = window.desktopApp.modelDiagnostics

  const takeLaunch = useEffectEvent(async () => {
    if (
      !alive.current ||
      pending.current ||
      (view && ['PREPARING', 'RUNNING'].includes(view.state))
    )
      return
    const attempt = request.current
    const launch = await api.takeLaunch()
    if (!alive.current || attempt !== request.current || !launch) return
    request.current++
    setOperationId(launch.operationId)
    setView(null)
    setError(null)
    setPolling(false)
    setOpen(true)
  })
  useEffect(() => {
    alive.current = true
    const unsubscribe = api.onLaunch(() => void takeLaunch())
    return () => {
      alive.current = false
      unsubscribe()
    }
  }, [api])
  useEffect(() => {
    let current = true
    // Defer consuming the launch until StrictMode's temporary mount has closed.
    void Promise.resolve().then(() => {
      if (current) void takeLaunch()
    })
    return () => {
      current = false
    }
  }, [busy, view?.state])

  const execute = useCallback(
    async (action: 'start' | 'read' | 'cancel') => {
      const input = modelDiagnosticInputSchema.safeParse({ operationId })
      if (!input.success) {
        setError(modelDiagnosticMessages.INVALID_REQUEST)
        return
      }
      if (pending.current || account?.busy || (action === 'start' && started.has(operationId)))
        return
      pending.current = true
      const attempt = ++request.current
      if (action === 'start') setStarted(new Set(started).add(operationId))
      setBusy(true)
      setError(null)
      try {
        const result = await api[action](input.data)
        if (!alive.current || attempt !== request.current) return
        if (result.ok) {
          setView(result.view)
          setPolling(
            ['PREPARING', 'RUNNING'].includes(result.view.state) ||
              result.view.resultSubmission === 'SUBMITTING'
          )
        } else {
          setError(result.error.message)
          setPolling(false)
          if (result.error.code === 'FORBIDDEN') account?.invalidateSession()
        }
      } catch {
        if (alive.current && attempt === request.current) {
          setError(modelDiagnosticMessages.UNAVAILABLE)
          setPolling(false)
        }
      } finally {
        pending.current = false
        if (alive.current && attempt === request.current) setBusy(false)
      }
    },
    [api, operationId, account, started]
  )
  const readCurrent = useEffectEvent(() => execute('read'))
  useEffect(() => {
    if (!open || !polling || busy || account?.busy) return
    const timer = window.setTimeout(() => void readCurrent(), 1500)
    return () => window.clearTimeout(timer)
  }, [open, polling, busy, account?.busy, view])

  return (
    <>
      <button
        className={`${buttonClass} fixed right-24 top-3 z-50 bg-background [-webkit-app-region:no-drag]`}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        模型检查
      </button>
      {open && (
        <section
          role="dialog"
          aria-label="受限模型检查"
          className="fixed right-3 top-14 z-50 max-h-[85vh] w-[min(36rem,95vw)] space-y-4 overflow-auto rounded-xl border bg-background p-5 shadow-lg"
        >
          <h2 className="text-lg font-semibold">受限模型检查</h2>
          <p className="text-sm text-muted-foreground">
            使用管理端原检查编号。启动将执行固定八项检查，最多七次模型调用，受原定预算和期限限制。
          </p>
          <label className="block space-y-1 text-sm">
            原检查操作编号
            <input
              className="w-full rounded-md border bg-background px-3 py-2"
              value={operationId}
              maxLength={36}
              disabled={busy || polling || !!account?.busy}
              onChange={(event) => {
                request.current++
                setOperationId(event.target.value)
                setView(null)
                setError(null)
                setPolling(false)
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              className={buttonClass}
              disabled={busy || !!account?.busy || started.has(operationId) || !!view}
              onClick={() => void execute('start')}
            >
              启动原检查
            </button>
            <button
              className={buttonClass}
              disabled={busy || !!account?.busy}
              onClick={() => void execute('read')}
            >
              查询原结果
            </button>
            <button
              className={buttonClass}
              disabled={
                busy || !!account?.busy || !view || !['PREPARING', 'RUNNING'].includes(view.state)
              }
              onClick={() => void execute('cancel')}
            >
              停止本机检查
            </button>
            <button className={buttonClass} onClick={() => setOpen(false)}>
              关闭面板
            </button>
          </div>
          {busy && <p role="status">正在核对原检查…</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {view && (
            <>
              <p role="status">
                {states[view.state]} · 本机进程{view.runtimeClosed ? '已关闭' : '尚未确认关闭'}
              </p>
              <p className="text-sm">
                结果回执：
                {view.resultSubmission === 'CONFIRMED'
                  ? '服务端已接收'
                  : view.resultSubmission === 'SUBMITTING'
                    ? '正在提交'
                    : view.resultSubmission === 'UNKNOWN'
                      ? '待查回原回执'
                      : '尚未接收'}
              </p>
              {view.recoveryRequired && <p>请核对管理端原操作；恢复查询不会重新启动模型。</p>}
              <ul className="space-y-1 text-sm">
                {view.cases.map((item) => (
                  <li key={item.caseId}>
                    {cases[item.caseId]}：{caseStates[item.state]}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="text-sm text-muted-foreground">
            关闭面板不会停止检查。供应商停止和最终费用仍待核验；功能通过不代表生产模型已激活。
          </p>
        </section>
      )}
    </>
  )
}
