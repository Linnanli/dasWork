// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import type { BrowserReference, BrowserSelection } from '../../../../../shared/browserWorkspaceApi'
import { BrowserWorkspace, type BrowserWorkspaceDraft } from './BrowserWorkspace'
import { BrowserReferenceContext, type BrowserAttachment } from './browserReferenceContext'
import { repositionBrowserWorkspaceView } from './browserWorkspaceMove'
import { normalizeBrowserUrl } from './browserWorkspaceUrl'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

async function readyWorkspace(handoffId?: string): Promise<{
  page: BrowserReference
  selection: BrowserSelection
  control: Mock<() => Promise<BrowserSelection>>
  sendAnnotation: Mock<BrowserAttachment['sendAnnotation']>
  select: Mock<BrowserAttachment['select']>
  remount(): Promise<void>
}> {
  const page = {
    viewId: 'page-1',
    documentId: crypto.randomUUID(),
    title: 'Login',
    url: 'https://example.test/'
  }
  const selection = { id: crypto.randomUUID(), label: 'Save button' }
  const control = vi.fn(async () => selection)
  const sendAnnotation = vi.fn<BrowserAttachment['sendAnnotation']>().mockResolvedValue(undefined)
  const select = vi.fn<BrowserAttachment['select']>()
  const view = { ...page, controlled: !!handoffId, operating: !!handoffId, handoffId }
  vi.stubGlobal('desktopApp', {
    workspace: {
      browser: {
        setBounds: async () => view,
        show: async () => view,
        hide: async () => view,
        onEvent: () => () => undefined,
        manage: async () => ({
          historyEnabled: true,
          historyAccess: false,
          history: [],
          downloads: []
        }),
        control
      }
    }
  })
  vi.stubGlobal('ResizeObserver', TestResizeObserver)
  let draft: BrowserWorkspaceDraft | undefined
  function Page(): React.JSX.Element {
    const [selected, setSelected] = useState<BrowserAttachment['selected']>()
    return (
      <BrowserReferenceContext.Provider
        value={{
          selected,
          disabled: false,
          sendAnnotation,
          select(next) {
            select(next)
            setSelected(next)
          }
        }}
      >
        <BrowserWorkspace
          tab={{ id: 'browser:1', type: 'browser', title: 'Login', browserViewId: page.viewId }}
          workspaceId="conversation:one"
          draft={draft}
          onRuntimeChange={({ browserDraft }) => {
            draft = browserDraft
          }}
        />
      </BrowserReferenceContext.Provider>
    )
  }
  await act(async () => root.render(<Page />))
  return {
    page,
    selection,
    control,
    sendAnnotation,
    select,
    remount: async () => {
      await act(async () => root.render(null))
      await act(async () => root.render(<Page />))
    }
  }
}

async function click(label: string): Promise<void> {
  const button = Array.from(container.querySelectorAll('button')).find(
    (item) => item.getAttribute('aria-label') === label || item.textContent === label
  )
  await act(async () => button!.click())
}

function writeInput(label: string, value: string): void {
  const input = container.querySelector<HTMLInputElement>('[aria-label="' + label + '"]')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('BrowserWorkspace', () => {
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    TestResizeObserver.latest = undefined
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('targets the exact document for references, resumption and ending this turn’s browser activity', async () => {
    const handoffId = crypto.randomUUID()
    const { page, select, control } = await readyWorkspace(handoffId)
    await click('引用此标签页')
    expect(select).toHaveBeenCalledWith(page)
    expect(container.textContent).toContain('此页由你操作')
    await click('交还给 AI')
    await click('结束授权')
    const document = { version: 1, viewId: page.viewId, documentId: page.documentId }
    expect(control).toHaveBeenNthCalledWith(1, {
      ...document,
      command: { action: 'resume', id: handoffId }
    })
    expect(control).toHaveBeenNthCalledWith(2, { ...document, command: { action: 'release' } })
  })

  it('keeps other notes when editing and deleting a selection on the same page', async () => {
    const { page, selection, control, select } = await readyWorkspace()
    const area = { id: crypto.randomUUID(), label: '区域' }
    control.mockResolvedValueOnce(selection).mockResolvedValueOnce(area)
    for (const text of ['按钮', '区域']) {
      await click('浏览器设置、历史和下载')
      await click('批注网页')
      writeInput('网页批注', text)
      await click('添加到聊天')
    }
    await click('编辑批注')
    writeInput('网页批注', '修订')
    await click('保存批注')
    const second = { ...area, comment: '区域' }
    expect(select).toHaveBeenLastCalledWith({
      ...page,
      annotation: { ...selection, comment: '修订', others: [second] }
    })
    await click('删除批注')
    expect(select).toHaveBeenLastCalledWith({ ...page, annotation: second })
  })

  it('edits and removes a draft comment without creating a new selection, and retries direct submission', async () => {
    const { page, selection, select, sendAnnotation } = await readyWorkspace()
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '草稿')
    await click('添加到聊天')
    await click('编辑批注')
    writeInput('网页批注', '修订')
    await click('保存批注')
    expect(select).toHaveBeenLastCalledWith({
      ...page,
      annotation: { ...selection, comment: '修订' }
    })
    await click('删除批注')
    expect(select).toHaveBeenLastCalledWith(undefined)
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '直接检查')
    sendAnnotation.mockRejectedValueOnce(new Error('not accepted'))
    await click('直接发送')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('批注未能发送')
    await click('直接发送')
    expect(sendAnnotation).toHaveBeenLastCalledWith({
      ...page,
      annotation: { ...selection, comment: '直接检查' }
    })
    expect(container.querySelector('[aria-label="网页批注"]')).toBeNull()
    expect(select).toHaveBeenCalledTimes(3)
  })

  it('restores an unfinished address and comment when a concealed tab is shown again', async () => {
    const { remount, select } = await readyWorkspace()
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '还没写完')
    writeInput('Browser address', 'https://next.test')
    await remount()
    expect(container.querySelector<HTMLInputElement>('[aria-label="网页批注"]')?.value).toBe(
      '还没写完'
    )
    expect(container.querySelector<HTMLInputElement>('[aria-label="Browser address"]')?.value).toBe(
      'https://next.test'
    )
    expect(select).not.toHaveBeenCalled()
  })

  it('clips the native browser view to the animated workspace shell', async () => {
    const view = { viewId: 'view-1' }
    const setBounds = vi.fn(async () => view)
    const show = vi.fn(async () => view)
    const hide = vi.fn(async () => view)

    vi.stubGlobal('desktopApp', {
      workspace: {
        browser: {
          setBounds,
          show,
          hide,
          onEvent: vi.fn(() => () => undefined)
        }
      }
    })
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.matches('[data-slot="right-workspace-shell"]')) {
        return domRect({ x: 700, y: 0, width: 200, height: 700 })
      }
      if (this.classList.contains('relative') && this.classList.contains('flex-1')) {
        return domRect({ x: 600, y: 100, width: 400, height: 500 })
      }
      return domRect({ x: 0, y: 0, width: 0, height: 0 })
    })

    await act(async () => {
      root.render(
        <aside data-slot="right-workspace-shell">
          <BrowserWorkspace
            tab={{ id: 'browser-1', type: 'browser', title: 'Browser', browserViewId: 'view-1' }}
            workspaceId="workspace-1"
            onRuntimeChange={vi.fn()}
          />
        </aside>
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(TestResizeObserver.latest?.observedElements).toHaveLength(2)
    expect(setBounds).toHaveBeenCalledWith({
      version: 1,
      viewId: 'view-1',
      bounds: { x: 700, y: 100, width: 200, height: 500 }
    })
    expect(show).toHaveBeenCalledWith({ version: 1, viewId: 'view-1' })
  })

  it('does not reveal a native view after the browser workspace has unmounted', async () => {
    const view = { viewId: 'view-1' }
    let resolveBounds: ((value: typeof view) => void) | undefined
    const setBounds = vi.fn(
      () =>
        new Promise<typeof view>((resolve) => {
          resolveBounds = resolve
        })
    )
    const show = vi.fn(async () => view)
    const hide = vi.fn(async () => view)

    vi.stubGlobal('desktopApp', {
      workspace: {
        browser: {
          setBounds,
          show,
          hide,
          onEvent: vi.fn(() => () => undefined)
        }
      }
    })
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      domRect({ x: 20, y: 40, width: 640, height: 480 })
    )

    await act(async () => {
      root.render(
        <BrowserWorkspace
          tab={{ id: 'browser-1', type: 'browser', title: 'Browser', browserViewId: 'view-1' }}
          workspaceId="workspace-1"
          onRuntimeChange={vi.fn()}
        />
      )
      await Promise.resolve()
    })

    expect(setBounds).toHaveBeenCalledOnce()

    await act(async () => {
      root.render(<div />)
      await Promise.resolve()
    })

    await act(async () => {
      resolveBounds?.(view)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(hide).toHaveBeenCalledOnce()
    expect(show).not.toHaveBeenCalled()
  })

  it('normalizes HTTP and HTTPS addresses without accepting unsafe schemes', () => {
    expect(normalizeBrowserUrl('example.test/docs')).toBe('https://example.test/docs')
    expect(normalizeBrowserUrl('http://example.test/docs')).toBe('http://example.test/docs')
    expect(normalizeBrowserUrl('https://example.test/docs')).toBe('https://example.test/docs')
    expect(normalizeBrowserUrl('javascript:alert(1)')).toBeUndefined()
    expect(normalizeBrowserUrl('file:///etc/passwd')).toBeUndefined()
    expect(normalizeBrowserUrl('https://user:pass@example.test/')).toBeUndefined()
  })

  it('repositions and reveals the same native view after a cross-panel move', async () => {
    const view = { viewId: 'view-1' }
    const setBounds = vi.fn(async () => view)
    const show = vi.fn(async () => view)
    vi.stubGlobal('desktopApp', { workspace: { browser: { setBounds, show } } })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0)
      return 1
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.matches('[data-workspace-panel-shell]')) {
        return domRect({ x: 0, y: 500, width: 1_000, height: 300 })
      }
      if (this.matches('[data-workspace-browser-surface]')) {
        return domRect({ x: 20, y: 560, width: 960, height: 220 })
      }
      return domRect({ x: 0, y: 0, width: 0, height: 0 })
    })
    const shell = document.createElement('aside')
    shell.dataset.workspacePanelShell = 'true'
    const tab = document.createElement('div')
    tab.dataset.workspaceBrowserTabId = 'browser-1'
    const surface = document.createElement('div')
    surface.dataset.workspaceBrowserSurface = 'true'
    tab.appendChild(surface)
    shell.appendChild(tab)
    container.appendChild(shell)

    await repositionBrowserWorkspaceView('browser-1', 'view-1')

    expect(setBounds).toHaveBeenCalledWith({
      version: 1,
      viewId: 'view-1',
      bounds: { x: 20, y: 560, width: 960, height: 220 }
    })
    expect(show).toHaveBeenCalledWith({ version: 1, viewId: 'view-1' })
  })
})

class TestResizeObserver implements ResizeObserver {
  static latest: TestResizeObserver | undefined

  readonly observedElements: Element[] = []

  constructor() {
    TestResizeObserver.latest = this
  }

  disconnect(): void {
    this.observedElements.length = 0
  }

  observe(element: Element): void {
    this.observedElements.push(element)
  }

  unobserve(element: Element): void {
    const index = this.observedElements.indexOf(element)
    if (index >= 0) this.observedElements.splice(index, 1)
  }
}

function domRect({
  x,
  y,
  width,
  height
}: {
  x: number
  y: number
  width: number
  height: number
}): DOMRect {
  return {
    x,
    y,
    width,
    height,
    top: y,
    right: x + width,
    bottom: y + height,
    left: x,
    toJSON: () => ({})
  }
}
