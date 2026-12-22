import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ConversationWindowNavigation } from '../../../shared/codexIpcApi'

/** Only a window with no explicit destination may run the automatic history restoration. */
export function useConversationWindowNavigation(open: (conversationId: string) => void): boolean {
  const [canRestore, setCanRestore] = useState(
    () => !window.desktopApp.conversations?.takeWindowNavigation
  )
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  }, [open])

  useEffect(() => {
    const api = window.desktopApp.conversations
    if (!api?.takeWindowNavigation) return
    let live = true
    let started = false
    let pending = false
    let taking = false
    const take = async (): Promise<void> => {
      pending = true
      if (taking) return
      taking = true
      const initial = !started
      started = true
      let target: ConversationWindowNavigation = null
      // A second wake can race the history check. A duplicate wake must not discard its result.
      do {
        pending = false
        const next = await api
          .takeWindowNavigation()
          .catch(() => ({ kind: 'unavailable' as const }))
        if (!live) return
        if (next) target = next
      } while (pending)
      taking = false
      if (target === null) {
        if (initial) setCanRestore(true)
        return
      }
      setCanRestore(false)
      if (target.kind === 'open') openRef.current(target.conversationId)
      else toast.error('无法打开会话，请检查链接、登录账号或会话是否仍然存在。')
    }
    const unsubscribe = api.onWindowNavigation(() => void take())
    // Let StrictMode's throw-away mount unsubscribe before consuming the one-shot target.
    queueMicrotask(() => {
      if (live && !started) void take()
    })
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return canRestore
}
