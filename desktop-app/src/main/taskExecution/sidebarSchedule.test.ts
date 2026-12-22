import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Thread, Turn } from '@daswork/codex-app-server-client'
import { createSidebarScheduleReader, type SidebarScheduleReader } from './sidebarSchedule'
import type { HistoryReader, HistorySource, TaskService } from './TaskService'
import { workbenchHistory } from './workbenchHistory'

let home: string
let readSchedules: SidebarScheduleReader
let controller: AbortController
const refresh = vi.fn(async () => {
  await readSchedules()
})
const thread = (id: string, threadSource?: string): Thread =>
  ({
    id,
    threadSource,
    updatedAt: Date.now() / 1000,
    status: { type: 'idle' },
    preview: '定时任务'
  }) as Thread
const listTurns = vi.fn()
const client = { listTurns } as unknown as HistoryReader

async function config(name: string, status = 'ACTIVE', kind = 'heartbeat'): Promise<string> {
  const dir = join(home, 'automations', name)
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'automation.toml')
  await writeFile(
    file,
    [
      'id = "' + name + '"',
      'version = 1',
      'kind = "' + kind + '"',
      'name = "巡检"',
      'status = "' + status + '"',
      'target_thread_id = "' + name + '"',
      'prompt = "PRIVATE_PROMPT"'
    ].join('\n')
  )
  return file
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'daswork-schedule-'))
  listTurns.mockReset()
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  controller = new AbortController()
  refresh.mockClear()
  readSchedules = createSidebarScheduleReader(
    { home, database: 'codex-dev.db' },
    controller.signal,
    refresh
  )
  vi.setSystemTime(new Date(2026, 11, 22, 14))
})

afterEach(async () => {
  controller.abort()
  vi.useRealTimers()
  vi.restoreAllMocks()
  await rm(home, { recursive: true, force: true })
})

describe('account sidebar automation metadata', () => {
  it('joins the top 200 eligible runs with all unread runs, without adding foreign rows or changing the database', async () => {
    await mkdir(join(home, 'sqlite'))
    const path = join(home, 'sqlite', 'codex-dev.db')
    const db = new DatabaseSync(path)
    try {
      db.exec(`
        CREATE TABLE automations (id, name, account_id, user_id, installation_id);
        CREATE TABLE automation_runs (thread_id, automation_id, status, created_at, read_at);
        INSERT INTO automations VALUES ('a',' 每日汇总 ',NULL,NULL,NULL), ('b','Foreign','other',NULL,NULL);
        INSERT INTO automation_runs VALUES
          ('outside','a','ACCEPTED',1,1), ('unread','a','ACCEPTED',2,NULL),
          ('running','a','IN_PROGRESS',3,NULL), ('review','a','PENDING_REVIEW',4,NULL),
          ('bad','a','FAILED',1000,NULL), ('foreign','b','PENDING_REVIEW',1000,NULL);
        WITH RECURSIVE x(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM x WHERE i<200)
          INSERT INTO automation_runs SELECT 'row-'||i,'a','ARCHIVED',10+i,NULL FROM x;
      `)
    } finally {
      db.close()
    }
    const before = await readFile(path)
    const lookup = await readSchedules()
    const run = { kind: 'run', name: '每日汇总', unread: false }
    await expect(lookup(client, thread('review'))).resolves.toEqual({ ...run, unread: true })
    await expect(lookup(client, thread('running'))).resolves.toEqual(run)
    await expect(lookup(client, thread('row-3'))).resolves.toEqual(run)
    await expect(lookup(client, thread('row-2'))).resolves.toBeUndefined()
    await expect(lookup(client, thread('outside', 'automation'))).resolves.toBeNull()
    await expect(lookup(client, thread('unread'))).resolves.toEqual({ kind: 'run', unread: true })
    for (const id of ['bad', 'foreign', 'mention'])
      await expect(lookup(client, thread(id))).resolves.toBeUndefined()
    const owner: HistorySource = (read) =>
      read({ ...client, listAllThreads: async () => [thread('review'), thread('unread')] })
    const tasks = {
      withWorkbenchHistoryScan: (scan: (sources: Map<string, HistorySource>) => Promise<unknown>) =>
        scan(new Map([['review', owner]]))
    } as unknown as TaskService
    await expect(workbenchHistory(tasks, readSchedules).listAllThreads({})).resolves.toEqual([
      { ...thread('review'), schedule: { ...run, unread: true } }
    ])
    expect(listTurns).not.toHaveBeenCalled()
    expect((await readFile(path)).equals(before)).toBe(true)
  })

  it('refreshes on metadata changes once and cancels checks at sign out', async () => {
    await readSchedules()
    await vi.advanceTimersByTimeAsync(60000)
    // Wait for the asynchronous file scan to finish and schedule its next check.
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    expect(refresh).not.toHaveBeenCalled()
    await config('chat')
    await vi.advanceTimersByTimeAsync(60000)
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    await vi.advanceTimersByTimeAsync(60000)
    await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1))
    expect(refresh).toHaveBeenCalledTimes(1)
    controller.abort()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses only active heartbeat bindings and reads summaries back to the latest human input', async () => {
    const file = await config('chat')
    await config('paused', 'PAUSED')
    await config('cron', 'ACTIVE', 'cron')
    const bad = await config('bad')
    await writeFile(bad, (await readFile(bad, 'utf8')).replace('version = 1', 'version = 2'))
    const mismatch = await config('mismatch')
    await writeFile(
      mismatch,
      (await readFile(mismatch, 'utf8')).replace('id = "mismatch"', 'id = "wrong"')
    )
    await mkdir(join(home, 'automations', 'linked'))
    await symlink(file, join(home, 'automations', 'linked', 'automation.toml'))
    const lookup = await readSchedules()
    for (const id of ['paused', 'cron', 'mention', 'bad', 'mismatch'])
      await expect(lookup(client, thread(id))).resolves.toBeUndefined()
    expect(listTurns).not.toHaveBeenCalled()
    const at = Date.now() / 1000
    listTurns
      .mockResolvedValueOnce({ data: [turn(at, wake, 'DONT_NOTIFY')], nextCursor: 'older' })
      .mockResolvedValueOnce({ data: [turn(at - 3600, '帮我设置定时任务', '收到')] })
    await expect(lookup(client, thread('chat'))).resolves.toEqual({
      kind: 'heartbeat',
      name: '巡检',
      latest: 'silent',
      lastUserAt: (at - 3600) * 1000
    })
    expect(listTurns).toHaveBeenLastCalledWith('chat', {
      itemsView: 'summary',
      cursor: 'older',
      sortDirection: 'desc',
      limit: 16
    })
  })

  it('honors failures-only notification policy without returning task configuration', async () => {
    const configPath = await config('chat')
    await appendFile(configPath, '\nnotification_policy = "failed_runs_only"')
    const lookup = await readSchedules()
    const at = Date.now() / 1000
    listTurns
      .mockResolvedValueOnce({
        data: [turn(at, wake, '<heartbeat><decision>NOTIFY</decision></heartbeat>')]
      })
      .mockResolvedValueOnce({ data: [turn(at, wake, '', 'failed')] })
    await expect(lookup(client, thread('chat'))).resolves.toEqual({
      kind: 'heartbeat',
      name: '巡检',
      latest: 'silent'
    })
    await expect(lookup(client, thread('chat'))).resolves.toEqual({
      kind: 'heartbeat',
      name: '巡检',
      latest: 'notify'
    })
  })

  it.each<[Turn['status'], string, string]>([
    ['inProgress', '', 'pending'],
    ['completed', '尚未决定', 'pending'],
    ['completed', '', 'silent'],
    ['completed', '<![CDATA[ DONT_NOTIFY ]]>', 'silent'],
    ['completed', '<heartbeat><decision>DONT_NOTIFY</decision></heartbeat>', 'silent'],
    ['completed', '<heartbeat><decision>NOTIFY</decision></heartbeat>', 'notify'],
    [
      'completed',
      '<heartbeat><decision>NOTIFY</decision></heartbeat>\n<HEARTBEAT><decision>dont_notify</decision></HEARTBEAT>',
      'silent'
    ]
  ])(
    'recognizes %s %s without treating prior-day input as recent',
    async (status, reply, latest) => {
      await config('chat')
      const at = Date.now() / 1000
      listTurns.mockResolvedValueOnce({
        data: [turn(at, wake, reply, status), turn(at - 86400, '用户输入', '收到')],
        nextCursor: 'unused'
      })
      const lookup = await readSchedules()
      await expect(lookup(client, thread('chat'))).resolves.toEqual({
        kind: 'heartbeat',
        name: '巡检',
        latest
      })
      expect(listTurns).toHaveBeenCalledTimes(1)
    }
  )

  it('does not treat mentions as wakeups or expose broken schedules and history errors', async () => {
    await config('chat')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await mkdir(join(home, 'sqlite'))
    await writeFile(join(home, 'sqlite', 'codex-dev.db'), 'PRIVATE_PROMPT')
    const lookup = await readSchedules()
    const at = Date.now() / 1000
    listTurns
      .mockResolvedValueOnce({ data: [turn(at, '示例 ' + wake, 'DONT_NOTIFY')] })
      .mockRejectedValueOnce(new Error('PRIVATE_PROMPT'))
    await expect(lookup(client, thread('chat'))).resolves.toEqual({
      kind: 'heartbeat',
      name: '巡检',
      lastUserAt: at * 1000
    })
    await expect(lookup(client, thread('chat'))).resolves.toBeUndefined()
    await expect(lookup(client, thread('unknown', 'automation'))).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith('[sidebar-schedule]', 'heartbeat-history', 'INVALID_DATA')
    expect(JSON.stringify(warn.mock.calls)).not.toContain('PRIVATE_PROMPT')
  })
})

const wake =
  '<heartbeat><current_time_iso>2026-12-22</current_time_iso><instructions>查看状态</instructions></heartbeat>'
function turn(
  startedAt: number,
  text: string,
  reply: string,
  status: Turn['status'] = 'completed'
): Pick<Turn, 'startedAt' | 'status' | 'items'> {
  return {
    startedAt,
    status,
    items: [
      {
        type: 'userMessage',
        id: 'u',
        clientId: null,
        content: [{ type: 'text', text, text_elements: [] }]
      },
      {
        type: 'agentMessage',
        id: 'a',
        phase: null,
        memoryCitation: null,
        delivery: null,
        questions: null,
        text: reply
      }
    ]
  }
}
