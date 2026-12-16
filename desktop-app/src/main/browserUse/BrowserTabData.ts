import { randomUUID } from 'node:crypto'
import type { WebContents, WebFrameMain } from 'electron'
import { z } from 'zod'
import { BrowserOperationError } from '../../../vendors/browser-use'
import { installPageClipboard } from './pageClipboard'
import { readPageLogs } from './readPageLogs'

const maxClipboardBytes = 64 * 1024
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
  }, 'clipboardWrite exceeds the session clipboard size limit')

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
export type BrowserClipboardItems = z.infer<typeof clipboardItems>
// A clipboard has no disk or OS backing. A page may only see data explicitly
// shared with an approved document of the same origin in this conversation turn.
export type BrowserSessionClipboard = Map<string, BrowserClipboardItems>

type Observation = {
  contents: WebContents
  origin: string
  stop: AbortController
  since: number
  bridge?: PageClipboard
}

function readText(items: BrowserClipboardItems): string {
  for (const item of items) {
    const entry = item.entries.find((entry) => entry.mimeType === 'text/plain')
    if (entry) return 'text' in entry ? entry.text : ''
  }
  return ''
}

class PageClipboard {
  private readonly key = JSON.stringify('__dwClipboard_' + randomUUID())
  private readonly frame: WebFrameMain
  private closed = false

  constructor(
    private readonly contents: WebContents,
    readonly origin: string,
    private readonly session: BrowserSessionClipboard,
    private readonly allowed: (url: string) => boolean
  ) {
    this.frame = contents.mainFrame
  }

  private assertLive(): void {
    if (
      this.closed ||
      this.contents.isDestroyed() ||
      this.contents.mainFrame !== this.frame ||
      URL.parse(this.contents.getURL())?.origin !== this.origin
    )
      throw new BrowserOperationError('document_changed: clipboard')
    if (!this.allowed(this.contents.getURL())) {
      this.dispose()
      throw new BrowserOperationError('permission_denied: clipboard')
    }
  }

  async install(signal: AbortSignal): Promise<void> {
    this.assertLive()
    const interrupted = Promise.withResolvers<never>()
    const abort = (): void => interrupted.reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      const script =
        '(' +
        installPageClipboard.toString() +
        ')(' +
        this.key +
        ',' +
        JSON.stringify(this.origin) +
        ',' +
        maxClipboardBytes +
        ')'
      if (
        (await Promise.race([this.frame.executeJavaScript(script), interrupted.promise])) !== true
      )
        throw new BrowserOperationError('clipboard_unavailable: page refused clipboard')
      this.assertLive()
      void this.exchange().catch(() => {
        if (!this.closed && !this.contents.isDestroyed())
          console.warn('clipboard_unavailable: page exchange')
        this.dispose()
      })
    } catch (error) {
      this.dispose()
      signal.throwIfAborted()
      if (error instanceof BrowserOperationError) throw error
      throw new BrowserOperationError('clipboard_unavailable: installation')
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  private async exchange(): Promise<void> {
    let response = ''
    while (!this.closed) {
      const packet = await this.frame.executeJavaScript(
        'globalThis[' + this.key + ']?.next(' + response + ')'
      )
      this.assertLive()
      if (typeof packet !== 'string' || packet.length > maxClipboardBytes * 8) break
      if (packet === 'read') {
        response = JSON.stringify(this.session.get(this.origin) ?? [])
        continue
      }
      // Page messages never select another tab, origin, method or host resource.
      // Reuse the exact tool schema before committing any untrusted page write.
      response = 'null'
      try {
        const items = clipboardItems.safeParse(JSON.parse(packet))
        if (!items.success) continue
        this.session.set(this.origin, items.data)
        response = '[]'
      } catch {
        // Invalid page JSON rejects that request without clearing prior contents.
      }
    }
    this.dispose()
  }

  dispose(): void {
    if (this.closed) return
    this.closed = true
    if (this.contents.isDestroyed() || this.frame.detached) return
    void this.frame.executeJavaScript('globalThis[' + this.key + ']?.dispose()').catch(() => {
      if (!this.contents.isDestroyed() && !this.frame.detached)
        console.warn('clipboard_unavailable: page cleanup')
    })
  }

  execute(op: Exclude<BrowserTabDataAction, { action: 'logs' }>): string {
    this.assertLive()
    if (op.action === 'clipboardRead') {
      const items = this.session.get(this.origin) ?? []
      return op.format === 'items' ? JSON.stringify(items) : readText(items)
    }
    this.session.set(
      this.origin,
      'items' in op
        ? op.items
        : [
            {
              entries: [{ mimeType: 'text/plain', text: op.text }],
              presentationStyle: 'unspecified'
            }
          ]
    )
    return 'session clipboard updated'
  }
}

export class BrowserTabData {
  private observation?: Observation

  constructor(
    private readonly clipboard: BrowserSessionClipboard,
    private readonly allowed: (url: string) => boolean
  ) {}

  observe(contents: WebContents, approvedUrl = contents.getURL()): void {
    const origin = new URL(approvedUrl).origin
    if (this.observation?.contents === contents && this.observation.origin === origin) return
    this.dispose()
    this.observation = {
      contents,
      origin,
      since: performance.timeOrigin + performance.now(),
      stop: new AbortController()
    }
  }

  dispose(): void {
    const observation = this.observation
    this.observation = undefined
    observation?.stop.abort()
    observation?.bridge?.dispose()
  }

  async execute(op: BrowserTabDataAction, signal: AbortSignal): Promise<string> {
    const observation = this.observation
    if (!observation) throw new BrowserOperationError('document_changed')
    const { contents, stop, since, origin } = observation
    const active = AbortSignal.any([signal, stop.signal, AbortSignal.timeout(10000)])
    try {
      active.throwIfAborted()
      const url = URL.parse(contents.getURL())
      if (url?.origin !== origin) throw new BrowserOperationError('document_changed')
      if (op.action === 'logs') return await readPageLogs(contents, since, op, active)
      if (!observation.bridge) {
        if (!['https:', 'http:'].includes(url.protocol))
          throw new BrowserOperationError('clipboard_unavailable: site required')
        const bridge = new PageClipboard(contents, origin, this.clipboard, this.allowed)
        observation.bridge = bridge
        try {
          await bridge.install(active)
        } catch (error) {
          observation.bridge = undefined
          throw error
        }
      }
      active.throwIfAborted()
      return observation.bridge.execute(op)
    } catch (error) {
      signal.throwIfAborted()
      if (stop.signal.aborted) throw new BrowserOperationError('document_changed')
      if (active.aborted) throw new BrowserOperationError('browser_timeout: ' + op.action)
      throw error
    }
  }
}
