import { parseChatImageDataUrl } from '../../../shared/chatImageApi'
import { FOLLOW_UP_QUEUE_MAX_ASSET_BYTES_PER_ITEM } from '../../../shared/codexFollowUpApi'
import {
  pluginConversationContextSchema,
  type PluginConversationContext
} from '../../../shared/pluginConversation'

export type PluginMessage = {
  pageId: string
  selected?: PluginConversationContext[number]
  text: string
  source: string
  images: Array<{ label: string; mediaType: string; previewUrl: string }>
}

type PluginComposer = {
  update: (values: PluginConversationContext) => void
  message: (message: PluginMessage, send: boolean, signal?: AbortSignal) => Promise<void>
}
type Conversation = PluginComposer & { contexts: Map<string, PluginConversationContext[number]> }
const composers = new Map<string, Conversation>()

export function registerPluginComposer(threadId: string, composer: PluginComposer): () => void {
  const owner: Conversation = { ...composer, contexts: new Map() }
  composers.set(threadId, owner)
  return () => {
    if (composers.get(threadId) === owner) composers.delete(threadId)
  }
}

export function hasPluginComposer(threadId: string): boolean {
  return composers.has(threadId)
}

export function pluginContextForThread(
  threadId?: string,
  pageId?: string
): PluginConversationContext | undefined {
  const contexts = threadId ? composers.get(threadId)?.contexts : undefined
  if (pageId) {
    const selected = contexts?.get(pageId)
    return selected ? [selected] : undefined
  }
  return contexts && contexts.size ? [...contexts.values()] : undefined
}

export function clearPluginContext(threadId: string, pageId: string): void {
  const owner = composers.get(threadId)
  if (owner?.contexts.delete(pageId)) owner.update([...owner.contexts.values()])
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function contentText(content: unknown, images?: PluginMessage['images']): string {
  let total = 0
  if (!Array.isArray(content)) throw Error('PLUGIN_INVALID_CONTENT')
  return content
    .map((part) => {
      const item = record(part)
      if (item.type === 'text' && typeof item.text === 'string') return item.text
      if (
        images &&
        item.type === 'image' &&
        typeof item.mimeType === 'string' &&
        typeof item.data === 'string'
      ) {
        total += item.data.length
        const mediaType = item.mimeType.toLowerCase()
        if (
          !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mediaType) ||
          images.length >= 10 ||
          total > Math.ceil(FOLLOW_UP_QUEUE_MAX_ASSET_BYTES_PER_ITEM / 3) * 4
        )
          throw Error('PLUGIN_UNSUPPORTED_CONTENT')
        const previewUrl = 'data:' + mediaType + ';base64,' + item.data
        if (!parseChatImageDataUrl(previewUrl)) throw Error('PLUGIN_INVALID_CONTENT')
        images.push({
          label: 'image-' + (images.length + 1) + '.' + mediaType.slice(6),
          mediaType,
          previewUrl
        })
        return ''
      }
      if (item.type === 'resource' && typeof record(item.resource).text === 'string')
        return record(item.resource).text
      if (item.type === 'resource_link' && typeof item.uri === 'string') {
        const url = URL.parse(item.uri)
        if (url && !url.username && !url.password && ['http:', 'https:'].includes(url.protocol))
          return url.href
      }
      throw Error('PLUGIN_UNSUPPORTED_CONTENT')
    })
    .join('\n')
    .trim()
}

export async function pluginConversationRequest(input: {
  threadId: string
  pageId: string
  source?: string
  method: 'ui/message' | 'ui/update-model-context'
  params: unknown
  signal?: AbortSignal
}): Promise<Record<string, unknown>> {
  const { threadId, pageId, signal } = input
  const owner = composers.get(threadId)
  if (!owner || signal?.aborted) throw Error('PLUGIN_CONVERSATION_UNAVAILABLE')
  const params = record(input.params)
  if (input.method === 'ui/message') {
    const options = record(record(params._meta)['openai/message'])
    if (
      (params.role !== undefined && params.role !== 'user') ||
      (options.target !== undefined && options.target !== 'active') ||
      (options.send !== undefined && typeof options.send !== 'boolean')
    )
      throw Error('PLUGIN_MESSAGE_TARGET_UNAVAILABLE')
    const images: PluginMessage['images'] = []
    const text = contentText(params.content, images)
    if ((!text && !images.length) || text.length > 32768) throw Error('PLUGIN_INVALID_CONTENT')
    const selected = owner.contexts.get(pageId)
    await owner.message(
      { pageId, selected, text, images, source: input.source?.trim() || '插件页面' },
      options.send !== false,
      signal
    )
    if (
      options.send !== false &&
      owner === composers.get(threadId) &&
      owner.contexts.get(pageId) === selected
    )
      clearPluginContext(threadId, pageId)
  } else {
    const text = contentText(params.content ?? [])
    const value =
      params.structuredContent == null
        ? text
        : JSON.stringify({ text, structuredContent: params.structuredContent })
    if (!value) clearPluginContext(threadId, pageId)
    else {
      const next = new Map(owner.contexts)
      next.set(pageId, { source: input.source?.trim() || '插件页面', value })
      const parsed = pluginConversationContextSchema.safeParse([...next.values()], {
        jitless: true
      })
      if (!parsed.success) throw Error('PLUGIN_MODEL_CONTEXT_LIMIT')
      owner.contexts = next
      owner.update(parsed.data)
    }
  }
  return {}
}

export function removePluginContexts(threadId: string): void {
  const owner = composers.get(threadId)
  owner?.contexts.clear()
  owner?.update([])
}
