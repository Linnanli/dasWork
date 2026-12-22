import { describe, expect, it, vi } from 'vitest'

import type { MenuItemConstructorOptions, WebContents } from 'electron'

import { createNativeContextMenuHandler, createWindowContextMenuTemplate } from './contextMenu'

function clickMenuItem(
  template: ReturnType<typeof createWindowContextMenuTemplate>,
  label: string
): void {
  const item = template.find((entry) => entry.label === label)

  expect(item?.click).toBeTypeOf('function')
  ;(item?.click as () => void)()
}

describe('window context menu', () => {
  it('offers inspect element and reload actions for the clicked position', () => {
    const inspectElement = vi.fn()
    const openDevTools = vi.fn()
    const reload = vi.fn()

    const template = createWindowContextMenuTemplate(
      { inspectElement, openDevTools, reload },
      { x: 12, y: 34 }
    )

    expect(template.map((item) => item.label ?? item.role ?? item.type)).toEqual([
      'copy',
      'paste',
      'separator',
      '检查元素',
      '打开控制台',
      '刷新页面'
    ])

    clickMenuItem(template, '检查元素')
    clickMenuItem(template, '打开控制台')
    clickMenuItem(template, '刷新页面')

    expect(inspectElement).toHaveBeenCalledWith(12, 34)
    expect(openDevTools).toHaveBeenCalledWith({ mode: 'undocked' })
    expect(reload).toHaveBeenCalledOnce()
  })
})

describe('native action context menu', () => {
  it('returns the selected menu item identifier', async () => {
    let template: MenuItemConstructorOptions[] = []
    const popup = vi.fn(({ callback }: { callback?: () => void }) => {
      const closeItem = template.find((item) => item.id === 'close')
      expect(closeItem?.click).toBeTypeOf('function')
      ;(closeItem?.click as () => void)()
      callback?.()
    })
    const menuBuilder = {
      buildFromTemplate: vi.fn((nextTemplate: MenuItemConstructorOptions[]) => {
        template = nextTemplate
        return { popup }
      })
    }
    const handler = createNativeContextMenuHandler(menuBuilder, () => undefined)

    await expect(
      handler(
        { sender: {} as WebContents },
        {
          items: [
            { type: 'action', id: 'close', label: '关闭' },
            { type: 'separator' },
            { type: 'action', id: 'close-others', label: '关闭其他标签页', enabled: false }
          ]
        }
      )
    ).resolves.toBe('close')

    expect(menuBuilder.buildFromTemplate).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'close', label: '关闭', enabled: true }),
      { type: 'separator' },
      expect.objectContaining({ id: 'close-others', label: '关闭其他标签页', enabled: false })
    ])
  })

  it('positions a single window menu at the current zoom and never registers shortcuts globally', async () => {
    const window = { webContents: { getZoomFactor: () => 1.25 } } as Electron.BrowserWindow
    const buildFromTemplate = vi.fn((items: MenuItemConstructorOptions[]) => ({
      popup: ({ callback, ...options }: Electron.PopupOptions) => {
        expect(options).toEqual({ window, x: 25, y: 15 })
        const submenu = items[0].submenu as MenuItemConstructorOptions[]
        expect(submenu[0]).toMatchObject({ type: 'checkbox', checked: true, enabled: false })
        expect(submenu[1]).toMatchObject({
          accelerator: 'CmdOrCtrl+Alt+P',
          registerAccelerator: false
        })
        clickMenuItem(submenu, '置顶')
        callback?.()
      }
    }))
    const handle = createNativeContextMenuHandler({ buildFromTemplate }, () => window)
    const event = { sender: {} as WebContents }
    const submenu = {
      type: 'submenu',
      label: '分区',
      items: [
        { type: 'action', id: 'current', label: '已选', checked: true, enabled: false },
        { type: 'action', id: 'pin', label: '置顶', accelerator: 'CmdOrCtrl+Alt+P' }
      ]
    }
    await expect(handle(event, { point: { x: 20, y: 12 }, items: [submenu] })).resolves.toBe('pin')
    await expect(handle(event, { items: [{ ...submenu, items: [submenu] }] })).rejects.toThrow()
    expect(buildFromTemplate).toHaveBeenCalledOnce()
  })

  it('returns null when the menu closes without an action', async () => {
    const handler = createNativeContextMenuHandler(
      {
        buildFromTemplate: () => ({ popup: ({ callback }) => callback?.() })
      },
      () => undefined
    )

    await expect(
      handler(
        { sender: {} as WebContents },
        { items: [{ type: 'action', id: 'close', label: '关闭' }] }
      )
    ).resolves.toBeNull()
  })
})
