import { useAui } from '@assistant-ui/react'
import { PuzzleIcon, XIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { PluginConversationContext } from '../../../shared/pluginConversation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { ConversationFollowUpsController } from '../hooks/useConversationFollowUps'
import type { ConversationChatEntry } from '../runtime/ConversationChatRegistry'
import { createQueuedFollowUpSnapshot } from '../runtime/queuedFollowUpSnapshot'
import { createLocalImageAttachment } from './imageAttachmentAdapter'
import {
  pluginContextForThread,
  registerPluginComposer,
  removePluginContexts,
  type PluginMessage
} from './pluginConversation'

type Props = {
  entry: ConversationChatEntry
  followUps: ConversationFollowUpsController
  workspaceRoots?: readonly string[]
  blocked: boolean
}

type Pending = PluginMessage & {
  accept: () => void
  cancel: () => void
}

function queueRequired({ entry, followUps }: Props): boolean {
  const { status } = entry.controller.getSnapshot()
  return status === 'submitted' || status === 'streaming' || followUps.items.length > 0
}

async function send(props: Props, { text, images, pageId }: PluginMessage): Promise<void> {
  const { entry, followUps, workspaceRoots } = props
  const id = crypto.randomUUID()
  if (!queueRequired(props)) {
    return entry.controller.sendMessageUntilAccepted(
      {
        id,
        role: 'user',
        parts: [
          ...(text ? [{ type: 'text' as const, text }] : []),
          ...images.map(({ label, mediaType, previewUrl }) => ({
            type: 'file' as const,
            filename: label,
            mediaType,
            url: previewUrl
          }))
        ]
      },
      { body: { pluginPageId: pageId } }
    )
  }
  const { threadId, conversationId, projectSelection, cwd } = entry.context
  const snapshot = await createQueuedFollowUpSnapshot({
    pluginPageId: pageId,
    id,
    text,
    attachments: images.map((image) => ({
      ...createLocalImageAttachment(image),
      id: crypto.randomUUID(),
      type: 'image',
      status: { type: 'complete' }
    })),
    trustedContext: {
      threadId,
      conversationId,
      approvalModeKind: entry.approvalModeKind,
      projectSelection,
      cwd: cwd ?? null,
      hostId: projectSelection?.projectKind === 'remote' ? projectSelection.hostId : 'local',
      workspaceRoots: workspaceRoots ? [...workspaceRoots] : cwd ? [cwd] : []
    }
  })
  await followUps.enqueue(snapshot, 'queue')
}

// Only the mounted conversation can receive a page request. The iframe never
// chooses a recipient, reads a draft, or gets permission to send future messages.
export function PluginConversationBridge(props: Props): React.JSX.Element | null {
  const aui = useAui()
  const threadId = props.entry.context.threadId
  const latest = useRef({ props, aui })
  const [pending, setPending] = useState<Pending>()
  const [contexts, setContexts] = useState<PluginConversationContext>([])
  useLayoutEffect(() => {
    latest.current = { props, aui }
  })
  useLayoutEffect(() => {
    if (!threadId) return
    let current: Pending | undefined
    const available = (): boolean => {
      const { entry, blocked } = latest.current.props
      return (
        entry.loaded &&
        !entry.goalEditorActive &&
        !entry.executionRecovery &&
        !blocked &&
        entry.context.threadId === threadId
      )
    }
    const unregister = registerPluginComposer(threadId, {
      update: setContexts,
      async message(message, sendNow, signal) {
        const { images, text } = message
        if (!available() || current) throw Error('PLUGIN_COMPOSER_BUSY')
        if (!sendNow) {
          const composer = latest.current.aui.composer()
          const draft = composer.getState().text
          if (text) composer.setText(draft ? draft + '\n' + text : text)
          for (const image of images) {
            if (signal?.aborted || !available()) throw Error('PLUGIN_CONVERSATION_UNAVAILABLE')
            await composer.addAttachment(createLocalImageAttachment(image))
          }
          return
        }
        return new Promise<void>((resolve, reject) => {
          const finish = (approved: boolean): void => {
            if (!current || current !== request) return
            current = undefined
            signal?.removeEventListener('abort', request.cancel)
            setPending(undefined)
            if (
              !approved ||
              signal?.aborted ||
              !available() ||
              pluginContextForThread(threadId, message.pageId)?.[0] !== message.selected
            ) {
              reject(Error('PLUGIN_MESSAGE_CANCELLED'))
              return
            }
            void send(latest.current.props, message).then(resolve, reject)
          }
          const request: Pending = {
            ...message,
            accept: () => finish(true),
            cancel: () => finish(false)
          }
          current = request
          signal?.addEventListener('abort', request.cancel, { once: true })
          setPending(request)
        })
      }
    })
    return () => {
      unregister()
      current?.cancel()
    }
  }, [threadId])

  if (!threadId || (!contexts.length && !pending)) return null
  return (
    <>
      {contexts.length > 0 && (
        <div className="flex min-w-0 items-start gap-1 rounded-lg bg-muted px-2 py-1 text-xs text-muted-foreground">
          <PuzzleIcon className="mt-1 size-4 shrink-0" />
          <details className="min-w-0 flex-1 py-1">
            <summary className="cursor-pointer truncate">
              随消息发送插件上下文 · {contexts.map((c) => c.source).join('、')}
            </summary>
            {contexts.map(({ source, value }, index) => (
              <p key={index} className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all">
                {source} · {value}
              </p>
            ))}
          </details>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="移除插件上下文"
            onClick={() => removePluginContexts(threadId)}
          >
            <XIcon />
          </Button>
        </div>
      )}
      {pending && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) pending.cancel()
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>插件想向本对话发送消息</DialogTitle>
              <DialogDescription>
                请检查来自{pending.source}的消息内容。已有草稿将保留。
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[40vh] overflow-auto rounded-lg bg-muted p-3 text-sm whitespace-pre-wrap break-all">
              {pending.text}
              {pending.selected && (
                <details className="mt-2 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">本次发送的插件上下文</summary>
                  {pending.selected.value}
                </details>
              )}
              {pending.images.map(({ label, previewUrl }) => (
                <img
                  key={label}
                  src={previewUrl}
                  alt={label}
                  className="my-1 max-h-48 max-w-full rounded object-contain"
                />
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={pending.cancel}>
                取消
              </Button>
              <Button onClick={pending.accept} disabled={props.blocked}>
                {queueRequired(props) ? '加入队列' : '发送'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
