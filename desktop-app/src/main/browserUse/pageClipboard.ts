import type { BrowserClipboardItems } from './BrowserTabData'

// Sent to the approved document as a fixed function. No Node objects, IPC,
// debugger endpoint, system clipboard or reusable application token cross it.
export function installPageClipboard(key: string, origin: string, maxBytes: number): boolean {
  if (location.origin !== origin) return false
  const original = navigator.clipboard
  const target = original ?? ({} as Clipboard)
  const saved = new Map<string, PropertyDescriptor | undefined>()
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  type Request = ReturnType<typeof Promise.withResolvers<BrowserClipboardItems>> & {
    payload: string
  }
  const queue: Request[] = []
  let waiting: ((value: string | null) => void) | undefined
  let active = true
  const unavailable = (): DOMException =>
    new DOMException('Clipboard unavailable', 'NotAllowedError')
  const send = (): void => {
    if (!waiting || !queue.length) return
    const resolve = waiting
    waiting = undefined
    resolve(queue[0].payload)
  }
  const request = (items?: BrowserClipboardItems): Promise<BrowserClipboardItems> => {
    if (!active || queue.length >= 16) throw unavailable()
    const payload = items ? JSON.stringify(items) : 'read'
    if (payload.length > maxBytes * 8) throw unavailable()
    const entry = Promise.withResolvers<BrowserClipboardItems>()
    queue.push({ ...entry, payload })
    send()
    return entry.promise
  }
  const blob = (entry: BrowserClipboardItems[number]['entries'][number]): Blob =>
    new Blob(
      ['text' in entry ? entry.text : Uint8Array.from(atob(entry.base64), (c) => c.charCodeAt(0))],
      { type: entry.mimeType }
    )
  const methods = {
    async readText(): Promise<string> {
      const entry = (await request())
        .flatMap((item) => item.entries)
        .find((entry) => entry.mimeType === 'text/plain')
      return entry ? blob(entry).text() : ''
    },
    async writeText(text: string): Promise<void> {
      if (arguments.length === 0) throw new TypeError('Missing clipboard text')
      await request([
        {
          entries: [{ mimeType: 'text/plain', text: String(text) }],
          presentationStyle: 'unspecified'
        }
      ])
    },
    async read(): Promise<ClipboardItem[]> {
      return (await request()).map(({ entries, presentationStyle = 'unspecified' }) => {
        const values = Object.fromEntries(entries.map((entry) => [entry.mimeType, blob(entry)]))
        if (typeof ClipboardItem === 'function')
          return new ClipboardItem(values, { presentationStyle })
        return {
          types: Object.keys(values),
          presentationStyle,
          async getType(type: string): Promise<Blob> {
            if (!Object.hasOwn(values, type))
              throw new DOMException('Unknown clipboard type', 'NotFoundError')
            return values[type]
          }
        } as ClipboardItem
      })
    },
    async write(items: ClipboardItem[]): Promise<void> {
      if (!items.length) return
      if (items.length > 16) throw unavailable()
      const data: BrowserClipboardItems = []
      let bytes = 0
      for (const item of items) {
        if (item.types.length > 16) throw unavailable()
        const entries: BrowserClipboardItems[number]['entries'] = []
        for (const mimeType of item.types) {
          const value = await item.getType(mimeType)
          bytes += value.size
          if (bytes > maxBytes) throw unavailable()
          if (mimeType.startsWith('text/')) entries.push({ mimeType, text: await value.text() })
          else {
            const binary = new Uint8Array(await value.arrayBuffer())
            let raw = ''
            for (let i = 0; i < binary.length; i += 8192)
              raw += String.fromCharCode(...binary.subarray(i, i + 8192))
            entries.push({ mimeType, base64: btoa(raw) })
          }
        }
        data.push({ entries, presentationStyle: item.presentationStyle ?? 'unspecified' })
      }
      await request(data)
    }
  }
  const restore = (
    object: object,
    name: string,
    current: unknown,
    old?: PropertyDescriptor
  ): void => {
    if (Object.getOwnPropertyDescriptor(object, name)?.value !== current) return
    if (old) Object.defineProperty(object, name, old)
    else Reflect.deleteProperty(object, name)
  }
  const dispose = (): void => {
    if (!active) return
    active = false
    removeEventListener('pagehide', dispose)
    for (const entry of queue.splice(0)) entry.reject(unavailable())
    waiting?.(null)
    for (const [name, method] of Object.entries(methods))
      restore(target, name, method, saved.get(name))
    if (!original) restore(navigator, 'clipboard', target, previous)
    Reflect.deleteProperty(globalThis, key)
  }
  // One pending promise while idle. A reply also arms the next request, so
  // concurrent page reads/writes retain FIFO order without polling the page.
  const next = (reply?: BrowserClipboardItems | null): Promise<string | null> | null => {
    if (!active) return null
    if (reply !== undefined) {
      const prior = queue.shift()
      if (reply === null) prior?.reject(unavailable())
      else prior?.resolve(reply)
    }
    return new Promise((resolve) => {
      waiting = resolve
      send()
    })
  }
  try {
    for (const [name, method] of Object.entries(methods)) {
      saved.set(name, Object.getOwnPropertyDescriptor(target, name))
      Object.defineProperty(target, name, { configurable: true, writable: true, value: method })
    }
    if (!original)
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: target })
    Object.defineProperty(globalThis, key, { configurable: true, value: { next, dispose } })
    addEventListener('pagehide', dispose, { once: true })
    return true
  } catch {
    dispose()
    return false
  }
}
