import type { Debugger } from 'electron'
import { BrowserOperationError } from './operation'
import { checkCaptureRoots } from './componentBoundary'
import { elementOperation, type Point, type Rect } from './element'

export type FrameAccess = {
  check?(url: string, signal: AbortSignal): Promise<void> | undefined
  allowed(url: string): boolean
  request(url: string, signal: AbortSignal): Promise<void>
}
export type SendToFrame = <T = void>(
  method: string,
  params?: object,
  session?: string
) => Promise<T>

type Frame = { id: string; loaderId: string; securityOrigin: string; url: string }
type Tree = { frame: Frame; childFrames?: Tree[] }
type Level = { session?: string; frame: Frame; context: number; owner?: string }
type Result = { result: { value?: unknown; objectId?: string }; exceptionDetails?: unknown }

function missing(): never {
  throw new BrowserOperationError('frame_unavailable')
}

// The parent world can find its own frame element. It cannot read the child
// document across an origin boundary. Do not fall back to a similarly named frame.
function findOwner(selector: string): HTMLIFrameElement | string {
  const roots: Array<Document | ShadowRoot> = [document]
  let match: HTMLIFrameElement | undefined
  for (const root of roots) {
    for (const node of root.querySelectorAll<HTMLIFrameElement>(selector)) {
      if (match) return 'ambiguous_target'
      match = node
    }
    for (const node of root.querySelectorAll('*')) if (node.shadowRoot) roots.push(node.shadowRoot)
  }
  if (!match) return 'target_not_found'
  if (
    !match.matches('iframe,frame') ||
    (match.hasAttribute('sandbox') && !match.sandbox?.contains('allow-same-origin')) ||
    !match.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
    !match.getClientRects().length
  )
    return 'frame_unavailable'
  return match
}

function ownerPoint(
  this: HTMLIFrameElement,
  point: Point,
  capture: boolean,
  topLevel: boolean
): Point | null {
  if (!this.isConnected) return null
  const box = this.getBoundingClientRect()
  // Transformed frame coordinates cannot be treated as unscaled CSS pixels.
  if (Math.abs(box.width - this.offsetWidth) > 1 || Math.abs(box.height - this.offsetHeight) > 1)
    return null
  if (point.x < 0 || point.y < 0 || point.x >= this.clientWidth || point.y >= this.clientHeight)
    return null
  const x = box.left + this.clientLeft + point.x
  const y = box.top + this.clientTop + point.y
  let hit = document.elementFromPoint(x, y)
  while (hit?.shadowRoot) {
    const child = hit.shadowRoot.elementFromPoint(x, y)
    if (child === hit) break
    hit = child
  }
  if (hit !== this) return null
  return topLevel && capture ? { x: x + scrollX, y: y + scrollY } : { x, y }
}

// A child document can retain activeElement while the actual keyboard focus
// has moved to the parent or a sibling. Inspect each owner in its own world.
function ownerFocused(this: HTMLIFrameElement): boolean {
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return this.isConnected && active === this
}

function byId(root: Tree, id: string): Frame | undefined {
  if (root.frame.id === id) return root.frame
  for (const child of root.childFrames ?? []) {
    const found = byId(child, id)
    if (found) return found
  }
  return undefined
}

// One route per operation, owned by the existing debugger attachment. As in
// OpenCode child-targets.ts, attach only to descendants in this tab. Do not
// pause workers or request universal access for the isolated world.
export class FrameRoute {
  private readonly levels: Level[] = []
  private readonly sessions = new Map<string, string>()
  private changed = false

  constructor(
    private readonly cdp: Debugger,
    private readonly send: SendToFrame,
    private readonly access: FrameAccess
  ) {
    cdp.on('message', this.observe)
  }

  private readonly observe = (
    _event: unknown,
    method: string,
    params: {
      sessionId?: string
      targetInfo?: { type: string; targetId: string }
      frame?: Frame
      frameId?: string
    }
  ): void => {
    if (
      method === 'Target.attachedToTarget' &&
      params.targetInfo?.type === 'iframe' &&
      params.sessionId
    )
      this.sessions.set(params.targetInfo.targetId, params.sessionId)
    if (
      method === 'Page.frameDetached' ||
      method === 'Page.frameNavigated' ||
      method === 'Target.detachedFromTarget'
    ) {
      if (
        this.levels.some(
          ({ frame, session }) =>
            frame.id === params.frameId ||
            (params.frame?.id === frame.id && params.frame.loaderId !== frame.loaderId) ||
            (session && session === params.sessionId)
        )
      )
        this.changed = true
    }
  }

  get origins(): string[] {
    return [
      ...new Set(
        this.levels
          .filter(({ frame }) => /^https?:/.test(frame.url))
          .map(({ frame }) => frame.securityOrigin)
      )
    ]
  }

  get current(): Level {
    return this.levels[this.levels.length - 1]
  }

  check(): void {
    if (this.changed) throw new BrowserOperationError('document_changed: frame changed.')
    for (const { frame } of this.levels) {
      if (/^https?:/.test(frame.url) && !this.access.allowed(frame.url))
        throw new BrowserOperationError('navigation_denied: frame access revoked.')
    }
  }

  async enter(root: Frame, context: number, path: string[], signal: AbortSignal): Promise<void> {
    this.levels.push({ frame: root, context })
    const enabled = new Set<string | undefined>()
    for (const selector of path) {
      const parent = this.current
      const { session } = parent
      if (!enabled.has(session)) {
        await this.send('Page.enable', {}, session)
        await this.send(
          'Target.setAutoAttach',
          {
            autoAttach: true,
            flatten: true,
            waitForDebuggerOnStart: false,
            filter: [{ type: 'iframe' }, { exclude: true }]
          },
          session
        )
        enabled.add(session)
      }
      const found = await this.send<Result>(
        'Runtime.callFunctionOn',
        {
          executionContextId: parent.context,
          functionDeclaration: findOwner.toString(),
          arguments: [{ value: selector }],
          returnByValue: false
        },
        session
      )
      if (found.exceptionDetails) throw new BrowserOperationError('invalid_locator')
      if (!found.result.objectId)
        throw new BrowserOperationError(String(found.result.value ?? 'frame_unavailable'))
      parent.owner = found.result.objectId
      const { node } = await this.send<{ node: { frameId?: string } }>(
        'DOM.describeNode',
        { objectId: parent.owner },
        session
      )
      const id = node.frameId ?? missing()
      const childSession = this.sessions.get(id) ?? session
      const readFrame = async (): Promise<Frame> => {
        const { frameTree } = await this.send<{ frameTree: Tree }>(
          'Page.getFrameTree',
          {},
          childSession
        )
        return byId(frameTree, id) ?? missing()
      }
      const frame = await readFrame()
      if (!frame.loaderId) missing()
      if (/^https?:\/\//.test(frame.url)) {
        if (frame.securityOrigin !== new URL(frame.url).origin) missing()
        await this.access.check?.(frame.url, signal)
        if (!this.access.allowed(frame.url)) await this.access.request(frame.url, signal)
        if (!this.access.allowed(frame.url))
          throw new BrowserOperationError('navigation_denied: frame origin.')
      } else if (!/^about:(?:srcdoc|blank)(?:#.*)?$/.test(frame.url) || childSession !== session)
        missing()
      signal.throwIfAborted()
      this.check()
      if (childSession !== session) await this.send('Page.enable', {}, childSession)
      const world = await this.send<{ executionContextId: number }>(
        'Page.createIsolatedWorld',
        {
          frameId: id,
          worldName: 'daswork-browser-use'
        },
        childSession
      )
      if (frame.url.startsWith('about:')) {
        // CDP sometimes reports "://" for srcdoc. Require the owning
        // document's actual DOM access, including inherited sandbox flags.
        const { result } = await this.send<Result>(
          'Runtime.callFunctionOn',
          {
            objectId: parent.owner,
            functionDeclaration: 'function(){ return !!this.contentDocument && this.isConnected }',
            returnByValue: true
          },
          session
        )
        if (result.value !== true) missing()
      }
      const live = await readFrame()
      if (live.loaderId !== frame.loaderId || live.securityOrigin !== frame.securityOrigin)
        missing()
      this.levels.push({ session: childSession, context: world.executionContextId, frame })
      this.check()
    }
  }

  async assertFocused(): Promise<void> {
    for (const level of this.levels.slice(0, -1)) {
      const { result } = await this.send<Result>(
        'Runtime.callFunctionOn',
        {
          objectId: level.owner,
          functionDeclaration: ownerFocused.toString(),
          returnByValue: true
        },
        level.session
      )
      if (result.value !== true)
        throw new BrowserOperationError('target_changed: frame lost focus. Do not retry.')
    }
  }

  async translate<T extends Point | Rect>(local: T, capture = false): Promise<T> {
    let point: Point = local
    for (let i = this.levels.length - 2; i >= 0; --i) {
      const level = this.levels[i]
      const { result } = await this.send<Result>(
        'Runtime.callFunctionOn',
        {
          objectId: level.owner,
          functionDeclaration: ownerPoint.toString(),
          arguments: [{ value: point }, { value: capture }, { value: i === 0 }],
          returnByValue: true
        },
        level.session
      )
      if (!result.value) throw new BrowserOperationError('target_obscured')
      point = result.value as Point
    }
    return { ...local, ...point }
  }

  async safeToCapture(): Promise<boolean> {
    for (const level of this.levels) {
      const { result } = await this.send<Result>(
        'Runtime.callFunctionOn',
        {
          ...(level.owner ? { objectId: level.owner } : { executionContextId: level.context }),
          functionDeclaration: elementOperation.toString(),
          arguments: [{ value: { action: 'capture' } }],
          returnByValue: true
        },
        level.session
      )
      if (result.value !== true) return false
      await checkCaptureRoots(this.send, level.context, level.session)
    }
    return true
  }

  dispose(): void {
    this.cdp.off('message', this.observe)
  }
}
