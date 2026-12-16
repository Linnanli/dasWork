import { existsSync } from 'node:fs'
import { basename, join, parse } from 'node:path'
import type { DownloadItem } from 'electron'
import { BrowserOperationError } from '../../../vendors/browser-use'
import type { BrowserAction } from '../browserUse/browserTool'
import { randomUUID } from 'node:crypto'
import type {
  BrowserDownload,
  BrowserManage,
  BrowserSettings
} from '../../shared/browserWorkspaceApi'

// Electron requires the path before will-download returns. A file may not yet
// exist while another window is writing to its temporary Chromium path.
const saving = new Set<string>()
function saveAutomatically(item: DownloadItem, folder: string): void {
  const filename = basename(item.getFilename())
  const { name, ext } = parse(
    filename && filename !== '.' && filename !== '..' ? filename : 'download'
  )
  let path = join(folder, name + ext)
  for (let i = 1; saving.has(path) || existsSync(path); i++)
    path = join(folder, name + ' (' + i + ')' + ext)
  item.setSavePath(path)
  saving.add(path)
  item.once('done', () => saving.delete(path))
}
export type HistoryRequest = Extract<BrowserAction, { action: 'history' }>
export type ConfirmHistory = (query: HistoryRequest, signal: AbortSignal) => Promise<boolean>
type Visit = BrowserSettings['history'][number] & { dateVisited: string }

// Only the owning window sees its recent activity. No local paths, cookies,
// fragment or query strings go to the renderer or into the browser tool.
export class BrowserActivity {
  private historyEnabled = true
  private historyLimit: 100 | 500 = 100
  private history: Visit[] = []
  private historyAccess?: AbortController

  get canRequestHistory(): boolean {
    return !!this.historyAccess
  }

  // A user can stop sharing or clear records while the native prompt is open.
  private setHistoryAccess(enabled: boolean): void {
    this.historyAccess?.abort()
    this.historyAccess = enabled && this.historyEnabled ? new AbortController() : undefined
  }

  async queryHistory(
    query: HistoryRequest,
    signal: AbortSignal,
    confirm?: ConfirmHistory,
    canDescribe?: (url: string) => boolean
  ): Promise<string> {
    if (!this.historyAccess || !confirm)
      throw new BrowserOperationError('history_unavailable: history sharing is disabled.')
    const active = AbortSignal.any([signal, this.historyAccess.signal])
    active.throwIfAborted()
    if (!(await confirm(query, active)) || active.aborted)
      throw new BrowserOperationError('history_denied: history access was not approved.')
    return JSON.stringify(this.search(query, canDescribe))
  }

  private search(query: HistoryRequest, canDescribe?: (url: string) => boolean): Visit[] {
    const start = query.from ? Date.parse(query.from) : 0
    const end = query.to ? Date.parse(query.to) : Infinity
    const terms = (query.queries ?? ['']).map((term) => term.toLowerCase())
    // A later visit outside the search interval must not suppress an earlier hit.
    const hits = this.history
      .filter(({ dateVisited, title, url }) => {
        const time = Date.parse(dateVisited)
        if (time < start || time > end) return false
        const text = (title + ' ' + url).toLowerCase()
        return terms.some((term) => text.includes(term))
      })
      .sort((a, b) => b.dateVisited.localeCompare(a.dateVisited))
    const seen = new Set<string>()
    const offset = query.offset ?? 0
    return hits
      .filter(({ url }) => !seen.has(url) && seen.add(url) && (!canDescribe || canDescribe(url)))
      .slice(offset, offset + (query.limit ?? 100))
  }
  private readonly downloads = new Map<string, { entry: BrowserDownload; item?: DownloadItem }>()

  visit(address: string, title?: string): void {
    if (!this.historyEnabled) return
    const parsed = URL.parse(address)
    if (!parsed || !/^https?:$/.test(parsed.protocol)) return
    const url = parsed.origin + parsed.pathname
    this.history = [
      {
        url,
        title: title && title !== address ? title : url,
        dateVisited: new Date().toISOString()
      },
      ...this.history.slice(0, this.historyLimit - 1)
    ]
  }

  download(item: DownloadItem, folder?: string): boolean {
    if (this.downloads.size >= 50) {
      const finished = [...this.downloads.values()].find((value) => !value.item)
      if (!finished) return false
      this.downloads.delete(finished.entry.id)
    }
    const entry: BrowserDownload = {
      id: randomUUID(),
      name: item.getFilename().slice(0, 256),
      received: 0,
      total: item.getTotalBytes(),
      state: 'progressing'
    }
    if (folder) saveAutomatically(item, folder)
    else item.setSaveDialogOptions({ title: '保存下载文件' })
    this.downloads.set(entry.id, { entry, item })
    const update = (state: BrowserDownload['state']): void => {
      entry.state = state
      entry.received = item.getReceivedBytes()
      entry.total = item.getTotalBytes()
      entry.reason = state === 'interrupted' ? '传输中断，请检查网络或保存位置。' : undefined
    }
    item.on('updated', (_event, state) => update(state))
    item.once('done', (_event, state) => {
      update(state)
      this.downloads.set(entry.id, { entry })
    })
    return true
  }

  manage({ command }: BrowserManage): BrowserSettings {
    switch (command.action) {
      case 'history':
        this.historyEnabled = command.enabled
        if (!command.enabled) this.setHistoryAccess(false)
        break
      case 'historyAccess':
        this.setHistoryAccess(command.enabled)
        break
      case 'historyLimit':
        this.setHistoryAccess(this.canRequestHistory)
        this.historyLimit = command.limit
        this.history = this.history.slice(0, this.historyLimit)
        break
      case 'clearData':
        if (command.categories.includes('history')) {
          this.setHistoryAccess(this.canRequestHistory)
          this.history = []
        }
        if (command.categories.includes('downloads'))
          for (const [id, record] of this.downloads) if (!record.item) this.downloads.delete(id)
        break
      case 'removeVisits': {
        const urls = new Set(command.urls)
        this.setHistoryAccess(this.canRequestHistory)
        this.history = this.history.filter((entry) => !urls.has(entry.url))
        break
      }
      case 'removeHistory':
        this.setHistoryAccess(this.canRequestHistory)
        this.history = this.history.filter((entry) => entry.url !== command.url)
        break
      case 'clearHistory':
        this.setHistoryAccess(this.canRequestHistory)
        this.history = []
        break
      case 'cancelDownload':
        this.downloads.get(command.id)?.item?.cancel()
        break
    }
    const includeRecords = ![
      'preferences',
      'preference',
      'directory',
      'siteDefault',
      'siteException',
      'aiDefault',
      'aiException',
      'restricted'
    ].includes(command.action)
    return {
      historyEnabled: this.historyEnabled,
      historyAccess: this.canRequestHistory,
      historyLimit: this.historyLimit,
      history: includeRecords ? this.search({ action: 'history', limit: this.historyLimit }) : [],
      downloads: (includeRecords ? [...this.downloads.values()].reverse() : []).map(
        ({ entry }) => entry
      )
    }
  }

  dispose(): void {
    for (const { item } of this.downloads.values()) item?.cancel()
    this.setHistoryAccess(false)
    this.downloads.clear()
    this.history = []
  }
}
