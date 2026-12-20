// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  workbenchPluginThread,
  type PluginEntry,
  type PluginPagesApi
} from '../../../../shared/pluginPages'
import { PluginSettingsSection } from './PluginSettingsSection'
import {
  WorkbenchPlugins,
  WorkbenchSidebarActions,
  type GlobalPluginPage
} from './WorkbenchPlugins'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Workbench(): React.JSX.Element {
  const [active, setActive] = useState<GlobalPluginPage>()
  const back = (): void => setActive(undefined)
  return (
    <WorkbenchPlugins active={active} onOpen={setActive} onClose={back}>
      <WorkbenchSidebarActions />
      <button title="返回" onClick={back} />
      {!active && <PluginSettingsSection pluginId="demo@local" />}
    </WorkbenchPlugins>
  )
}

let unmount: () => void
afterEach(async () => {
  await act(async () => unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Keep mock signatures inferred.
async function mount() {
  const entries: PluginEntry[] = [
    { id: 'home', kind: 'global', title: '看板', quickAction: { title: '新增任务' } },
    { id: 'chat', kind: 'thread', title: '对话工具' },
    { id: 'foreign', kind: 'settings', pluginId: 'another@local', title: '其他设置' },
    { id: 'custom', kind: 'settings', pluginId: 'demo@local', title: '自定义页面' },
    { id: 'form', kind: 'settings', pluginId: 'demo@local', title: '显示设置', settingsForm: true }
  ]
  const listeners = new Set<(ids: string[]) => void>()
  const api = {
    list: vi.fn(async () => entries),
    open: vi.fn<PluginPagesApi['open']>(async ({ ref }) => ({
      pageId: ref.id + ref.kind,
      url: 'about:blank'
    })),
    close: vi.fn(async () => undefined),
    setWorkbenchActive: vi.fn(async () => undefined),
    setActive: vi.fn(async () => undefined),
    settings: vi.fn<NonNullable<PluginPagesApi['settings']>>().mockResolvedValue({
      groups: [
        {
          items: [
            {
              kind: 'property',
              key: 'color',
              type: 'string',
              enum: ['red', 'green'],
              title: '颜色',
              value: 'red'
            },
            { kind: 'tool', id: 'check', title: '测试连接' }
          ]
        }
      ]
    }),
    onInvalidate: (listener: (ids: string[]) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
  vi.stubGlobal('desktopApp', { pluginPages: api })
  const element = document.body.appendChild(document.createElement('div'))
  const root = createRoot(element)
  unmount = () => root.unmount()
  await act(async () => root.render(<Workbench />))
  const click = async (name: string): Promise<void> => {
    const button = [...element.querySelectorAll('button')].find(
      (button) => button.title === name || button.textContent === name || button.ariaLabel === name
    )
    if (!button) throw Error('missing button ' + name)
    await act(async () => button.click())
  }
  return { api, click, element, entries, listeners }
}

describe('workbench plugins', () => {
  it('opens only on demand, preserves the global frame when hidden and dispatches each quick action once', async () => {
    const { api, click, element } = await mount()
    expect(api.list).toHaveBeenCalledWith({ threadId: workbenchPluginThread })
    expect(api.open).not.toHaveBeenCalled()
    expect(api.settings).not.toHaveBeenCalled()
    expect(element.textContent).not.toContain('对话工具')
    expect(element.textContent).not.toContain('其他设置')
    await click('看板')
    expect(api.open).toHaveBeenCalledWith({
      threadId: workbenchPluginThread,
      ref: { kind: 'entry', id: 'home' }
    })
    const iframe = element.querySelector('iframe')
    expect(iframe).toBeTruthy()
    await click('返回')
    await click('看板')
    expect(element.querySelector('iframe')).toBe(iframe)
    expect(api.open).toHaveBeenCalledOnce()
    await click('新增任务')
    await click('新增任务')
    expect(api.open).toHaveBeenCalledTimes(2)
    expect(api.open).toHaveBeenLastCalledWith({
      threadId: workbenchPluginThread,
      ref: { kind: 'quick', id: 'home' }
    })
    expect(api.setWorkbenchActive.mock.calls).toEqual([
      [{ active: true }],
      [{ active: false }],
      [{ active: true }],
      [{ active: false }],
      [{ active: true }]
    ])
    await click('返回')
    await click('看板')
    await click('关闭插件页面')
    expect(element.querySelector('iframe')).toBeNull()
  })

  it('mounts one settings surface at a time, saves changed fields and never retries an uncertain action', async () => {
    const { api, click, element } = await mount()
    await click('自定义页面')
    expect(api.open).toHaveBeenCalledWith({
      threadId: workbenchPluginThread,
      ref: { kind: 'entry', id: 'custom' }
    })
    await click('显示设置')
    expect(element.querySelector('iframe')).toBeNull()
    expect(api.settings).toHaveBeenCalledWith({ id: 'form' })
    const color = element.querySelector('select')!
    await act(async () => {
      color.value = 'green'
      color.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click('测试连接')
    expect(api.settings).toHaveBeenCalledOnce()
    await click('保存设置')
    expect(api.settings).toHaveBeenLastCalledWith({ id: 'form', changes: { color: 'green' } })
    api.settings.mockRejectedValueOnce(new Error('connection lost'))
    await click('测试连接')
    expect(api.settings).toHaveBeenLastCalledWith({ id: 'form', action: 'check' })
    expect(element.textContent).toContain('无法确认操作结果')
    await click('重新读取')
    expect(api.settings).toHaveBeenCalledTimes(4)
    expect(api.settings).toHaveBeenLastCalledWith({ id: 'form' })
    await click('显示设置')
    expect(api.setWorkbenchActive).toHaveBeenLastCalledWith({ active: false })
  })

  it('removes a disabled app without starting it again', async () => {
    const { api, click, element, entries, listeners } = await mount()
    await click('看板')
    entries.shift()
    await act(async () => {
      for (const listener of listeners) listener(['homeentry'])
    })
    expect(element.querySelector('iframe')).toBeNull()
    expect(element.textContent).toContain('此插件已不可用')
    expect(api.open).toHaveBeenCalledOnce()
  })

  it('discards unsaved edits when the underlying plugin is reloaded with the same id', async () => {
    const { api, click, element, listeners } = await mount()
    await click('显示设置')
    const color = element.querySelector('select')!
    await act(async () => {
      color.value = 'green'
      color.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(element.textContent).toContain('保存设置')
    await act(async () => {
      for (const listener of listeners) {
        listener(['foreign'])
        listener([])
      }
    })
    expect(element.querySelector('select')?.value).toBe('green')
    await act(async () => {
      for (const listener of listeners) listener(['form'])
    })
    expect(element.querySelector('form')).toBeNull()
    expect(api.settings).toHaveBeenCalledOnce()
    expect(api.setWorkbenchActive).toHaveBeenLastCalledWith({ active: false })
  })
})
