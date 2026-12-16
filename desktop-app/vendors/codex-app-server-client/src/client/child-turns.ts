import type { DynamicToolCallParams } from '../protocol/app-server-protocol/v2/DynamicToolCallParams'
import type { ThreadItem } from '../protocol/app-server-protocol/v2/ThreadItem'
import type { BrokerLogicalChannel } from './connection-broker'
import type { JsonRpcNotification } from './transport'

export type ChildToolCallHandler = (
  params: DynamicToolCallParams,
  parent: { threadId: string; turnId: string; signal: AbortSignal }
) => Promise<unknown>

type Parent = {
  owner: BrokerLogicalChannel
  threadId: string
  turnId: string
  started: number
  seen: Set<string>
}
type Child = { parent: Parent; turnId?: string; stop: AbortController; expires: number }
const pairingWindow = 30_000

// A child is not a second subscriber to the parent's channel. Only the first live
// turn proven by both notifications may use the dedicated child tool handler.
export class ChildTurns {
  private readonly handlers = new Map<BrokerLogicalChannel, ChildToolCallHandler>()
  private readonly parents = new Map<string, Parent>()
  private readonly children = new Map<string, Child>()
  // V1 can send turn/started before spawnAgent completes. Never buffer payloads.
  private readonly early = new Map<
    string,
    { turnId: string; time: number; order: number; ended?: boolean }
  >()
  private order = 0

  constructor(private readonly owners: ReadonlyMap<string, BrokerLogicalChannel>) {}

  bind(thread: string, owner: BrokerLogicalChannel): void {
    const child = this.children.get(thread)
    if (child) this.finishChild(thread, child)
    const parent = this.parents.get(thread)
    if (parent && parent.owner !== owner) this.finishParent(parent)
    this.early.delete(thread)
  }

  register(owner: BrokerLogicalChannel, handler: ChildToolCallHandler): () => void {
    if (this.handlers.has(owner)) throw new Error('Child tool handler already registered.')
    this.handlers.set(owner, handler)
    return () => {
      if (this.handlers.get(owner) === handler) this.detach(owner)
    }
  }

  detach(owner: BrokerLogicalChannel): void {
    this.handlers.delete(owner)
    for (const parent of this.parents.values()) {
      if (parent.owner === owner) this.finishParent(parent)
    }
  }

  reset(): void {
    for (const parent of this.parents.values()) this.finishParent(parent)
    this.handlers.clear()
    this.early.clear()
  }

  observe(
    message: JsonRpcNotification,
    thread: string,
    turn: string,
    owner?: BrokerLogicalChannel
  ): void {
    if (!this.handlers.size) return
    const parent = this.parents.get(thread)
    const child = this.children.get(thread)
    if (message.method === 'turn/completed') {
      if (parent?.turnId === turn) this.finishParent(parent)
      if (child && (!child.turnId || child.turnId === turn)) this.finishChild(thread, child)
      // An out-of-order creation notification cannot revive a finished turn.
      const early = this.early.get(thread)
      if (early?.turnId === turn) early.ended = true
      return
    }
    if (message.method === 'turn/started') {
      if ((message.params as { turn?: { status?: string } }).turn?.status !== 'inProgress') return
      if (child) {
        if (owner || (child.turnId ? child.turnId !== turn : Date.now() > child.expires))
          this.finishChild(thread, child)
        else child.turnId = turn
        return
      }
      if (parent?.turnId === turn && owner === parent.owner) return
      if (parent) this.finishParent(parent)
      if (owner && this.handlers.has(owner)) {
        this.parents.set(thread, {
          owner,
          threadId: thread,
          turnId: turn,
          started: ++this.order,
          seen: new Set()
        })
      } else if (!owner && this.parents.size) {
        const time = Date.now()
        for (const [id, entry] of this.early)
          if (time - entry.time > pairingWindow) this.early.delete(id)
        const early = this.early.get(thread)
        if (early && early.turnId !== turn) early.ended = true
        if (!early && this.early.size < 128)
          this.early.set(thread, { turnId: turn, time, order: ++this.order })
      }
      return
    }
    if (
      message.method !== 'item/completed' ||
      !parent ||
      parent.owner !== owner ||
      parent.turnId !== turn
    )
      return
    const { item } = message.params as { item?: ThreadItem }
    let id: string | undefined
    if (item?.type === 'subAgentActivity') {
      id = item.agentThreadId
      if (item.kind !== 'started') {
        const live = this.children.get(id)
        if (item.kind === 'completed' || item.kind === 'interrupted') {
          if (live?.parent === parent) this.finishChild(id, live)
          if (parent.seen.size < 128) parent.seen.add(id)
        }
        return
      }
    } else if (
      item?.type === 'collabAgentToolCall' &&
      item.tool === 'spawnAgent' &&
      item.status === 'completed' &&
      Array.isArray(item.receiverThreadIds) &&
      item.receiverThreadIds.length === 1
    ) {
      id = item.receiverThreadIds[0]
    }
    if (
      typeof id !== 'string' ||
      !id ||
      id === thread ||
      this.owners.has(id) ||
      parent.seen.has(id) ||
      parent.seen.size >= 128
    )
      return
    parent.seen.add(id)
    const conflict = this.children.get(id)
    if (conflict) {
      this.finishChild(id, conflict)
      return
    }
    const start = this.early.get(id)
    this.early.delete(id)
    if (
      start &&
      (start.ended || start.order < parent.started || Date.now() - start.time > pairingWindow)
    )
      return
    this.children.set(id, {
      parent,
      stop: new AbortController(),
      expires: Date.now() + pairingWindow,
      ...(start ? { turnId: start.turnId } : {})
    })
  }

  dispatch(params: DynamicToolCallParams): Promise<unknown> | undefined {
    const child = this.children.get(params.threadId)
    if (!child || !params.turnId || child.turnId !== params.turnId || !params.callId) return
    const { owner, threadId, turnId } = child.parent
    const handler = this.handlers.get(owner)
    if (!handler) return
    const signal = child.stop.signal
    return Promise.resolve().then(async () => {
      signal.throwIfAborted()
      const result = await handler(params, { threadId, turnId, signal })
      signal.throwIfAborted()
      return result
    })
  }

  private finishChild(id: string, child: Child): void {
    this.children.delete(id)
    child.stop.abort()
  }

  private finishParent(parent: Parent): void {
    this.parents.delete(parent.threadId)
    for (const [id, child] of this.children) {
      if (child.parent === parent) this.finishChild(id, child)
    }
    if (!this.parents.size) this.early.clear()
  }
}
