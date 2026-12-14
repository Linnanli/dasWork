import type { SendToFrame } from './frameRoute'
import type { Point } from './element'
import type { AXNode } from './snapshot'
import { BrowserOperationError } from './operation'

type NodeInfo = {
  backendNodeId: number
  children?: NodeInfo[]
  contentDocument?: NodeInfo
  shadowRoots?: NodeInfo[]
  shadowRootType?: 'closed' | 'open' | 'user-agent'
}
type Remote = { result: { objectId?: string; value?: unknown } }

function unavailable(): never {
  throw new BrowserOperationError('user_required: cannot inspect the component boundary.')
}

// With pierce disabled Chromium describes the kind of a host's shadow root
// but leaves its children out. Only expand open roots. Never serialize a
// closed subtree or enter a child frame on the authority of a DOM id alone.
async function publicTree(
  send: SendToFrame,
  contextId?: number,
  session?: string,
  capture = false
): Promise<{ parents: Map<number, number>; closed: Set<number> }> {
  const describe = async (target: object): Promise<NodeInfo> => {
    const { node } = await send<{ node: NodeInfo }>(
      'DOM.describeNode',
      { ...target, depth: -1, pierce: false },
      session
    )
    return node
  }
  const document = async (): Promise<NodeInfo> => {
    if (contextId === undefined) {
      const { root } = await send<{ root: NodeInfo }>('DOM.getDocument', {
        depth: -1,
        pierce: false
      })
      return root
    }
    const { result } = await send<Remote>(
      'Runtime.evaluate',
      { contextId, expression: 'document', returnByValue: false },
      session
    )
    return describe({ objectId: result.objectId ?? unavailable() })
  }
  const pending = [await document()]
  const parents = new Map<number, number>()
  const closed = new Set<number>()
  let count = 0
  let roots = 0
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (++count > 100000) unavailable()
    for (const child of node.children ?? []) {
      if (!capture) parents.set(child.backendNodeId, node.backendNodeId)
      pending.push(child)
    }
    for (const root of node.shadowRoots ?? []) {
      if (root.shadowRootType === 'closed') {
        if (capture) unavailable()
        let id: number | undefined = node.backendNodeId
        while (id && !closed.has(id)) {
          closed.add(id)
          id = parents.get(id)
        }
      } else if (root.shadowRootType === 'open') {
        if (++roots > 512) unavailable()
        if (!capture) parents.set(root.backendNodeId, node.backendNodeId)
        pending.push(await describe({ backendNodeId: root.backendNodeId }))
      }
    }
    if (capture && node.contentDocument) {
      if (++roots > 512) unavailable()
      const { object } = await send<{ object: { objectId?: string } }>(
        'DOM.resolveNode',
        { backendNodeId: node.backendNodeId, executionContextId: contextId },
        session
      )
      const { result } = await send<Remote>(
        'Runtime.callFunctionOn',
        {
          objectId: object.objectId ?? unavailable(),
          functionDeclaration:
            'function(){ return this.checkVisibility({visibilityProperty:true,opacityProperty:true}) && !!this.contentDocument }',
          returnByValue: true
        },
        session
      )
      if (typeof result.value !== 'boolean') unavailable()
      if (result.value)
        pending.push(await describe({ backendNodeId: node.contentDocument.backendNodeId }))
    }
  }
  return { parents, closed }
}

// AX includes controls and text hidden from ordinary DOM queries, even when
// Chrome has flattened an ignored host. Keep only public backend ids and
// suppress the names that ancestors derive from the hidden subtree.
export async function publicAXNodes(
  send: SendToFrame,
  frameId?: string,
  contextId?: number
): Promise<AXNode[]> {
  const { parents, closed } = await publicTree(send, contextId)
  const { nodes } = await send<{ nodes: AXNode[] }>(
    'Accessibility.getFullAXTree',
    frameId ? { frameId } : {}
  )
  return nodes.map((node, i) => {
    const id = node.backendDOMNodeId
    // A root attached between the DOM and AX reads must not create usable
    // refs. Preserve child links through ignored wrappers for native selects.
    if (i > 0 && (!id || !parents.has(id)))
      return { nodeId: node.nodeId, childIds: node.childIds, ignored: true }
    if (id && closed.has(id)) return { ...node, name: undefined, value: undefined }
    return node
  })
}

export async function checkCaptureRoots(
  send: SendToFrame,
  contextId: number,
  session?: string
): Promise<void> {
  await publicTree(send, contextId, session, true)
}

// DOM hit testing and focus stop at an author-closed host. Check the host
// descriptor only. Native input shadow roots have type "user-agent".
function inputTarget(point?: Point): Element | null {
  let doc = document
  for (let i = 0; i <= 8; i++) {
    let el = point ? doc.elementFromPoint(point.x, point.y) : doc.activeElement
    while (el?.shadowRoot) {
      const child = point
        ? el.shadowRoot.elementFromPoint(point.x, point.y)
        : el.shadowRoot.activeElement
      if (!child || child === el) break
      el = child
    }
    if (!el?.matches('iframe,frame')) return el
    const child = (el as HTMLIFrameElement).contentDocument
    if (!child) return null
    if (point) {
      const rect = el.getBoundingClientRect()
      point = { x: point.x - rect.left - el.clientLeft, y: point.y - rect.top - el.clientTop }
    }
    doc = child
  }
  return null
}

export async function checkInputRoot(
  send: SendToFrame,
  executionContextId: number,
  session?: string,
  point?: Point | Point[]
): Promise<void> {
  const { result } = await send<Remote>(
    'Runtime.callFunctionOn',
    {
      executionContextId,
      functionDeclaration: Array.isArray(point)
        ? 'function(path){return [...new Set(path.map(' + inputTarget.toString() + '))]}'
        : inputTarget.toString(),
      arguments: point ? [{ value: point }] : [],
      returnByValue: false
    },
    session
  )
  const objectId = result.objectId ?? unavailable()
  let targets = [objectId]
  if (Array.isArray(point)) {
    // Many consecutive drag points hit the same control. Inspect each once.
    type Property = { name: string; value?: { objectId?: string } }
    const { result } = await send<{ result: Property[] }>(
      'Runtime.getProperties',
      { objectId, ownProperties: true },
      session
    )
    targets = result
      .filter((p) => /^\d+$/.test(p.name))
      .map((p) => p.value?.objectId ?? unavailable())
    if (!targets.length) unavailable()
  }
  for (const objectId of targets) {
    const { node } = await send<{ node: NodeInfo }>(
      'DOM.describeNode',
      { objectId, depth: 0 },
      session
    )
    if (node.shadowRoots?.some((root) => root.shadowRootType === 'closed')) unavailable()
  }
}
