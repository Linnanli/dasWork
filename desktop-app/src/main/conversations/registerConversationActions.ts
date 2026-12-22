import type { IpcMain } from 'electron'
import {
  deleteConversationSchema,
  forkConversationSchema,
  moveConversationsSchema,
  type ConversationMutations
} from '../../shared/conversationActions'

/** Registered only on AccountIpcScope's authorized workbench channels. */
export function registerConversationActions(
  ipc: Pick<IpcMain, 'handle'>,
  actions: ConversationMutations
): void {
  ipc.handle('codex:conversation-actions:move', (_event, payload: unknown) =>
    actions.move(moveConversationsSchema.parse(payload))
  )
  ipc.handle('codex:conversation-actions:fork', (_event, payload: unknown) =>
    actions.fork(forkConversationSchema.parse(payload))
  )
  ipc.handle('codex:conversation-actions:delete', (_event, payload: unknown) =>
    actions.delete(deleteConversationSchema.parse(payload))
  )
}
