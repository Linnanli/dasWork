import { describe, expect, it } from 'vitest'
import type { SidebarPreferences } from '../../../shared/codexIpcApi'
import type { SidebarViewModel, SidebarConversationView } from './sidebarTypes'
import {
  buildLayout,
  itemChats,
  selectedRange,
  hiddenConversationPath,
  dropAnchor
} from './sidebarLayout'
import { openActivity, reconcileActivity } from './activityModel'
import { sidebarWidth } from './useSidebarSize'

const chats: SidebarConversationView[] = Array.from({ length: 13 }, (_, i) => ({
  id: String(i),
  title: 'Thread ' + i,
  ...(i === 1 ? { unread: true } : {}),
  ...(i === 8 ? { attention: true } : {})
}))
function model(prefs: Partial<SidebarPreferences> = {}): SidebarViewModel {
  return {
    projectGroups: [
      {
        id: 'local:x',
        label: 'X',
        selection: { projectKind: 'local', projectId: 'x' },
        active: true,
        collapsed: false,
        conversations: chats.slice(0, 7),
        threadCount: 7
      }
    ],
    quickChats: chats.slice(7),
    chronologicalChats: chats,
    preferences: {
      organizeMode: 'project',
      sortKey: 'updated_at',
      collapsedGroupIds: [],
      collapsedSectionIds: [],
      ...prefs
    }
  }
}
const follow = { id: 'section:follow', title: '待跟进', items: ['chat:3', 'chat:8'] }
describe('sidebar layout and actions', () => {
  it('keeps grouped and recent rows, using each conversation only once for navigation and shift selection', () => {
    const layout = buildLayout(model(), new Set())
    expect(layout.rows.map(({ section }) => section.items.length)).toEqual([1, 10])
    expect(layout.rows[0].blocks[0].chats).toHaveLength(5)
    expect(layout.navigation).toEqual(chats.slice(0, 10).map((c) => c.id))
    expect(selectedRange(layout.visibleIds, 8, 2)).toEqual(['2', '3', '4', '0', '1'])
    expect(layout.parents.get('3')?.label).toBe('X')
    expect(
      buildLayout(model({ includeProjectChats: false }), new Set()).rows[1].section.all
    ).toHaveLength(6)
  })
  it('expands six projects with seven chats each and deduplicates the recent ten in keyboard order', () => {
    const data = model()
    data.projectGroups = Array.from({ length: 6 }, (_, p) => ({
      ...data.projectGroups[0],
      id: 'local:' + p,
      label: '项目' + p,
      selection: { projectKind: 'local', projectId: String(p) },
      conversations: Array.from({ length: 7 }, (_, i) => ({ id: p + '-' + i, title: '会话' + i }))
    }))
    data.chronologicalChats = data.projectGroups.flatMap((group) => group.conversations)
    const compact = buildLayout(data, new Set())
    expect(compact.rows[0].blocks.map((block) => block.chats.length)).toEqual([5, 5, 5, 5, 5, 5])
    expect(compact.rows[1].blocks).toHaveLength(10)
    expect(compact.navigation.slice(0, 9)).toEqual([
      '0-0',
      '0-1',
      '0-2',
      '0-3',
      '0-4',
      '1-0',
      '1-1',
      '1-2',
      '1-3'
    ])
    const expanded = buildLayout(
      data,
      new Set(['projects', 'recent', ...data.projectGroups.map((group) => group.id)])
    )
    expect(expanded.rows[0].blocks.every((block) => block.chats.length === 7)).toBe(true)
    expect(expanded.rows[1].blocks).toHaveLength(42)
    expect(expanded.navigation).toHaveLength(42)
    expect(selectedRange(expanded.visibleIds, 0, 83)).toEqual(expanded.navigation)
    data.preferences.includeProjectChats = false
    expect(buildLayout(data, new Set()).rows[1].section.all).toHaveLength(0)
    data.preferences.organizeMode = 'connection'
    data.projectGroups[5].selection = { projectKind: 'remote', hostId: 'ssh:test', projectId: '5' }
    const connected = buildLayout(data, new Set())
    expect(connected.rows.map((row) => row.section.id)).toEqual([
      'projects',
      'host:ssh:test',
      'recent'
    ])
    expect(connected.rows[1].section.items.map((item) => item.key)).toEqual(['local:5'])
  })

  it('absorbs a single remaining row including after adding the active chat', () => {
    const six = model()
    six.projectGroups[0].conversations = chats.slice(0, 6)
    six.chronologicalChats = chats.slice(0, 11)
    const [projects, recent] = buildLayout(six, new Set()).rows
    expect(projects.blocks[0].chats).toHaveLength(6)
    expect(projects.blocks[0].more).toBe(false)
    expect(recent.section.items).toHaveLength(11)
    expect(recent.section.more).toBe(false)
    const active = buildLayout(model(), new Set(), undefined, '6')
    expect(active.rows[0].blocks[0].chats).toHaveLength(7)
    expect(active.rows[0].blocks[0].more).toBe(false)
    expect(active.rows[1].section.more).toBe(true)
  })
  it('orders project and recent rows manually without overriding independent pins, activity or search', () => {
    const prefs: Partial<SidebarPreferences> = {
      sortKey: 'manual',
      chatOrder: chats.map((c) => 'chat:' + c.id).reverse(),
      pinned: ['chat:11', 'chat:12'],
      pinOrder: 'updated_at'
    }
    const data = model(prefs)
    data.chronologicalChats = chats.map((c) => ({
      ...c,
      updatedAt: c.id === '12' ? '2026-12-21T10:00:00Z' : '2026-12-20T10:00:00Z'
    }))
    const layout = buildLayout(data, new Set())
    expect(layout.pinnedChats).toEqual(['12', '11'])
    expect(layout.rows[1].blocks[0].chats[0].id).toBe('6')
    expect(layout.rows[2].section.items[0].key).toBe('chat:10')
    data.preferences.activityShowPriority = false
    const activity = openActivity(data.chronologicalChats, Date.parse('2026-12-21T10:00:00Z'))
    expect(buildLayout(data, new Set(), activity).navigation[0]).toBe('12')
    data.preferences.sortKey = 'updated_at'
    const updated = buildLayout(data, new Set())
    expect(updated.rows[1].blocks[0].chats[0].id).toBe('0')
    expect(updated.rows[2].section.items[0].key).toBe('chat:0')
    expect(updated.pinnedChats).toEqual(layout.pinnedChats)
  })
  it('respects manual mixed pin order and restores the original section after unpinning', () => {
    const layout = buildLayout(
      model({ pinned: ['chat:8', 'local:x'], sections: [follow] }),
      new Set()
    )
    expect(layout.rows.map((s) => s.section.id)).toEqual([
      'pinned',
      follow.id,
      'projects',
      'recent'
    ])
    expect(layout.rows[0].section.items.map((i) => i.key)).toEqual(['chat:8', 'local:x'])
    expect(layout.rows[1].section.items.map((i) => i.key)).toEqual(['chat:3'])
    expect(layout.rows[2].section.all).toHaveLength(0)
    expect(layout.rows[3].section.all.map((i) => i.key)).toEqual([
      'chat:7',
      'chat:9',
      'chat:10',
      'chat:11',
      'chat:12'
    ])
    expect(buildLayout(model({ sections: [follow] }), new Set()).rows[0].section.all).toHaveLength(
      2
    )
  })
  it('keeps the active item in a truncated regular section', () => {
    expect(buildLayout(model(), new Set(), undefined, '12').navigation.at(-1)).toBe('12')
  })

  it('orders priority by waiting, unread, then running, keeping read rows in place until cleared', () => {
    const data = model()
    const now = new Date(2026, 11, 22, 15).getTime()
    const time = (minutes: number): string => new Date(now - minutes * 60000).toISOString()
    const list: SidebarConversationView[] = [
      { id: 'running', title: 'running', running: true },
      { id: 'unread', title: 'unread', unread: true },
      { id: 'input', title: 'input', attention: true, needsInput: true },
      { id: 'approval', title: 'approval', attention: true, unread: true },
      { id: 'failed', title: 'failed', problem: 'failed' },
      { id: 'reconnecting', title: 'reconnecting', problem: 'reconnecting' },
      { id: 'ordinary', title: 'ordinary' }
    ]
    data.chronologicalChats = list.map((c, i) => ({ ...c, updatedAt: time(i) }))
    const view = openActivity(data.chronologicalChats, now)
    const first = buildLayout(data, new Set(), view)
    expect(first.visibleIds).toEqual([
      'input',
      'approval',
      'failed',
      'unread',
      'running',
      'reconnecting',
      'ordinary'
    ])
    data.chronologicalChats[1].unread = false
    data.chronologicalChats[6].unread = true
    const live = reconcileActivity(view, data.chronologicalChats)
    expect(first.navigation).toEqual(first.visibleIds.slice(0, -1))
    expect(live.priorityIds).toEqual(first.visibleIds)
    expect(reconcileActivity(live, data.chronologicalChats.slice(2)).priorityIds).not.toContain(
      'unread'
    )
    expect(openActivity(data.chronologicalChats, now).priorityIds).not.toContain('unread')
  })

  it('puts new local chats first once, leaving late older pages and cleared chats out of priority', () => {
    const now = new Date(2026, 11, 22, 15, 15, 0, 512).getTime()
    const createdAt = new Date(now - 512).toISOString()
    const chats = [
      { id: 'pending', title: 'pending', unread: true },
      { id: 'existing', title: 'existing', createdAt }
    ]
    const first = openActivity(chats, now)
    const updated = [
      ...chats,
      { id: 'new', title: 'new', createdAt },
      { id: 'older', title: 'older', createdAt: new Date(now - 1000).toISOString() }
    ]
    const live = reconcileActivity(first, updated)
    expect(live.priorityIds).toEqual(['new', 'pending'])
    const cleared = reconcileActivity(live, updated, {}, 'clearRead')
    expect(cleared.priorityIds).toEqual(['pending'])
    expect(cleared.recentTimes.get('new')).toBe(now - 512)
    expect(reconcileActivity(cleared, updated)).toBe(cleared)
  })

  it('shows seven local calendar days by update time and never drops older priority chats', () => {
    const data = model({ includeProjectChats: false, sortKey: 'created_at' })
    const now = new Date(2026, 11, 22, 1).getTime()
    data.chronologicalChats = [15, 16, 18, 21, 22, 14].map((day) => ({
      id: String(day),
      title: 'test',
      updatedAt: new Date(2026, 11, day, 0).toISOString(),
      unread: day === 14
    }))
    const view = openActivity(data.chronologicalChats, now)
    const layout = buildLayout(data, new Set(), view)
    expect(layout.rows.map(({ section }) => section.title)).toEqual([
      '优先事项',
      '今天',
      '昨天',
      '星期五',
      '星期三'
    ])
    expect(layout.visibleIds).toEqual(['14', '22', '21', '18', '16'])
    expect(layout.navigation).toEqual(['14'])
    data.preferences.activityShowPriority = false
    expect(buildLayout(data, new Set(), view).navigation).toEqual(['22', '21', '18', '16', '14'])
    data.chronologicalChats = []
    expect(buildLayout(data, new Set(), view).rows[0].section.title).toBe('今天')
  })

  it('separates only direct pins and filters scheduled runs across all groups', () => {
    const data = model({ pinned: ['chat:1', 'chat:3', 'chat:8', 'local:x'] })
    const now = Date.now()
    data.chronologicalChats = chats.slice(0, 9).map((chat) => ({
      ...chat,
      updatedAt: new Date(now).toISOString(),
      schedule: ['3', '8', '4'].includes(chat.id) ? { kind: 'run', unread: false } : undefined
    }))
    const view = openActivity(data.chronologicalChats, now, data.preferences)
    const groups = (): string[][] =>
      buildLayout(data, new Set(), view).rows.map(({ section }) =>
        itemChats(section.all).map((chat) => chat.id)
      )
    expect(groups()).toEqual([['1'], ['0', '2', '5', '6', '7']])
    data.preferences.activityShowPinned = true
    expect(groups()).toEqual([[], ['1'], ['0', '2', '5', '6', '7']])
    data.preferences.activityShowScheduled = true
    expect(groups()).toEqual([[], ['1', '3', '8'], ['0', '2', '4', '5', '6', '7']])
    data.preferences.activityShowPriority = false
    data.preferences.collapsedSectionIds = ['pinned']
    expect(buildLayout(data, new Set(), view).navigation).toEqual(['0', '2', '4', '5', '6', '7'])
  })

  it('uses human activity for heartbeat dates and only surfaces actionable wakeups in priority', () => {
    const now = new Date(2026, 11, 22, 12).getTime()
    const stamp = (minutes: number): string => new Date(now - minutes * 60000).toISOString()
    const data = model()
    const target = { kind: 'heartbeat' } as const
    const today = { ...target, lastUserAt: now - 30 * 60000 }
    const list: SidebarConversationView[] = [
      { id: 'run', title: '定时运行', unread: true, schedule: { kind: 'run', unread: true } },
      {
        id: 'yesterday',
        title: '过期',
        unread: true,
        schedule: { ...target, lastUserAt: now - 86400000 }
      },
      { id: 'approval', title: '审批', attention: true, schedule: target },
      { id: 'only', title: '只有唤醒', schedule: target },
      { id: 'silent', title: '静默', running: true, schedule: { ...today, latest: 'silent' } },
      { id: 'pending', title: '待决定', running: true, schedule: { ...today, latest: 'pending' } },
      { id: 'read', title: '待阅读', unread: true, schedule: { ...today, latest: 'notify' } },
      { id: 'mention', title: '设置定时任务', recencyAt: stamp(15) },
      { id: 'earlier', title: '早些时候', recencyAt: stamp(45) },
      { id: 'hidden', title: '内部', unread: true, source: 'chatgpt_hidden' }
    ]
    data.chronologicalChats = list.map((item, i) => ({ ...item, updatedAt: stamp(i) }))
    let view = openActivity(data.chronologicalChats, now)
    const groups = (): string[][] =>
      buildLayout(data, new Set(), view).rows.map(({ section }) =>
        itemChats(section.all).map((c) => c.id)
      )
    expect(groups()).toEqual([
      ['approval', 'read'],
      ['mention', 'silent', 'pending', 'earlier']
    ])
    data.preferences.activityShowScheduled = true
    view = reconcileActivity(view, data.chronologicalChats, data.preferences)
    expect(groups()).toEqual([
      ['approval', 'read', 'run', 'yesterday'],
      ['only', 'silent', 'pending', 'mention', 'earlier']
    ])
    data.preferences.activityShowPriority = false
    expect(groups()).toEqual([
      ['run', 'yesterday', 'approval', 'only', 'silent', 'pending', 'read', 'mention', 'earlier']
    ])
    data.preferences.activityShowScheduled = false
    view = reconcileActivity(view, data.chronologicalChats, data.preferences)
    expect(groups()).toEqual([['approval', 'mention', 'silent', 'pending', 'read', 'earlier']])
  })

  it('ranks unread heartbeat targets by user time until scheduled activity is enabled', () => {
    const now = new Date(2026, 11, 22, 12).getTime()
    const chats: SidebarConversationView[] = [
      {
        id: 'wake',
        title: '唤醒',
        unread: true,
        updatedAt: new Date(now).toISOString(),
        schedule: { kind: 'heartbeat', lastUserAt: now - 60000 }
      },
      { id: 'user', title: '普通', unread: true, updatedAt: new Date(now - 30000).toISOString() }
    ]
    expect(openActivity(chats, now).priorityIds).toEqual(['user', 'wake'])
    expect(openActivity(chats, now, { activityShowScheduled: true }).priorityIds).toEqual([
      'wake',
      'user'
    ])
  })

  it('retains a new pin in priority until clear and removes a running row after a silent wakeup', () => {
    const data = model({ activityShowPinned: true, activityShowScheduled: true })
    const now = Date.now()
    const updatedAt = new Date(now).toISOString()
    data.chronologicalChats = [
      { id: 'first', title: '未读', unread: true, updatedAt },
      { id: 'other', title: '执行中', running: true, updatedAt }
    ]
    const first = openActivity(data.chronologicalChats, now, data.preferences)
    data.preferences.pinned = ['chat:first']
    data.chronologicalChats[1].schedule = { kind: 'heartbeat', latest: 'silent' }
    const next = reconcileActivity(first, data.chronologicalChats, data.preferences)
    expect(next.priorityIds).toEqual(['first'])
    expect(buildLayout(data, new Set(), next).rows.map((row) => row.section.id)).toEqual([
      'priority',
      'date:' + first.today
    ])
    data.chronologicalChats[0].unread = false
    const cleared = reconcileActivity(next, data.chronologicalChats, data.preferences, 'clearRead')
    const layout = buildLayout(data, new Set(), cleared)
    expect(layout.rows[1].section.id).toBe('pinned')
    expect(layout.visibleIds).toEqual(['first', 'other'])
    expect(layout.navigation).toEqual([])
  })

  it('paginates the whole activity list by ten and scopes actions to all priority rows', () => {
    const data = model()
    const now = Date.now()
    data.chronologicalChats = chats.map((chat, i) => ({
      ...chat,
      unread: i < 12,
      updatedAt: new Date(now - i).toISOString()
    }))
    const view = openActivity(data.chronologicalChats, now)
    const layout = buildLayout(data, new Set(), view)
    expect(layout.visibleIds).toHaveLength(10)
    expect(layout.navigation).toHaveLength(12)
    expect(layout.hasMoreActivity).toBe(true)
    expect(itemChats(layout.rows[0].section.all)).toHaveLength(12)
    const next = buildLayout(data, new Set(), { ...view, limit: 20 })
    expect(next.visibleIds).toHaveLength(13)
    expect(next.hasMoreActivity).toBe(false)
    expect(next.rows[1].section.all[0].key).toBe('chat:12')
  })

  it('hides the tree in single-list mode and skips collapsed sections during keyboard navigation', () => {
    const single = buildLayout(
      model({ organizeMode: 'chronological', includeProjectChats: false }),
      new Set(['recent'])
    )
    expect(single.rows).toHaveLength(1)
    expect(single.navigation).toHaveLength(13)
    expect(
      buildLayout(model({ collapsedSectionIds: ['projects', 'recent'] }), new Set()).navigation
    ).toEqual([])
  })
  it('reveals only the containing project, direct pin or custom section for a search result', () => {
    const data = model({
      pinned: ['chat:4'],
      sections: [follow],
      collapsedSectionIds: ['pinned', follow.id, 'projects', 'recent']
    })
    data.projectGroups[0].collapsed = true
    const layout = buildLayout(data, new Set())
    expect(hiddenConversationPath(layout, '1')).toEqual({
      sectionId: 'projects',
      groupId: 'local:x'
    })
    expect(hiddenConversationPath(layout, '3')).toEqual({ sectionId: follow.id })
    expect(hiddenConversationPath(layout, '4')).toEqual({ sectionId: 'pinned' })
    expect(hiddenConversationPath(layout, '12')).toEqual({ sectionId: 'recent' })
    expect(hiddenConversationPath(layout, 'deleted')).toBeUndefined()
  })
  it('inserts before an earlier row or after a later row while skipping the moving batch', () => {
    const ids = ['a', 'b', 'c', 'd']
    expect(dropAnchor(ids, ['b'], 'a')).toBe('a')
    expect(dropAnchor(ids, ['a'], 'b')).toBe('c')
    expect(dropAnchor(ids, ['a', 'c'], 'b')).toBe('d')
    expect(dropAnchor(ids, ['c'], 'd')).toBeUndefined()
    expect(dropAnchor(ids, ['outside'], 'd')).toBe('d')
  })
  it('clamps the sidebar around the remaining workspace', () => {
    expect([sidebarWidth(600, 1500), sidebarWidth(420, 820), sidebarWidth(100, 1400)]).toEqual([
      520, 308, 240
    ])
  })
})
