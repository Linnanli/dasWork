import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ConversationStateController } from './useConversationState'

const defaultWidth = 340
export function sidebarWidth(requested: number, viewport: number): number {
  return Math.round(Math.max(240, Math.min(requested, 520, viewport - 512)))
}

export function useSidebarSize({ preferences, setPreferences }: ConversationStateController): {
  width: number
  collapsed: boolean
  toggle: () => void
  handle: React.HTMLAttributes<HTMLDivElement>
  dragging: boolean
} {
  const [viewport, setViewport] = useState(window.innerWidth)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const [preview, setPreview] = useState<number>()
  const [pending, setCollapsed] = useState<boolean>()
  // Below the md breakpoint the sidebar becomes a persistent user menu in the footer.
  const compact = viewport < 768
  const collapsed = !compact && (pending ?? !!preferences.collapsed)
  useEffect(() => {
    const resize = (): void => setViewport(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const width = sidebarWidth(preview ?? preferences.width ?? defaultWidth, viewport)
  const toggle = useCallback(() => {
    if (compact) return
    setCollapsed(!collapsed)
    void setPreferences({ collapsed: !collapsed })
      .catch(() => {
        toast.error('未能保存侧栏状态')
      })
      .finally(() => setCollapsed(undefined))
  }, [collapsed, compact, setPreferences])
  function commit(next: number): void {
    const value = sidebarWidth(next, viewport)
    setPreview(value)
    void setPreferences({ width: value })
      .catch(() => toast.error('未能保存侧栏宽度'))
      .finally(() => setPreview(undefined))
  }
  const handle: React.HTMLAttributes<HTMLDivElement> = {
    role: 'separator',
    tabIndex: 0,
    'aria-label': '调整侧栏宽度',
    'aria-orientation': 'vertical',
    'aria-valuemin': 240,
    'aria-valuemax': sidebarWidth(520, viewport),
    'aria-valuenow': width,
    onDoubleClick: () => commit(defaultWidth),
    onPointerDown: (e) => {
      if (e.button === 0) {
        e.preventDefault()
        drag.current = { x: e.clientX, width }
        e.currentTarget.setPointerCapture(e.pointerId)
      }
    },
    onPointerMove: (e) => {
      if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
        setPreview(drag.current.width + e.clientX - drag.current.x)
    },
    onPointerUp: (e) => {
      const start = drag.current
      if (start && e.currentTarget.hasPointerCapture(e.pointerId)) {
        drag.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
        if (e.clientX !== start.x) commit(start.width + e.clientX - start.x)
        else setPreview(undefined)
      }
    },
    onPointerCancel: () => {
      drag.current = null
      setPreview(undefined)
    },
    onKeyDown: (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        commit(width + (e.key === 'ArrowLeft' ? -8 : 8))
      }
    }
  }
  return { width, collapsed, toggle, handle, dragging: preview !== undefined }
}
