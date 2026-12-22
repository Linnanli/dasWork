// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SidebarConversationSearchResult } from '../../../shared/codexIpcApi'
import { SettingsPage, type SettingsSection } from '@/settings/SettingsPage'
import { ConversationSearchDialog } from './ConversationSearchDialog'
import type { ConversationStateController } from './useConversationState'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root: Root
const api = {
  searchConversations:
    vi.fn<(input: { query: string }) => Promise<SidebarConversationSearchResult>>(),
  getArchivedConversations: vi.fn(),
  openConversation: vi.fn()
}
const open = vi.fn(async () => undefined)
const restore = vi.fn(async () => undefined)
const props = {
  open: true,
  onOpenChange: vi.fn(),
  projectState: null,
  conversationState: {
    state: {
      loaded: true,
      conversations: [
        { id: 'one', title: '当前对话' },
        { id: 'two', title: '置顶对话' }
      ]
    },
    openConversation: open,
    unarchiveConversation: restore
  } as unknown as ConversationStateController
}
function Settings({
  conversationState = props.conversationState,
  initial = 'archive'
}: {
  conversationState?: ConversationStateController
  initial?: SettingsSection
}): React.JSX.Element {
  const [section, setSection] = useState(initial)
  return (
    <SettingsPage
      section={section}
      onSelect={setSection}
      browser={{ error: '', manage: vi.fn(), setSettings: vi.fn() }}
      projectState={null}
      conversationState={conversationState}
      onReturn={vi.fn()}
      onNavigate={vi.fn()}
      onViewConversation={vi.fn()}
    />
  )
}

function input(): HTMLInputElement {
  return document.querySelector('input')!
}
async function type(value: string): Promise<void> {
  await act(async () => {
    const element = input()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function press(key: string, options: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    input().dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...options })
    )
  })
}
async function click(label: string): Promise<void> {
  const button = [...document.querySelectorAll('button')]
    .reverse()
    .find((node) => node.textContent?.startsWith(label))
  expect(button).toBeTruthy()
  await act(async () => button!.click())
}
async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  vi.stubGlobal('desktopApp', { environment: { platform: 'darwin' }, conversations: api })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }))
  HTMLElement.prototype.scrollIntoView = vi.fn()
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('sidebar dialogs', () => {
  it('focuses search and supports keyboard selection while protecting IME composition', async () => {
    await act(async () =>
      root.render(<ConversationSearchDialog {...props} pinnedConversationIds={['two']} />)
    )
    expect(document.activeElement).toBe(input())
    expect(document.querySelector('[cmdk-item]')?.textContent).toContain('置顶对话')
    await press('Enter', { isComposing: true })
    expect(open).not.toHaveBeenCalled()
    await press('End')
    await press('Home')
    await press('ArrowDown')
    await press('Enter')
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ conversationId: 'one' })
    expect(props.onOpenChange).toHaveBeenCalledWith(false)
    expect(api.searchConversations).not.toHaveBeenCalled()
  })

  it('searches after 200ms, rejects old responses, merges body hits and opens a numeric shortcut once', async () => {
    let finish!: (result: SidebarConversationSearchResult) => void
    api.searchConversations.mockImplementation(async ({ query }) => {
      if (query === '旧')
        return new Promise((resolve) => {
          finish = resolve
        })
      return { matches: [{ conversationId: 'one', snippet: '新词出现在历史消息' }], failedCount: 1 }
    })
    await act(async () => root.render(<ConversationSearchDialog {...props} />))
    await type('旧')
    await tick(199)
    expect(api.searchConversations).not.toHaveBeenCalled()
    await tick(1)
    expect(api.searchConversations).toHaveBeenCalledWith({ query: '旧' })
    await type('新')
    expect(api.searchConversations).toHaveBeenCalledWith({ query: '' })
    await tick(200)
    await act(async () =>
      finish({ matches: [{ conversationId: 'two', snippet: '过期' }], failedCount: 0 })
    )
    expect(document.body.textContent).toContain('新词出现在历史消息')
    expect(document.querySelector('mark')?.textContent).toBe('新')
    expect(document.body.textContent).toContain('搜索失败')
    expect(document.body.textContent).not.toContain('过期')
    await press('1', { metaKey: true })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ conversationId: 'one' })
  })

  it('highlights repeated literal text in titles and snippets, including punctuation', async () => {
    api.searchConversations.mockResolvedValueOnce({
      matches: [{ conversationId: 'one', snippet: '[A]+ [a]+' }],
      failedCount: 0
    })
    const conversationState = {
      ...props.conversationState,
      state: {
        ...props.conversationState.state,
        conversations: [{ id: 'one', title: '版本 [A]+' }]
      }
    }
    await act(async () =>
      root.render(<ConversationSearchDialog {...props} conversationState={conversationState} />)
    )
    await type('[a]+')
    await tick(200)
    expect([...document.querySelectorAll('mark')].map((n) => n.textContent)).toEqual([
      '[A]+',
      '[A]+',
      '[a]+'
    ])
  })
  it('refreshes results on live history updates and drops deleted or archived threads', async () => {
    api.searchConversations
      .mockResolvedValueOnce({ matches: [], failedCount: 0 })
      .mockResolvedValue({
        matches: [{ conversationId: 'one', snippet: '另一窗口的新消息' }],
        failedCount: 0
      })
    await act(async () => root.render(<ConversationSearchDialog {...props} />))
    await type('消息')
    await tick(200)
    expect(document.body.textContent).toContain('未找到')
    const live = {
      ...props.conversationState,
      state: {
        ...props.conversationState.state,
        conversations: [{ id: 'one', title: '当前对话', updatedAt: '2026-12-21T00:00:00Z' }]
      }
    }
    await act(async () =>
      root.render(<ConversationSearchDialog {...props} conversationState={live} />)
    )
    await tick(200)
    expect(document.body.textContent).toContain('另一窗口的新消息')
    const deleted = { ...live, state: { ...live.state, conversations: [] } }
    await act(async () =>
      root.render(<ConversationSearchDialog {...props} conversationState={deleted} />)
    )
    await tick(200)
    expect(document.body.textContent).not.toContain('另一窗口的新消息')
  })

  it('keeps local candidates on a failed body search and supports retry', async () => {
    api.searchConversations
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue({ matches: [], failedCount: 0 })
    await act(async () => root.render(<ConversationSearchDialog {...props} />))
    await type('当前')
    expect(document.querySelector('[cmdk-item]')?.textContent).toContain('当前对话')
    await tick(200)
    expect(document.body.textContent).toContain('消息搜索失败')
    await click('重试')
    await tick(200)
    expect(document.body.textContent).not.toContain('失败')
    expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(1)
  })

  it('does not dispatch cleared terms and cancels pending reads on clear and account remount', async () => {
    const old = Promise.withResolvers<SidebarConversationSearchResult>()
    const cleared = Promise.withResolvers<SidebarConversationSearchResult>()
    api.searchConversations.mockImplementation(async ({ query }) => {
      if (query === '清空') return cleared.promise
      if (query === '旧账号') return old.promise
      return { matches: [], failedCount: 0 }
    })
    await act(async () => root.render(<ConversationSearchDialog key="old" {...props} />))
    await type('不派发')
    await tick(199)
    await type('')
    await tick(200)
    expect(api.searchConversations).not.toHaveBeenCalled()
    await type('清空')
    await tick(200)
    await type('')
    expect(api.searchConversations).toHaveBeenLastCalledWith({ query: '' })
    await act(async () =>
      cleared.resolve({
        matches: [{ conversationId: 'one', snippet: '已经清空的正文' }],
        failedCount: 0
      })
    )
    expect(document.body.textContent).not.toContain('已经清空的正文')
    await type('旧账号')
    await tick(200)
    await act(async () => root.render(<ConversationSearchDialog key="new" {...props} />))
    expect(api.searchConversations.mock.calls.map(([request]) => request.query)).toEqual([
      '清空',
      '',
      '旧账号',
      ''
    ])
    expect(input().value).toBe('')
    await act(async () =>
      old.resolve({
        matches: [{ conversationId: 'one', snippet: '旧账号的正文' }],
        failedCount: 0
      })
    )
    expect(document.body.textContent).not.toContain('旧账号的正文')
  })

  it('keeps healthy body hits selectable while retrying a partial scan', async () => {
    const first = { conversationId: 'one', snippet: '可用正文' }
    api.searchConversations
      .mockResolvedValueOnce({ matches: [first], failedCount: 1 })
      .mockResolvedValueOnce({
        matches: [first, { conversationId: 'two', snippet: '恢复的正文' }],
        failedCount: 0
      })
    await act(async () => root.render(<ConversationSearchDialog {...props} />))
    await type('正文')
    await tick(200)
    expect(document.body.textContent).toContain('可用正文')
    expect(document.body.textContent).toContain('搜索失败')
    await click('重试')
    expect(document.body.textContent).toContain('可用正文')
    expect(document.body.textContent).toContain('正在搜索')
    await tick(200)
    expect(document.body.textContent).toContain('恢复的正文')
    expect(document.body.textContent).not.toContain('搜索失败')
    await press('1', { metaKey: true })
    expect(open).toHaveBeenCalledWith({ conversationId: 'one' })
  })

  it('refreshes missing sidebar metadata on retry without admitting a foreign body hit', async () => {
    const refresh = vi.fn(async () => undefined)
    const state = props.conversationState.state
    const partial = { ...state, conversations: state.conversations.slice(0, 1), error: '不可用' }
    const render = async (next: typeof state): Promise<void> => {
      await act(async () =>
        root.render(
          <ConversationSearchDialog
            {...props}
            conversationState={{ ...props.conversationState, state: next, refresh }}
          />
        )
      )
    }
    api.searchConversations.mockResolvedValue({
      matches: [
        { conversationId: 'two', snippet: '恢复的正文' },
        { conversationId: 'foreign', snippet: '其他账号的正文' }
      ],
      failedCount: 0
    })
    await render(partial)
    await type('正文')
    await tick(200)
    expect(document.body.textContent).toContain('暂时无法加载')
    expect(document.body.textContent).not.toContain('恢复的正文')
    await click('重试')
    expect(refresh).toHaveBeenCalledOnce()
    await render(state)
    await tick(200)
    expect(document.body.textContent).toContain('恢复的正文')
    expect(document.body.textContent).not.toContain('其他账号的正文')
  })

  it('loads the archive only from settings and keeps history read-only until restore succeeds', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({
      id: 'id-' + i,
      title: '已归档' + i,
      archived: true,
      source: 'appServer'
    }))
    api.getArchivedConversations.mockResolvedValue({ conversations: rows })
    api.openConversation.mockResolvedValue({
      threadId: 'id-20',
      archived: true,
      messages: [{ id: 'message', role: 'user', parts: [{ type: 'text', text: '旧消息' }] }]
    })
    await act(async () => root.render(<Settings initial="browser" />))
    expect(api.getArchivedConversations).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('数据与隐私')
    await type('已归档的会话')
    expect(document.querySelector('nav')?.textContent).not.toContain('浏览器')
    await click('已归档的聊天')
    expect(document.querySelector('nav [aria-current]')?.textContent).toBe('已归档的聊天')
    expect(document.body.textContent).toContain('21 个聊天')
    await click('已归档20')
    expect(api.openConversation).toHaveBeenCalledWith({ conversationId: 'id-20', readOnly: true })
    expect(open).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('旧消息')
    restore.mockRejectedValueOnce(new Error('failed'))
    await click('取消归档')
    expect(document.body.textContent).toContain('旧消息')
    await click('取消归档')
    expect(document.body.textContent).not.toContain('旧消息')
    expect(document.body.textContent).not.toContain('已归档20')
  })

  it('keeps available archives visible during a partial failure and retries the list', async () => {
    const row = { id: 'available', title: '可以查看', archived: true }
    api.getArchivedConversations
      .mockResolvedValueOnce({ conversations: [row], error: '有 1 个会话暂时无法加载' })
      .mockResolvedValueOnce({
        conversations: [row, { ...row, id: 'recovered', title: '重新出现' }]
      })
    await act(async () => root.render(<Settings />))
    expect(document.body.textContent).toContain('可以查看')
    expect(document.querySelector('[role=alert]')?.textContent).toContain('暂时无法加载')
    await click('重试')
    expect(document.querySelector('[role=alert]')).toBeNull()
    expect(document.body.textContent).toContain('可以查看')
    expect(document.body.textContent).toContain('重新出现')
  })

  it('drops a thread restored elsewhere without rescanning the archive until another archive change', async () => {
    const row = { id: 'older', title: '另一个窗口的会话', archived: true }
    api.getArchivedConversations.mockResolvedValue({ conversations: [row] })
    const state = props.conversationState.state
    const render = async (next: typeof state): Promise<void> => {
      await act(async () =>
        root.render(<Settings conversationState={{ ...props.conversationState, state: next }} />)
      )
    }
    await render({ ...state, revision: 1 })
    expect(document.body.textContent).toContain(row.title)
    await render({ ...state, revision: 2, conversations: [{ ...row, archived: false }] })
    expect(document.body.textContent).not.toContain(row.title)
    expect(api.getArchivedConversations).toHaveBeenCalledTimes(1)
    await render({ ...state, revision: 3, archiveReloadRevision: 3 })
    expect(document.body.textContent).toContain(row.title)
    expect(api.getArchivedConversations).toHaveBeenCalledTimes(2)
  })
})
