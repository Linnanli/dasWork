import type { NativeContextMenuItem } from '../../../shared/nativeContextMenuApi'
import { toast } from 'sonner'
export type Action = {
  label: string
  icon?: Extract<NativeContextMenuItem, { type: 'action' }>['icon']
  invoke: () => unknown
  groupLabel?: string
  accelerator?: string
  checked?: boolean
  disabled?: boolean
}
export type Child = Action | null
export type Actions = (Child | { label: string; icon?: Action['icon']; children: Child[] })[]

export function run(action: () => unknown): void {
  try {
    void Promise.resolve(action()).catch(showError)
  } catch (error) {
    showError(error)
  }
}
function showError(error: unknown): void {
  toast.error(error instanceof Error ? error.message : '操作失败，请重试')
}

export function nativeMenu(
  event: React.MouseEvent | React.KeyboardEvent,
  actions: Actions | Promise<Actions>
): void {
  event.preventDefault()
  event.stopPropagation()
  const target = event.currentTarget
  const rect = target.getBoundingClientRect()
  const point =
    'clientX' in event && (event.clientX || event.clientY)
      ? { x: event.clientX, y: event.clientY }
      : { x: Math.max(0, Math.round(rect.left + 14)), y: Math.max(0, Math.round(rect.bottom)) }
  const handlers: Action[] = []
  function leaf(action: Child): Exclude<NativeContextMenuItem, { type: 'submenu' }> {
    if (!action) return { type: 'separator' }
    const { label, icon, checked, accelerator, disabled } = action
    return {
      type: 'action',
      id: String(handlers.push(action) - 1),
      label: label.slice(0, 256),
      icon,
      checked,
      accelerator,
      enabled: !disabled
    }
  }
  run(async () => {
    const available = await actions
    if (target instanceof HTMLElement && !target.isConnected) return
    const menu = available.map(
      (action): NativeContextMenuItem =>
        action && 'children' in action
          ? {
              type: 'submenu',
              label: action.label,
              icon: action.icon,
              items: action.children.map(leaf)
            }
          : leaf(action)
    )
    const id = await window.desktopApp.nativeContextMenu.show(menu, point)
    if (id !== null) {
      const action = handlers[Number(id)]
      if (action && !action.disabled) await action.invoke()
    } else if (target instanceof HTMLElement && target.isConnected) {
      const trigger = target.matches('button,[tabindex]')
        ? target
        : target.querySelector<HTMLElement>('button')
      trigger?.focus({ preventScroll: true })
    }
  })
}

export function isMenuKey(event: React.KeyboardEvent): boolean {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
}
