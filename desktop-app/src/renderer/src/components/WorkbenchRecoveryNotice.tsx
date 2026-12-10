import { useState } from 'react'
import type { WorkbenchExecutionRecovery } from '../../../shared/codexIpcApi'
import { Button } from './ui/button'

export function WorkbenchRecoveryNotice({
  status,
  conversationId,
  onRefresh,
  onCreateNewTask
}: {
  status: WorkbenchExecutionRecovery
  conversationId: string
  onRefresh: () => Promise<void>
  onCreateNewTask: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const legacy = status.source === 'native' ? undefined : status
  const stopped = legacy?.credentialCleanup != null || status.localCacheState != null
  async function act(stop: boolean): Promise<void> {
    setBusy(true)
    setError(undefined)
    try {
      if (stop) await window.desktopApp.conversations.interruptConversation({ conversationId })
      await onRefresh()
    } catch {
      setError('未能确认原任务状态，请稍后核对。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      role="status"
      data-slot="workbench-execution-recovery"
      className="border-b border-border bg-muted/50 px-4 py-3 text-sm"
    >
      <p>
        {stopped
          ? '已记录停止请求，原调用结果仍需核对。'
          : status.phase === 'UNKNOWN'
            ? '原调用结果未知，当前对话已暂停发送。'
            : '原调用已结束，任务闭合尚未确认，当前对话已暂停发送。'}
      </p>
      <p className="text-muted-foreground">
        {legacy
          ? '上游是否停止及最终费用尚未确认。'
          : '核对原回合状态后可以继续发送；不会自动重发原输入。'}
        {status.localCacheState === 'CLEARED' ? '此对话的本地凭据缓存已清除。' : ''}
        {legacy?.credentialCleanup === 'CONFIRMED'
          ? '原凭据清理已确认。'
          : legacy?.credentialCleanup === 'PENDING'
            ? '原凭据正在清理。'
            : ''}
      </p>
      {status.observation === 'UNAVAILABLE' && <p>暂时无法取得原请求的最新状态。</p>}
      {error && <p role="alert">{error}</p>}
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || stopped}
          onClick={() => void act(true)}
        >
          {stopped ? '已请求停止' : '停止后续请求'}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(false)}>
          核对原状态
        </Button>
        <Button size="sm" variant="ghost" onClick={onCreateNewTask}>
          新建任务
        </Button>
      </div>
    </div>
  )
}
