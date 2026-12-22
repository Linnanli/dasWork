import type { SidebarPreferences } from '../../../shared/codexIpcApi'
import type { SidebarConversationView as Chat } from './sidebarTypes'

export const activityDefaults = {
  activityShowPriority: true,
  activityShowPinned: false,
  activityShowScheduled: false
}
export const activityPageSize = 10
type Options = Pick<SidebarPreferences, keyof typeof activityDefaults | 'pinned'>

// Only the open view owns its ordering and the set of conversations it has already seen.
export type ActivityView = {
  activatedAt: number
  seen: ReadonlySet<string>
  today: number
  limit: number
  showScheduled: boolean
  priorityIds: string[]
  pins: ReadonlySet<string>
  recentTimes: ReadonlyMap<string, number>
}

type ActivityGroup = { id: string; title: string; chats: Chat[] }

export function activityStatus(chat: Chat): 'waiting' | 'unread' | 'active' | 'idle' {
  if (chat.attention || chat.needsInput || chat.problem === 'failed') return 'waiting'
  if (chat.unread) return 'unread'
  if (chat.running || chat.problem === 'reconnecting') return 'active'
  return 'idle'
}

const hiddenSources = new Set([
  'dreaming',
  'aeon_child',
  'chatgpt_hidden',
  'pull_request_fix_automation'
])

function included(chat: Chat, prefs: Options): boolean {
  return (
    !hiddenSources.has(chat.source ?? '') &&
    (chat.schedule?.kind !== 'run' || !!prefs.activityShowScheduled)
  )
}

function updated(chat: Chat): number {
  return Date.parse(chat.recencyAt ?? chat.updatedAt ?? chat.createdAt ?? '') || 0
}

// When scheduled activity is hidden a heartbeat target can still be a normal chat.
// Only today's human activity determines its date. Requests for input always surface.
function activityTime(chat: Chat, prefs: Options, today: number): number | undefined {
  if (
    !prefs.activityShowScheduled &&
    chat.schedule?.kind === 'heartbeat' &&
    activityStatus(chat) !== 'waiting'
  ) {
    const time = chat.schedule.lastUserAt
    return time && time >= today ? time : undefined
  }
  return updated(chat)
}

// Use the same eligibility for the activity button, priority queue and newly created chats.
export function activityCandidate(
  chat: Chat,
  prefs: Options,
  today: number
):
  | {
      time: number | undefined
      status: ReturnType<typeof activityStatus>
      quiet: boolean
    }
  | undefined {
  if (!included(chat, prefs)) return
  const status = activityStatus(chat)
  const latest = chat.schedule?.kind === 'heartbeat' ? chat.schedule.latest : undefined
  const quiet =
    (latest === 'silent' && (status === 'idle' || status === 'active')) ||
    (latest === 'pending' && status === 'active')
  return { time: activityTime(chat, prefs, today), status, quiet }
}

function midnight(time: number, offset = 0): number {
  const date = new Date(time)
  date.setDate(date.getDate() + offset)
  return date.setHours(0, 0, 0, 0)
}

const rank = { waiting: 0, unread: 1, active: 2, idle: 3 }

export function openActivity(chats: Chat[], now = Date.now(), prefs: Options = {}): ActivityView {
  return reconcileActivity(
    {
      activatedAt: now,
      seen: new Set(chats.map((chat) => chat.id)),
      today: midnight(now),
      limit: activityPageSize,
      showScheduled: !!prefs.activityShowScheduled,
      priorityIds: [],
      pins: new Set(prefs.pinned),
      recentTimes: new Map()
    },
    chats,
    prefs
  )
}

// Keep already displayed rows in place when reading one or when a running turn finishes.
// Clearing or toggling schedules rechecks these slots and releases frozen dates.
export function reconcileActivity(
  view: ActivityView,
  chats: Chat[],
  prefs: Options = {},
  action?: 'clearRead'
): ActivityView {
  const showScheduled = !!prefs.activityShowScheduled
  const reset = action === 'clearRead' || showScheduled !== view.showScheduled
  const retained = new Set(view.priorityIds)
  const present = new Set<string>()
  const created: string[] = []
  const added: { id: string; rank: number; time: number }[] = []
  const since = midnight(view.activatedAt, -6)
  // Local thread creation timestamps can have second precision. A late page of older
  // threads and an already cleared chat must not be promoted as new work.
  const start = Math.floor(view.activatedAt / 1000) * 1000
  let seen: Set<string> | undefined
  let recent = reset ? new Map<string, number>() : undefined
  const pins = new Set(prefs.pinned)
  for (const chat of chats) {
    const fresh = !view.seen.has(chat.id)
    if (fresh) {
      seen ??= new Set(view.seen)
      seen.add(chat.id)
    }
    const candidate = activityCandidate(chat, prefs, view.today)
    if (!candidate) continue
    const { time, status, quiet } = candidate
    const priority = time !== undefined && !quiet && status !== 'idle'
    if (
      fresh &&
      time !== undefined &&
      !quiet &&
      chat.projectAssignment?.projectKind !== 'remote' &&
      Date.parse(chat.createdAt ?? '') >= start
    ) {
      created.push(chat.id)
    } else if (retained.has(chat.id) && (priority || (!reset && !quiet))) {
      present.add(chat.id)
    } else if (priority) {
      added.push({ id: chat.id, rank: rank[status], time })
    } else if (time !== undefined && time >= since && (reset || !view.recentTimes.has(chat.id))) {
      recent ??= new Map(view.recentTimes)
      recent.set(chat.id, time)
    }
    // Pinning a visible priority chat must not move it under the pointer.
    const key = 'chat:' + chat.id
    if (
      !reset &&
      prefs.activityShowPinned &&
      prefs.activityShowPriority !== false &&
      priority &&
      present.has(chat.id) &&
      !view.pins.has(key)
    )
      pins.delete(key)
  }
  const pinsChanged = pins.size !== view.pins.size || [...pins].some((key) => !view.pins.has(key))
  if (!seen && !recent && !added.length && present.size === retained.size && !pinsChanged)
    return view
  return {
    ...view,
    seen: seen ?? view.seen,
    showScheduled,
    pins,
    recentTimes: recent ?? view.recentTimes,
    priorityIds: [
      ...created,
      ...view.priorityIds.filter((id) => present.has(id)),
      ...added.sort((a, b) => a.rank - b.rank || b.time - a.time).map((chat) => chat.id)
    ]
  }
}

export function activityGroups(
  view: ActivityView,
  prefs: SidebarPreferences,
  chats: Chat[],
  pinned: Chat[]
): ActivityGroup[] {
  const eligible = chats.filter((chat) => included(chat, prefs))
  const byId = new Map(eligible.map((chat) => [chat.id, chat]))
  const showPinned = prefs.activityShowPinned ?? activityDefaults.activityShowPinned
  const separate = prefs.activityShowPriority ?? activityDefaults.activityShowPriority
  const priorityIds = new Set(view.priorityIds)
  const pins = showPinned
    ? pinned.filter(
        (chat) =>
          byId.has(chat.id) &&
          (!separate || !priorityIds.has(chat.id) || view.pins.has('chat:' + chat.id))
      )
    : []
  for (const chat of pins) byId.delete(chat.id)

  const groups: ActivityGroup[] = []
  const priority = view.priorityIds.flatMap((id) => byId.get(id) ?? [])
  if (separate) {
    groups.push({ id: 'priority', title: '优先事项', chats: priority })
    for (const chat of priority) byId.delete(chat.id)
  }
  if (pins.length) groups.push({ id: 'pinned', title: '置顶', chats: pins })

  const since = midnight(view.activatedAt, -6)
  const yesterday = midnight(view.today, -1)
  const recent = [...byId.values()]
    .flatMap((chat) => {
      const freeze =
        separate || (chat.schedule?.kind === 'heartbeat' && !prefs.activityShowScheduled)
      const time =
        (freeze ? view.recentTimes.get(chat.id) : undefined) ??
        activityTime(chat, prefs, view.today)
      return time !== undefined && (time >= since || (!separate && priorityIds.has(chat.id)))
        ? [{ chat, time }]
        : []
    })
    .sort((a, b) => b.time - a.time)
  for (const { chat, time } of recent) {
    const day = midnight(time)
    const id = 'date:' + day
    const group = groups.at(-1)
    if (group?.id === id) group.chats.push(chat)
    else {
      const title =
        day === view.today
          ? '今天'
          : day === yesterday
            ? '昨天'
            : new Date(day).toLocaleDateString('zh-CN', { weekday: 'long' })
      groups.push({ id, title, chats: [chat] })
    }
  }
  // The options menu must remain reachable even when every filter is off.
  if (!groups.length) groups.push({ id: 'date:' + view.today, title: '今天', chats: [] })
  return groups
}
