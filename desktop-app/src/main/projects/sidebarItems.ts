import type { SidebarPreferences, SidebarPreferencesPatch } from '../../shared/codexIpcApi'
import type { ProjectState } from './ProjectStore'

export function removeSidebarThreads(state: ProjectState, threadIds: string[]): ProjectState {
  return removeSidebarItems(
    state,
    threadIds.map((id) => 'chat:' + id)
  )
}

export function removeSidebarItems(state: ProjectState, keys: string[]): ProjectState {
  const prefs = state.sidebarPreferences
  if (!prefs) return state
  const removed = new Set(keys)
  const keep = (id: string): boolean => !removed.has(id)
  return {
    ...state,
    sidebarPreferences: {
      ...prefs,
      pinned: prefs.pinned?.filter(keep),
      order: prefs.order?.filter(keep),
      chatOrder: prefs.chatOrder?.filter(keep),
      collapsedGroupIds: prefs.collapsedGroupIds.filter(keep),
      sections: prefs.sections?.map((section) => ({
        ...section,
        items: section.items.filter(keep)
      })),
      readMarks: prefs.readMarks?.filter((mark) => keep('chat:' + mark.id))
    }
  }
}

function reposition(list: string[], keys: string[], before?: string): string[] {
  const moved = new Set(keys)
  if (before && moved.has(before)) return list
  const result = list.filter((key) => !moved.has(key))
  const at = before ? result.indexOf(before) : -1
  result.splice(at < 0 ? result.length : at, 0, ...moved)
  if (result.length > 10000) throw new Error('列表已达到上限')
  return result
}

// Called inside ProjectStore.update so a second window's latest changes survive.
export function applySidebarPatch(
  current: SidebarPreferences,
  patch: SidebarPreferencesPatch
): SidebarPreferences {
  const { section, pin, reorder, readMarks, collapse, ...fields } = patch
  const next = { ...current, ...fields }
  if (collapse) {
    const change = (ids: string[], key: string): string[] =>
      collapse.collapsed ? reposition(ids, [key]) : ids.filter((id) => id !== key)
    if (collapse.groupId)
      next.collapsedGroupIds = change(current.collapsedGroupIds, collapse.groupId)
    if (collapse.sectionId)
      next.collapsedSectionIds = change(current.collapsedSectionIds, collapse.sectionId)
  }
  if (reorder) {
    const { ids, keys, before, kind } = reorder
    if (kind === 'chat' && current.sortKey !== 'manual') throw new Error('请先切换到手动排序')
    const field = kind === 'chat' ? 'chatOrder' : 'order'
    const saved = current[field] ?? []
    const seen = new Set(saved)
    const added = ids.filter((k) => !seen.has(k))
    // Preserve hidden entries, including those from another window.
    const base = kind === 'chat' ? [...added, ...saved] : [...saved, ...added]
    next[field] = reposition([...new Set(base)], keys, before)
  }
  if (pin) {
    const keys = new Set(pin.keys)
    next.pinned = pin.value
      ? reposition(current.pinned ?? [], pin.keys, pin.before)
      : (current.pinned ?? []).filter((k) => !keys.has(k))
  }
  if (readMarks) {
    const marks = new Map(current.readMarks?.map((m) => [m.id, m]))
    for (const mark of readMarks) {
      marks.delete(mark.id)
      marks.set(mark.id, mark)
    }
    next.readMarks = [...marks.values()].slice(-10000)
  }
  if (!section) return next
  const sections = [...(current.sections ?? [])]
  const index = sections.findIndex((s) => s.id === section.id)
  if (section.type === 'create') {
    if (index >= 0) throw new Error('分区已存在')
    if (sections.length >= 128) throw new Error('分区数量已达到上限')
    sections.push({ id: section.id, title: section.title, items: [] })
  } else if (section.id && index < 0) {
    throw new Error('分区已被移除，请重新选择')
  }
  switch (section.type) {
    case 'create':
    case 'assign': {
      const moving = new Set(section.keys)
      for (const [i, s] of sections.entries()) {
        const items =
          s.id === section.id
            ? reposition(
                s.items,
                section.keys,
                section.type === 'assign' ? section.before : undefined
              )
            : s.items.filter((key) => !moving.has(key))
        sections[i] = { ...s, items }
      }
      break
    }
    case 'rename':
      sections[index] = { ...sections[index], title: section.title }
      break
    case 'remove':
      sections.splice(index, 1)
      next.collapsedSectionIds = next.collapsedSectionIds.filter((id) => id !== section.id)
      break
    case 'reorder': {
      const byId = new Map(sections.map((s) => [s.id, s]))
      next.sections = reposition([...byId.keys()], [section.id], section.before).map(
        (id) => byId.get(id)!
      )
      return next
    }
  }
  next.sections = sections
  return next
}
