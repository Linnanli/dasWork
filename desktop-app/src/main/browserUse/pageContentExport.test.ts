import { EventEmitter } from 'node:events'
import { readFile, rm } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { runInNewContext } from 'node:vm'
import type { WebContents } from 'electron'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { safeForCapture } from '../../../vendors/browser-use'
import {
  BrowserPageFeatures,
  browserPageFeatureAction,
  type BrowserPageFeatureAction
} from './BrowserPageFeatures'

const md = { action: 'exportGsuite', format: 'md' } as const
const transcript = { action: 'exportYouTubeTranscript' } as const
const documentUrl =
  'https://docs.google.com/document/u/0/d/doc_-1/edit?tab=t.0&ignored=secret#heading'
const id = 'a_b-c123456'
const video = 'https://www.youtube.com/watch?v=' + id
const timedText = 'https://www.youtube.com/api/timedtext?v=' + id + '&lang=zh&kind=asr'

// Network calls end at the fake tab session, including those for valid hosts.
function fixture(url: string): {
  run(action: BrowserPageFeatureAction): Promise<string>
  fetch: Mock<(url: string, options: RequestInit) => Promise<Response>>
  evaluate: Mock<(expression: string) => Promise<unknown>>
  getURL: Mock<() => string>
  controller: AbortController
} {
  const fetch = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
  const evaluate = vi.fn<(expression: string) => Promise<unknown>>()
  const getURL = vi.fn(() => url)
  let attached = false
  const contents = {
    getURL,
    getTitle: () => 'A/B - Google Docs',
    session: { fetch },
    isDestroyed: () => false,
    debugger: Object.assign(new EventEmitter(), {
      attach: () => {
        attached = true
      },
      isAttached: () => attached,
      detach: () => {
        attached = false
      },
      async sendCommand(
        method: string,
        params?: { expression: string; contextId?: number }
      ): Promise<unknown> {
        if (method === 'Page.enable') return {}
        if (method === 'Page.getFrameTree')
          return { frameTree: { frame: { id: 'main', loaderId: 'doc' } } }
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 4 }
        if (method === 'DOM.describeNode') return { node: { backendNodeId: 1 } }
        if (method === 'Runtime.evaluate' && params) {
          if (params.expression === 'document') return { result: { objectId: 'root' } }
          if (params.contextId === 4 && params.expression === safeForCapture)
            return { result: { value: true } }
          return { result: { value: await evaluate(params.expression) } }
        }
        throw new Error('Unexpected command')
      }
    })
  } as unknown as WebContents
  const controller = new AbortController()
  const features = new BrowserPageFeatures()
  return {
    fetch,
    evaluate,
    getURL,
    controller,
    run: (op) => features.execute(op, () => contents, controller.signal)
  }
}

describe('controlled tab content export', () => {
  it('rejects model supplied paths, URLs, scripts and unsupported formats', () => {
    for (const op of [
      { ...md, url: documentUrl },
      { ...md, format: 'html' },
      { ...transcript, path: '/tmp/elsewhere' },
      { ...transcript, expression: 'x()' }
    ])
      expect(browserPageFeatureAction.safeParse(op).success).toBe(false)
  })

  it('exports the selected document tab and strips inline data references from Markdown', async () => {
    const { run, fetch } = fixture(documentUrl)
    fetch.mockResolvedValue(new Response('  项目\n[icon]: <data:image/svg+xml;base64,abc>\n正文  '))
    const path = await run(md)
    try {
      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        'https://docs.google.com/document/d/doc_-1/export?format=md&tab=t.0#heading',
        expect.objectContaining({ method: 'GET', credentials: 'include', redirect: 'error' })
      )
      expect(basename(path)).toMatch(/^A_B-[\da-f-]+\.md$/)
      expect(await readFile(path, 'utf8')).toBe('项目\n正文')
    } finally {
      await rm(dirname(path), { recursive: true, force: true })
    }
  })

  it.each([
    ['document', 'pdf'],
    ['document', 'docx'],
    ['presentation', 'pptx'],
    ['presentation', 'pdf'],
    ['spreadsheets', 'csv'],
    ['spreadsheets', 'pdf'],
    ['spreadsheets', 'xlsx']
  ] as const)('limits %s export to its own %s endpoint', async (kind, format) => {
    const base = 'https://docs.google.com/' + kind + '/d/abc'
    const { run, fetch } = fixture(base + '/edit')
    fetch.mockResolvedValue(new Response('bytes'))
    const path = await run({ action: 'exportGsuite', format })
    try {
      expect(fetch.mock.calls[0][0]).toBe(base + '/export?format=' + format)
      expect(await readFile(path, 'utf8')).toBe('bytes')
    } finally {
      await rm(dirname(path), { recursive: true, force: true })
    }
  })

  it('rejects unsupported origins, public pages, missing IDs and unrelated formats before fetching', async () => {
    for (const url of [
      'https://docs.google.com.evil.test/document/d/abc/edit',
      'https://docs.google.com/document/d/abc/pub',
      'https://docs.google.com/document/d/',
      'https://docs.google.com/document/d/a%2Fb/edit',
      'https://docs.google.com/spreadsheets/d/abc/edit',
      'https://docs.google.com/presentation/d/abc/edit',
      'http://docs.google.com/document/d/abc/edit'
    ]) {
      const { run, fetch } = fixture(url)
      await expect(run(md)).rejects.toThrow('unsupported_')
      expect(fetch).not.toHaveBeenCalled()
    }
  })

  it('rejects a login response, empty data, excessive length and changed document before publication', async () => {
    const { run, fetch, getURL } = fixture(documentUrl)
    fetch
      .mockResolvedValueOnce(new Response('<form/>', { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('  '))
      .mockResolvedValueOnce(new Response('body', { headers: { 'Content-Length': '40000000' } }))
      .mockImplementationOnce(async () => {
        getURL.mockReturnValue(documentUrl + '2')
        return new Response('private')
      })
    await expect(run(md)).rejects.toThrow('export_unavailable')
    await expect(run(md)).rejects.toThrow('empty document')
    await expect(run(md)).rejects.toThrow('export_too_large')
    await expect(run(md)).rejects.toThrow('document_changed')
  })

  it('propagates cancellation to the session request without disclosing a network error', async () => {
    const { run, fetch, controller } = fixture(documentUrl)
    fetch.mockImplementationOnce(async (_, options) => {
      controller.abort()
      expect(options.signal?.aborted).toBe(true)
      throw new Error('secret network info')
    })
    await expect(run(md)).rejects.toThrow('cancelled')
  })

  it.each([true, false])(
    'observes a fresh caption request and restores subtitles (initially %s)',
    async (on) => {
      const { run, fetch, evaluate } = fixture(video)
      let enabled = on
      const player = {
        getVideoData: () => ({ video_id: id }),
        isSubtitlesOn: () => enabled,
        toggleSubtitles: vi.fn(() => {
          enabled = !enabled
        }),
        toggleSubtitlesOn: vi.fn(() => {
          enabled = true
        })
      }
      const disconnect = vi.fn()
      const context = {
        document: { querySelector: () => ({ getPlayer: () => player }) },
        location: { href: video },
        URL,
        setTimeout,
        clearTimeout,
        performance: { now: () => 100 },
        PerformanceObserver: class {
          constructor(private callback: PerformanceObserverCallback) {}
          observe(): void {
            this.callback(
              {
                getEntries: () => [
                  { startTime: 1, name: timedText + '&old=true' },
                  { startTime: 102, name: timedText }
                ]
              } as PerformanceObserverEntryList,
              this as unknown as PerformanceObserver
            )
          }
          disconnect = disconnect
        }
      }
      evaluate.mockImplementation(async (expression) => runInNewContext(expression, context))
      fetch.mockResolvedValue(
        Response.json({
          events: [
            { tStartMs: 1000, segs: [{ utf8: '  你好' }, { utf8: '\n世界  ' }] },
            { tStartMs: 1300, segs: [{ utf8: 3 }] },
            { tStartMs: 3661999, segs: [{ utf8: 'End' }] }
          ]
        })
      )
      const path = await run(transcript)
      try {
        expect(fetch.mock.calls[0][0]).toBe(timedText + '&fmt=json3')
        expect(disconnect).toHaveBeenCalledOnce()
        expect(enabled).toBe(on)
        expect(player.toggleSubtitles).toHaveBeenCalledOnce()
        expect(basename(path)).toMatch(/^youtube-a_b-c123456-.*\.txt$/)
        expect(await readFile(path, 'utf8')).toBe(
          'YouTube transcript\nVideo ID: ' +
            id +
            '\nLanguage: zh\nCaptions: auto-generated\n\n[0:01] 你好 世界\n[1:01:01] End'
        )
      } finally {
        await rm(dirname(path), { recursive: true, force: true })
      }
    }
  )

  it('blocks forged track URLs and wrong videos, then checks the player again after fetch', async () => {
    const { run, fetch, evaluate } = fixture(video)
    for (const url of [
      timedText.replace('www.youtube.com', 'evil.test'),
      timedText.replace(id, 'other'),
      timedText + '&v=other',
      null
    ]) {
      evaluate.mockResolvedValueOnce(url)
      await expect(run(transcript)).rejects.toThrow('transcript_unavailable')
    }
    expect(fetch).not.toHaveBeenCalled()
    evaluate.mockResolvedValueOnce(timedText).mockResolvedValueOnce(false)
    fetch.mockResolvedValue(Response.json({ events: [] }))
    await expect(run(transcript)).rejects.toThrow('document_changed')
  })

  it('marks truncation after 5000 valid caption lines', async () => {
    const { run, fetch, evaluate } = fixture(video)
    evaluate.mockResolvedValueOnce(timedText).mockResolvedValueOnce(true)
    fetch.mockResolvedValue(
      Response.json({ events: Array(5001).fill({ tStartMs: 0, segs: [{ utf8: 'line' }] }) })
    )
    const path = await run(transcript)
    try {
      const text = await readFile(path, 'utf8')
      expect(text.match(/\[0:00\] line/g)).toHaveLength(5000)
      expect(text.endsWith('[Transcript truncated]')).toBe(true)
    } finally {
      await rm(dirname(path), { recursive: true, force: true })
    }
  })
})
