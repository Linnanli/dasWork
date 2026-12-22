import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { SidebarConversationOpenResult } from '../../../shared/codexIpcApi'
import type { ConversationCandidate } from '@/sidebar/conversationSearch'
import { chatTitle } from './archiveModel'

export function ArchiveHistory({
  row,
  onClose,
  restore
}: {
  row: ConversationCandidate
  onClose(): void
  restore: React.ReactNode
}): React.JSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="gap-3 rounded-xl p-5 sm:max-w-2xl">
        <DialogTitle className="truncate pr-8">{chatTitle(row)}</DialogTitle>
        <DialogDescription>聊天已归档，取消归档后可继续对话。</DialogDescription>
        <ArchiveDetail id={row.id} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            返回列表
          </Button>
          {restore}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function Retry({
  message,
  onRetry
}: {
  message: string
  onRetry: () => void
}): React.JSX.Element {
  return (
    <div
      role="alert"
      className="flex items-center justify-center gap-2 py-5 text-sm text-muted-foreground"
    >
      {message}
      <Button size="sm" variant="outline" onClick={onRetry}>
        重试
      </Button>
    </div>
  )
}

function ArchiveDetail({ id }: { id: string }): React.JSX.Element {
  const [detail, setDetail] = useState<SidebarConversationOpenResult | null>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let cancelled = false
    void window.desktopApp.conversations
      .openConversation({ conversationId: id, readOnly: true })
      .then(
        (result) => {
          if (!cancelled) setDetail(result.archived && result.threadId === id ? result : null)
        },
        () => {
          if (!cancelled) setDetail(null)
        }
      )
    return () => {
      cancelled = true
    }
  }, [id, retry])
  if (detail === null)
    return (
      <Retry
        message="无法打开已归档会话"
        onRetry={() => {
          setDetail(undefined)
          setRetry((value) => value + 1)
        }}
      />
    )
  return (
    <ScrollArea className="h-[55vh]">
      {!detail ? (
        <p role="status">正在加载会话…</p>
      ) : detail.messages.length === 0 ? (
        <p>暂无消息</p>
      ) : (
        detail.messages.map((message) => (
          <article key={message.id} className="space-y-1 px-1 py-3">
            <h3 className="text-xs text-muted-foreground">
              {message.role === 'user' ? '你' : message.role === 'assistant' ? 'dasWork' : '系统'}
            </h3>
            <div className="text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
              {message.parts
                .map((part) =>
                  part.type === 'text'
                    ? part.text
                    : part.type === 'file'
                      ? part.filename || '附件'
                      : ''
                )
                .filter(Boolean)
                .join('\n') || '工具活动'}
            </div>
          </article>
        ))
      )}
    </ScrollArea>
  )
}
