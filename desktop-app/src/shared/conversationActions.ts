import { z } from 'zod'

const threadId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
export { threadId as conversationThreadIdSchema }
const confirmation = z.string().uuid().optional()

export const moveConversationsSchema = z
  .object({
    threadIds: z.array(threadId).min(1).max(500),
    projectId: z.string().min(1).max(4096).nullable(),
    confirmation
  })
  .strict()
export const forkConversationSchema = z
  .object({
    threadId,
    requestId: z.string().uuid(),
    destination: z.enum(['local', 'worktree']).optional()
  })
  .strict()
// Archive actions always name a snapshot of threads. Never accept a wildcard or project path.
export const deleteConversationSchema = z.union([
  z.object({ threadId, confirmation }).strict(),
  z.object({ archivedThreadIds: z.array(threadId).min(1).max(10000), confirmation }).strict()
])
export const deletedConversationIdsSchema = z.array(threadId).min(1)

export type MoveConversationsInput = z.infer<typeof moveConversationsSchema>
export type ForkConversationInput = z.infer<typeof forkConversationSchema>
export type DeleteConversationInput = z.infer<typeof deleteConversationSchema>
export type MoveConversationsResult =
  | { status: 'confirmation'; folders: string[]; confirmation: string }
  | { status: 'moved'; threadIds: string[] }
export type DeleteConversationResult =
  | { status: 'confirmation'; childThreadIds: string[]; confirmation: string }
  | { status: 'deleted'; threadIds: string[] }

export interface ConversationMutations {
  move(input: MoveConversationsInput): Promise<MoveConversationsResult>
  fork(input: ForkConversationInput): Promise<{ threadId: string }>
  delete(input: DeleteConversationInput): Promise<DeleteConversationResult>
}

export interface DesktopConversationActions extends ConversationMutations {
  onDeleted(callback: (threadIds: string[]) => void): () => void
}
