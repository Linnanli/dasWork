import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { z } from 'zod'
import { BrowserOperationError } from '../../../vendors/browser-use'

const formats = z.enum(['pdf', 'md', 'docx', 'xlsx', 'csv', 'pptx'])
export const pageContentExportAction = z.union([
  z.strictObject({ action: z.literal('exportGsuite'), format: formats }),
  z.strictObject({ action: z.literal('exportYouTubeTranscript') })
])
type Format = z.infer<typeof formats>
const workspaceFormats = new Map<string, Format[]>([
  ['document', ['pdf', 'md', 'docx']],
  ['presentation', ['pdf', 'pptx']],
  ['spreadsheets', ['pdf', 'xlsx', 'csv']]
])
type Player = {
  getVideoData(): { video_id?: string }
  isSubtitlesOn(): boolean
  toggleSubtitles(): void
  toggleSubtitlesOn(): void
}

function workspaceExport(page: URL, format: Format): URL {
  const path = page.pathname.split('/').filter(Boolean)
  const kind = path[0]
  const index = path.indexOf('d', 1)
  const id = path[index + 1]
  const choices = workspaceFormats.get(kind)
  if (
    page.host !== 'docs.google.com' ||
    !choices ||
    index < 1 ||
    !id ||
    !/^[\w-]+$/.test(id) ||
    path.at(-1) === 'pub'
  )
    throw new BrowserOperationError('unsupported_page: select an open Google Workspace document.')
  if (!choices.includes(format))
    throw new BrowserOperationError('unsupported_format: choose ' + choices.join(', '))
  const url = new URL('https://docs.google.com/' + kind + '/d/' + id + '/export')
  url.searchParams.set('format', format)
  const tab = page.searchParams.get('tab')
  if (tab !== null) url.searchParams.set('tab', tab)
  url.hash = page.hash
  return url
}

// Player methods are only available in the page's own world. The two fixed
// functions below never accept tool input. Treat the observed URL as untrusted.
function currentPlayer(): Player | undefined {
  const host = document.querySelector('ytd-player') as
    | (Element & { getPlayer?: () => Player })
    | null
  const player =
    host?.getPlayer?.() ?? (document.getElementById('movie_player') as unknown as Player)
  const id = new URL(location.href).searchParams.get('v')
  if (id && player?.getVideoData?.()?.video_id === id) return player
  return undefined
}

async function observeCaptions(current: typeof currentPlayer): Promise<string | null> {
  const player = current()
  if (!player || !player.isSubtitlesOn || !player.toggleSubtitles || !player.toggleSubtitlesOn)
    return null
  const id = new URL(location.href).searchParams.get('v')
  const sameVideo = (): boolean =>
    current() === player && new URL(location.href).searchParams.get('v') === id
  const wasOn = !!player.isSubtitlesOn()
  const start = performance.now()
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.startTime + 0.5 < start) continue
      const url = URL.parse(entry.name)
      if (
        url?.origin === 'https://www.youtube.com' &&
        url.pathname === '/api/timedtext' &&
        url.searchParams.get('v') === id
      ) {
        resolve(url.href)
        break
      }
    }
  })
  observer.observe({ type: 'resource', buffered: true })
  const timeout = setTimeout(() => resolve(null), 4000)
  try {
    if (wasOn) player.toggleSubtitles()
    player.toggleSubtitlesOn()
    const url = await promise
    return sameVideo() ? url : null
  } finally {
    clearTimeout(timeout)
    observer.disconnect()
    if (sameVideo() && !!player.isSubtitlesOn() !== wasOn) {
      if (wasOn) player.toggleSubtitlesOn()
      else player.toggleSubtitles()
    }
  }
}

function transcript(bytes: Buffer, id: string, url: URL): Buffer {
  const language = url.searchParams.get('lang') ?? 'unknown'
  const kind = url.searchParams.get('kind')
  const unavailable = new BrowserOperationError('transcript_unavailable: no valid captions.')
  if (language.length > 100 || (kind?.length ?? 0) > 100 || /[\r\n]/.test(language))
    throw unavailable
  let events: unknown
  try {
    events = JSON.parse(bytes.toString('utf8'))?.events
  } catch {
    throw unavailable
  }
  if (!Array.isArray(events)) throw unavailable
  const lines = [
    'YouTube transcript',
    'Video ID: ' + id,
    'Language: ' + language,
    'Captions: ' + (kind === 'asr' ? 'auto-generated' : 'authored or unspecified'),
    ''
  ]
  let size = Buffer.byteLength(lines.join('\n'))
  let count = 0
  for (const event of events) {
    const ms = event?.tStartMs
    const segments: { utf8?: string }[] = event?.segs
    if (
      !Number.isFinite(ms) ||
      ms < 0 ||
      !Array.isArray(segments) ||
      !segments.every(
        (item) =>
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          (item.utf8 === undefined || typeof item.utf8 === 'string')
      )
    )
      continue
    const line = segments
      .map((item) => item.utf8)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (!line) continue
    const seconds = Math.floor(ms / 1000)
    const hours = Math.floor(seconds / 3600)
    const minutes = String(Math.floor(seconds / 60) % 60)
    const clock =
      (hours ? hours + ':' + minutes.padStart(2, '0') : minutes) +
      ':' +
      String(seconds % 60).padStart(2, '0')
    const row = '[' + clock + '] ' + line
    size += Buffer.byteLength(row) + 1
    if (count === 5000 || size > 500000) {
      lines.push('', '[Transcript truncated]')
      break
    }
    lines.push(row)
    ++count
  }
  if (!count) throw unavailable
  return Buffer.from(lines.join('\n'))
}

// Fetch only the validated current document's export or a player-observed
// caption endpoint. The session owns its cookies. Never accept redirect targets
// from the page, extract credentials, or buffer an unbounded response.
async function readExport(
  contents: WebContents,
  url: URL,
  signal: AbortSignal,
  source: 'captions' | 'workspace'
): Promise<Buffer> {
  const captions = source === 'captions'
  const limit = (captions ? 5 : 32) * 1024 * 1024
  const active = captions ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : signal
  try {
    const response = await contents.session.fetch(url.href, {
      method: 'GET',
      credentials: 'include',
      redirect: 'error',
      signal: active
    })
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (
      !response.ok ||
      !response.body ||
      (captions
        ? type !== 'application/json'
        : type === 'text/html' || type === 'application/xhtml+xml')
    ) {
      await response.body?.cancel()
      throw new BrowserOperationError('export_unavailable: unexpected response.')
    }
    const declaredSize = Number(response.headers.get('content-length'))
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      if (size > limit || declaredSize > limit) {
        await reader.cancel()
        throw new BrowserOperationError('export_too_large')
      }
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      chunks.push(value)
    }
    return Buffer.concat(chunks, size)
  } catch (error) {
    if (error instanceof BrowserOperationError) throw error
    signal.throwIfAborted()
    throw new BrowserOperationError(
      active.aborted ? 'browser_timeout: captions.' : 'export_unavailable: request failed.'
    )
  }
}

export async function exportPageContent(
  op: z.infer<typeof pageContentExportAction>,
  contents: WebContents,
  evaluatePlayer: (expression: string) => Promise<unknown>,
  check: () => void,
  signal: AbortSignal
): Promise<string> {
  const page = URL.parse(contents.getURL())
  if (!page || page.protocol !== 'https:' || page.username || page.password)
    throw new BrowserOperationError('unsupported_page: select an HTTPS document or video.')
  let bytes: Buffer
  let fileName: string
  if (op.action === 'exportGsuite') {
    const url = workspaceExport(page, op.format)
    const title = contents
      .getTitle()
      .replace(/ - Google[^\n]*$/, '')
      .replace(/[\\/?%*|"<>:\p{Cc}]/gu, '_')
      .trim()
    fileName =
      (Array.from(title).slice(0, 48).join('') || 'ExportedContent') +
      '-' +
      randomUUID() +
      '.' +
      op.format
    bytes = await readExport(contents, url, signal, 'workspace')
    if (op.format === 'md')
      bytes = Buffer.from(
        bytes
          .toString('utf8')
          .replace(/^[ \t]*\[[^\]\r\n]+\]:[ \t]*<data:[^>\r\n]+>[ \t]*\r?\n?/gm, '')
          .trim()
      )
  } else {
    const id = page.searchParams.get('v')
    if (
      !['youtube.com', 'www.youtube.com'].includes(page.host) ||
      page.pathname !== '/watch' ||
      !id ||
      !/^[\w-]{11}$/.test(id)
    )
      throw new BrowserOperationError('unsupported_page: select a YouTube watch page.')
    const observed = await evaluatePlayer(
      '(' + observeCaptions.toString() + ')(' + currentPlayer.toString() + ')'
    )
    const url = typeof observed === 'string' && observed.length <= 32768 && URL.parse(observed)
    if (
      !url ||
      url.origin !== 'https://www.youtube.com' ||
      url.username ||
      url.password ||
      url.pathname !== '/api/timedtext' ||
      url.searchParams.getAll('v').length !== 1 ||
      url.searchParams.get('v') !== id
    )
      throw new BrowserOperationError('transcript_unavailable: no caption track for this video.')
    url.searchParams.set('fmt', 'json3')
    const captionData = await readExport(contents, url, signal, 'captions')
    if ((await evaluatePlayer('Boolean((' + currentPlayer.toString() + ')())')) !== true)
      throw new BrowserOperationError('document_changed: video changed.')
    bytes = transcript(captionData, id, url)
    fileName = 'youtube-' + id + '-' + randomUUID() + '.txt'
  }
  check()
  if (!bytes.length) throw new BrowserOperationError('export_unavailable: empty document.')
  let directory: string | undefined
  try {
    directory = await mkdtemp(join(tmpdir(), 'daswork-browser-export-'))
    check()
    const path = join(directory, fileName)
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600, signal })
    check()
    return path
  } catch (error) {
    if (directory) await rm(directory, { recursive: true, force: true })
    check()
    if (error instanceof BrowserOperationError) throw error
    throw new BrowserOperationError('artifact_unavailable: cannot save export.')
  }
}
