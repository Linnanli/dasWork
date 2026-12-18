// @vitest-environment jsdom

import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PluginPagesApi } from '../../../../shared/pluginPages'
import type { AssistantRenderUnit } from '../../lib/assistantRenderUnits'
import {
  createWorkspaceDescriptor,
  type ArtifactOpenTarget
} from '../workspace-container/workspaceOpenTargets'
import { PluginEntries, PluginPageProvider, PluginPanel, PluginResultCards } from './PluginPages'
import { openPluginFilePaths, PluginFrames, referenceKey } from './PluginFrames'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let mount: HTMLDivElement
let api: PluginPagesApi
const moveBefore = Object.getOwnPropertyDescriptor(HTMLDivElement.prototype, 'moveBefore')
beforeEach(() => {
  // jsdom lacks Chromium's state-preserving move. Here we assert document
  // ownership and handle counts. Electron tests cover the actual form state.
  Object.defineProperty(HTMLDivElement.prototype, 'moveBefore', {
    configurable: true,
    value(this: HTMLDivElement, child: Node) {
      this.appendChild(child)
    }
  })
  api = {
    list: vi.fn(async () => [{ id: 'editor', kind: 'thread' as const, title: '编辑器' }]),
    open: vi.fn<PluginPagesApi['open']>(async ({ ref }) => ({
      pageId: ref.id,
      url: 'about:blank'
    })),
    read: vi.fn(),
    call: vi.fn(),
    setActive: vi.fn(async () => undefined),
    onInvalidate: vi.fn(() => vi.fn()),
    close: vi.fn(async () => undefined)
  }
  vi.stubGlobal('desktopApp', { pluginPages: api })
  mount = document.body.appendChild(document.createElement('div'))
  root = createRoot(mount)
})

afterEach(async () => {
  await act(async () => root.unmount())
  mount.remove()
  vi.unstubAllGlobals()
  if (moveBefore) Object.defineProperty(HTMLDivElement.prototype, 'moveBefore', moveBefore)
  else Reflect.deleteProperty(HTMLDivElement.prototype, 'moveBefore')
})

function button(label: string): HTMLButtonElement {
  const item = [...mount.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  if (!item) throw Error('Missing ' + label)
  return item
}

function unit(ids: string[], resourceUri?: string): AssistantRenderUnit {
  return {
    type: 'entry',
    key: 'result',
    target: { id: 'result', itemIds: ids },
    partIndices: [0],
    partIndex: 0,
    part: {},
    renderMode: 'custom',
    item: { status: 'completed' },
    mcpSource: {
      groupKey: 'server:demo',
      hasAppMetadata: false,
      sourceType: 'server',
      label: 'Demo',
      callIds: ids,
      resourceUri
    }
  }
}

it('starts a chosen tool only once, parks its tab while inactive and blocks replay on restore', async () => {
  const ref = { kind: 'entry', id: 'editor' } as const
  const open = vi.fn()
  const render = async (
    pane: 'menu' | 'tab' | 'other' | 'closed',
    visible = true
  ): Promise<void> => {
    await act(async () =>
      root.render(
        <StrictMode>
          <PluginPageProvider
            threadId="thread"
            open={open}
            visible={visible}
            openReferences={pane === 'tab' || pane === 'other' ? [ref] : []}
          >
            {pane === 'menu' && <PluginEntries menu />}
            {pane === 'tab' && <PluginPanel reference={ref} title="编辑器" />}
          </PluginPageProvider>
        </StrictMode>
      )
    )
  }
  await render('menu')
  await act(async () => button('更多工具').click())
  const trigger = button('更多工具')
  trigger.focus()
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(document.activeElement).toBe(button('编辑器'))
  await act(async () => button('编辑器').click())
  expect(open).toHaveBeenCalledWith(ref, '编辑器')
  await render('tab')
  const frame = mount.querySelector('iframe')
  expect(frame).toBeTruthy()
  expect(api.open).toHaveBeenCalledOnce()
  expect(api.open).toHaveBeenCalledWith({ threadId: 'thread', ref })
  await render('other')
  expect(frame?.closest('[hidden]')).toBeTruthy()
  expect(api.setActive).toHaveBeenLastCalledWith({
    pageId: 'editor',
    active: false,
    expanded: false
  })
  await render('tab')
  await render('tab', false)
  await render('tab')
  expect(mount.querySelector('iframe')).toBe(frame)
  expect(api.open).toHaveBeenCalledOnce()
  expect(api.setActive).toHaveBeenLastCalledWith({ pageId: 'editor', active: true, expanded: true })
  await render('closed')
  expect(api.close).toHaveBeenCalledOnce()
  expect(mount.querySelector('iframe')).toBeNull()
  await render('tab')
  expect(api.open).toHaveBeenCalledOnce()
  await act(async () => button('重新打开').click())
  expect(api.open).toHaveBeenCalledTimes(2)
})

it('binds distinct file and review targets, falling back only for a declined or unavailable file', async () => {
  const file = { kind: 'file', id: 'csv', relativePath: 'a.csv' } as const
  const review = {
    kind: 'review',
    id: 'review',
    pullRequestUrl: 'https://github.com/test/repo/pull/1'
  } as const
  expect(referenceKey(file)).not.toEqual(referenceKey({ ...file, relativePath: 'b.csv' }))
  expect(referenceKey(review)).not.toEqual(
    referenceKey({ ...review, pullRequestUrl: 'https://github.com/test/repo/pull/2' })
  )
  const fallback = vi.fn()
  vi.mocked(api.open)
    .mockRejectedValueOnce(new Error('PLUGIN_THREAD_UNAVAILABLE'))
    .mockRejectedValueOnce(new Error('PLUGIN_FILE_DECLINED'))
  await act(async () =>
    root.render(
      <PluginPageProvider threadId="thread" visible open={vi.fn()}>
        <PluginPanel reference={file} title="CSV" onUnavailable={fallback} />
      </PluginPageProvider>
    )
  )
  expect(api.open).toHaveBeenCalledWith({ threadId: 'thread', ref: file })
  expect(fallback).not.toHaveBeenCalled()
  await act(async () => button('恢复并打开').click())
  expect(api.open).toHaveBeenCalledWith({ threadId: 'thread', ref: file, resume: true })
  expect(fallback).toHaveBeenCalledOnce()
})

it('resolves descriptor-only cards in batches with no automatic fullscreen launch', async () => {
  api.resultUi = vi.fn(async () => ({
    a: { resourceUri: 'ui://sample/details', preferredModelDisplayMode: 'fullscreen' as const },
    b: { resourceUri: 'ui://sample/simple' }
  }))
  const open = vi.fn()
  await act(async () =>
    root.render(
      <PluginPageProvider threadId="thread" visible open={open}>
        <PluginResultCards unit={unit(['a', 'b', 'c', 'b'])} />
      </PluginPageProvider>
    )
  )
  expect(api.resultUi).toHaveBeenCalledOnce()
  expect(api.resultUi).toHaveBeenCalledWith({ threadId: 'thread', ids: ['a', 'b', 'c'] })
  expect(mount.querySelectorAll('[data-slot="plugin-result"]')).toHaveLength(2)
  expect(api.open).toHaveBeenCalledOnce()
  expect(api.open).toHaveBeenCalledWith({ threadId: 'thread', ref: { kind: 'result', id: 'b' } })
  await act(async () => button('在右侧打开').click())
  expect(open).toHaveBeenCalledWith({ kind: 'result', id: 'a' }, 'Demo')
  expect(api.call).not.toHaveBeenCalled()
})

it('reuses only Main-scoped sessions and preserves the latest result when older pages arrive last', async () => {
  const resource = 'ui://demo/widget'
  vi.mocked(api.open).mockImplementation(async ({ ref }) => ({
    pageId: ref.id,
    url: 'about:blank',
    sessionKey: ref.id === 'other' ? 'other-scope' : 'same-scope',
    result: { content: [{ type: 'text', text: ref.id }] }
  }))
  const render = async (ids: string[]): Promise<void> => {
    await act(async () =>
      root.render(
        <PluginPageProvider threadId="thread" visible open={vi.fn()}>
          <PluginResultCards unit={unit(ids, resource)} />
        </PluginPageProvider>
      )
    )
  }
  await render(['newer'])
  const frame = mount.querySelector('iframe')!
  const source = frame.contentWindow!
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => undefined)
  const send = (method: string, id?: number): void => {
    window.dispatchEvent(
      new MessageEvent('message', { source, origin: 'null', data: { jsonrpc: '2.0', method, id } })
    )
  }
  await act(async () => {
    send('ui/initialize', 0)
    send('ui/notifications/initialized')
  })
  await render(['older', 'newer', 'other'])
  expect(mount.querySelectorAll('iframe')).toHaveLength(2)
  expect(mount.querySelectorAll('section')[1].querySelector('iframe')).toBe(frame)
  expect(mount.querySelectorAll('section')[0].textContent).toContain('已在后续消息更新')
  expect(api.close).toHaveBeenCalledWith({ pageId: 'older' })
  expect(
    post.mock.calls.filter(([message]) => message.method === 'ui/notifications/tool-result')
  ).toMatchObject([[{ params: { content: [{ text: 'newer' }] } }, '*']])
  await render(['older', 'newer', 'other', 'latest'])
  expect(mount.querySelectorAll('iframe')).toHaveLength(2)
  expect(mount.querySelectorAll('section')[3].querySelector('iframe')).toBe(frame)
  expect(api.close).toHaveBeenCalledWith({ pageId: 'latest' })
  expect(api.call).not.toHaveBeenCalled()
})

it('caps lookups at 100 call IDs and discards descriptor hints after a source change', async () => {
  api.resultUi = vi.fn(async () => ({}))
  const frames = new PluginFrames(api, 'thread')
  await Promise.all(Array.from({ length: 202 }, (_, i) => frames.resultUi(String(i))))
  expect(vi.mocked(api.resultUi).mock.calls.map(([{ ids }]) => ids.length)).toEqual([100, 100, 2])
  await frames.resultUi('1')
  expect(api.resultUi).toHaveBeenCalledTimes(3)
  frames.invalidate([])
  await frames.resultUi('1')
  expect(api.resultUi).toHaveBeenCalledTimes(4)
  frames.dispose()
})

const artifact: ArtifactOpenTarget = {
  type: 'artifact',
  importKind: 'pptx',
  title: 'Slides',
  openSource: 'file-workspace',
  source: { kind: 'workspace-file', relativePath: 'reports/deck.pptx' }
}

it.each([
  {
    relativePath: 'data.csv',
    tab: createWorkspaceDescriptor({ type: 'file', relativePath: 'data.csv' })
  },
  {
    relativePath: 'reports/deck.pptx',
    tab: createWorkspaceDescriptor(artifact, { mode: 'pinned' })
  }
])(
  'retains the $tab.kind viewer across tab switches and releases it on close',
  async ({ relativePath, tab }) => {
    const file = { kind: 'file', id: 'editor', relativePath } as const
    const fallback = vi.fn()
    const render = async (active: boolean, open: boolean): Promise<void> => {
      await act(async () =>
        root.render(
          <PluginPageProvider
            threadId="thread"
            visible
            open={vi.fn()}
            openFilePaths={openPluginFilePaths(open ? { [tab.id]: tab } : {})}
          >
            {active && <PluginPanel reference={file} title={tab.title} onUnavailable={fallback} />}
          </PluginPageProvider>
        )
      )
    }
    vi.mocked(api.open).mockRejectedValueOnce(new Error('PLUGIN_FILE_DECLINED'))
    await render(true, true)
    expect(fallback).toHaveBeenCalledOnce()
    await render(false, true)
    await render(true, true)
    const frame = mount.querySelector('iframe')
    expect(frame).toBeTruthy()
    await render(false, true)
    expect(frame?.closest('[hidden]')).toBeTruthy()
    await render(true, true)
    expect(mount.querySelector('iframe')).toBe(frame)
    expect(api.open).toHaveBeenCalledTimes(2)
    await render(false, false)
    expect(frame?.isConnected).toBe(false)
    expect(api.close).toHaveBeenCalledOnce()
  }
)

it('excludes attachment previews, slide navigation and local tokens from viewer retention', () => {
  expect(
    openPluginFilePaths({
      attachment: createWorkspaceDescriptor({
        ...artifact,
        attachmentPreview: { origin: 'composer', requestId: 'preview' }
      }),
      navigation: createWorkspaceDescriptor({
        ...artifact,
        navigation: { artifactKind: 'presentation', slideNumber: 1, requestId: 'slide' }
      }),
      local: createWorkspaceDescriptor({
        ...artifact,
        source: { kind: 'authorized-local', sourceId: 'artifact-source-test' }
      })
    })
  ).toEqual([])
})

it('does not repeat an uncertain launch on visibility changes and drops handles resolved after switching threads', async () => {
  const ref = { kind: 'entry', id: 'editor' } as const
  const render = async (threadId: string, visible = true): Promise<void> => {
    await act(async () =>
      root.render(
        <PluginPageProvider
          threadId={threadId}
          visible={visible}
          open={vi.fn()}
          openReferences={[ref]}
        >
          <PluginPanel reference={ref} title="编辑器" />
        </PluginPageProvider>
      )
    )
  }
  vi.mocked(api.open).mockRejectedValueOnce(new Error('timeout'))
  await render('one')
  await act(async () => button('重新打开').click())
  await render('one', false)
  await render('one')
  expect(api.open).toHaveBeenCalledOnce()
  let finish!: () => void
  vi.mocked(api.open).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ pageId: 'stale', url: 'about:blank' })
      })
  )
  await act(async () => button('重新打开').click())
  await render('two')
  await act(async () => finish())
  expect(api.close).toHaveBeenCalledWith({ pageId: 'stale' })
  expect(api.open).toHaveBeenCalledTimes(2)
  expect(mount.querySelector('iframe')).toBeNull()
})

it('uses a safe tool title and offers to return the same expanded page to its card', async () => {
  const ref = { kind: 'result', id: 'card' } as const
  const open = vi.fn()
  const close = vi.fn()
  vi.mocked(api.open)
    .mockResolvedValueOnce({
      pageId: 'board',
      url: 'about:blank',
      title: '  Creative Production  '
    })
    .mockResolvedValueOnce({ pageId: 'other', url: 'about:blank', title: 'unsafe\u202eName' })
  const render = async (expanded: boolean, id = ref.id as string): Promise<void> => {
    await act(async () =>
      root.render(
        <PluginPageProvider
          threadId="thread"
          visible
          open={open}
          onClose={close}
          openReferences={expanded ? [ref] : []}
        >
          <PluginResultCards unit={unit([id], 'ui://demo/board')} />
          {expanded && <PluginPanel reference={ref} title="Board" />}
        </PluginPageProvider>
      )
    )
  }
  await render(false)
  const frame = mount.querySelector('iframe')
  await act(async () => button('展开到右侧').click())
  expect(open).toHaveBeenCalledWith(ref, 'Creative Production')
  await render(true)
  expect(mount.textContent).toContain('已在工作区打开')
  await act(async () => button('收回到对话').click())
  expect(close).toHaveBeenCalledWith(ref)
  await render(false)
  expect(mount.querySelector('section iframe')).toBe(frame)
  expect(api.open).toHaveBeenCalledOnce()
  await render(false, 'other')
  expect(mount.textContent).toContain('Demo')
  expect(mount.textContent).not.toContain('unsafe')
})
