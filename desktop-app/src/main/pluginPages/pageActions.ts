import { basename } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { z } from 'zod'
import type { BrowserWindow, dialog, shell } from 'electron'
import { fields } from './pageTargets'

type Download = { name: string; data: Buffer }
export type PageActions = {
  open(owner: number, url: string, signal: AbortSignal): Promise<boolean>
  save(owner: number, download: Download, signal: AbortSignal): Promise<boolean>
}

const maxSize = 16 * 1024 * 1024
const attachment = z
  .object({
    name: z.string().max(256).optional(),
    uri: z.string().max(4096).optional(),
    blob: z
      .string()
      .max(Math.ceil(maxSize / 3) * 4)
      .base64()
      .optional(),
    text: z.string().max(maxSize).optional()
  })
  .refine((value) => (value.text !== undefined) !== (value.blob !== undefined))

// The destination is always chosen in the native dialog. Resource links are
// read by the same scoped reader used by resources/read, never by fetching a URL.
export async function downloadItems(
  raw: unknown,
  read: (uri: string) => Promise<{ contents: unknown[] }>
): Promise<Download[]> {
  const items = fields(raw).contents ?? [raw]
  if (!Array.isArray(items) || !items.length || items.length > 8)
    throw Error('PLUGIN_INVALID_DOWNLOAD')
  const downloads: Download[] = []
  let total = 0
  for (const item of items) {
    const block = fields(item)
    let content = item
    if (block.type === 'resource') content = block.resource
    else if (block.type === 'resource_link' && typeof block.uri === 'string') {
      const { contents } = await read(block.uri)
      content = contents.find((c) => fields(c).uri === block.uri)
    }
    const parsed = attachment.safeParse(content)
    if (!parsed.success) throw Error('PLUGIN_INVALID_DOWNLOAD')
    const file = parsed.data
    const name = basename(
      (typeof block.name === 'string' ? block.name : file.name) ??
        URL.parse(file.uri ?? '')?.pathname ??
        ''
    )
      .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, '_')
      .slice(0, 180)
    const data =
      file.blob !== undefined ? Buffer.from(file.blob, 'base64') : Buffer.from(file.text!, 'utf8')
    total += data.length
    if (total > maxSize) throw Error('PLUGIN_INVALID_DOWNLOAD')
    downloads.push({ name: !name || name.startsWith('.') ? 'download' : name, data })
  }
  return downloads
}

export function pageActions(
  window: (owner: number) => BrowserWindow,
  dialogs: Pick<typeof dialog, 'showMessageBox' | 'showSaveDialog'>,
  external: Pick<typeof shell, 'openExternal'>
): PageActions {
  return {
    async open(owner, url, signal) {
      const { response } = await dialogs.showMessageBox(window(owner), {
        message: '允许插件在默认浏览器中打开链接？',
        detail: url,
        buttons: ['打开', '取消'],
        cancelId: 1,
        defaultId: 1,
        signal
      })
      if (response !== 0) return false
      signal.throwIfAborted()
      await external.openExternal(url)
      return true
    },
    async save(owner, { data, name }, signal) {
      const { filePath, canceled } = await dialogs.showSaveDialog(window(owner), {
        title: '保存插件文件',
        defaultPath: name
      })
      if (canceled || !filePath) return false
      signal.throwIfAborted()
      await writeFile(filePath, data)
      return true
    }
  }
}
