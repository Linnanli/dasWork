import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { ConversationCandidate } from '@/sidebar/conversationSearch'
import type { DeleteConversationResult } from '../../../shared/conversationActions'
import { chatTitle } from './archiveModel'

export type ArchiveDeletion = {
  rows: ConversationCandidate[]
} & ({ kind: 'single' } | { kind: 'project'; label: string } | { kind: 'all' })

type Preview = Extract<DeleteConversationResult, { status: 'confirmation' }>

function title(selection: ArchiveDeletion): string {
  switch (selection.kind) {
    case 'single':
      return '删除已归档的聊天？'
    case 'project':
      return '删除该项目中的归档聊天？'
    case 'all':
      return '删除所有已归档本地聊天？'
  }
}

function description(selection: ArchiveDeletion): string {
  switch (selection.kind) {
    case 'single':
      return '这将永久删除「' + chatTitle(selection.rows[0]) + '」'
    case 'project':
      return (
        '这将永久删除「' +
        selection.label +
        '」中选出的 ' +
        selection.rows.length +
        ' 个已归档的聊天'
      )
    case 'all':
      return (
        '此操作不受搜索和筛选条件限制，将永久删除本地全部 ' +
        selection.rows.length +
        ' 个已归档的聊天'
      )
  }
}

export function ArchiveDeleteDialog({
  deletion,
  onClose,
  onDeleted
}: {
  deletion: ArchiveDeletion
  onClose(): void
  onDeleted(ids: string[]): void
}): React.JSX.Element {
  const [preview, setPreview] = useState<Preview>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [ids] = useState(() => deletion.rows.map((row) => row.id))

  useEffect(() => {
    let cancelled = false
    void window.desktopApp.conversationActions.delete({ archivedThreadIds: ids }).then(
      (result) => {
        if (!cancelled && result.status === 'confirmation') setPreview(result)
      },
      () => {
        if (!cancelled) setError('无法确认删除范围，请检查聊天是否正在运行或仍被分叉引用。')
      }
    )
    return () => {
      cancelled = true
    }
  }, [ids])

  async function confirm(): Promise<void> {
    if (pending || !preview) return
    setPending(true)
    setError('')
    try {
      const result = await window.desktopApp.conversationActions.delete({
        archivedThreadIds: ids,
        confirmation: preview.confirmation
      })
      if (result.status === 'confirmation') {
        setPreview(result)
        setError('聊天范围有变化或确认已过期，请重新确认。')
        return
      }
      onDeleted(result.threadIds)
      onClose()
      toast.success('已删除 ' + ids.length + ' 个已归档的聊天')
    } catch {
      setPreview(undefined)
      setError('未能确认全部删除，请关闭对话框并检查归档列表。')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose()
      }}
    >
      <DialogContent showCloseButton={false} className="rounded-2xl p-5 sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-heading-sm leading-6 font-medium">
            {title(deletion)}
          </DialogTitle>
          <DialogDescription className="break-words">
            {description(deletion)}
            {!!preview?.childThreadIds.length &&
              '及其 ' + preview.childThreadIds.length + ' 条子代理会话'}
            。此操作无法撤销，项目文件将保留。
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            取消
          </Button>
          <Button
            variant="destructive"
            onClick={() => void confirm()}
            disabled={pending || !preview}
          >
            {pending
              ? '正在删除…'
              : !preview && !error
                ? '正在确认范围…'
                : deletion.kind === 'single'
                  ? '删除'
                  : '全部删除'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
