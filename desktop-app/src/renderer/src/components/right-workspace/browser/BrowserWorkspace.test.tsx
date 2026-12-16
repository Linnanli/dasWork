// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { AiRuleFields } from './BrowserRuleFields'
import {
  browserSiteRulesSchema,
  type BrowserReference,
  type BrowserSelection
} from '../../../../../shared/browserWorkspaceApi'
import { BrowserWorkspace, type BrowserWorkspaceDraft } from './BrowserWorkspace'
import { BrowserReferenceContext, type BrowserAttachment } from './browserReferenceContext'
import { repositionBrowserWorkspaceView } from './browserWorkspaceMove'
import { normalizeBrowserUrl } from './browserWorkspaceUrl'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

async function readyWorkspace(
  handoffId?: string,
  permissions?: string[]
): Promise<{
  page: BrowserReference
  selection: BrowserSelection
  control: Mock<() => Promise<BrowserSelection>>
  sendAnnotation: Mock<BrowserAttachment['sendAnnotation']>
  select: Mock<BrowserAttachment['select']>
  remount(): Promise<void>
  reload(): void
  saved: Map<string, BrowserReference>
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
  const saved = new Map<string, BrowserReference>()
  const view = { ...page, controlled: !!handoffId, operating: !!handoffId, handoffId, permissions }
  type OnEvent = (event: { type: 'updated'; view: typeof view }) => void
  let receive: OnEvent | undefined
  vi.stubGlobal('desktopApp', {
    workspace: {
      browser: {
        setBounds: async () => view,
        show: async () => view,
        hide: async () => view,
        onEvent: (listener: OnEvent) => {
          receive = listener
          return () => {
            receive = undefined
          }
        },
        manage: async () => ({
          historyEnabled: true,
          historyLimit: 100,
          siteRules: browserSiteRulesSchema.parse({
            defaults: { notifications: 'ask', geolocation: 'block' },
            exceptions: []
          }),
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
    const [, refresh] = useState(0)
    return (
      <BrowserReferenceContext.Provider
        value={{
          selected,
          saved,
          save(reference) {
            if (reference.annotation) saved.set(reference.viewId, reference)
            else saved.delete(reference.viewId)
            refresh((version) => version + 1)
          },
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
    saved,
    reload: () => {
      view.documentId = crypto.randomUUID()
      act(() => receive?.({ type: 'updated', view: { ...view } }))
    },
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

  it('sends only the active document when moving a tab to its own window', async () => {
    const { page, control } = await readyWorkspace()
    await click('移到独立窗口')
    expect(control).toHaveBeenCalledWith({
      version: 1,
      viewId: page.viewId,
      documentId: page.documentId,
      command: { action: 'detach' }
    })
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

  it('shows effective AI permissions and distinguishes a managed lock from a disabled persistent choice', async () => {
    const rules = browserSiteRulesSchema.parse({
      defaults: { notifications: 'ask', geolocation: 'ask' },
      exceptions: []
    })
    rules.ai.defaults.access = 'allow'
    rules.ai.restricted.push('managed.test')
    const field = { value: 'ask', noPersistent: true } as const
    const defaults = {
      access: field,
      uploads: field,
      downloads: { ...field, value: 'block', lock: 'managed' }
    } as const
    const policy = { defaults, sites: [], mandatoryHosts: ['managed.test'] }
    await act(async () =>
      root.render(<AiRuleFields rules={rules} policy={policy} manage={vi.fn()} />)
    )
    const find = (name: string): HTMLButtonElement | null =>
      container.querySelector('button[aria-label="' + name + '"]')
    expect(find('浏览网站')?.disabled).toBe(false)
    expect(find('浏览网站')?.textContent).toBe('询问')
    expect(find('下载文件')?.disabled).toBe(true)
    expect(find('下载文件')?.textContent).toBe('阻止')
    expect(find('移除限制 managed.test')).toBeNull()
    expect(container.textContent).toContain('由你的组织管理')
    expect(container.textContent).toContain('始终允许')
  })
  it('only offers acquired page permissions and supported settings providers', async () => {
    const { page, control } = await readyWorkspace(undefined, ['notifications'])
    await click('浏览器设置、历史和下载')
    expect(container.textContent).toContain('https://example.test 的通知和位置权限只对当前页面生效')
    expect(container.textContent).toContain('默认通知')
    expect(container.textContent).toContain('此站点的位置')
    expect(container.textContent).not.toMatch(/撤销位置|联系人|密码管理|扩展程序/)
    await click('撤销通知')
    expect(control).toHaveBeenCalledWith({
      version: 1,
      viewId: page.viewId,
      documentId: page.documentId,
      command: { action: 'revoke', permission: 'notifications' }
    })
    await click('历史')
    expect(container.textContent).toContain('清除历史')
    await click('下载')
    expect(container.textContent).toContain('刷新下载列表')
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

  it('previews a consented crop and saves only its id before explicit attachment', async () => {
    const { page, control, selection, select, remount } = await readyWorkspace()
    const previewUrl = 'data:image/jpeg;base64,AAAA'
    control.mockResolvedValueOnce({ ...selection, previewUrl })
    await click('浏览器设置、历史和下载')
    expect(container.querySelector('[role=checkbox]')?.getAttribute('aria-checked')).toBe('true')
    await click('批注网页')
    expect(control).toHaveBeenCalledWith(
      expect.objectContaining({
        command: { action: 'annotate', screenshot: true }
      })
    )
    expect(container.querySelector('img[alt="选区截图预览"]')?.getAttribute('src')).toBe(previewUrl)
    writeInput('网页批注', '局部')
    await click('保存到本页')
    expect(select).not.toHaveBeenCalled()
    await remount()
    await click('编辑批注')
    writeInput('网页批注', '新文字')
    await click('保存批注')
    expect(select).not.toHaveBeenCalled()
    await click('将本页 1 处批注加入聊天')
    expect(select).toHaveBeenCalledWith({
      ...page,
      annotation: { ...selection, comment: '新文字', screenshot: true }
    })
    await click('删除批注')
    expect(control).toHaveBeenLastCalledWith(
      expect.objectContaining({
        command: { action: 'discardScreenshot', id: selection.id }
      })
    )
  })

  it('never includes a saved crop with another note without a separate selection', async () => {
    const { page, selection, control, select } = await readyWorkspace()
    const text = { id: crypto.randomUUID(), label: '文字' }
    control
      .mockResolvedValueOnce({ ...selection, previewUrl: 'data:image/jpeg;base64,AAAA' })
      .mockResolvedValueOnce(text)
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '仅保存')
    await click('保存到本页')
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '这次发送')
    await click('添加到聊天')
    const pending = { ...text, comment: '这次发送' }
    expect(select).toHaveBeenLastCalledWith({ ...page, annotation: pending })
    const check = container.querySelector<HTMLInputElement>('[aria-label="加入聊天 · 仅保存"]')!
    expect(check.checked).toBe(false)
    act(() => check.click())
    expect(select).toHaveBeenLastCalledWith({
      ...page,
      annotation: { ...selection, screenshot: true, comment: '仅保存', others: [pending] }
    })
    act(() => check.click())
    expect(select).toHaveBeenLastCalledWith({ ...page, annotation: pending })
  })

  it('preserves text after a refused crop and never silently attaches an image', async () => {
    const { page, selection, sendAnnotation, control } = await readyWorkspace()
    control.mockResolvedValueOnce({ ...selection, previewError: 'protected' })
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    expect(container.textContent).toContain('为保护登录或支付信息，此页不提供截图')
    writeInput('网页批注', '只发文字')
    await click('直接发送')
    expect(sendAnnotation).toHaveBeenCalledWith({
      ...page,
      annotation: { ...selection, comment: '只发文字' }
    })
  })

  it('drops saved notes and pending crop previews when the document changes', async () => {
    const { control, selection, reload, saved, remount } = await readyWorkspace()
    await click('浏览器设置、历史和下载')
    await click('批注网页')
    writeInput('网页批注', '上一页')
    await click('保存到本页')
    expect(saved.size).toBe(1)
    await click('浏览器设置、历史和下载')
    control.mockResolvedValueOnce({
      ...selection,
      id: crypto.randomUUID(),
      previewUrl: 'data:image/jpeg;base64,AAAA'
    })
    await click('批注网页')
    writeInput('网页批注', '草稿')
    expect(container.querySelector('img[alt="选区截图预览"]')).not.toBeNull()
    reload()
    expect(saved.size).toBe(0)
    await remount()
    expect(container.querySelector('img[alt="选区截图预览"]')).toBeNull()
    expect(container.querySelector('[aria-label="网页批注"]')).toBeNull()
    expect(container.textContent).not.toContain('上一页')
  })

  it('keeps the ninth draft for correction without replacing attached notes', async () => {
    const { control, select } = await readyWorkspace()
    for (let i = 1; i <= 9; i++) {
      control.mockResolvedValueOnce({ id: crypto.randomUUID(), label: String(i) })
      await click('浏览器设置、历史和下载')
      await click('批注网页')
      writeInput('网页批注', '选区' + i)
      await click('添加到聊天')
    }
    expect(select).toHaveBeenCalledTimes(8)
    expect(container.textContent).toContain('最多可添加 8 处批注')
    expect(container.querySelector<HTMLInputElement>('[aria-label="网页批注"]')?.value).toBe(
      '选区9'
    )
    await click('取消')
    expect(container.textContent).toContain('选区8')
    expect(container.textContent).not.toContain('选区9')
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
