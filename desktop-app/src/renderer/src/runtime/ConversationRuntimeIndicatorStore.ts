import type { SidebarConversation } from '../../../shared/codexIpcApi'
import type { ConversationChatEntry, ConversationChatRegistry } from './ConversationChatRegistry'

export type ConversationRuntimeIndicator = {
  active: boolean
  attention: boolean
  running: boolean
  unread: boolean
  needsInput?: boolean
  problem?: 'failed' | 'reconnecting'
}

type ConversationRuntimeIndicatorRegistry = Pick<
  ConversationChatRegistry,
  'getSnapshot' | 'resolve' | 'subscribe'
>

type CachedIndicator = {
  signature: string
  value: ConversationRuntimeIndicator
}

/**
 * Provides sidebar rows with stable, conversation-specific runtime state.
 *
 * The chat registry owns semantic conversation state. Returning the exact same
 * snapshot for rows whose visible state is unchanged lets useSyncExternalStore
 * skip their React re-render if a non-visible registry update is emitted.
 */
export class ConversationRuntimeIndicatorStore {
  private readonly listeners = new Set<() => void>()
  private readonly snapshots = new Map<string, CachedIndicator>()
  private readonly unsubscribeRegistry: () => void
  private inputThreadIds = new Set<string>()
  private statusKey = ''
  private attentionThreadIds = new Set<string>()

  constructor(private readonly registry: ConversationRuntimeIndicatorRegistry) {
    this.unsubscribeRegistry = registry.subscribe(this.emit)
    this.emit()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (conversation: SidebarConversation): ConversationRuntimeIndicator => {
    const registrySnapshot = this.registry.getSnapshot()
    const entry = this.resolveEntry(conversation)
    const active = entry === registrySnapshot.activeEntry
    const attention = Boolean(
      (conversation.threadId && this.attentionThreadIds.has(conversation.threadId)) ||
      this.attentionThreadIds.has(conversation.id)
    )
    const running = entry
      ? entry.status === 'submitted' || entry.status === 'streaming'
      : Boolean(conversation.running)
    const unread = entry ? entry.unread : Boolean(conversation.unread)
    const needsInput = this.inputThreadIds.has(conversation.threadId ?? conversation.id)
    const problem =
      entry?.recoveryPhase === 'resuming'
        ? 'reconnecting'
        : entry?.error || entry?.recoveryPhase === 'needs_resume'
          ? 'failed'
          : undefined
    const signature =
      indicatorSignature(active, attention, running, unread) + String(needsInput) + (problem ?? '')
    const cached = this.snapshots.get(conversation.id)
    if (cached?.signature === signature) return cached.value

    const value: ConversationRuntimeIndicator = {
      active,
      attention,
      running,
      unread,
      ...(needsInput && { needsInput }),
      ...(problem && { problem })
    }
    this.snapshots.set(conversation.id, { signature, value })
    return value
  }

  getStatusKey = (): string => this.statusKey

  setAttentionThreadIds(
    threadIds: ReadonlySet<string>,
    inputIds: ReadonlySet<string> = new Set()
  ): void {
    if (
      sameStringSet(this.attentionThreadIds, threadIds) &&
      sameStringSet(this.inputThreadIds, inputIds)
    )
      return
    this.inputThreadIds = new Set(inputIds)
    this.attentionThreadIds = new Set(threadIds)
    this.emit()
  }

  destroy(): void {
    this.unsubscribeRegistry()
    this.listeners.clear()
    this.snapshots.clear()
  }

  private resolveEntry(conversation: SidebarConversation): ConversationChatEntry | undefined {
    return this.registry.resolve(conversation.threadId) ?? this.registry.resolve(conversation.id)
  }

  private emit = (): void => {
    const { activeEntry, entries } = this.registry.getSnapshot()
    // Streaming text never changes this key. Only changes relevant to the list affect the layout.
    const key = JSON.stringify([
      activeEntry.localId,
      ...this.attentionThreadIds,
      [...this.inputThreadIds],
      entries.map((entry) => [
        entry.context?.threadId ?? entry.localId,
        entry.status,
        entry.unread,
        entry.recoveryPhase,
        !!entry.error
      ])
    ])
    if (key === this.statusKey) return
    this.statusKey = key
    for (const listener of this.listeners) listener()
  }
}

function indicatorSignature(
  active: boolean,
  attention: boolean,
  running: boolean,
  unread: boolean
): string {
  return `${Number(active)}${Number(attention)}${Number(running)}${Number(unread)}`
}

function sameStringSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false
  return [...left].every((value) => right.has(value))
}
