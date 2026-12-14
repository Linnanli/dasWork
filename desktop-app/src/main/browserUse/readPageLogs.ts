import type { WebContents } from 'electron'
import { BrowserOperationError } from '../../../vendors/browser-use'
import type { BrowserTabDataAction } from './BrowserTabData'

type Query = Extract<BrowserTabDataAction, { action: 'logs' }>
type LogEntry = {
  level: 'log' | 'debug' | 'info' | 'warn' | 'error'
  message: string
  timestamp: string
  url?: string
}
type Argument = { value?: unknown; description?: string }
type RuntimeEvent = {
  context?: { id: number; auxData?: { frameId: string; isDefault?: boolean } }
  timestamp: number
  executionContextId?: number
  args?: Argument[]
  type?: string
  stackTrace?: { callFrames?: { url?: string }[] }
  exceptionDetails?: {
    executionContextId?: number
    url?: string
    text?: string
    exception?: Argument
  }
}

function severity(level?: string): LogEntry['level'] {
  switch (level) {
    case 'warning':
      return 'warn'
    case 'debug':
    case 'info':
    case 'warn':
    case 'error':
      return level
    default:
      return 'log'
  }
}

function logUrl(source = ''): string | undefined {
  const url = source.length <= 2048 && URL.parse(source)
  if (url && (url.protocol === 'https:' || url.protocol === 'http:')) {
    return url.origin + url.pathname
  }
  return undefined
}

const sensitiveMessage =
  /\b(?:Bearer|Basic)\s+\S+|\b(?:sk|rk|pk)-[\w-]{8,}|(?:api[_-]?key|authorization|token|secret|credential|password|cookie|one.time.code|otp|密码|验证码)["']?\s*[:=]/iu

function entry(event: RuntimeEvent): LogEntry | undefined {
  const exception = event.exceptionDetails
  const message = exception
    ? (exception.exception?.description ?? exception.text ?? 'Uncaught exception')
    : event.args
        ?.map(({ value, description }) =>
          value !== undefined && typeof value !== 'object'
            ? String(value)
            : (description ?? '[object]')
        )
        .join(' ')
  if (message === undefined || message.length > 2048 || sensitiveMessage.test(message)) return
  return {
    level: exception ? 'error' : severity(event.type),
    message: message.replace(
      /(?:https?|file|data|blob):[^\s"'<>]+/giu,
      (url) => logUrl(url) ?? '[redacted]'
    ),
    timestamp: new Date(event.timestamp).toISOString(),
    url: logUrl(exception?.url ?? event.stackTrace?.callFrames?.[0]?.url)
  }
}

// Runtime.enable replays Chromium's retained events. Read them once per query
// instead of competing with BrowserPage for a permanent debugger attachment.
// A replay may contain other frames, isolated worlds and pre-handoff messages.
export async function readPageLogs(
  contents: WebContents,
  since: number,
  query: Query,
  signal: AbortSignal
): Promise<string> {
  const cdp = contents.debugger
  if (cdp.isAttached()) throw new BrowserOperationError('browser_unavailable: debugger in use.')
  const logs: LogEntry[] = []
  let frameId: string | undefined
  let contextId: number | undefined
  const capture = (
    _event: unknown,
    method: string,
    params: RuntimeEvent,
    session?: string
  ): void => {
    if (session || !frameId || signal.aborted) return
    if (method === 'Runtime.executionContextCreated') {
      const context = params.context
      if (context?.auxData?.isDefault && context.auxData.frameId === frameId) contextId = context.id
      return
    }
    if (
      (method !== 'Runtime.consoleAPICalled' && method !== 'Runtime.exceptionThrown') ||
      !contextId ||
      (params.executionContextId ?? params.exceptionDetails?.executionContextId) !== contextId ||
      !(params.timestamp >= since)
    )
      return
    const log = entry(params)
    if (!log) return
    logs.push(log)
    if (logs.length > 500) logs.shift()
  }

  const interrupted = Promise.withResolvers<never>()
  const abort = (): void => interrupted.reject(signal.reason)
  let attached = false
  let checkpoint = 'attach'
  try {
    cdp.attach('1.3')
    attached = true
    signal.addEventListener('abort', abort, { once: true })
    cdp.on('message', capture)
    checkpoint = 'frame'
    const { frameTree } = await Promise.race([
      cdp.sendCommand('Page.getFrameTree'),
      interrupted.promise
    ])
    frameId = frameTree.frame.id
    signal.throwIfAborted()
    checkpoint = 'events'
    await Promise.race([cdp.sendCommand('Runtime.enable'), interrupted.promise])
    signal.throwIfAborted()
    const levels = query.levels?.map(severity)
    const matches = logs.filter(
      ({ level, message }) =>
        (!levels || levels.includes(level)) && (!query.filter || message.includes(query.filter))
    )
    return JSON.stringify(matches.slice(-(query.limit ?? 100)))
  } catch {
    signal.throwIfAborted()
    throw new BrowserOperationError('logs_unavailable: ' + checkpoint)
  } finally {
    signal.removeEventListener('abort', abort)
    cdp.off('message', capture)
    if (attached && !contents.isDestroyed() && cdp.isAttached()) cdp.detach()
  }
}
