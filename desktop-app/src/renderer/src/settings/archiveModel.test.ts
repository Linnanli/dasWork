import { describe, expect, it } from 'vitest'
import type { ConversationCandidate } from '@/sidebar/conversationSearch'
import { archiveGroups, chatTime, chatTitle } from './archiveModel'

const row = (
  title: string,
  projectKey: string,
  updated: number,
  created: number
): ConversationCandidate => ({
  id: title,
  projectKey,
  project: projectKey.split(':').at(-1)!,
  conversation: {
    id: title,
    title,
    updatedAt: new Date(updated).toISOString(),
    createdAt: new Date(created).toISOString()
  }
})
const rows = [
  row('Zebra', 'local:B', 4, 1),
  row('Ant', 'local:A', 3, 2),
  row('Duck', 'local:B', 2, 3),
  row('Dog', 'remote:host:C', 1, 4)
]
const base = { kind: 'all', project: 'all', sort: 'updated', query: '' } as const
const titles = (overrides: Partial<Parameters<typeof archiveGroups>[1]> = {}): string[][] =>
  archiveGroups(rows, { ...base, ...overrides }).map((group) => group.entries.map(chatTitle))

describe('archived chats in settings', () => {
  it('orders projects by their latest matching chat, and alphabetically by project then title', () => {
    expect(titles()).toEqual([['Zebra', 'Duck'], ['Ant'], ['Dog']])
    expect(titles({ sort: 'created' })).toEqual([['Dog'], ['Duck', 'Zebra'], ['Ant']])
    expect(titles({ sort: 'alphabetical' })).toEqual([['Ant'], ['Duck', 'Zebra'], ['Dog']])
  })
  it('combines type, selected project and search, with a flat result for one project', () => {
    expect(titles({ kind: 'local', query: 'DUC' })).toEqual([['Duck']])
    expect(titles({ kind: 'cloud' })).toEqual([['Dog']])
    expect(titles({ kind: 'cloud', project: 'local:B' })).toEqual([])
    expect(archiveGroups(rows, { ...base, project: 'local:B' }).map((g) => g.key)).toEqual(['all'])
    expect(titles({ query: 'no results' })).toEqual([])
  })
  it('keeps scheduled tasks in their project group but separates the special filters', () => {
    const task = row('Task', 'local:B', 5, 2)
    task.conversation.source = 'automation'
    const standalone = row('Plain', 'projectless', 4, 4)
    const selected = (project: string): string[] =>
      archiveGroups([task, standalone], { ...base, project }).flatMap((g) =>
        g.entries.map(chatTitle)
      )
    expect(selected('all')).toEqual(['Task', 'Plain'])
    expect(selected('automations')).toEqual(['Task'])
    expect(selected('projectless')).toEqual(['Plain'])
    expect(selected('local:B')).toEqual([])
    task.conversation.updatedAt = 'invalid'
    expect(chatTime(task)).toBe(2)
  })
})
