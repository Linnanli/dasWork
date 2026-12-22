import { defaultFilter } from 'cmdk'
import { matchesConversation, type ConversationCandidate } from '@/sidebar/conversationSearch'

export type ArchiveKind = 'all' | 'local' | 'cloud'
export type ArchiveSort = 'updated' | 'created' | 'alphabetical'

export type ArchiveGroup = {
  key: string
  label: string
  entries: ConversationCandidate[]
}

export function isLocalChat(row: ConversationCandidate): boolean {
  return !row.projectKey.startsWith('remote:')
}

export function chatTitle(row: ConversationCandidate): string {
  return row.conversation.title?.trim() || '无标题聊天'
}

function timestamp(value?: string): number {
  return value ? Date.parse(value) : NaN
}

export function chatTime(
  { conversation }: ConversationCandidate,
  sort: ArchiveSort = 'updated'
): number {
  const updated = timestamp(conversation.updatedAt)
  const created = timestamp(conversation.createdAt)
  if (sort === 'created' && Number.isFinite(created)) return created
  return Number.isFinite(updated) ? updated : created
}

function projectFilter(row: ConversationCandidate): string {
  return row.conversation.schedule?.kind === 'run' || row.conversation.source === 'automation'
    ? 'automations'
    : row.projectKey
}

export function archiveGroups(
  rows: ConversationCandidate[],
  {
    kind,
    project,
    sort,
    query
  }: { kind: ArchiveKind; project: string; sort: ArchiveSort; query: string }
): ArchiveGroup[] {
  const groups = new Map<string, ArchiveGroup>()
  const term = query.trim()
  for (const row of rows) {
    if (kind !== 'all' && (kind === 'local') !== isLocalChat(row)) continue
    if (project !== 'all' && projectFilter(row) !== project) continue
    if (
      term &&
      !matchesConversation(row, term) &&
      defaultFilter(chatTitle(row), term) < 0.4 &&
      defaultFilter(row.project, term) < 0.4
    )
      continue
    const key = project === 'all' ? row.projectKey : 'all'
    const group = groups.get(key) ?? { key, label: row.project, entries: [] }
    group.entries.push(row)
    groups.set(key, group)
  }
  const byTime = (a: ConversationCandidate, b: ConversationCandidate): number =>
    (chatTime(b, sort) || 0) - (chatTime(a, sort) || 0)
  for (const group of groups.values()) {
    group.entries.sort((a, b) => {
      const byTitle = chatTitle(a).localeCompare(chatTitle(b))
      return sort === 'alphabetical' ? byTitle || byTime(a, b) : byTime(a, b) || byTitle
    })
  }
  return [...groups.values()].sort(
    (a, b) =>
      (sort === 'alphabetical' ? 0 : byTime(a.entries[0], b.entries[0])) ||
      a.label.localeCompare(b.label) ||
      a.key.localeCompare(b.key)
  )
}
