import type { CodexHistoryJsonRpcClientLike } from './history-client'
import type { ThreadSearchParams } from './protocol/app-server-protocol/v2/ThreadSearchParams'
import type { ThreadSearchResponse } from './protocol/app-server-protocol/v2/ThreadSearchResponse'
import { stripUndefined } from './utils/object'

export interface CodexTaskSearchResult {
  threadId: string
  name?: string
  preview?: string
  snippet?: string
  cwd?: string
  updatedAt: string
  branch?: string
  source: unknown
  threadSource?: string
  parentThreadId?: string
  archived: boolean
}

export async function searchThreadPage(
  client: Pick<CodexHistoryJsonRpcClientLike, 'request'>,
  params: { query: string; limit?: number; cursor?: string }
): Promise<{ data: CodexTaskSearchResult[]; nextCursor: string | null }> {
  const response = await client.request<ThreadSearchResponse>('thread/search', {
    searchTerm: params.query,
    limit: params.limit ?? 50,
    sortKey: 'updated_at',
    sortDirection: 'desc',
    archived: false,
    ...(params.cursor ? { cursor: params.cursor } : {})
  } satisfies ThreadSearchParams)
  return {
    data: response.data.map(({ thread, snippet }) =>
      stripUndefined({
        threadId: thread.id,
        name: thread.name ?? undefined,
        preview: thread.preview || undefined,
        snippet: snippet || undefined,
        cwd: thread.cwd || undefined,
        updatedAt: new Date(thread.updatedAt * 1000).toISOString(),
        branch: thread.gitInfo?.branch ?? undefined,
        source: thread.source,
        threadSource: thread.threadSource ?? undefined,
        parentThreadId: thread.parentThreadId ?? undefined,
        archived: false
      })
    ),
    nextCursor: response.nextCursor
  }
}
