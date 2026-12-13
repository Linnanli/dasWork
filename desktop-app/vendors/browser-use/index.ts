// OpenCode plugin-browser/src/rpc.ts and gui-plugins/src/browser/{cdp,chromium}.ts
// adapted for the existing DasWork WebContentsView and Zod boundary. See LICENSE.
import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { z } from 'zod'
import { documentRefs } from './refs'
import { accessibilitySnapshot, type AXNode } from './snapshot'

export const browserOperation = z
  .strictObject({
    action: z.enum(['snapshot', 'click', 'append', 'fill', 'wait', 'scroll', 'screenshot']),
    ref: z
      .string()
      .regex(/^@?e[1-9][0-9]*$/u)
      .optional()
      .describe('Element from the latest snapshot, required for click, scroll, append or fill.'),
    text: z
      .string()
      .max(10_000)
      .optional()
      .describe('Text to append or fill. Optional filter for snapshot.'),
    waitFor: z
      .string()
      .min(1)
      .max(256)
      .optional()
      .describe('Wait for this visible page text before the action. Required for wait.'),
    timeoutMs: z.number().int().min(1).max(25_000).optional()
  })
  .refine(({ action, ref, text, waitFor, timeoutMs }) => {
    if (timeoutMs !== undefined && !waitFor) return false
    switch (action) {
      case 'snapshot':
        return !ref
      case 'wait':
        return !!waitFor && !ref && text === undefined
      case 'screenshot':
        return !ref && text === undefined
      case 'scroll':
      case 'click':
        return !!ref && text === undefined
      case 'append':
        return !!ref && !!text
      case 'fill':
        return !!ref && text !== undefined
    }
  })
type Operation = z.infer<typeof browserOperation>

export class BrowserOperationError extends Error {}

// Run in an isolated world on the resolved node. Never evaluate model code or
// send keys to whichever field currently has focus. Check and mutate in one task.
const operateOnElement = `function (action, text) {
  if (!(this instanceof HTMLElement) || !this.isConnected || this.ownerDocument !== document ||
      this.matches(':disabled, [aria-disabled="true"]') || this.closest('[inert]') ||
      !this.checkVisibility({visibilityProperty:true, opacityProperty:true})) return 'stale_ref'
  if (this.matches('input[type=password],input[type=file],input[autocomplete~=one-time-code]') ||
      this.closest('label')?.control?.type === 'file') return 'user_required'
  if (action === 'scroll') {
    this.scrollIntoView({block: 'center', behavior:'instant'})
    return 'scrolled'
  }
  if (action === 'click') {
    this.click()
    return 'clicked'
  }
  if (!(this instanceof HTMLTextAreaElement ||
    this instanceof HTMLInputElement && ['text','search','url','tel','email'].includes(this.type)) ||
    this.readOnly || /password|one-time-code|cc-|webauthn/i.test(this.autocomplete) ||
    /password|验证码|密码|security code|one.time.code|\\botp\\b/i.test([this.name,this.id,this.placeholder,this.getAttribute('aria-label')].join(' '))) return 'user_required'
  if (action === 'readable') return 'readable'
  const value = action === 'append' ? this.value + text : text
  if (this.maxLength >= 0 && value.length > this.maxLength) return 'field_limit'
  this.value = value
  this.dispatchEvent(new InputEvent('input', { bubbles:true, composed:true, data:text, inputType:'insertText' }))
  return 'edited'
}`

type PageImage = { imageUrl: string }

// Adapted from gui-plugins/browser/{agent-rendering,capture,chromium}.ts.
// Wake the existing surface only for capture. A hidden window without a first
// frame may never paint on macOS. Never return an earlier frame or show the app.
async function captureViewport(
  contents: WebContents,
  signal: AbortSignal,
  check: () => void,
  executionContextId: number
): Promise<PageImage> {
  const throttle = contents.getBackgroundThrottling()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(2500)])
  const capture = async (): Promise<PageImage> => {
    contents.setBackgroundThrottling(false)
    contents.invalidate()
    const { result } = await contents.debugger.sendCommand('Runtime.evaluate', {
      contextId: executionContextId,
      awaitPromise: true,
      returnByValue: true,
      expression: `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
        resolve(!Array.from(document.querySelectorAll('input[type="password"],input[autocomplete~="one-time-code"],input[autocomplete^="cc-"]')).some(field => field.checkVisibility()))
      )))`
    })
    check()
    deadline.throwIfAborted()
    if (result.value !== true)
      throw new BrowserOperationError('user_required: cannot capture login or payment controls.')
    const image = await contents.capturePage(undefined, { stayAwake: true, stayHidden: false })
    check()
    deadline.throwIfAborted()
    const { width, height } = image.getSize()
    if (width < 4 || height < 4)
      throw new BrowserOperationError('capture_unavailable: restore the original tab.')
    const scale = Math.min(1, 1600 / width, 1600 / height)
    const output =
      scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)) }) : image
    const bytes = output.toJPEG(82)
    if (!bytes.length || bytes.length > 4 * 1024 * 1024)
      throw new BrowserOperationError('capture_unavailable: invalid image size.')
    return { imageUrl: 'data:image/jpeg;base64,' + bytes.toString('base64') }
  }
  try {
    check()
    return await Promise.race([
      capture(),
      new Promise<never>((_, reject) => {
        deadline.addEventListener(
          'abort',
          () =>
            reject(
              new BrowserOperationError(
                'capture_unavailable: no fresh frame. Restore the original window. Do not repeat edits.'
              )
            ),
          { once: true }
        )
      })
    ])
  } finally {
    if (!contents.isDestroyed()) contents.setBackgroundThrottling(throttle)
  }
}

let nextRef = 0

/** One referenced document for the lifetime of the granting turn. */
export class BrowserPage {
  private readonly refs = documentRefs()
  private busy = false
  private readonly writes = new Set<string>()

  constructor(
    private readonly current: () => WebContents,
    private initialViewport?: Electron.Size
  ) {}

  async execute(op: Operation, signal: AbortSignal, callId: string): Promise<string | PageImage> {
    signal.throwIfAborted()
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    const contents = this.current()
    const cdp = contents.debugger
    if (cdp.isAttached()) throw new BrowserOperationError('browser_unavailable: debugger in use.')
    const check = (): void => {
      signal.throwIfAborted()
      if (this.current() !== contents) throw new BrowserOperationError('document_changed')
    }
    const send = async <T>(method: string, params: object = {}): Promise<T> => {
      check()
      const result = await cdp.sendCommand(method, params)
      check()
      return result as T
    }
    this.busy = true
    let attached = false
    let checkpoint = 'attach'
    let submitted = false
    try {
      cdp.attach('1.3')
      attached = true
      // Detached WebContentsView starts at 0 × 0 on macOS. Let Chromium lay
      // out this document before targeting elements or checking sensitive fields.
      if (this.initialViewport) {
        checkpoint = 'viewport'
        const { width, height } = this.initialViewport
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 0,
          mobile: false
        })
        this.initialViewport = undefined
      }
      checkpoint = 'snapshot'
      const tree = () => send<{ nodes: AXNode[] }>('Accessibility.getFullAXTree')
      if (op.waitFor) {
        const deadline = Date.now() + (op.timeoutMs ?? 10_000)
        while (true) {
          const { nodes } = await tree()
          if (
            nodes.some(
              (n) =>
                !n.ignored &&
                n.role?.value === 'StaticText' &&
                String(n.name?.value).includes(op.waitFor!)
            )
          )
            break
          if (Date.now() >= deadline)
            throw new BrowserOperationError('condition_unmet: timed out before action.')
          await delay(150, undefined, { signal })
        }
        if (op.action === 'wait') return 'condition_met'
      }
      const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>(
        'Page.getFrameTree'
      )
      const frameId = frameTree.frame.id
      const { executionContextId } = await send<{ executionContextId: number }>(
        'Page.createIsolatedWorld',
        {
          frameId,
          worldName: 'daswork-browser-use'
        }
      )
      if (op.action === 'screenshot') {
        checkpoint = 'capture'
        return await captureViewport(contents, signal, check, executionContextId)
      }
      const operate = async (backendNodeId: number, action: string): Promise<string> => {
        const { object } = await send<{ object: { objectId?: string } }>('DOM.resolveNode', {
          backendNodeId,
          executionContextId
        })
        if (!object.objectId) throw new BrowserOperationError('stale_ref')
        if (action !== 'readable') {
          if (this.writes.has(callId))
            throw new BrowserOperationError('duplicate_call: do not replay.')
          this.writes.add(callId)
          submitted = true
        }
        const { result } = await send<{ result: { value?: string } }>('Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration: operateOnElement,
          returnByValue: true,
          arguments: [{ value: action }, { value: op.text ?? '' }]
        })
        return result.value ?? 'unknown_result'
      }
      if (op.action === 'snapshot') {
        const { nodes } = await tree()
        const snapshot = await accessibilitySnapshot(nodes, {
          previous: this.refs.previous(frameId),
          picked: new Map(),
          ref: () => `e${++nextRef}`,
          text: op.text,
          maxChars: 16000,
          maxLines: 300,
          signal,
          readableValue: async (id, name) =>
            !/password|验证码|密码|security code|one.time.code|\botp\b/i.test(name) &&
            (await operate(id, 'readable')) === 'readable'
        })
        check()
        this.refs.clear()
        this.refs.add(frameId, undefined, snapshot.refs)
        return snapshot.content || '(empty)'
      }
      const target = this.refs.get(op.ref!.replace(/^@/, ''))
      if (!target || target.frameID !== frameId)
        throw new BrowserOperationError('stale_ref: request a fresh snapshot.')
      checkpoint = 'resolve_element'
      const status = await operate(target.backendID, op.action)
      if (status === 'clicked' || status === 'edited' || status === 'scrolled') return status
      throw new BrowserOperationError(
        status === 'user_required'
          ? 'user_required: ask the user to take over.'
          : status === 'field_limit'
            ? 'field_limit: text is too long.'
            : status === 'stale_ref'
              ? 'stale_ref: request a fresh snapshot.'
              : 'unknown_result: do not retry.'
      )
    } catch (error) {
      if (error instanceof BrowserOperationError) throw error
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (submitted)
        throw new BrowserOperationError(
          'unknown_result: document or connection changed during action. Do not retry.'
        )
      if (checkpoint === 'resolve_element')
        throw new BrowserOperationError('stale_ref: request a fresh snapshot.')
      throw new BrowserOperationError(`browser_unavailable: ${checkpoint}`)
    } finally {
      this.busy = false
      if (attached && !contents.isDestroyed() && cdp.isAttached()) cdp.detach()
    }
  }
}
