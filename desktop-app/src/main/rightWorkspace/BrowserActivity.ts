import type { DownloadItem } from 'electron'
import { randomUUID } from 'node:crypto'
import type {
  BrowserDownload,
  BrowserManage,
  BrowserSettings
} from '../../shared/browserWorkspaceApi'

// Only the owning window sees its recent activity. No local paths, cookies,
// fragment or query strings go to the renderer or into the browser tool.
export class BrowserActivity {
  private historyEnabled = true
  private history: BrowserSettings['history'] = []
  private readonly downloads = new Map<string, { entry: BrowserDownload; item?: DownloadItem }>()

  visit(address: string, title?: string): void {
    if (!this.historyEnabled || address === 'about:blank') return
    const parsed = new URL(address)
    const url = parsed.origin + parsed.pathname
    this.history = [
      { url, title: title && title !== address ? title : url },
      ...this.history.filter((item) => item.url !== url).slice(0, 99)
    ]
  }

  download(item: DownloadItem): boolean {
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
    // Leave savePath unset. Chromium asks the user for the destination and
    // reports cancellation through the same DownloadItem as a normal save.
    item.setSaveDialogOptions({ title: '保存下载文件' })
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
        break
      case 'clearHistory':
        this.history = []
        break
      case 'cancelDownload':
        this.downloads.get(command.id)?.item?.cancel()
        break
    }
    return {
      historyEnabled: this.historyEnabled,
      history: this.history,
      downloads: [...this.downloads.values()].reverse().map(({ entry }) => entry)
    }
  }

  dispose(): void {
    for (const { item } of this.downloads.values()) item?.cancel()
    this.downloads.clear()
    this.history = []
  }
}
