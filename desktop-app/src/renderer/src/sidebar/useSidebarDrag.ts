import { useRef } from 'react'
import { toast } from 'sonner'
import type { ConversationStateController } from './useConversationState'
import type { SidebarConversationView as Chat, SidebarProjectGroup as Group } from './sidebarTypes'
import { chatKey, dropAnchor, type Section, type SidebarLayout } from './sidebarLayout'
import { localTarget, type useSidebarActions } from './useSidebarActions'
import { run } from './sidebarMenuActions'

type Target = { section: Section; group?: Group; chat?: Chat; before?: string }
type Source = { keys: string[]; chats: Chat[]; section?: string; container: string }
export function useSidebarDrag(
  { preferences, setPreferences: save }: ConversationStateController,
  layout: SidebarLayout,
  actions: ReturnType<typeof useSidebarActions>,
  batch: (c: Chat) => Chat[],
  dropFiles?: (chat: Chat, files: File[]) => void
): (target: Target) => React.HTMLAttributes<HTMLDivElement> {
  const current = useRef<Source | null>(null)
  function sourceFor({ group, chat, section }: Target): Source | undefined {
    if (chat) {
      const chats = batch(chat)
      return { keys: chats.map((c) => chatKey(c.id)), chats, container: section.id }
    }
    if (group) return { keys: [group.id], chats: [], container: section.id }
    if (section.custom) return { keys: [], chats: [], section: section.id, container: section.id }
    return undefined
  }
  async function apply(source: Source, { section, group, before }: Target): Promise<void> {
    const { keys, chats } = source
    if (source.section) {
      if (source.section === section.id) return
      const ids = preferences.sections?.map((s) => s.id) ?? []
      await save({
        section: {
          type: 'reorder',
          id: source.section,
          before: section.custom ? dropAnchor(ids, [source.section], section.id) : undefined
        }
      })
      return
    }
    if (before && keys.includes(before)) return
    const sameList = source.container === 'recent' && section.id === 'recent'
    const sameProject =
      group && chats.length && chats.every((c) => layout.parents.get(c.id)?.id === group.id)
    if (sameList || sameProject) {
      // Recents mirrors project threads. Do not translate a sort into a move.
      if (preferences.sortKey !== 'manual' || !chats.length || (group && before === group.id))
        return
      const ids = layout.chatOrder
      await save({ reorder: { kind: 'chat', ids, keys, before: dropAnchor(ids, keys, before) } })
      return
    }
    if (group && chats.length) {
      const target = localTarget(group)
      if (target) await actions.move(chats, target)
      return
    }
    const ids = section.all.map((item) => item.key)
    if (source.container === section.id) {
      if (section.id === 'pinned' && preferences.pinOrder && preferences.pinOrder !== 'manual')
        return
      before = dropAnchor(ids, keys, before)
    }
    const unpin = source.container === 'pinned' ? { pin: { keys, value: false } } : {}
    if (section.id === 'pinned') {
      await actions.pin(keys, true, before)
    } else if (section.custom) {
      if (source.container === 'pinned')
        await save({ ...unpin, section: { type: 'assign', keys, id: section.id, before } })
      else await actions.changeSection(keys, section.id, before)
    } else if (section.id === 'projects' && !chats.length) {
      await save({
        ...unpin,
        section: { type: 'assign', keys },
        reorder: { kind: 'project', ids, keys, before },
        organizeMode: 'project'
      })
    } else if (section.id === 'recent' && chats.length) {
      if (source.container === 'pinned') await actions.pin(keys, false)
      else if (source.container.startsWith('section:')) await actions.changeSection(keys)
      else if (
        source.container === 'projects' &&
        !before &&
        chats.some((c) => c.projectAssignment?.projectKind === 'local')
      )
        await actions.move(chats, { projectId: null, label: '移出项目' })
    }
  }
  function bind(target: Target): React.HTMLAttributes<HTMLDivElement> {
    const draggable = !!(target.chat || target.group || target.section.custom)
    return {
      draggable,
      onDragStart: (e) => {
        e.stopPropagation()
        current.current = sourceFor(target) ?? null
        if (!current.current) {
          e.preventDefault()
          return
        }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('application/x-daswork-sidebar', 'move')
        e.currentTarget.dataset.dragging = 'true'
      },
      onDragEnd: (e) => {
        current.current = null
        delete e.currentTarget.dataset.dragging
        delete e.currentTarget.dataset.drop
      },
      onDragOver: (e) => {
        const file = e.dataTransfer.types.includes('Files')
        if (!current.current && !file) return
        e.preventDefault()
        e.stopPropagation()
        const allow = file
          ? target.chat && target.chat.projectAssignment?.projectKind !== 'remote'
          : true
        e.dataTransfer.dropEffect = allow ? (file ? 'copy' : 'move') : 'none'
        if (allow) e.currentTarget.dataset.drop = 'true'
      },
      onDragLeave: (e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          delete e.currentTarget.dataset.drop
      },
      onDrop: (e) => {
        e.preventDefault()
        e.stopPropagation()
        delete e.currentTarget.dataset.drop
        const source = current.current
        current.current = null
        if (e.dataTransfer.files.length) {
          if (target.chat && dropFiles && target.chat.projectAssignment?.projectKind !== 'remote')
            dropFiles(target.chat, [...e.dataTransfer.files])
          else toast.info('请将文件拖到本地会话上')
        } else if (source) run(() => apply(source, target))
      }
    }
  }
  return bind
}
