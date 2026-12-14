import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { browserOperation, BrowserOperationError, BrowserPage } from '../../../vendors/browser-use'

const button = { role: 'button', name: 'Save', exact: true }

function fixture(execute: (method: string, params: object) => unknown): {
  page: BrowserPage
  writes: Set<string>
  methods: string[]
  detached: () => boolean
} {
  let attached = false
  const writes = new Set<string>()
  const methods: string[] = []
  const contents = {
    debugger: {
      isAttached: () => attached,
      attach: () => {
        attached = true
      },
      detach: () => {
        attached = false
      },
      sendCommand: async (method: string, params: object) => {
        methods.push(method)
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } }
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 10 }
        if (
          method === 'Runtime.callFunctionOn' &&
          'returnByValue' in params &&
          !params.returnByValue
        )
          return { result: { objectId: 'target' } }
        if (method === 'DOM.describeNode') return { node: { backendNodeId: 7 } }
        return execute(method, params)
      }
    },
    isDestroyed: () => false
  } as unknown as WebContents
  return {
    page: new BrowserPage(() => contents, undefined, writes),
    writes,
    methods,
    detached: () => !attached
  }
}

describe('bounded browser page operations', () => {
  it('does not expose scripts, clipboard and system accelerators or conflicting targets', () => {
    for (const operation of [
      { action: 'evaluate', script: 'x' },
      { action: 'click', locator: { ...button, script: 'x' } },
      { action: 'read', locator: button, property: 'attribute', attribute: 'onclick' },
      { action: 'read', locator: button, property: 'attribute', attribute: 'value' },
      { action: 'read', locator: { css: 'input[value^="prefix"]' }, property: 'count' },
      { action: 'click', locator: button, ref: 'e1' },
      { action: 'fill', frame: ['iframe'], ref: 'e1', text: 'x' },
      { action: 'read', locator: { nth: 0 } },
      { action: 'click', x: 1 },
      { action: 'move', x: -1, y: 4 },
      { action: 'scroll', deltaY: 0 },
      { action: 'drag', path: Array(257).fill({ x: 0, y: 0 }) },
      { action: 'screenshot', fullPage: true, locator: button },
      { action: 'select', locator: { css: 'select' }, values: [{ label: 'First', index: 2 }] },
      { action: 'wait', delayMs: 25001 },
      { action: 'wait', waitFor: 'ready', state: 'visible' },
      { action: 'wait', locator: button, loadState: 'load' },
      ...[
        'Control+V',
        'ControlOrMeta+C',
        'Meta+X',
        'Shift+Delete',
        'Shift+Insert',
        'Meta+Q',
        'Alt+F4',
        'Control+Shift+I',
        'F12',
        'Control+L'
      ].map((key) => ({ action: 'keypress', key }))
    ])
      expect(browserOperation.safeParse(operation).success, JSON.stringify(operation)).toBe(false)
    for (const key of [
      'Backspace',
      'Tab',
      'Shift+Tab',
      'Enter',
      'ControlOrMeta+A',
      'ArrowDown',
      'x'
    ])
      expect(browserOperation.safeParse({ action: 'keypress', key }).success, key).toBe(true)
  })

  it('passes page text as data and never interpolates it into an evaluation', async () => {
    const text = '");globalThis.shouldNotRun=true;//'
    const { page } = fixture((method, params) => {
      expect(method).toBe('Runtime.callFunctionOn')
      const args = params as {
        functionDeclaration: string
        arguments: [{ value: { action: string; text?: string } }]
      }
      expect(args.functionDeclaration).not.toContain(text)
      expect(params).not.toHaveProperty('expression')
      const request = args.arguments[0].value
      if (request.action === 'actionable') return { result: { value: true } }
      expect(request.text).toBe(text)
      return { result: { value: 'edited' } }
    })
    await expect(
      page.execute(
        { action: 'fill', locator: { label: '测试' }, text },
        new AbortController().signal,
        'data'
      )
    ).resolves.toBe('edited')
  })

  it('stops an unresponsive renderer and does not submit an edit after cancellation', async () => {
    const controller = new AbortController()
    const { page, methods, detached, writes } = fixture(() => {
      controller.abort()
      return new Promise<never>(() => {})
    })
    await expect(
      page.execute({ action: 'click', locator: button }, controller.signal, 'stop')
    ).rejects.toThrow('cancelled')
    expect(methods.filter((m) => m === 'Runtime.callFunctionOn')).toHaveLength(1)
    expect(writes.size).toBe(0)
    expect(detached()).toBe(true)
  })

  it('does not retry an uncertain mouse release after a document change', async () => {
    const { page, writes, methods, detached } = fixture((method, params) => {
      if (method === 'Runtime.callFunctionOn')
        return { result: { value: { point: { x: 30, y: 30 } } } }
      if (
        method === 'Input.dispatchMouseEvent' &&
        (params as { type: string }).type === 'mouseReleased'
      )
        throw new Error('private fixture detail')
      return {}
    })
    const action = { action: 'click', x: 30, y: 30 } as const
    const submit = (): ReturnType<BrowserPage['execute']> =>
      page.execute(action, new AbortController().signal, 'click')
    await expect(submit()).rejects.toThrow(
      /^unknown_result: document or connection changed during action\. Do not retry\.$/
    )
    await expect(submit()).rejects.toThrow('duplicate_call')
    expect(writes.has('click')).toBe(true)
    expect(methods.filter((m) => m === 'Input.dispatchMouseEvent')).toHaveLength(3)
    expect(detached()).toBe(true)
  })

  it('acknowledges a delivered click if its release already started the next document', async () => {
    let changed = false
    const contents = {
      debugger: {
        isAttached: () => false,
        attach: vi.fn(),
        sendCommand: async (method: string, params: { type?: string; returnByValue?: boolean }) => {
          if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } }
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 3 }
          if (method === 'Runtime.callFunctionOn' && params.returnByValue === false)
            return { result: { objectId: 'target' } }
          if (method === 'DOM.describeNode') return { node: { backendNodeId: 7 } }
          if (method === 'Runtime.callFunctionOn')
            return { result: { value: { point: { x: 20, y: 50 } } } }
          if (params.type === 'mouseReleased') changed = true
          return {}
        }
      },
      isDestroyed: () => false
    } as unknown as WebContents
    const page = new BrowserPage(() => {
      if (changed) throw new BrowserOperationError('document_changed: request a fresh snapshot.')
      return contents
    })
    await expect(
      page.execute({ action: 'click', x: 20, y: 50 }, new AbortController().signal, 'click')
    ).resolves.toBe('clicked')
    await expect(
      page.execute({ action: 'snapshot' }, new AbortController().signal, 'next')
    ).rejects.toThrow('document_changed')
  })

  it('never dispatches ASCII punctuation as a function key', async () => {
    const keys: object[] = []
    const { page } = fixture((method, params) => {
      if (method === 'Runtime.callFunctionOn') return { result: { value: 'key' } }
      if (method === 'Input.dispatchKeyEvent') keys.push(params)
      return {}
    })
    await page.execute(
      { action: 'keypress', key: '{' },
      new AbortController().signal,
      'punctuation'
    )
    expect(keys).toMatchObject([
      { type: 'keyDown', text: '{', windowsVirtualKeyCode: 0 },
      { type: 'keyUp', windowsVirtualKeyCode: 0 }
    ])
  })

  it('leaves an existing debugger untouched', async () => {
    const detach = vi.fn()
    const contents = { debugger: { isAttached: () => true, detach } } as unknown as WebContents
    await expect(
      new BrowserPage(() => contents).execute(
        { action: 'snapshot' },
        new AbortController().signal,
        'snapshot'
      )
    ).rejects.toThrow('debugger in use')
    expect(detach).not.toHaveBeenCalled()
  })
})
