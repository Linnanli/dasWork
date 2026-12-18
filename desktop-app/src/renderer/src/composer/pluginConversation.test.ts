import { describe, it, expect, vi } from 'vitest'
import {
  clearPluginContext,
  pluginContextForThread,
  pluginConversationRequest,
  registerPluginComposer
} from './pluginConversation'
import { createQueuedFollowUpSnapshot } from '../runtime/queuedFollowUpSnapshot'
import { ElectronIpcChatTransport } from '../lib/ElectronIpcChatTransport'
import type { DesktopCodexChatApi } from '../../../shared/codexIpcApi'
import { buildAssistantRenderUnits } from '../lib/assistantRenderUnits'
import { pluginResources } from '../lib/pluginResources'
import { pullRequestUrl } from './pluginReview'
import { ComposerSuggestionStore } from './composerSuggestionController'
import { dispatchComposerSuggestionSelection } from './composerSuggestionSelection'

const base = { threadId: 't', pageId: 'p', source: 'Figma' }
const update = {
  ...base,
  method: 'ui/update-model-context' as const,
  params: { content: [{ type: 'text', text: 'Selection' }] }
}

describe('plugin composer scope', () => {
  it('sends only the active thread context to direct submissions and freezes queued copies', async () => {
    const cleanup = registerPluginComposer('t', { update: vi.fn(), message: vi.fn() })
    try {
      await pluginConversationRequest(update)
      expect(pluginContextForThread('other')).toBeUndefined()
      const frozen = await createQueuedFollowUpSnapshot({
        id: 'id',
        attachments: [],
        text: 'prompt',
        trustedContext: {
          threadId: 't',
          conversationId: 'c',
          hostId: 'local',
          cwd: null,
          workspaceRoots: []
        }
      })
      await pluginConversationRequest({ ...update, params: { structuredContent: { layer: 2 } } })
      expect(frozen.pluginContext).toEqual([{ source: 'Figma', value: 'Selection' }])
      const latest = pluginContextForThread('t')
      expect(latest?.[0].value).toContain('layer')
      const startChatStream = vi
        .fn<DesktopCodexChatApi['startChatStream']>()
        .mockReturnValue('stream-1')
      const takeBrowserReference = vi.fn()
      const transport = new ElectronIpcChatTransport({
        takeBrowserReference,
        chatBridge: { startChatStream, abortChatStream: vi.fn() },
        getActiveConversation: () => ({ threadId: 't', conversationId: 'c' }),
        getSelectedModelId: () => 'model'
      })
      const send = {
        chatId: 'c',
        trigger: 'submit-message' as const,
        messages: [],
        messageId: undefined,
        abortSignal: undefined
      }
      await transport.sendMessages({
        ...send,
        body: { pluginContext: [{ source: 'fake', value: 'fake' }] }
      })
      await transport.sendMessages({ ...send, body: { followUpRequest: {} } })
      await transport.sendMessages({ ...send, trigger: 'regenerate-message' })
      takeBrowserReference.mockClear()
      await pluginConversationRequest({ ...update, pageId: 'another' })
      await transport.sendMessages({ ...send, body: { pluginPageId: 'p' } })
      expect(takeBrowserReference).not.toHaveBeenCalled()
      expect(startChatStream.mock.calls.at(-1)?.[0].body).not.toHaveProperty('pluginPageId')
      clearPluginContext('t', 'another')
      clearPluginContext('t', 'p')
      await transport.sendMessages(send)
      expect(startChatStream.mock.calls.map(([r]) => r.body?.pluginContext)).toEqual([
        latest,
        undefined,
        undefined,
        latest,
        undefined
      ])
    } finally {
      cleanup()
    }
    await expect(pluginConversationRequest(update)).rejects.toThrow('UNAVAILABLE')
  })

  it('rejects role substitution, oversized data, stale pages and foreign targets', async () => {
    const message = vi.fn()
    const cleanup = registerPluginComposer('t', { message, update: vi.fn() })
    try {
      await expect(
        pluginConversationRequest({
          ...update,
          method: 'ui/message',
          params: { ...update.params, role: 'assistant' }
        })
      ).rejects.toThrow('TARGET')
      await expect(
        pluginConversationRequest({
          ...update,
          method: 'ui/message',
          params: { ...update.params, _meta: { 'openai/message': { target: 'new' } } }
        })
      ).rejects.toThrow('TARGET')
      await expect(
        pluginConversationRequest({
          ...update,
          params: { content: [{ type: 'text', text: 'x'.repeat(35000) }] }
        })
      ).rejects.toThrow('LIMIT')
      await expect(
        pluginConversationRequest({ ...update, signal: AbortSignal.abort() })
      ).rejects.toThrow('UNAVAILABLE')
      await expect(pluginConversationRequest({ ...update, threadId: 'other' })).rejects.toThrow(
        'UNAVAILABLE'
      )
      expect(message).not.toHaveBeenCalled()
      expect(pluginContextForThread('t')).toBeUndefined()
    } finally {
      cleanup()
    }
  })

  it('keeps the plugin submenu scoped while typing and replaces only the selected mention', async () => {
    const controller = new ComposerSuggestionStore()
    const initial = {
      open: true,
      trigger: '@',
      source: 'typed-at',
      query: 'fi',
      highlightedId: null,
      range: { start: 4, end: 7 },
      view: { type: 'list' }
    } as const
    const replaceRange = vi.fn()
    const action = {
      replaceRange,
      insertContext: vi.fn(),
      closeSession: vi.fn(),
      openContent: vi.fn(),
      updateSession: controller.updateSession.bind(controller)
    }
    await dispatchComposerSuggestionSelection({
      ...action,
      session: initial,
      item: {
        id: 'docs',
        label: 'Docs',
        kind: 'submenu',
        selection: { type: 'submenu', submenuId: 'plugin-mention:source' }
      }
    })
    expect(replaceRange).toHaveBeenCalledWith({ start: 5, end: 7 }, '')
    controller.openFromEditor({
      trigger: '@',
      source: 'typed-at',
      query: 'budget',
      range: { start: 4, end: 11 }
    })
    const session = controller.getSnapshot()
    if (!session.open) throw Error('expected open')
    expect(session.view).toMatchObject({ type: 'submenu', id: 'plugin-mention:source' })
    await dispatchComposerSuggestionSelection({
      ...action,
      session,
      item: {
        id: 'doc',
        label: 'Doc',
        kind: 'context',
        selection: { type: 'insert-text', value: '[Doc](https://example.org/doc)' }
      }
    })
    expect(replaceRange).toHaveBeenCalledWith(
      { start: 4, end: 11 },
      '[Doc](https://example.org/doc) '
    )
    expect(action.closeSession).toHaveBeenCalledOnce()
  })
})

describe('official plugin results', () => {
  it('recognizes valid resource metadata and falls back to older Figma text only if absent', () => {
    const legacy = {
      type: 'mcpToolCall',
      status: 'completed',
      tool: 'figma_create_new_file',
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              message: 'File "Demo" created successfully.',
              file_url: 'https://figma.com/design/1',
              file_key: '1'
            })
          }
        ]
      }
    }
    expect(pluginResources(legacy)).toEqual([
      { type: 'figma', title: 'Demo', url: 'https://figma.com/design/1' }
    ])
    const activity = (url: string): unknown => ({
      version: 1,
      resources: [{ url, id: '2', title: 'Latest', activities: ['updated'] }]
    })
    const apply = (metadata: unknown): ReturnType<typeof pluginResources> =>
      pluginResources({
        ...legacy,
        result: { ...legacy.result, _meta: { 'openai/resourceActivities': metadata } }
      })
    expect(apply(activity('https://www.figma.com/design/2'))).toMatchObject([
      { type: 'figma', title: 'Latest' }
    ])
    expect(apply(activity('https://token@figma.com/design/2'))).toEqual([])
    expect(apply({})).toEqual([])
    expect(pluginResources({ ...legacy, status: 'failed' })).toEqual([])
  })

  it('shows the completed Figma artifact once even if the final text repeats its link', () => {
    const url = 'https://www.figma.com/design/2'
    const item = {
      type: 'mcpToolCall',
      id: 'call',
      status: 'completed',
      server: 'figma',
      tool: 'create',
      result: {
        _meta: {
          'openai/resourceActivities': {
            version: 1,
            resources: [{ id: '2', title: 'Campaign', activities: ['created'], url }]
          }
        }
      }
    }
    const model = buildAssistantRenderUnits({
      status: { type: 'complete' },
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call',
          toolName: 'mcp:figma/create',
          status: { type: 'complete' },
          result: { item }
        },
        { type: 'text', text: '[Campaign](' + url + ')' }
      ]
    })
    const resources = model.units.find(
      (unit) => unit.type === 'entry' && unit.itemType === 'endResources'
    )
    expect(resources).toMatchObject({
      item: { resources: [{ type: 'figma', title: 'Campaign', url }] }
    })
  })

  it('routes only a valid GitHub PR or its deep link to Code Review', () => {
    const pr = 'https://github.com/org/repo/pull/24'
    expect(pullRequestUrl(pr + '?foo=1#x')).toBe(pr)
    expect(pullRequestUrl('codex://review?pr=' + encodeURIComponent(pr))).toBe(pr)
    for (const rejected of [
      'https://other.org/org/repo/pull/24',
      'https://github.com/org/repo/issues/24',
      pr + '/files',
      'https://evil@github.com/org/repo/pull/24'
    ])
      expect(pullRequestUrl(rejected)).toBeUndefined()
  })
})
