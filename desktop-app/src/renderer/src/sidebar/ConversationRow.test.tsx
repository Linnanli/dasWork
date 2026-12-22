// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import { ConversationRow } from './ConversationRow'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('ConversationRow', () => {
  it.each([
    [{ attention: true, needsInput: true }, '需要输入'],
    [{ attention: true, unread: true, readOverride: false }, '等待审批'],
    [{ problem: 'failed' as const }, '失败'],
    [{ problem: 'reconnecting' as const }, '正在重连']
  ] as const)('announces %o even before the live store is attached', (state, label) => {
    const container = document.createElement('div')
    const root = createRoot(container)
    act(() => {
      root.render(
        <ConversationRow
          conversation={{ id: 'thread', title: '会话', ...state }}
          nativeBackdrop={false}
          onOpenConversation={vi.fn()}
        />
      )
    })
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('会话，' + label)
    act(() => root.unmount())
  })

  it('combines running, unread, attention, and active state accessibly', () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const onOpen = vi.fn()
    act(() => {
      root.render(
        <ConversationRow
          conversation={{
            id: 'thread-a',
            title: 'Conversation A',
            active: true,
            attention: true,
            running: true,
            unread: true
          }}
          nativeBackdrop={false}
          onOpenConversation={onOpen}
        />
      )
    })

    const row = container.querySelector('button')
    expect(row?.getAttribute('aria-current')).toBe('page')
    expect(row?.getAttribute('aria-label')).toBe('Conversation A，运行中，未读，等待审批')
    expect(row?.className).toContain('w-full')
    expect(row?.textContent).toContain('Conversation A')
    expect(row?.querySelector('span')?.className).toContain('w-full')
    expect(row?.querySelector('span')?.className).toContain('truncate')
    expect(row?.querySelector('.lucide-loader')).not.toBeNull()

    act(() => row?.click())
    expect(onOpen).toHaveBeenCalledOnce()
    act(() => root.unmount())
  })
})
