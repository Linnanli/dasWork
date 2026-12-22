// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { SidebarConversationListState, SidebarPreferences } from '../../../shared/codexIpcApi'
import { useConversationState, type ConversationStateController } from './useConversationState'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

it('keeps the newest broadcast when initial reads or operation replies arrive later', async () => {
  const root = createRoot(document.createElement('div'))
  let state!: ConversationStateController
  let publish!: (state: SidebarConversationListState) => void
  let publishPreferences!: (prefs: SidebarPreferences) => void
  let load!: (state: SidebarConversationListState) => void
  const old: SidebarConversationListState = {
    revision: 1,
    loaded: true,
    conversations: [],
    archivedConversationIds: []
  }
  const current: SidebarConversationListState = {
    ...old,
    revision: 2,
    conversations: [{ id: 'current', title: 'Current' }]
  }
  const preferences: SidebarPreferences = {
    organizeMode: 'project',
    sortKey: 'updated_at',
    collapsedGroupIds: [],
    collapsedSectionIds: []
  }
  const unsubscribe = vi.fn()
  const sync = vi.fn()
  const api = {
    onConversationListChange: (callback: typeof publish) => {
      publish = callback
      return unsubscribe
    },
    onPreferencesChange: (callback: typeof publishPreferences) => {
      publishPreferences = callback
      return unsubscribe
    },
    getConversationList: () =>
      new Promise<SidebarConversationListState>((resolve) => {
        load = resolve
      }),
    getPreferences: () => Promise.resolve(preferences),
    refreshConversationList: vi.fn(),
    archiveConversations: vi
      .fn()
      .mockResolvedValue({ state: old, results: [{ conversationId: 'previous', success: true }] })
  }
  function Test(): null {
    state = useConversationState({ openConversation: vi.fn(), syncConversationMetadata: sync })
    return null
  }
  vi.stubGlobal('desktopApp', { conversations: api })
  try {
    await act(async () => root.render(<Test />))
    await act(async () => {
      publish(current)
      publishPreferences({ ...preferences, pinned: ['chat:current'] })
    })
    await act(async () => load(old))
    await act(async () => {
      const results = await state.archiveConversations(['previous'])
      expect(results).toEqual([{ conversationId: 'previous', success: true }])
    })
    await act(async () => publish({ ...current, conversations: [...current.conversations] }))
    expect(state.state).toBe(current)
    expect(state.preferences.pinned).toEqual(['chat:current'])
    expect(sync).toHaveBeenCalledTimes(2)
    expect(api.refreshConversationList).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
  expect(unsubscribe).toHaveBeenCalledTimes(2)
})
