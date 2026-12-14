// @vitest-environment jsdom

import { act, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  BrowserWorkspaceEvent,
  BrowserWorkspaceViewSnapshot
} from '../../../../shared/browserWorkspaceApi'
import { BrowserComposerContext } from '../right-workspace/browser/BrowserComposerContext'
import { WorkspaceContainerProvider, useWorkspaceContainer } from './WorkspaceContainerProvider'
import { WorkspaceTabStrip } from './WorkspaceTabStrip'
import { workspaceContainerStorageKey } from './workspacePersistence'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function page(
  id: string,
  overrides: Partial<BrowserWorkspaceViewSnapshot> = {}
): BrowserWorkspaceViewSnapshot {
  return {
    workspaceId: 'conversation:one',
    viewId: 'view-' + id,
    tabId: 'browser:' + id,
    url: 'https://example.test/page?key=private',
    title: 'Page ' + id,
    state: 'ready',
    visible: false,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    bounds: { x: 0, y: 0, width: 500, height: 300 },
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
    ...overrides
  }
}

let container: HTMLDivElement
let root: Root
let workspace: ReturnType<typeof useWorkspaceContainer>
let listener: (event: BrowserWorkspaceEvent) => void
const list = vi.fn<() => Promise<{ views: BrowserWorkspaceViewSnapshot[] }>>()

function Workspace(): React.JSX.Element {
  const context = useWorkspaceContainer()
  useLayoutEffect(() => {
    workspace = context
  }, [context])
  return (
    <>
      <WorkspaceTabStrip
        panelId="right"
        tabs={context.panelTabs('right')}
        activeTabId={context.activeTab('right')?.id}
        onActivate={vi.fn()}
        onClose={vi.fn()}
        onOpen={vi.fn()}
      />
      <BrowserComposerContext />
    </>
  )
}

async function render(scope = 'one'): Promise<void> {
  await act(async () => {
    root.render(
      <WorkspaceContainerProvider projectScope={scope}>
        <Workspace />
      </WorkspaceContainerProvider>
    )
  })
}

function emit(type: BrowserWorkspaceEvent['type'], view: BrowserWorkspaceViewSnapshot): void {
  act(() => listener({ version: 1, type, view }))
}

describe('conversation browser activity', () => {
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    list.mockReset().mockResolvedValue({ views: [] })
    vi.stubGlobal('desktopApp', {
      workspace: {
        browser: {
          list,
          onEvent: (callback: typeof listener) => {
            listener = callback
            return () => undefined
          }
        }
      }
    })
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('tracks only the operating page, without focusing retained pages or stale controlled tabs', async () => {
    await render()
    emit('present', page('A', { controlled: true, operating: true, title: 'Result' }))
    emit('retained', page('B'))
    emit('updated', page('B', { controlled: true, operating: true, title: 'Result' }))
    emit('updated', page('A', { controlled: true, operating: false, title: 'Result' }))
    expect(workspace.activeTab('right')?.id).toBe('browser:A')
    const indicator = container.querySelector('[data-slot="browser-activity"]')!
    expect(indicator.textContent).toContain('Result · example.test')
    expect(indicator.textContent).not.toContain('private')
    expect(
      container
        .querySelector('[aria-description="AI 正在浏览"]')
        ?.getAttribute('data-workspace-tab-id')
    ).toBe('browser:B')
    expect(indicator.querySelector('button')?.getAttribute('aria-label')).toContain(
      '右侧第 2 个标签页'
    )
    act(() => indicator.querySelector('button')!.click())
    expect(workspace.activeTab('right')?.id).toBe('browser:B')
    emit(
      'updated',
      page('B', { controlled: true, operating: true, handoffId: crypto.randomUUID() })
    )
    expect(indicator.textContent).toContain('等待你交还此页')
    emit('updated', page('B', { controlled: false }))
    expect(container.querySelector('[data-slot="browser-activity"]')).toBeNull()
    expect(workspace.panelTabs('right')).toHaveLength(2)
    expect(localStorage.getItem(workspaceContainerStorageKey('one'))).not.toContain('view-')
  })

  it('keeps a background query detached and clears activity on conversation change', async () => {
    await render()
    emit('updated', page('A', { tabId: undefined, controlled: true, operating: true }))
    expect(container.textContent).toContain('AI 正在后台浏览')
    expect(workspace.panelTabs('right')).toHaveLength(0)
    emit('retained', page('A'))
    expect(workspace.state.panels.right.isOpen).toBe(false)
    expect(workspace.tabRuntime('browser:A')?.browserViewId).toBe('view-A')
    emit('updated', page('A', { controlled: true, operating: true }))
    await render('two')
    emit('present', page('A', { controlled: true, operating: true }))
    expect(workspace.panelTabs('right')).toHaveLength(0)
    expect(workspace.browserActivity).toBeUndefined()
    list.mockResolvedValueOnce({ views: [page('A', { controlled: true, operating: true })] })
    await render()
    expect(workspace.tabRuntime('browser:A')?.browserViewId).toBe('view-A')
    expect(workspace.state.panels.right.isOpen).toBe(false)
    expect(workspace.browserActivity?.tabId).toBe('browser:A')
  })

  it('presents an existing moved tab and ignores stale list data after its closure', async () => {
    let resolve!: (result: { views: BrowserWorkspaceViewSnapshot[] }) => void
    list.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      })
    )
    await render()
    emit('present', page('A'))
    emit('retained', page('B'))
    act(() =>
      workspace.dispatch({
        type: 'move-tab',
        tabId: 'browser:B',
        sourcePanelId: 'right',
        destinationPanelId: 'bottom'
      })
    )
    act(() => workspace.dispatch({ type: 'set-panel-open', panelId: 'bottom', isOpen: false }))
    emit('present', page('B', { controlled: true, operating: true }))
    expect(workspace.state.panels.bottom.isOpen).toBe(true)
    expect(workspace.activeTab('bottom')?.id).toBe('browser:B')
    expect(workspace.panelTabs('right')).toHaveLength(1)
    emit('destroyed', page('B', { state: 'destroyed' }))
    await act(async () => resolve({ views: [page('B', { controlled: true, operating: true })] }))
    expect(workspace.browserActivity).toBeUndefined()
    expect(workspace.tabRuntime('browser:B')).toBeUndefined()
    expect(workspace.activeTab('right')?.id).toBe('browser:A')
    expect(workspace.panelTabs('bottom')).toHaveLength(0)
  })

  it('conceals only the panel showing the target page and restores the same live tab', async () => {
    await render()
    emit('present', page('A'))
    emit('retained', page('B'))
    emit('conceal', page('B'))
    emit('conceal', page('A', { workspaceId: 'conversation:two' }))
    expect(workspace.state.panels.right.isOpen).toBe(true)
    emit('conceal', page('A'))
    expect(workspace.state.panels.right.isOpen).toBe(false)
    expect(workspace.activeTab('right')?.id).toBe('browser:A')
    emit('present', page('A'))
    expect(workspace.state.panels.right.isOpen).toBe(true)
    expect(workspace.tabRuntime('browser:A')?.browserViewId).toBe('view-A')
    expect(workspace.panelTabs('right')).toHaveLength(2)
  })

  it('does not restore a tab that expired or was closed while its conversation was inactive', async () => {
    await render()
    emit('present', page('A'))
    emit('retained', page('B'))
    await render('two')
    emit('present', page('C', { workspaceId: 'conversation:two' }))
    emit('destroyed', page('A', { state: 'destroyed' }))
    expect(workspace.activeTab('right')?.id).toBe('browser:C')
    list.mockResolvedValueOnce({ views: [page('B')] })
    await render()
    expect(workspace.panelTabs('right').map((tab) => tab.id)).toEqual(['browser:B'])
    expect(workspace.tabRuntime('browser:B')?.browserViewId).toBe('view-B')
  })
})
