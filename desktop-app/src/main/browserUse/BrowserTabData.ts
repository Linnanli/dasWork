import type { WebContents, WebContentsConsoleMessageEventParams } from 'electron'
import { z } from 'zod'

const maxClipboardBytes = 64 * 1024
const maxLogs = 500
const defaultLogLimit = 100
const mimeType = z.string().min(1).max(128)
const clipboardEntry = z.union([
  z.strictObject({ mimeType, text: z.string().max(maxClipboardBytes) }),
  z.strictObject({ mimeType, base64: z.base64().max(maxClipboardBytes) })
])
const clipboardItems = z
  .array(
    z.strictObject({
      entries: z.array(clipboardEntry).min(1).max(16),
      presentationStyle: z.enum(['unspecified', 'inline', 'attachment']).optional()
    })
  )
  .min(1)
  .max(16)
  .refine((items) => {
    let bytes = 0
    for (const item of items) {
      for (const entry of item.entries) {
        bytes += Buffer.byteLength('text' in entry ? entry.text : entry.base64)
        if (bytes > maxClipboardBytes) return false
      }
    }
    return true
  }, 'clipboardWrite exceeds the tab clipboard size limit')

const logLevel = z.enum(['debug', 'info', 'log', 'warn', 'error', 'warning'])
export const browserTabDataAction = z.union([
  z.strictObject({
    action: z.literal('clipboardRead'),
    format: z.enum(['text', 'items']).optional()
  }),
  z.strictObject({
    action: z.literal('clipboardWrite'),
    text: z
      .string()
      .max(maxClipboardBytes)
      .refine((text) => Buffer.byteLength(text) <= maxClipboardBytes)
  }),
  z.strictObject({ action: z.literal('clipboardWrite'), items: clipboardItems }),
  z.strictObject({
    action: z.literal('logs'),
    filter: z.string().max(1024).optional(),
    levels: z.array(logLevel).min(1).max(6).optional(),
    limit: z.number().int().positive().optional()
  })
])
export type BrowserTabDataAction = z.infer<typeof browserTabDataAction>

// Chromium reports console.log and console.info at the same severity.
function severity(level: z.infer<typeof logLevel>): 'debug' | 'info' | 'warn' | 'error' {
  if (level === 'warning') return 'warn'
  return level === 'log' ? 'info' : level
}

type LogEntry = {
  level: ReturnType<typeof severity>
  message: string
  timestamp: string
  url?: string
}

function logUrl(source: string): string | undefined {
  const url = source.length <= 2048 && URL.parse(source)
  if (url && (url.protocol === 'https:' || url.protocol === 'http:')) {
    return url.origin + url.pathname
  }
  return undefined
}

const sensitiveMessage =
  /\b(?:Bearer|Basic)\s+\S+|\b(?:sk|rk|pk)-[\w-]{8,}|(?:api[_-]?key|authorization|token|secret|credential|password|cookie|one.time.code|otp|密码|验证码)["']?\s*[:=]/iu

// Owned by one controlled tab. Clipboard data never reaches Electron's system
// clipboard or the page unless the caller explicitly pastes into a checked ref.
export class BrowserTabData {
  private clipboard: z.infer<typeof clipboardItems> = []
  private readonly logs: LogEntry[] = []
  private contents?: WebContents

  observe(contents: WebContents): void {
    if (this.contents === contents) return
    this.dispose()
    this.contents = contents
    contents.on('console-message', this.capture)
  }

  private readonly capture = (event: WebContentsConsoleMessageEventParams): void => {
    if (!this.contents || event.frame !== this.contents.mainFrame) return
    // Sanitize before retention so filters cannot be used to probe discarded data.
    if (event.message.length > 2048 || sensitiveMessage.test(event.message)) return
    const message = event.message.replace(
      /(?:https?|file|data|blob):[^\s"'<>]+/giu,
      (url) => logUrl(url) ?? '[redacted]'
    )
    this.logs.push({
      level: severity(event.level),
      message,
      timestamp: new Date().toISOString(),
      url: logUrl(event.sourceId)
    })
    if (this.logs.length > maxLogs) this.logs.shift()
  }

  reset(): void {
    this.clipboard = []
    this.logs.length = 0
  }

  dispose(): void {
    this.contents?.off('console-message', this.capture)
    this.contents = undefined
    this.reset()
  }

  readText(): string {
    for (const item of this.clipboard) {
      const entry = item.entries.find((entry) => entry.mimeType === 'text/plain')
      if (entry) return 'text' in entry ? entry.text : ''
    }
    return ''
  }

  execute(op: BrowserTabDataAction): string {
    switch (op.action) {
      case 'clipboardRead':
        return op.format === 'items' ? JSON.stringify(this.clipboard) : this.readText()
      case 'clipboardWrite':
        this.clipboard =
          'items' in op
            ? op.items
            : [
                {
                  entries: [{ mimeType: 'text/plain', text: op.text }],
                  presentationStyle: 'unspecified'
                }
              ]
        return 'tab clipboard updated'
      case 'logs': {
        const levels = op.levels?.map(severity)
        const matches = this.logs.filter(
          ({ level, message }) =>
            (!levels || levels.includes(level)) && (!op.filter || message.includes(op.filter))
        )
        return JSON.stringify(matches.slice(-(op.limit ?? defaultLogLimit)))
      }
    }
  }
}
