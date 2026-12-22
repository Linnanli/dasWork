import type {
  SidebarConversation,
  SidebarConversationSearchResult
} from '../../../shared/codexIpcApi'
import type { ProjectState } from '../../../shared/projects/projectTypes'

export type ConversationCandidate = {
  id: string
  conversation: SidebarConversation
  projectKey: string
  project: string
  branch?: string
  snippet?: string
  pinned?: boolean
}

export function conversationProjectLabels(projects: ProjectState | null): Map<string, string> {
  const labels = new Map<string, string>()
  if (projects) {
    for (const project of Object.values(projects.localProjects)) {
      labels.set('local:' + project.id, project.name)
    }
    for (const project of projects.remoteProjects) {
      labels.set('remote:' + project.hostId + ':' + project.id, project.label)
    }
    for (const { root, label, hostId } of projects.workspaceRootOptions) {
      if (hostId === 'local') labels.set('path:' + root, label || root.split(/[\\/]/).pop() || root)
    }
  }
  return labels
}

/** Use the same account and thread assignments for the search palette and archive filters. */
export function conversationCandidates(
  conversations: readonly SidebarConversation[],
  projects: ProjectState | null
): ConversationCandidate[] {
  const labels = conversationProjectLabels(projects)
  const rows = new Map<string, ConversationCandidate>()
  for (const conversation of conversations) {
    const id = conversation.threadId ?? conversation.id
    if (rows.has(id)) continue
    const assignment = conversation.projectAssignment ?? projects?.threadProjectAssignments[id]
    let projectKey = 'projectless'
    let branch = conversation.branch
    if (assignment?.projectKind === 'remote') {
      projectKey = 'remote:' + assignment.hostId + ':' + assignment.projectId
    } else if (assignment?.projectKind === 'local') {
      const local = 'local:' + assignment.projectId
      const path = assignment.path ?? assignment.projectId.replace(/^path:/, '')
      projectKey = labels.has(local) ? local : 'path:' + path
      branch = assignment.managedWorktree?.branch ?? branch
    }
    rows.set(id, {
      id,
      conversation,
      projectKey,
      project: labels.get(projectKey) ?? (projectKey === 'projectless' ? '无项目' : '原项目不可用'),
      branch
    })
  }
  return [...rows.values()].sort(
    (a, b) =>
      (Date.parse(b.conversation.updatedAt ?? '') || 0) -
      (Date.parse(a.conversation.updatedAt ?? '') || 0)
  )
}

export function matchesConversation(row: ConversationCandidate, term: string): boolean {
  const query = term.trim().toLocaleLowerCase()
  const { conversation, id, project, branch } = row
  if (!query || (query.length >= 8 && id.toLocaleLowerCase().startsWith(query))) return true
  return [
    conversation.title,
    project,
    branch,
    conversation.cwd,
    conversation.projectAssignment?.cwd
  ].some((field) => field?.toLocaleLowerCase().includes(query))
}

export function searchCandidates(
  rows: readonly ConversationCandidate[],
  pinnedIds: readonly string[],
  query: string,
  hits?: SidebarConversationSearchResult
): ConversationCandidate[] {
  const active = rows.filter((row) => !row.conversation.archived)
  const pins = new Map(pinnedIds.map((id, index) => [id, index]))
  const term = query.trim()
  const matches = new Map(term ? hits?.matches.map((hit) => [hit.conversationId, hit.snippet]) : [])
  const candidates = term
    ? active.filter((row) => matches.has(row.id) || matchesConversation(row, term))
    : active.sort((a, b) => (pins.get(a.id) ?? pins.size) - (pins.get(b.id) ?? pins.size))
  // Join hits to current rows. A late search can never revive an archived or deleted thread.
  return candidates.slice(0, 9).map((row) => ({
    ...row,
    pinned: pins.has(row.id),
    snippet: matches.get(row.id)
  }))
}
