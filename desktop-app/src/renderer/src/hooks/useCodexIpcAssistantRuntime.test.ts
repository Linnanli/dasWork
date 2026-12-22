// @vitest-environment jsdom

import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  CodexApprovalRequest,
  CodexModelList,
  DesktopCodexChatApi
} from '../../../shared/codexIpcApi'
import {
  useCodexIpcAssistantRuntime,
  type CodexIpcAssistantRuntimeState
} from './useCodexIpcAssistantRuntime'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('useCodexIpcAssistantRuntime approvals', () => {
  let container: HTMLDivElement
  let root: Root
  let state: CodexIpcAssistantRuntimeState | null
  let emitApproval: (request: CodexApprovalRequest) => void
  let emitSettled: (id: string) => void
  let pendingApprovalSnapshot: CodexApprovalRequest[]

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    state = null
    emitApproval = () => undefined
    pendingApprovalSnapshot = []
    window.localStorage.clear()
    installDesktopApp()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('only treats approvals for the active thread as composer-blocking', async () => {
    await renderProbe()
    const entry = state!.activeEntry
    act(() => {
      entry.context = { ...entry.context, threadId: 'thread-active' }
      emitApproval(approval('request-a', 'thread-background'))
      emitApproval(approval('request-b', 'thread-active'))
    })

    expect(state?.serverRequests).toHaveLength(2)
    expect(state?.activeServerRequests.map((request) => request.id)).toEqual(['request-b'])
  })

  it('does not associate an approval without a thread with the current conversation', async () => {
    await renderProbe()
    act(() => emitApproval({ ...approval('request-a', 'thread-a'), context: undefined }))

    expect(state?.serverRequests).toHaveLength(1)
    expect(state?.activeServerRequests).toHaveLength(0)
  })

  it('hydrates pending approvals after subscribing without duplicating live requests', async () => {
    pendingApprovalSnapshot = [approval('request-snapshot', 'thread-a')]
    await renderProbe()
    await vi.waitFor(() =>
      expect(state?.serverRequests.map((request) => request.id)).toEqual(['request-snapshot'])
    )

    act(() => emitApproval(approval('request-snapshot', 'thread-a')))
    expect(state?.serverRequests.map((request) => request.id)).toEqual(['request-snapshot'])
  })

  it('never revives an approval settled by a sibling while this window is loading', async () => {
    const read = deferred<CodexApprovalRequest[]>()
    vi.mocked(window.desktopApp.codex.listPendingApprovals!).mockReturnValueOnce(read.promise)
    await renderProbe()
    act(() => emitSettled('answered'))
    await act(async () => read.resolve([approval('answered', 'shared')]))
    expect(state?.serverRequests).toHaveLength(0)
  })

  it('updates the local tool request after Main confirms an auto-resolution snooze', async () => {
    await renderProbe()
    const request: CodexApprovalRequest = {
      id: 'tool-timer',
      kind: 'tool-user-input',
      createdAt: '2026-07-10T00:00:00.000Z',
      context: { threadId: 'thread-active' },
      params: {
        autoResolutionMs: 3_000,
        deadlineAtMs: Date.now() + 3_000,
        autoResolutionSnoozed: false,
        questions: []
      }
    }
    const entry = state!.activeEntry
    act(() => {
      entry.context = { ...entry.context, threadId: 'thread-active' }
      emitApproval(request)
    })

    await act(async () => state!.snoozeServerRequest(request))

    expect(window.desktopApp.codex.snoozeApprovalAutoResolution).toHaveBeenCalledWith('tool-timer')
    expect(state!.serverRequests).toMatchObject([
      { id: 'tool-timer', params: { autoResolutionSnoozed: true } }
    ])
  })

  it('updates the unbound conversation project snapshot synchronously', async () => {
    await renderProbe()
    const entry = state!.activeEntry

    state!.setActiveProjectSelection({ projectKind: 'projectless' })

    expect(entry.context.projectSelection).toEqual({ projectKind: 'projectless' })
  })

  it('keeps authorized choices available when a catalog update requires reselection', async () => {
    vi.mocked(window.desktopApp.codex.listModels).mockResolvedValue({
      models: [{ id: '42', displayName: '获准模型', inputModalities: ['text'], isDefault: false }],
      unavailableReason: '模型配置已变化，请重新选择。'
    })
    await renderProbe()

    expect(state!.models).toEqual([
      expect.objectContaining({ id: '42', name: '获准模型', disabled: false })
    ])
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toContain('请重新选择')

    await act(async () => state!.setSelectedModelId('42'))

    expect(state!.selectedModelId).toBe('42')
    expect(state!.modelSelectionError).toBeUndefined()
  })

  it('shows a catalog failure without retaining an inferred model', async () => {
    vi.mocked(window.desktopApp.codex.listModels).mockRejectedValue(new Error('transport failed'))
    await renderProbe()

    expect(state!.models).toEqual([])
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toContain('模型目录暂时无法核验')
  })

  it('refreshes changed choices after a rejected selection and waits for explicit reselection', async () => {
    vi.mocked(window.desktopApp.codex.listModels)
      .mockResolvedValueOnce({
        models: [{ id: '41', displayName: '旧模型', inputModalities: ['text'], isDefault: false }],
        selectedModelId: '41'
      })
      .mockResolvedValue({
        models: [{ id: '42', displayName: '保留模型', inputModalities: ['text'], isDefault: false }]
      })
    vi.mocked(window.desktopApp.codex.setSelectedModel).mockRejectedValueOnce(
      new Error('模型授权已变化')
    )
    await renderProbe()

    await act(async () => {
      await expect(state!.setSelectedModelId('41')).rejects.toThrow('模型授权已变化')
    })

    expect(state!.models.map((model) => model.id)).toEqual(['42'])
    expect(state!.activeEntry.selectedModelId).toBe('41')
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toBe('模型授权已变化')
    expect(window.desktopApp.codex.setSelectedModel).toHaveBeenCalledTimes(1)
    expect(window.desktopApp.chat.startChatStream).not.toHaveBeenCalled()

    await act(async () => state!.setSelectedModelId('42'))
    expect(state!.selectedModelId).toBe('42')
    expect(state!.modelSelectionError).toBeUndefined()
    expect(window.desktopApp.codex.setSelectedModel).toHaveBeenCalledTimes(2)
  })

  it('clears stale choices when the refresh after a rejected selection is unavailable', async () => {
    vi.mocked(window.desktopApp.codex.listModels)
      .mockResolvedValueOnce({
        models: [{ id: '41', displayName: '旧模型', inputModalities: ['text'], isDefault: false }],
        selectedModelId: '41'
      })
      .mockRejectedValue(new Error('catalog transport unavailable'))
    vi.mocked(window.desktopApp.codex.setSelectedModel).mockRejectedValueOnce(
      new Error('模型授权已变化')
    )
    await renderProbe()

    await act(async () => {
      await expect(state!.setSelectedModelId('41')).rejects.toThrow('模型授权已变化')
    })

    expect(state!.models).toEqual([])
    expect(state!.activeEntry.selectedModelId).toBe('41')
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toBe('模型授权已变化')
    expect(window.desktopApp.codex.setSelectedModel).toHaveBeenCalledTimes(1)
    expect(window.desktopApp.chat.startChatStream).not.toHaveBeenCalled()
  })

  it('recovers an empty catalog by explicit refresh without choosing or sending', async () => {
    vi.mocked(window.desktopApp.codex.listModels)
      .mockRejectedValueOnce(new Error('initial read failed'))
      .mockResolvedValue({
        models: [
          { id: '42', displayName: '恢复模型', inputModalities: ['text'], isDefault: false }
        ],
        selectedModelId: '42'
      })
    await renderProbe()
    await act(async () => state!.refreshModelCatalog())

    expect(state!.models.map((model) => model.id)).toEqual(['42'])
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toBeUndefined()
    expect(state!.modelCatalogRefreshing).toBe(false)
    expect(window.desktopApp.codex.setSelectedModel).not.toHaveBeenCalled()
    expect(window.desktopApp.chat.startChatStream).not.toHaveBeenCalled()
    await act(async () => state!.setSelectedModelId('42'))
    expect(state!.selectedModelId).toBe('42')
  })

  it('clears old choices while refreshing and after a failed read', async () => {
    vi.mocked(window.desktopApp.codex.listModels).mockResolvedValueOnce({
      models: [{ id: '41', displayName: '旧模型', inputModalities: ['text'], isDefault: false }],
      selectedModelId: '41'
    })
    await renderProbe()
    const read = deferred<CodexModelList>()
    vi.mocked(window.desktopApp.codex.listModels).mockReturnValue(read.promise)
    let pending!: Promise<void>
    act(() => {
      pending = state!.refreshModelCatalog()
    })
    expect(state!.modelCatalogRefreshing).toBe(true)
    expect(state!.models).toEqual([])
    expect(state!.selectedModelId).toBeUndefined()
    await act(async () => {
      read.reject(new Error('unavailable'))
      await pending
    })
    expect(state!.models).toEqual([])
    expect(state!.modelSelectionError).toContain('刷新模型目录')
    expect(state!.modelCatalogRefreshing).toBe(false)
    expect(state!.activeEntry.selectedModelId).toBe('41')
  })

  it('discards an older catalog read after a newer manual refresh', async () => {
    const old = deferred<CodexModelList>()
    vi.mocked(window.desktopApp.codex.listModels)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({
        models: [{ id: '42', displayName: '新模型', inputModalities: ['text'], isDefault: false }]
      })
    await renderProbe()
    await act(async () => state!.refreshModelCatalog())
    await act(async () =>
      old.resolve({
        models: [
          { id: '41', displayName: '迟到模型', inputModalities: ['text'], isDefault: false }
        ],
        selectedModelId: '41'
      })
    )
    expect(state!.models.map((model) => model.id)).toEqual(['42'])
    expect(state!.selectedModelId).toBeUndefined()
    expect(state!.modelSelectionError).toBeUndefined()
  })

  it('discards a late failed read after a newer successful refresh', async () => {
    const old = deferred<CodexModelList>()
    vi.mocked(window.desktopApp.codex.listModels)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({
        models: [{ id: '42', displayName: '新模型', inputModalities: ['text'], isDefault: false }]
      })
    await renderProbe()
    await act(async () => state!.refreshModelCatalog())
    await act(async () => old.reject(new Error('old unavailable')))
    expect(state!.models.map((model) => model.id)).toEqual(['42'])
    expect(state!.modelSelectionError).toBeUndefined()
    expect(state!.modelCatalogRefreshing).toBe(false)
  })

  it('discards a catalog response from an unmounted account workbench', async () => {
    const old = deferred<CodexModelList>()
    vi.mocked(window.desktopApp.codex.listModels)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue({
        models: [
          { id: '42', displayName: '新账户模型', inputModalities: ['text'], isDefault: false }
        ]
      })
    await renderProbe()
    act(() => root.unmount())
    root = createRoot(container)
    await renderProbe()
    await act(async () =>
      old.resolve({
        models: [
          { id: '41', displayName: '旧账户模型', inputModalities: ['text'], isDefault: false }
        ],
        selectedModelId: '41'
      })
    )
    expect(state!.models.map((model) => model.id)).toEqual(['42'])
    expect(state!.selectedModelId).toBeUndefined()
  })

  it('discards a pending selection when manual refresh supersedes it', async () => {
    vi.mocked(window.desktopApp.codex.listModels).mockResolvedValue({
      models: [{ id: '42', displayName: '模型', inputModalities: ['text'], isDefault: false }]
    })
    await renderProbe()
    const selection = deferred<{ selectedModelId: string }>()
    vi.mocked(window.desktopApp.codex.setSelectedModel).mockReturnValue(selection.promise)
    let pending!: Promise<void>
    act(() => {
      pending = state!.setSelectedModelId('42')
    })
    await act(async () => state!.refreshModelCatalog())
    await act(async () => {
      selection.resolve({ selectedModelId: '42' })
      await pending
    })
    expect(state!.selectedModelId).toBeUndefined()
    expect(window.desktopApp.chat.startChatStream).not.toHaveBeenCalled()
  })

  async function renderProbe(): Promise<void> {
    await act(async () => {
      root.render(createElement(Probe, { onState: (nextState) => (state = nextState) }))
    })
  }

  function installDesktopApp(): void {
    const chatBridge: DesktopCodexChatApi = {
      startChatStream: vi.fn(() => 'stream-1'),
      abortChatStream: vi.fn()
    }
    vi.stubGlobal('desktopApp', {
      codex: {
        listModels: vi.fn(async () => ({ models: [] })),
        setSelectedModel: vi.fn(async (modelId: string) => ({ selectedModelId: modelId })),
        listPendingApprovals: vi.fn(async () => pendingApprovalSnapshot),
        respondApproval: vi.fn(async () => undefined),
        snoozeApprovalAutoResolution: vi.fn(async () => true),
        onApprovalSettled: vi.fn((listener: (id: string) => void) => {
          emitSettled = listener
          return vi.fn()
        }),
        onApprovalRequest: vi.fn((listener: (request: CodexApprovalRequest) => void) => {
          emitApproval = listener
          return vi.fn()
        })
      },
      chat: chatBridge,
      conversations: {
        openConversation: vi.fn()
      }
    })
  }
})

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: Error) => void
} {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function Probe({ onState }: { onState: (state: CodexIpcAssistantRuntimeState) => void }): null {
  const runtime = useCodexIpcAssistantRuntime()
  useEffect(() => {
    onState(runtime)
  }, [onState, runtime])
  return null
}

function approval(id: string, threadId: string): CodexApprovalRequest {
  return {
    id,
    kind: 'command',
    params: { networkPolicyScopes: [], availableIntents: ['approve', 'decline'] },
    createdAt: '2026-07-10T00:00:00.000Z',
    context: { threadId }
  }
}
