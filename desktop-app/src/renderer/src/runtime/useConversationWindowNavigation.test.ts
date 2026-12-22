// @vitest-environment jsdom

import { StrictMode, act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { ConversationWindowNavigation } from '../../../shared/codexIpcApi'
import { useConversationWindowNavigation } from './useConversationWindowNavigation'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('workbench startup navigation', () => {
  let root: Root
  let canRestore: boolean
  let wake: () => void
  const open = vi.fn()
  const take = vi.fn<() => Promise<ConversationWindowNavigation>>()
  const unsubscribe = vi.fn()
  function Probe(): null {
    canRestore = useConversationWindowNavigation(open)
    return null
  }

  beforeEach(() => {
    vi.clearAllMocks()
    take.mockResolvedValue(null)
    root = createRoot(document.createElement('div'))
    vi.stubGlobal('desktopApp', {
      conversations: {
        takeWindowNavigation: take,
        onWindowNavigation: (callback: () => void) => {
          wake = callback
          return unsubscribe
        }
      }
    })
  })
  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  })
  const mount = async (): Promise<void> => {
    await act(async () => root.render(createElement(StrictMode, null, createElement(Probe))))
  }

  it('allows ordinary recovery only after verifying no destination and handles a later wake', async () => {
    await mount()
    expect(canRestore).toBe(true)
    expect(take).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
    take.mockResolvedValueOnce({ kind: 'open', conversationId: 'requested' })
    await act(async () => wake())
    expect(open).toHaveBeenCalledExactlyOnceWith('requested')
    expect(canRestore).toBe(false)
  })

  it('does not restore unrelated history when an explicit link is invalid', async () => {
    take.mockResolvedValueOnce({ kind: 'unavailable' })
    await mount()
    expect(canRestore).toBe(false)
    expect(toast.error).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
  })

  it('never races automatic recovery or drops the latest link when multiple wakes coalesce', async () => {
    let finish!: (value: ConversationWindowNavigation) => void
    take.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await mount()
    expect(canRestore).toBe(false)
    take.mockResolvedValueOnce({ kind: 'open', conversationId: 'latest' })
    await act(async () => {
      wake()
      wake()
      finish({ kind: 'open', conversationId: 'old' })
    })
    expect(open).toHaveBeenCalledExactlyOnceWith('latest')
    expect(canRestore).toBe(false)
  })
})
