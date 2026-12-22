// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { commandForKey, localKeyTarget } from './sidebarShortcuts'

describe.each([true, false])('sidebar keyboard shortcuts (mac=%s)', (mac) => {
  const command = (code: string, modifiers: KeyboardEventInit = {}): unknown =>
    commandForKey(
      new KeyboardEvent('keydown', { code, metaKey: mac, ctrlKey: !mac, ...modifiers }),
      mac
    )

  it('uses the platform modifier for navigation and conversation actions', () => {
    expect(command('KeyB')).toBe('toggle')
    expect(command('KeyN')).toBe('new')
    expect(command('KeyK')).toBe('palette')
    for (let n = 1; n <= 9; n++) expect(command('Digit' + n)).toBe(n - 1)
    const shift = { shiftKey: true }
    expect(command('KeyS', shift)).toBe('toggle')
    expect(command('KeyP', shift)).toBe('palette')
    expect(command('BracketLeft', shift)).toBe('previous')
    expect(command('BracketRight', shift)).toBe('next')
    expect(command('KeyU', shift)).toBe('read')
    expect(command('KeyA', shift)).toBe('archive')
    expect(command('KeyC', shift)).toBe('path')
    const alt = { altKey: true }
    expect(command('KeyU', alt)).toBe('activity')
    expect(command('KeyR', alt)).toBe('rename')
    expect(command('KeyP', alt)).toBe('pin')
    expect(command('KeyL', alt)).toBe('link')
  })

  it('ignores unrelated modifiers, IME composition and held keys', () => {
    expect(command('KeyB', { metaKey: !mac, ctrlKey: mac })).toBeUndefined()
    expect(command('KeyN', { metaKey: true, ctrlKey: true })).toBeUndefined()
    expect(command('KeyU', { altKey: true, shiftKey: true })).toBeUndefined()
    expect(command('KeyT')).toBeUndefined()
    expect(command('Digit0')).toBeUndefined()
    expect(command('KeyN', { isComposing: true })).toBeUndefined()
    expect(command('KeyA', { shiftKey: true, repeat: true })).toBeUndefined()
  })
})

it('leaves keyboard events to focused inputs, terminals and open menus or dialogs', () => {
  const local = (markup: string): boolean => {
    const container = document.createElement('div')
    container.innerHTML = markup
    document.body.append(container)
    try {
      const event = new KeyboardEvent('keydown', { code: 'KeyB' })
      container.querySelector('[tabindex]')!.dispatchEvent(event)
      return localKeyTarget(event)
    } finally {
      container.remove()
    }
  }
  expect(local('<input tabindex="0">')).toBe(true)
  expect(local('<div class="xterm"><span tabindex="0"></span></div>')).toBe(true)
  expect(local('<div contenteditable="true" tabindex="0"></div>')).toBe(true)
  expect(local('<div role="menu" data-state="open"></div><button tabindex="0"></button>')).toBe(
    true
  )
  expect(local('<div role="dialog" data-state="open"></div><button tabindex="0"></button>')).toBe(
    true
  )
  expect(local('<div class="aui-lexical-input" contenteditable="true" tabindex="0"></div>')).toBe(
    false
  )
  expect(local('<button tabindex="0"></button>')).toBe(false)
})
