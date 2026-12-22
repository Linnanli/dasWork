export type SidebarCommand =
  | 'toggle'
  | 'new'
  | 'palette'
  | 'activity'
  | 'previous'
  | 'next'
  | 'rename'
  | 'pin'
  | 'read'
  | 'archive'
  | 'link'
  | 'path'
  | number
export function commandForKey(event: KeyboardEvent, mac: boolean): SidebarCommand | undefined {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return
  if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return
  const key = event.code?.replace(/^Key|^Digit/, '').toLowerCase() || event.key.toLowerCase()
  if (event.altKey && event.shiftKey) return
  if (event.altKey) return ({ u: 'activity', r: 'rename', p: 'pin', l: 'link' } as const)[key]
  if (event.shiftKey)
    return (
      {
        s: 'toggle',
        p: 'palette',
        bracketleft: 'previous',
        bracketright: 'next',
        '[': 'previous',
        ']': 'next',
        u: 'read',
        a: 'archive',
        c: 'path'
      } as const
    )[key]
  if (/^[1-9]$/.test(key)) return Number(key) - 1
  return ({ b: 'toggle', n: 'new', k: 'palette' } as const)[key]
}

export function localKeyTarget(event: KeyboardEvent): boolean {
  if (document.querySelector('[role="dialog"][data-state="open"],[role="menu"][data-state="open"]'))
    return true
  if (event.target instanceof Element && event.target.closest('.aui-lexical-input')) return false
  return (
    event.target instanceof Element &&
    !!event.target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable=false]),.xterm,[role="textbox"]'
    )
  )
}
