import { useCallback, useEffect, useMemo, useState } from 'react'

import type {
  SidebarBatchArchiveResult,
  SidebarConversationActionPayload,
  SidebarConversationListState,
  SidebarConversationRenamePayload,
  SidebarPreferences,
  SidebarPreferencesPatch
} from '../../../shared/codexIpcApi'

const initialConversationState: SidebarConversationListState = {
  conversations: [],
  archivedConversationIds: [],
  loaded: false
}

const defaultPreferences: SidebarPreferences = {
  organizeMode: 'project',
  sortKey: 'updated_at',
  collapsedSectionIds: [],
  collapsedGroupIds: []
}

export type ConversationStateController = {
  state: SidebarConversationListState
  preferences: SidebarPreferences
  refresh: () => Promise<void>
  openConversation: (input: SidebarConversationActionPayload) => Promise<void>
  archiveConversation: (input: SidebarConversationActionPayload) => Promise<void>
  archiveConversations: (conversationIds: string[]) => Promise<SidebarBatchArchiveResult['results']>
  unarchiveConversation: (input: SidebarConversationActionPayload) => Promise<void>
  renameConversation: (input: SidebarConversationRenamePayload) => Promise<void>
  interruptConversation: (input: SidebarConversationActionPayload) => Promise<void>
  setPreferences: (input: SidebarPreferencesPatch) => Promise<void>
}

export function useConversationState({
  openConversation: openConversationInRuntime,
  syncConversationMetadata
}: {
  openConversation: (input: SidebarConversationActionPayload) => Promise<void>
  syncConversationMetadata?: (conversations: SidebarConversationListState['conversations']) => void
}): ConversationStateController {
  const [state, setState] = useState<SidebarConversationListState>(initialConversationState)
  const [preferences, setPreferencesState] = useState<SidebarPreferences>(defaultPreferences)

  const applyState = useCallback((next: SidebarConversationListState) => {
    setState((current) =>
      next.revision !== undefined &&
      current.revision !== undefined &&
      current.revision >= next.revision
        ? current
        : next
    )
  }, [])

  useEffect(() => {
    let cancelled = false
    let preferencesChanged = false
    const removeListener = window.desktopApp.conversations.onConversationListChange(applyState)
    const removePreferences = window.desktopApp.conversations.onPreferencesChange?.((next) => {
      preferencesChanged = true
      setPreferencesState(next)
    })
    void Promise.all([
      window.desktopApp.conversations.getConversationList(),
      window.desktopApp.conversations.getPreferences()
    ]).then(([nextState, nextPreferences]) => {
      if (cancelled) return
      applyState(nextState)
      if (!preferencesChanged) setPreferencesState(nextPreferences)
    })
    return () => {
      cancelled = true
      removeListener()
      removePreferences?.()
    }
  }, [applyState])

  useEffect(() => {
    syncConversationMetadata?.(state.conversations)
  }, [state.conversations, syncConversationMetadata])

  const refresh = useCallback(async () => {
    applyState(await window.desktopApp.conversations.refreshConversationList())
  }, [applyState])

  const openConversation = useCallback(
    async (input: SidebarConversationActionPayload) => {
      await openConversationInRuntime(input)
    },
    [openConversationInRuntime]
  )

  const archiveConversation = useCallback(
    async (input: SidebarConversationActionPayload) => {
      applyState(await window.desktopApp.conversations.archiveConversation(input))
    },
    [applyState]
  )

  const archiveConversations = useCallback(
    async (conversationIds: string[]) => {
      if (!conversationIds.length) return []
      const result = await window.desktopApp.conversations.archiveConversations({ conversationIds })
      applyState(result.state)
      return result.results
    },
    [applyState]
  )

  const unarchiveConversation = useCallback(
    async (input: SidebarConversationActionPayload) => {
      const next = await window.desktopApp.conversations.unarchiveConversation(input)
      applyState(next)
      if (
        !next.conversations.some(
          (chat) => chat.id === input.conversationId || chat.threadId === input.conversationId
        )
      ) {
        throw new Error('未能确认会话已恢复，请刷新后重试')
      }
    },
    [applyState]
  )

  const renameConversation = useCallback(
    async (input: SidebarConversationRenamePayload) => {
      applyState(await window.desktopApp.conversations.renameConversation(input))
    },
    [applyState]
  )

  const interruptConversation = useCallback(async (input: SidebarConversationActionPayload) => {
    await window.desktopApp.conversations.interruptConversation(input)
  }, [])

  const setPreferences = useCallback(async (input: SidebarPreferencesPatch) => {
    const api = window.desktopApp.conversations
    const saved = await api.setPreferences(input)
    // The current window also receives the ordered account broadcast. An older
    // invoke response must not roll back changes from a sibling window.
    if (!api.onPreferencesChange) setPreferencesState(saved)
  }, [])

  return useMemo(
    () => ({
      state,
      preferences,
      refresh,
      openConversation,
      archiveConversation,
      archiveConversations,
      unarchiveConversation,
      renameConversation,
      interruptConversation,
      setPreferences
    }),
    [
      archiveConversation,
      archiveConversations,
      interruptConversation,
      openConversation,
      preferences,
      refresh,
      renameConversation,
      setPreferences,
      state,
      unarchiveConversation
    ]
  )
}
