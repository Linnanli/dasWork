import { describe, expect, it } from 'vitest'
import type { ProjectState } from '../../../shared/projects/projectTypes'
import type { SidebarConversation } from '../../../shared/codexIpcApi'
import { conversationCandidates, searchCandidates } from './conversationSearch'

describe('conversation search candidates', () => {
  it('matches title, path project name, git branch, cwd and ID prefixes with eight or more characters', () => {
    const projects = {
      workspaceRootOptions: [{ root: '/apps/repo', label: '前端项目', hostId: 'local' }],
      localProjects: {},
      remoteProjects: []
    } as unknown as ProjectState
    const thread: SidebarConversation = {
      id: 'prefix-123456',
      title: 'Title Example',
      branch: 'bugfix/new',
      projectAssignment: {
        projectKind: 'local',
        projectId: 'path:/apps/repo',
        cwd: '/workspace/app'
      }
    }
    const rows = conversationCandidates([thread], projects)
    for (const query of ['title', '前', 'bugFIX', 'workspace', 'prefix-1', 'PREFIX-12']) {
      expect(searchCandidates(rows, [], query)).toHaveLength(1)
    }
    for (const query of ['prefix-', 'fix-123456']) {
      expect(searchCandidates(rows, [], query)).toHaveLength(0)
    }
  })

  it('preserves pins and recency, merges snippets by thread ID and drops absent and archived hits', () => {
    const threads = Array.from({ length: 12 }, (_, index) => ({
      id: 'local-' + index,
      threadId: 'thread-' + index,
      title: 'Session ' + index,
      updatedAt: new Date(index * 1000).toISOString(),
      archived: index === 11
    }))
    const rows = conversationCandidates([...threads, threads[0]], null)
    const pinned = ['thread-0', 'thread-1']
    const candidates = searchCandidates(rows, pinned, '')
    expect(candidates).toHaveLength(9)
    expect(candidates.slice(0, 3).map((row) => row.id)).toEqual([
      'thread-0',
      'thread-1',
      'thread-10'
    ])
    const matches = ['thread-0', 'thread-11', 'missing', 'thread-0'].map((conversationId) => ({
      conversationId,
      snippet: '旧正文'
    }))
    const hits = searchCandidates(rows, pinned, '旧', { matches, failedCount: 1 })
    expect(hits).toMatchObject([{ id: 'thread-0', snippet: '旧正文' }])
    const cleared = searchCandidates(rows, pinned, '   ', { matches, failedCount: 1 })
    expect(cleared).toEqual(candidates)
  })
})
