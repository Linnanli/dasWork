import { activityGroups, type ActivityView } from './activityModel'
import type { SidebarPreferences } from '../../../shared/codexIpcApi'
import type {
  SidebarConversationView as Chat,
  SidebarProjectGroup as Group,
  SidebarViewModel
} from './sidebarTypes'

export type Item =
  | { key: string; chat: Chat; group?: never }
  | { key: string; group: Group; chat?: never }
export type Section = {
  id: string
  title: string
  items: Item[]
  all: Item[]
  collapsed: boolean
  more: boolean
  custom?: boolean
}
export type Block = { item: Item; chats: Chat[]; more: boolean }

export function chatKey(id: string): string {
  return 'chat:' + id
}
function chatItem(chat: Chat): Item {
  return { key: chatKey(chat.id), chat }
}

export function toggle(ids: string[], key: string): string[] {
  return ids.includes(key) ? ids.filter((id) => id !== key) : [...ids, key]
}

// Downward drops insert after the hit row. Upward drops insert before it.
export function dropAnchor(ids: string[], keys: string[], target?: string): string | undefined {
  if (!target) return
  const from = ids.indexOf(keys[0]),
    to = ids.indexOf(target)
  if (from < 0 || to <= from) return target
  const moving = new Set(keys)
  return ids.slice(to + 1).find((key) => !moving.has(key))
}

export function selectedRange(list: string[], start: number, end: number): string[] {
  if (start < 0 || end < 0 || end >= list.length || start >= list.length) return []
  return [...new Set(list.slice(Math.min(start, end), Math.max(start, end) + 1))]
}

export function itemChats(items: Item[]): Chat[] {
  return [
    ...new Map(
      items
        .flatMap((item) => (item.chat ? [item.chat] : item.group.conversations))
        .map((chat) => [chat.id, chat])
    ).values()
  ]
}

function sorted(items: Item[], field: SidebarPreferences['pinOrder']): Item[] {
  if (!field || field === 'manual') return items
  const time = (item: Item): number =>
    (item.chat ? [item.chat] : item.group.conversations).reduce(
      (t, c) =>
        Math.max(t, Date.parse((field === 'created_at' ? c.createdAt : c.updatedAt) ?? '') || 0),
      0
    )
  return [...items].sort((a, b) => time(b) - time(a))
}

export type SidebarLayout = {
  hasMoreActivity: boolean
  rows: { section: Section; blocks: Block[] }[]
  visibleIds: string[]
  navigation: string[]
  pinnedChats: string[]
  chatOrder: string[]
  parents: Map<string, Group>
  index: Map<string, Item>
}
// An item may also be visible in Recents. Reveal one route, keeping other
// sections closed. A direct pin or custom assignment supersedes its project.
export function hiddenConversationPath(
  view: SidebarLayout,
  id: string
): { sectionId?: string; groupId?: string } | undefined {
  const key = chatKey(id)
  const parent = view.parents.get(id)
  const direct = view.rows.find(({ section }) =>
    section.all.some((item) => item.key === key)
  )?.section
  const nested =
    parent &&
    view.rows.find(({ section }) => section.all.some((item) => item.key === parent.id))?.section
  const section = direct?.id === 'recent' ? (nested ?? direct) : (direct ?? nested)
  if (!section) return undefined
  const groupId = section === nested && parent?.collapsed ? parent.id : undefined
  if (section.collapsed || groupId)
    return { sectionId: section.collapsed ? section.id : undefined, groupId }
  return undefined
}

export function buildLayout(
  model: SidebarViewModel,
  expanded: ReadonlySet<string>,
  activity?: ActivityView,
  activeId?: string
): SidebarLayout {
  const { projectGroups: groups, chronologicalChats: chats, preferences: p } = model
  const index = new Map<string, Item>()
  const parents = new Map<string, Group>()
  for (const group of groups) {
    index.set(group.id, { key: group.id, group })
    for (const chat of group.conversations) parents.set(chat.id, group)
  }
  for (const chat of chats) index.set(chatKey(chat.id), chatItem(chat))
  const items = (ids: string[]): Item[] => [...new Set(ids)].flatMap((id) => index.get(id) ?? [])
  const pins = new Set(p.pinned)
  const custom = new Set(p.sections?.flatMap((section) => section.items))
  const reserved = (id: string): boolean => pins.has(id) || custom.has(id)
  const manual = p.sortKey === 'manual' && !activity
  const ranks = new Map((manual ? (p.chatOrder ?? []) : []).map((key, i) => [key, i]))
  const rank = (chat: Chat): number => ranks.get(chatKey(chat.id)) ?? -1
  const ordered = (list: Chat[]): Chat[] =>
    ranks.size ? [...list].sort((a, b) => rank(a) - rank(b)) : list
  const allChats = ordered(chats)
  const sections: Section[] = []
  const add = (id: string, title: string, all: Item[], limit = 10, isCustom = false): void => {
    const collapsed = p.collapsedSectionIds.includes(id)
    const slice = limited(
      all,
      limit,
      (item) =>
        item.chat?.id === activeId ||
        item.group?.conversations.some((c) => c.id === activeId) === true
    )
    sections.push({
      id,
      title,
      all,
      more: slice.length < all.length,
      items: collapsed ? [] : expanded.has(id) ? all : slice,
      collapsed,
      custom: isCustom
    })
  }
  const pinned = sorted(items(p.pinned ?? []), p.pinOrder)
  let hasMoreActivity = false
  let activityNavigation: string[] | undefined
  if (activity) {
    const directPins = pinned.flatMap((item) => item.chat ?? [])
    const groups = activityGroups(activity, p, chats, directPins)
    // Codex uses the entire priority list for shortcuts, including unrendered pages.
    // With priority hidden, shortcuts follow the expanded pins and date groups.
    const targets = groups[0]?.id === 'priority' ? [groups[0]] : groups
    activityNavigation = targets.flatMap(({ id, chats }) =>
      id === 'pinned' && p.collapsedSectionIds.includes(id) ? [] : chats.map((chat) => chat.id)
    )
    let remaining = activity.limit
    for (const group of groups) {
      const { id, title } = group
      const collapsed = id === 'pinned' && p.collapsedSectionIds.includes(id)
      if (!collapsed && remaining === 0 && group.chats.length) {
        hasMoreActivity = true
        break
      }
      const all = group.chats.map(chatItem)
      const items = collapsed ? [] : all.slice(0, remaining)
      remaining -= items.length
      if (!collapsed && items.length < all.length) hasMoreActivity = true
      sections.push({ id, title, all, items, collapsed, more: false })
    }
  } else {
    const normal = allChats.filter(
      (chat) => !reserved(chatKey(chat.id)) && !reserved(parents.get(chat.id)?.id ?? '')
    )
    if (pinned.length) add('pinned', '置顶', pinned)
    for (const section of p.sections ?? []) {
      add(
        section.id,
        section.title,
        sorted(items(section.items.filter((id) => !pins.has(id))), section.sort),
        10,
        true
      )
    }
    if (p.organizeMode === 'chronological') add('recent', '最近会话', normal.map(chatItem))
    else {
      const order = new Map((p.order ?? []).map((id, i) => [id, i]))
      const visible = groups.filter((group) => !reserved(group.id))
      if (order.size && p.organizeMode !== 'recent-projects')
        visible.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
      if (p.organizeMode === 'connection') {
        const hosts = new Set([
          'local',
          ...visible.map((g) =>
            g.selection.projectKind === 'remote' ? g.selection.hostId : 'local'
          )
        ])
        for (const host of hosts)
          add(
            host === 'local' ? 'projects' : 'host:' + host,
            host === 'local' ? '本机' : host,
            items(
              visible
                .filter((g) =>
                  g.selection.projectKind === 'remote'
                    ? g.selection.hostId === host
                    : host === 'local'
                )
                .map((g) => g.id)
            ),
            5
          )
      } else add('projects', '项目', items(visible.map((g) => g.id)), 5)
      const recent = normal.filter(
        (chat) => p.includeProjectChats !== false || !parents.has(chat.id)
      )
      add('recent', '最近会话', recent.map(chatItem))
    }
  }
  const visibleIds: string[] = []
  const rows = sections.map((section) => {
    const blocks: Block[] = section.items.map((item) => {
      const group = item.group
      if (!group) {
        visibleIds.push(item.chat.id)
        return { item, chats: [], more: false }
      }
      const available = ordered(group.conversations.filter((chat) => !reserved(chatKey(chat.id))))
      const subset = limited(available, 5, (c) => c.id === activeId)
      const shown = group.collapsed ? [] : expanded.has(group.id) ? available : subset
      visibleIds.push(...shown.map((c) => c.id))
      return { item, chats: shown, more: !group.collapsed && subset.length < available.length }
    })
    return { section, blocks }
  })
  const pinnedChats = pinned.flatMap((item) =>
    item.chat ? [item.chat.threadId ?? item.chat.id] : []
  )
  return {
    rows,
    hasMoreActivity,
    visibleIds,
    pinnedChats,
    chatOrder: allChats.map((c) => chatKey(c.id)),
    navigation: activityNavigation ?? [...new Set(visibleIds)],
    parents,
    index
  }
}

function limited<T>(all: T[], count: number, active: (item: T) => boolean): T[] {
  if (all.length <= count + 1) return all
  const front = all.slice(0, count)
  const current = all.findIndex(active)
  if (current >= count) front.push(all[current])
  return all.length - front.length === 1 ? all : front
}
