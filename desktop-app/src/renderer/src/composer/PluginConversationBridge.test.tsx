// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PluginConversationBridge } from './PluginConversationBridge'
import { hasPluginComposer, pluginConversationRequest } from './pluginConversation'
import type { ConversationChatEntry } from '../runtime/ConversationChatRegistry'
import type { ConversationFollowUpsController } from '../hooks/useConversationFollowUps'
import { PluginRecommendations } from '../components/render-units/PluginRecommendations'
import { PluginPageContext, type PageContext } from '../components/plugin-pages/useOpenPluginPage'
import type { AssistantRenderUnit } from '../lib/assistantRenderUnits'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const composer = vi.hoisted(() => ({
  getState: vi.fn(() => ({ text: '已有草稿' })),
  setText: vi.fn()
}))
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ composer: () => composer }) }))
const enqueue = vi.fn().mockResolvedValue(undefined)
const send = vi.fn().mockResolvedValue(undefined)
const context = { threadId: 'thread', conversationId: 'conversation', cwd: '/workspace' }
const request = {
  method: 'ui/message',
  threadId: 'thread',
  pageId: 'page',
  params: { role: 'user', content: [{ type: 'text', text: '请继续' }] }
} as const
let root: Root
let node: HTMLDivElement
let status = 'ready'

function render(extra?: React.ReactNode): void {
  const entry = {
    loaded: true,
    context,
    controller: { getSnapshot: () => ({ status }), sendMessageUntilAccepted: send }
  } as unknown as ConversationChatEntry
  const followUps = { items: [], enqueue } as unknown as ConversationFollowUpsController
  root.render(
    <>
      <PluginConversationBridge entry={entry} followUps={followUps} blocked={false} />
      {extra}
    </>
  )
}

function click(label: string): void {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label)
  if (!button) throw Error('Missing button ' + label)
  button.click()
}

beforeEach(() => {
  status = 'ready'
  node = document.createElement('div')
  document.body.appendChild(node)
  root = createRoot(node)
  act(() => render())
})

afterEach(() => {
  act(() => root.unmount())
  node.remove()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('plugin page follow-ups', () => {
  it('preserves a user draft and confirms each new send before dispatch', async () => {
    await act(async () => {
      await pluginConversationRequest({
        ...request,
        params: { ...request.params, _meta: { 'openai/message': { send: false } } }
      })
    })
    expect(composer.setText).toHaveBeenCalledWith('已有草稿\n请继续')
    let pending!: Promise<unknown>
    act(() => {
      pending = pluginConversationRequest(request)
    })
    expect(send).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('请继续')
    await act(async () => {
      click('发送')
      await pending
    })
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ parts: [{ type: 'text', text: '请继续' }] }),
      { body: { pluginPageId: 'page' } }
    )
    expect(composer.setText).toHaveBeenCalledOnce()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('previews an inline image before user approval and refuses executable image payloads', async () => {
    const image = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }
    const post = (mimeType: string): Promise<unknown> =>
      pluginConversationRequest({ ...request, params: { content: [{ ...image, mimeType }] } })
    await expect(post('image/svg+xml')).rejects.toThrow('UNSUPPORTED_CONTENT')
    let pending!: Promise<unknown>
    act(() => {
      pending = post('image/png')
    })
    expect(document.querySelector('img')?.src).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(send).not.toHaveBeenCalled()
    await act(async () => {
      click('发送')
      await pending
    })
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        parts: [expect.objectContaining({ type: 'file', mediaType: 'image/png' })]
      }),
      { body: { pluginPageId: 'page' } }
    )
  })

  it('queues the confirmed message during an active turn', async () => {
    status = 'streaming'
    let pending!: Promise<unknown>
    act(() => {
      pending = pluginConversationRequest(request)
    })
    await act(async () => {
      click('加入队列')
      await pending
    })
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ text: '请继续', trustedContext: expect.objectContaining(context) }),
      'queue'
    )
    expect(send).not.toHaveBeenCalled()
  })

  it('cancels on page abort and unregisters on conversation change', async () => {
    const controller = new AbortController()
    let pending!: Promise<unknown>
    act(() => {
      pending = pluginConversationRequest({ ...request, signal: controller.signal })
    })
    act(() => controller.abort())
    await expect(pending).rejects.toThrow('CANCELLED')
    expect(document.querySelector('[role=dialog]')).toBeNull()
    act(() => {
      pending = pluginConversationRequest(request)
    })
    act(() => root.render(null))
    await expect(pending).rejects.toThrow('CANCELLED')
    expect(hasPluginComposer('thread')).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('continues only after catalog verification and skips installation when declined', async () => {
    const marketplaceId = 'openai-curated-remote'
    const plugin = { id: 'docs@official', marketplaceId, enabled: true, canInstall: true }
    const detail = { plugin: { ...plugin, installed: false }, mcpServers: [], apps: [] }
    const getPluginDetail = vi
      .fn()
      .mockResolvedValueOnce({ status: 'ready', detail })
      .mockResolvedValueOnce({
        status: 'ready',
        detail: { ...detail, plugin: { ...plugin, installed: true, enabled: false } }
      })
    const installPlugin = vi.fn().mockResolvedValue({ status: 'applied' })
    const recommendations = vi
      .fn()
      .mockResolvedValue([{ title: 'Docs', pluginId: 'remote-id', marketplaceId }])
    vi.stubGlobal('desktopApp', {
      plugins: { getPluginDetail, installPlugin },
      pluginPages: { recommendations }
    })
    const unit = {
      type: 'entry',
      item: { status: 'completed' },
      mcpSource: {
        server: 'codex_apps',
        appKey: 'connector_openai_plugin_management',
        callIds: ['native-origin']
      }
    } as unknown as AssistantRenderUnit
    await act(async () =>
      render(
        <PluginPageContext.Provider value={{ threadId: 'thread' } as PageContext}>
          <PluginRecommendations unit={unit} />
        </PluginPageContext.Provider>
      )
    )
    expect(recommendations).toHaveBeenCalledWith({ threadId: 'thread', callId: 'native-origin' })
    await act(async () => click('安装并继续'))
    expect(installPlugin).toHaveBeenCalledWith(
      expect.objectContaining({ plugin: { id: plugin.id, marketplaceId } })
    )
    expect(getPluginDetail).toHaveBeenCalledTimes(2)
    expect(node.textContent).toContain('请在插件中心检查插件是否已启用')
    expect(send).not.toHaveBeenCalled()
    await act(async () => click('跳过'))
    await act(async () => click('发送'))
    expect(send).toHaveBeenCalledOnce()
    expect(installPlugin).toHaveBeenCalledOnce()
  })
})
