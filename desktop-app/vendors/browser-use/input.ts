// Adapted from OpenCode gui-plugins/src/browser/chromium.ts (MIT).
import type { Debugger } from 'electron'
import type { Point } from './element'
import type { Operation } from './operation'

export type Send = <T = void>(method: string, params?: object) => Promise<T>

function modifiers(keys: string[] = []): number {
  const flags: Record<string, number> = {
    Alt: 1,
    Control: 2,
    Meta: 4,
    Shift: 8,
    ControlOrMeta: process.platform === 'darwin' ? 4 : 2
  }
  return keys.reduce((mask, k) => mask | flags[k], 0)
}

export async function pressKey(send: Send, chord: string): Promise<string> {
  const separator = chord.length > 1 ? chord.indexOf('+') : -1
  const mask = separator > 0 ? modifiers([chord.slice(0, separator)]) : 0
  const name = chord.slice(separator + 1)
  const key = name === 'Space' ? ' ' : mask & 8 && name.length === 1 ? name.toUpperCase() : name
  const codes: Record<string, number> = {
    Enter: 13,
    Tab: 9,
    Escape: 27,
    Backspace: 8,
    Delete: 46,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
    Home: 36,
    End: 35,
    PageUp: 33,
    PageDown: 34
  }
  const code = /^[a-z]$/i.test(key)
    ? 'Key' + key.toUpperCase()
    : /^\d$/.test(key)
      ? 'Digit' + key
      : key === ' '
        ? 'Space'
        : key
  const text = mask & 6 ? '' : key === 'Enter' ? '\r' : key.length === 1 ? key : ''
  const props = {
    key,
    code,
    // ASCII punctuation does not share the virtual-key table. For example
    // '{' is 123, which would be VK_F12. Send punctuation as text only.
    windowsVirtualKeyCode:
      codes[key] ?? (/^[a-z0-9 ]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0),
    modifiers: mask
  }
  await send('Input.dispatchKeyEvent', {
    ...props,
    type: text ? 'keyDown' : 'rawKeyDown',
    text,
    ...(mask & 6 ? { commands: ['selectAll'] } : {})
  })
  await send('Input.dispatchKeyEvent', { ...props, type: 'keyUp' })
  return 'pressed'
}

export async function pointerAction(
  cdp: Debugger,
  send: Send,
  op: Operation,
  point: Point
): Promise<string> {
  const mouse = (type: string, at: Point, extra: object = {}): Promise<void> =>
    send('Input.dispatchMouseEvent', { type, ...at, ...extra })
  if (op.action === 'scroll') {
    await mouse('mouseWheel', point, { deltaX: op.deltaX ?? 0, deltaY: op.deltaY ?? 0 })
    return 'scrolled'
  }
  await mouse('mouseMoved', point)
  if (op.action === 'move' || op.action === 'hover') return 'moved'
  if (op.path) {
    // HTML5 DnD uses a separate browser drag loop. Relay its payload within
    // this document only, without serializing it into the tool result.
    let data: unknown
    const intercept = (_event: unknown, method: string, params: { data: unknown }): void => {
      if (method === 'Input.dragIntercepted') data = params.data
    }
    await send('Input.setInterceptDrags', { enabled: true })
    cdp.on('message', intercept)
    const end = op.path.at(-1)!
    try {
      await mouse('mousePressed', point, { button: 'left', buttons: 1, clickCount: 1 })
      for (const p of op.path.slice(1)) await mouse('mouseMoved', p, { button: 'left', buttons: 1 })
      if (data)
        for (const type of ['dragEnter', 'dragOver', 'drop'])
          await send('Input.dispatchDragEvent', { type, ...end, data })
      await mouse('mouseReleased', end, { button: 'left', clickCount: 1 })
      return 'dragged'
    } finally {
      cdp.off('message', intercept)
      // Detaching also clears the interception if the document was revoked.
      await send('Input.setInterceptDrags', { enabled: false })
    }
  }
  const button = op.button ?? 'left'
  const buttons = { left: 1, right: 2, middle: 4 }[button]
  for (let count = 1; count <= (op.action === 'double_click' ? 2 : 1); count++) {
    const detail = { button, clickCount: count, modifiers: modifiers(op.modifiers) }
    await mouse('mousePressed', point, { ...detail, buttons })
    await mouse('mouseReleased', point, detail)
  }
  return 'clicked'
}
