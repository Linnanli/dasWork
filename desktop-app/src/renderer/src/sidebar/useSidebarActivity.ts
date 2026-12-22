import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SidebarViewModel } from './sidebarTypes'
import type { ConversationStateController } from './useConversationState'
import { run } from './sidebarMenuActions'
import {
  activityDefaults,
  activityCandidate,
  activityPageSize,
  openActivity,
  reconcileActivity,
  type ActivityView
} from './activityModel'

export function useSidebarActivity(
  { chronologicalChats: chats, preferences }: SidebarViewModel,
  save: ConversationStateController['setPreferences']
): {
  view?: ActivityView
  needsAttention: boolean
  showHint: boolean
  dismissHint: () => void
  toggle: () => void
  close: () => void
  clearRead: () => void
  showMore: () => void
  change: (patch: Partial<typeof activityDefaults>) => Promise<void>
} {
  const [session, setSession] = useState<ActivityView>()
  const view = useMemo(
    () => session && reconcileActivity(session, chats, preferences),
    [session, chats, preferences]
  )
  if (view !== session) setSession(view)

  const today = view?.today ?? new Date().setHours(0, 0, 0, 0)
  const { needsAttention, showHint } = useMemo(() => {
    let unread = 0
    let needsAttention = false
    for (const chat of chats) {
      const candidate = activityCandidate(chat, preferences, today)
      if (candidate?.time === undefined || candidate.quiet) continue
      const { status } = candidate
      if (status === 'unread') unread++
      if (status === 'waiting' || status === 'unread') needsAttention = true
      if (unread >= 2 || (needsAttention && preferences.activityHintDismissed)) break
    }
    return { needsAttention, showHint: unread >= 2 && !preferences.activityHintDismissed }
  }, [chats, preferences, today])
  const dismissHint = (): void => {
    if (!preferences.activityHintDismissed) run(() => save({ activityHintDismissed: true }))
  }

  const open = !!view
  useEffect(() => {
    if (!open) return
    const tomorrow = new Date(today).setHours(24)
    const timer = window.setTimeout(() => {
      const day = new Date().setHours(0, 0, 0, 0)
      setSession((current) => current && { ...current, today: day })
    }, tomorrow - Date.now())
    return () => window.clearTimeout(timer)
  }, [today, open])

  const showMore = useCallback(() => {
    setSession((current) => current && { ...current, limit: current.limit + activityPageSize })
  }, [])
  const clearRead = (): void => {
    setSession((current) => current && reconcileActivity(current, chats, preferences, 'clearRead'))
  }
  return {
    view,
    needsAttention,
    showHint: !view && showHint,
    dismissHint,
    toggle: () => {
      if (!view) dismissHint()
      setSession(view ? undefined : openActivity(chats, Date.now(), preferences))
    },
    close: () => setSession(undefined),
    clearRead,
    showMore,
    change: save
  }
}
