// OpenCode plugin-browser/src/rpc.ts and gui-plugins/src/browser/{cdp,chromium}.ts
// adapted for the existing DasWork WebContentsView and Zod boundary. See LICENSE.
import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { FrameRoute, type FrameAccess, type SendToFrame } from './frameRoute'
import { captureViewport, type PageImage } from './capture'
import { elementOperation, type ElementRequest, type ElementResult } from './element'
import { pointerAction, pressKey, pressSequentially, type Send } from './input'
import { observeNavigation } from './navigation'
import { parseQuery, readQuery } from './query'
import {
  BrowserOperationError,
  type Operation,
  protectedSelector,
  readableAttribute,
  isBrowserInput
} from './operation'
import type { BrowserDialogs } from './dialog'
export { BrowserDialogs, browserDialogAction } from './dialog'
import { documentRefs } from './refs'
import { accessibilitySnapshot } from './snapshot'
import { checkInputRoot, publicAXNodes } from './componentBoundary'

export { browserOperation, BrowserOperationError, isBrowserInput } from './operation'
export { safeForCapture } from './capture'
export { checkCaptureRoots } from './componentBoundary'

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
    private readonly dialogs?: BrowserDialogs,
    private readonly frameAccess?: FrameAccess
  ) {}

  async execute(
    op: Operation,
    signal: AbortSignal,
    callId: string,
    {
      chooserOpened,
      onMedia
    }: {
      chooserOpened?: Promise<unknown>
      onMedia?: (url: string) => void
    } = {}
  ): Promise<string | PageImage> {
    signal.throwIfAborted()
    if (this.busy) throw new BrowserOperationError('browser_busy: wait for the current action.')
    const evaluating = op.action === 'evaluate' || op.action === 'evaluateAll'
    const write = isBrowserInput(op.action)
    if (write && this.writes.has(callId))
      throw new BrowserOperationError('duplicate_call: do not replay.')
    const contents = this.current()
    const cdp = contents.debugger
    if (cdp.isAttached()) throw new BrowserOperationError('browser_unavailable: debugger in use.')
    // A blocked renderer must not hold control forever, even without a tool timeout.
    const sequential = op.action === 'pressSequentially'
    const timeout = sequential ? Math.min(5000, op.timeoutMs ?? 5000) : 30000
    const active = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
    let route: FrameRoute | undefined
    const check = (): void => {
      route?.check()
      active.throwIfAborted()
      if (this.current() !== contents) throw new BrowserOperationError('document_changed')
    }
    let delivered: 'clicked' | 'pressed' | undefined
    const send: SendToFrame = async <T>(
      method: string,
      params: object = {},
      session?: string
    ): Promise<T> => {
      check()
      const interrupted = Promise.withResolvers<never>()
      const abort = (): void => interrupted.reject(active.reason)
      active.addEventListener('abort', abort, { once: true })
      try {
        const result = await Promise.race([
          cdp.sendCommand(method, params, session),
          interrupted.promise
        ])
        if (
          op.action === 'click' &&
          method === 'Input.dispatchMouseEvent' &&
          'type' in params &&
          params.type === 'mouseReleased'
        )
          delivered = 'clicked'
        if (
          op.action === 'keypress' &&
          op.expectNavigation &&
          method === 'Input.dispatchKeyEvent' &&
          'type' in params &&
          (params.type === 'keyDown' || params.type === 'rawKeyDown') &&
          'key' in params &&
          !['Shift', 'Control', 'Meta'].includes(String(params.key))
        )
          delivered = 'pressed'
        check()
        return result as T
      } finally {
        active.removeEventListener('abort', abort)
      }
    }
    // After cancellation only release depressed inputs in the *same* live
    // document. Never wait indefinitely for a blocked renderer to reply.
    const release: Send = async <T>(method: string, params: object = {}): Promise<T> => {
      if (!active.aborted) return send<T>(method, params)
      if (
        !contents.isDestroyed() &&
        cdp.isAttached() &&
        !this.dialogs?.owns(contents) &&
        this.current() === contents
      )
        await Promise.race([cdp.sendCommand(method, params), delay(150)])
      return undefined as T
    }
    this.busy = true
    let attached = false
    let checkpoint = 'attach'
    let submitted = false
    const deadline = Date.now() + (op.timeoutMs ?? 10000)
    let navigation: ReturnType<typeof observeNavigation> | undefined
    const complete = async (result: string): Promise<string> => {
      if (chooserOpened) await chooserOpened
      await navigation?.wait()
      return result
    }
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
      if (op.waitFor) {
        await waitUntil(
          async () => {
            const nodes = await publicAXNodes(send)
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
      if (op.action === 'wait' && op.delayMs) {
        await delay(op.delayMs, undefined, { signal: active })
        check()
        return 'condition_met'
      }
      checkpoint = 'document'
      const frameState = (): Promise<{ frameTree: FrameTree }> => send('Page.getFrameTree')
      const { frameTree } = await frameState()
      const armNavigation = async (
        expected: NonNullable<Operation['expectNavigation']>
      ): Promise<void> => {
        navigation = observeNavigation(contents, frameTree.frame, expected, deadline, active)
        if (expected.waitUntil !== 'commit' && (expected.waitUntil || !expected.url))
          await send('Page.setLifecycleEventsEnabled', { enabled: true })
      }
      if (op.action === 'wait' && (op.url || op.loadState)) {
        await send('Page.enable')
        await armNavigation({ url: op.url, waitUntil: op.loadState })
        return await complete('condition_met')
      }
      const frames = localFrames(frameTree)
      const createWorld = (frame: Frame): Promise<{ executionContextId: number }> =>
        send('Page.createIsolatedWorld', {
          frameId: frame.id,
          worldName: 'daswork-browser-use'
        })
      const { executionContextId } = await createWorld(frameTree.frame)
      if (op.frame && this.frameAccess) {
        checkpoint = 'frame'
        route = new FrameRoute(cdp, send, this.frameAccess)
        await route.enter(frameTree.frame, executionContextId, op.frame, active)
      }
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
        contextId = route?.current.context ?? executionContextId
      ): Promise<ElementResult> => {
        const { result, exceptionDetails } = await send<{
          result: { value?: ElementResult }
          exceptionDetails?: unknown
        }>(
          'Runtime.callFunctionOn',
          {
            ...(objectId ? { objectId } : { executionContextId: contextId }),
            functionDeclaration: request.query
              ? 'function(request) { return (' +
                elementOperation.toString() +
                ').call(this,request,' +
                readQuery.toString() +
                ') }'
              : elementOperation.toString(),
            arguments: [
              { value: route ? { ...request, frame: undefined, entered: true } : request }
            ],
            returnByValue: true
          },
          route?.current.session
        )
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
          const nodes = await publicAXNodes(send, frame.id, contextId)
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
        await waitUntil(() => condition(op), deadline, active)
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
          op.action === 'evaluate' ||
          (op.timeoutMs &&
            !evaluating &&
            !op.waitFor &&
            !['count', 'allTextContents', 'isEnabled', 'isVisible'].includes(op.property ?? '')))
      ) {
        await waitUntil(
          () =>
            condition({
              action: write && !['hover', 'scroll'].includes(op.action) ? 'actionable' : 'wait',
              locator: op.locator,
              frame: op.frame,
              state: op.action === 'read' || evaluating ? 'attached' : 'visible'
            }),
          deadline,
          active
        )
      }
      // Report user-only file pickers and JS dialogs on this same attachment.
      if (write && (this.dialogs || chooserOpened || op.expectNavigation))
        await send('Page.enable', { enableFileChooserOpenedEvent: true })
      if (op.expectNavigation) await armNavigation(op.expectNavigation)
      if (chooserOpened) await send('Page.setInterceptFileChooserDialog', { enabled: true })
      check()
      checkpoint = op.action
      if (write) {
        if (op.expectNavigation && Date.now() >= deadline) throw unavailable()
        this.dialogs?.beginInput(contents, frameTree.frame.id)
        if (this.writes.has(callId))
          throw new BrowserOperationError('duplicate_call: do not replay.')
        this.writes.add(callId)
        submitted = true
      }
      let request: ElementRequest = sequential ? { ...op, typing: 'focus' } : op
      if (evaluating) {
        const { expression, ...fields } = op
        const tree = parseQuery(expression!, op.arg)
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 0) throw unavailable()
        request = {
          ...fields,
          query: {
            tree,
            selectorPattern: protectedSelector.source,
            attributePattern: readableAttribute.source,
            remainingMs
          }
        }
      }
      if (chooserOpened) request = { ...request, interceptChooser: true }
      const result = await operate(request, objectId)
      const inputContext = route?.current.context ?? executionContextId
      const inputSession = route?.current.session
      if (typeof result === 'object') {
        if ('error' in result) {
          if (result.error === 'stale_ref') throw stale()
          if (result.error === 'user_required')
            throw new BrowserOperationError('user_required: ask the user to take over.')
          throw new BrowserOperationError(result.error)
        }
        if ('text' in result) return result.text
        if ('media' in result) {
          if (!onMedia) throw new BrowserOperationError('download_unavailable')
          onMedia(result.media)
          // Trigger a single same-origin download in the isolated world. A
          // detached anchor avoids firing handlers attached to the page.
          const { exceptionDetails } = await send<{ exceptionDetails?: unknown }>(
            'Runtime.callFunctionOn',
            {
              executionContextId,
              functionDeclaration:
                'function(url, name) { const a = document.createElement("a"); a.href = url; a.download = name; a.rel = "noopener"; a.click() }',
              arguments: [{ value: result.media }, { value: result.filename }],
              userGesture: true
            }
          )
          if (exceptionDetails) throw new BrowserOperationError('download_unavailable')
          return 'requested'
        }
        if ('clip' in result) {
          const clip = route ? await route.translate(result.clip, true) : result.clip
          return await captureViewport(contents, active, check, executionContextId, clip, route)
        }
        if ('annotation' in result)
          return await captureViewport(
            contents,
            active,
            check,
            executionContextId,
            result.annotation
          )
        await checkInputRoot(send, inputContext, inputSession, op.path ?? result.point)
        return await complete(
          await pointerAction(
            cdp,
            send,
            op,
            route ? await route.translate(result.point) : result.point,
            release
          )
        )
      }
      if (result === 'key' || result === 'insert')
        await checkInputRoot(send, inputContext, inputSession)
      if (result === 'insert') {
        if (sequential) {
          // Do not send the entire remaining string back into the page on
          // every check. Locator, focus and original node must all still agree.
          const target = { ...op, text: undefined }
          const edited = await pressSequentially(send, release, op.text!, active, async (last) => {
            const verified = await operate(
              { ...target, typing: last ? 'last' : 'continue' },
              objectId
            )
            if (verified !== 'insert')
              throw new BrowserOperationError('target_changed: input interrupted. Do not retry.')
            await route?.assertFocused()
          })
          return await complete(edited)
        }
        await route?.assertFocused()
        await send('Input.insertText', { text: op.text })
        return await complete('edited')
      }
      if (result === 'key') {
        await route?.assertFocused()
        return await complete(await pressKey(send, op.key!, release))
      }
      if (typeof result === 'string') return await complete(result)
      throw new BrowserOperationError('unknown_result: do not retry.')
    } catch (error) {
      // A click or the main key of a chord can start navigation before its
      // CDP reply. Finish the armed wait without releasing a key into a new
      // document. Future calls still resolve the document through the host.
      if (
        delivered &&
        !active.aborted &&
        !contents.isDestroyed() &&
        error instanceof BrowserOperationError &&
        error.message.startsWith('document_changed')
      )
        return await complete(delivered)
      if (error instanceof BrowserOperationError) throw error
      if (signal.aborted) throw new BrowserOperationError('cancelled')
      if (sequential && active.aborted)
        throw new BrowserOperationError('input_timeout: inspect the partial edit. Do not retry.')
      if (submitted)
        throw new BrowserOperationError(
          'unknown_result: document or connection changed during action. Do not retry.'
        )
      if (checkpoint === 'resolve_element' && op.ref) throw stale()
      throw new BrowserOperationError('browser_unavailable: ' + checkpoint)
    } finally {
      this.dialogs?.endInput()
      route?.dispose()
      navigation?.dispose()
      this.busy = false
      if (attached && !this.dialogs?.owns(contents) && !contents.isDestroyed() && cdp.isAttached())
        cdp.detach()
    }
  }
}
