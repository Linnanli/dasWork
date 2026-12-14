// OpenCode plugin-browser/src/rpc.ts and gui-plugins/src/browser/{cdp,chromium}.ts
// adapted for the existing DasWork WebContentsView and Zod boundary. See LICENSE.
import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { captureViewport, type PageImage } from './capture'
import { elementOperation, type ElementRequest, type ElementResult } from './element'
import { pointerAction, pressKey, type Send } from './input'
import { BrowserOperationError, type Operation } from './operation'
import type { BrowserDialogs } from './dialog'
export { BrowserDialogs, browserDialogAction } from './dialog'
import { documentRefs } from './refs'
import { accessibilitySnapshot, type AXNode } from './snapshot'

export { browserOperation, BrowserOperationError } from './operation'
export { safeForCapture } from './capture'

let nextRef = 0
const stale = (): BrowserOperationError =>
  new BrowserOperationError('stale_ref: request a fresh snapshot.')
const unavailable = (): BrowserOperationError =>
  new BrowserOperationError('condition_unmet: timed out before action.')

type Frame = { id: string; loaderId: string; securityOrigin: string; url: string }
type FrameTree = { frame: Frame; childFrames?: FrameTree[] }

// Chromium keeps a frame id across reloads. Include the loader so a snapshot
// reference cannot silently switch to the new document in the same frame.
const documentKey = (frame: Frame): string => frame.id + ':' + frame.loaderId
function localFrames(root: FrameTree): Frame[] {
  const frames = [root.frame]
  if (!/^https?:\/\//.test(root.frame.securityOrigin)) return frames
  const visit = (tree: FrameTree): void => {
    for (const child of tree.childFrames ?? []) {
      if (frames.length >= 9) return
      // CDP reports "://" for srcdoc even when its document inherits the
      // parent's origin. The isolated world checks actual DOM access as well.
      if (
        child.frame.securityOrigin !== root.frame.securityOrigin &&
        !/^about:(?:srcdoc|blank)(?:#.*)?$/.test(child.frame.url)
      )
        continue
      frames.push(child.frame)
      visit(child)
    }
  }
  visit(root)
  return frames
}

// Never poll a submitted action. Only an explicit, side-effect-free "missing"
// result or a read-only condition can be checked again.
async function waitUntil(
  test: () => Promise<boolean>,
  deadline: number,
  signal: AbortSignal
): Promise<void> {
  while (!(await test())) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw unavailable()
    await delay(Math.min(100, remaining), undefined, { signal })
  }
}

/** One referenced document for the lifetime of the granting turn. */
export class BrowserPage {
  private readonly refs = documentRefs()
  private busy = false

  constructor(
    private readonly current: () => WebContents,
    private initialViewport?: Electron.Size,
    private readonly writes = new Set<string>(),
    private readonly dialogs?: BrowserDialogs
  ) {}

  async execute(op: Operation, signal: AbortSignal, callId: string): Promise<string | PageImage> {
    signal.throwIfAborted()
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    const write = !['read', 'snapshot', 'screenshot', 'wait'].includes(op.action)
    if (write && this.writes.has(callId))
      throw new BrowserOperationError('duplicate_call: do not replay.')
    const contents = this.current()
    const cdp = contents.debugger
    if (cdp.isAttached()) throw new BrowserOperationError('browser_unavailable: debugger in use.')
    // A blocked renderer must not hold control forever, even without a tool timeout.
    const active = AbortSignal.any([signal, AbortSignal.timeout(30000)])
    const check = (): void => {
      active.throwIfAborted()
      if (this.current() !== contents) throw new BrowserOperationError('document_changed')
    }
    let clickDelivered = false
    const send: Send = async <T>(method: string, params: object = {}): Promise<T> => {
      check()
      const interrupted = Promise.withResolvers<never>()
      const abort = (): void => interrupted.reject(active.reason)
      active.addEventListener('abort', abort, { once: true })
      try {
        const result = await Promise.race([cdp.sendCommand(method, params), interrupted.promise])
        if (
          op.action === 'click' &&
          method === 'Input.dispatchMouseEvent' &&
          'type' in params &&
          params.type === 'mouseReleased'
        )
          clickDelivered = true
        check()
        return result as T
      } finally {
        active.removeEventListener('abort', abort)
      }
    }
    this.busy = true
    let attached = false
    let checkpoint = 'attach'
    let submitted = false
    const deadline = Date.now() + (op.timeoutMs ?? 10000)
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
      checkpoint = 'wait'
      const tree = (frameId?: string): Promise<{ nodes: AXNode[] }> =>
        send('Accessibility.getFullAXTree', frameId ? { frameId } : {})
      if (op.waitFor) {
        await waitUntil(
          async () => {
            const { nodes } = await tree()
            return nodes.some(
              (n) =>
                !n.ignored &&
                n.role?.value === 'StaticText' &&
                String(n.name?.value).includes(op.waitFor!)
            )
          },
          deadline,
          active
        )
        if (op.action === 'wait') return 'condition_met'
      }
      if (op.action === 'wait' && (op.url || op.delayMs)) {
        if (op.url)
          await waitUntil(
            async () => {
              check()
              return contents.getURL() === op.url
            },
            deadline,
            active
          )
        else await delay(op.delayMs, undefined, { signal: active })
        check()
        return 'condition_met'
      }
      checkpoint = 'document'
      const frameState = (): Promise<{ frameTree: FrameTree }> => send('Page.getFrameTree')
      const { frameTree } = await frameState()
      const frames = localFrames(frameTree)
      const createWorld = (frame: Frame): Promise<{ executionContextId: number }> =>
        send('Page.createIsolatedWorld', {
          frameId: frame.id,
          worldName: 'daswork-browser-use'
        })
      const { executionContextId } = await createWorld(frameTree.frame)
      const contextFor = async (frame: Frame): Promise<number> =>
        frame === frameTree.frame
          ? executionContextId
          : (await createWorld(frame)).executionContextId
      const resolveNode = async (backendNodeId: number, contextId: number): Promise<string> => {
        const { object } = await send<{ object: { objectId?: string } }>('DOM.resolveNode', {
          backendNodeId,
          executionContextId: contextId
        })
        if (!object.objectId) throw stale()
        return object.objectId
      }
      const operate = async (
        request: ElementRequest,
        objectId?: string,
        contextId = executionContextId
      ): Promise<ElementResult> => {
        const { result, exceptionDetails } = await send<{
          result: { value?: ElementResult }
          exceptionDetails?: unknown
        }>('Runtime.callFunctionOn', {
          ...(objectId ? { objectId } : { executionContextId: contextId }),
          functionDeclaration: elementOperation.toString(),
          arguments: [{ value: request }],
          returnByValue: true
        })
        if (exceptionDetails || result.value === undefined) throw new Error('operation_failed')
        return result.value
      }
      if (op.action === 'snapshot') {
        checkpoint = 'snapshot'
        let content = ''
        const entries = new Map<string, ReadonlyMap<string, number>>()
        for (const frame of frames) {
          const key = documentKey(frame)
          let heading = ''
          const contextId = await contextFor(frame)
          if (frame !== frameTree.frame) {
            const meta = await operate({ action: 'frame' }, undefined, contextId)
            if (typeof meta !== 'object' || !('text' in meta)) continue
            heading = '\n[iframe] ' + JSON.stringify(meta.text) + '\n'
          }
          const maxChars = 16000 - content.length - heading.length
          const maxLines = 301 - (content + heading).split('\n').length
          if (maxChars < 100 || maxLines < 2) break
          const { nodes } = await tree(frame.id)
          const snapshot = await accessibilitySnapshot(nodes, {
            previous: this.refs.previous(key),
            picked: new Map(),
            ref: () => 'e' + ++nextRef,
            text: op.text,
            depth: op.depth,
            interactive: op.interactive,
            maxChars,
            maxLines,
            signal: active,
            readableValue: async (id, name) =>
              !/password|验证码|密码|security code|one.time.code|\botp\b/i.test(name) &&
              (await operate({ action: 'readable' }, await resolveNode(id, contextId))) ===
                'readable'
          })
          if (snapshot.content) content += heading + snapshot.content
          entries.set(key, snapshot.refs)
        }
        // A subframe can commit a navigation without changing the host's
        // document id. Do not publish an AX tree read during that transition.
        if (entries.size > 1) {
          const live = new Set(localFrames((await frameState()).frameTree).map(documentKey))
          for (const key of entries.keys())
            if (!live.has(key))
              throw new BrowserOperationError(
                'document_changed: frame changed. Request a fresh snapshot.'
              )
        }
        check()
        this.refs.clear()
        for (const [key, refs] of entries) this.refs.add(key, undefined, refs)
        return content || '(empty)'
      }
      const condition = async (request: ElementRequest): Promise<boolean> => {
        const result = await operate(request)
        if (typeof result === 'object' && 'error' in result) {
          if (result.error === 'target_not_found')
            return request.state === 'hidden' || request.state === 'detached'
          throw new BrowserOperationError(result.error)
        }
        return result === true
      }
      if (op.action === 'wait') {
        checkpoint = 'wait'
        if (op.loadState === 'networkidle') {
          const pending = new Set<string>()
          let lastActivity = Date.now()
          const observe = (
            _event: unknown,
            method: string,
            { requestId }: { requestId: string }
          ): void => {
            if (method === 'Network.requestWillBeSent') pending.add(requestId)
            else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed')
              pending.delete(requestId)
            else return
            lastActivity = Date.now()
          }
          cdp.on('message', observe)
          try {
            await send('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 })
            await waitUntil(
              async () => {
                check()
                return (
                  pending.size === 0 && Date.now() - lastActivity >= 500 && (await condition(op))
                )
              },
              deadline,
              active
            )
          } finally {
            cdp.off('message', observe)
          }
        } else await waitUntil(() => condition(op), deadline, active)
        return 'condition_met'
      }
      if (op.action === 'screenshot' && !op.locator && !op.ref && op.x === undefined) {
        checkpoint = 'capture'
        return await captureViewport(
          contents,
          active,
          check,
          executionContextId,
          op.fullPage ? 'page' : op.clip
        )
      }
      checkpoint = 'resolve_element'
      let objectId: string | undefined
      if (op.ref) {
        const target = this.refs.get(op.ref.replace(/^@/, ''))
        const frame = frames.find((item) => documentKey(item) === target?.frameID)
        if (!target || !frame) throw stale()
        objectId = await resolveNode(target.backendID, await contextFor(frame))
      } else if (
        op.locator &&
        (write ||
          op.action === 'screenshot' ||
          (op.timeoutMs &&
            !op.waitFor &&
            !['count', 'allTextContents', 'isEnabled', 'isVisible'].includes(op.property ?? '')))
      ) {
        await waitUntil(
          () =>
            condition({
              action: write && !['hover', 'scroll'].includes(op.action) ? 'actionable' : 'wait',
              locator: op.locator,
              frame: op.frame,
              state: op.action === 'read' ? 'attached' : 'visible'
            }),
          deadline,
          active
        )
      }
      // Report user-only file pickers and JS dialogs on this same attachment.
      if (op.action === 'click') await send('Page.enable', { enableFileChooserOpenedEvent: true })
      check()
      checkpoint = op.action
      if (write) {
        if (this.writes.has(callId))
          throw new BrowserOperationError('duplicate_call: do not replay.')
        this.writes.add(callId)
        submitted = true
      }
      const result = await operate(op, objectId)
      if (typeof result === 'object') {
        if ('error' in result) {
          if (result.error === 'stale_ref') throw stale()
          if (result.error === 'user_required')
            throw new BrowserOperationError('user_required: ask the user to take over.')
          throw new BrowserOperationError(result.error)
        }
        if ('text' in result) return result.text
        if ('clip' in result)
          return await captureViewport(contents, active, check, executionContextId, result.clip)
        if ('annotation' in result)
          return await captureViewport(
            contents,
            active,
            check,
            executionContextId,
            result.annotation
          )
        return await pointerAction(cdp, send, op, result.point)
      }
      if (result === 'insert') {
        await send('Input.insertText', { text: op.text })
        return 'edited'
      }
      if (result === 'key') return await pressKey(send, op.key!)
      if (typeof result === 'string') return result
      throw new BrowserOperationError('unknown_result: do not retry.')
    } catch (error) {
      // A successful release can start navigation before its CDP reply. The
      // acknowledgement contains no new-document data. Future calls must still
      // resolve the new document through the host.
      if (
        clickDelivered &&
        !active.aborted &&
        !contents.isDestroyed() &&
        error instanceof BrowserOperationError &&
        error.message.startsWith('document_changed')
      )
        return 'clicked'
      if (error instanceof BrowserOperationError) throw error
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (submitted)
        throw new BrowserOperationError(
          'unknown_result: document or connection changed during action. Do not retry.'
        )
      if (checkpoint === 'resolve_element' && op.ref) throw stale()
      throw new BrowserOperationError('browser_unavailable: ' + checkpoint)
    } finally {
      this.busy = false
      if (attached && !this.dialogs?.owns(contents) && !contents.isDestroyed() && cdp.isAttached())
        cdp.detach()
    }
  }
}
