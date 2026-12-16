import { randomUUID } from 'node:crypto'
import type { Debugger } from 'electron'
import { BrowserOperationError } from './operation'
import type { SendToFrame } from './frameRoute'

type Paused = {
  requestId: string
  frameId: string
  redirectedRequestId?: string
  request: { url: string; method: string }
  responseStatusCode?: number
  responseErrorReason?: string
  responseHeaders?: { name: string; value: string }[]
}
export type MediaGrant = { chain: readonly string[]; disposition: string } | { blob: string }
export type MediaRequest = {
  approveMedia: (origin: string, signal: AbortSignal) => Promise<void>
  onMedia: (grant: MediaGrant) => void
  mediaAccepted: Promise<void>
}
const key = (url: string): string => url.split('#')[0]
const denied = (): BrowserOperationError =>
  new BrowserOperationError('download_denied: media request could not be attributed.')

// Use a unique child of the selected frame. Navigating the actual document
// would invalidate the caller's reference even for an attachment response.
export async function requestMedia(
  cdp: Debugger,
  send: SendToFrame,
  signal: AbortSignal,
  target: { context: number; session?: string; frameId: string; origins: string[] },
  media: { media: string; filename: string },
  options: MediaRequest
): Promise<void> {
  const { context, session } = target
  const approved = new Set<string>()
  const approve = async (address: string): Promise<void> => {
    const url = new URL(address)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw denied()
    if (approved.has(url.origin)) return
    await options.approveMedia(url.origin, signal)
    signal.throwIfAborted()
    approved.add(url.origin)
  }
  for (const origin of target.origins) await approve(origin)
  const url = key(media.media)
  const failed = Promise.withResolvers<BrowserOperationError>()
  const abort = (): void => failed.resolve(new BrowserOperationError('cancelled'))
  signal.addEventListener('abort', abort, { once: true })
  let objectId: string | undefined
  let frameId: string | undefined
  let last: string | undefined
  const chain: string[] = []
  let grant: MediaGrant | undefined
  let offered = false
  const paused = async (p: Paused, source?: string): Promise<void> => {
    const { requestId } = p
    const address = key(p.request.url)
    if (p.frameId !== frameId) return send('Fetch.continueRequest', { requestId }, source)
    if (p.responseErrorReason || offered) throw denied()
    if (!p.responseStatusCode) {
      if (p.request.method !== 'GET' || (last ? p.redirectedRequestId !== last : address !== url))
        throw denied()
      last = requestId
      chain.push(address)
      await approve(address)
      return send('Fetch.continueRequest', { requestId, interceptResponse: true }, source)
    }
    if (requestId !== last || chain.at(-1) !== address) throw denied()
    const status = p.responseStatusCode
    if ([301, 302, 303, 307, 308].includes(status))
      return send('Fetch.continueResponse', { requestId }, source)
    if (status < 200 || status >= 300 || status === 204) throw denied()
    const headers = p.responseHeaders ?? []
    const disposition = headers.find((h) => h.name.toLowerCase() === 'content-disposition')
    // Electron 39 exposes neither the CDP request id nor the download GUID on
    // DownloadItem. Mark just this paused response, after the final redirect.
    // This extension parameter is local to Chromium and leaves filename intact.
    const marker = 'attachment; daswork-id=' + randomUUID()
    const responseHeaders = headers.filter((h) => h.name.toLowerCase() !== 'content-disposition')
    responseHeaders.push({
      name: 'Content-Disposition',
      value: disposition?.value.replace(/^[^;]*/, marker) ?? marker
    })
    grant = { chain: [...chain], disposition: marker }
    await send(
      'Fetch.continueResponse',
      { requestId, responseCode: status, responseHeaders },
      source
    )
  }
  const observe = (
    _event: unknown,
    method: string,
    params: Paused & { url?: string },
    source?: string
  ): void => {
    if (method === 'Page.downloadWillBegin' && grant && params.url) {
      const matches =
        'blob' in grant
          ? params.frameId === target.frameId && params.url === grant.blob
          : params.frameId === frameId && key(params.url) === grant.chain.at(-1)
      if (!matches || offered || signal.aborted) return
      offered = true
      options.onMedia(grant)
    }
    if (method !== 'Fetch.requestPaused') return
    // Electron supplies an empty string for the root CDP session.
    source = source || undefined
    void paused(params, source).catch(async (error) => {
      await cdp
        .sendCommand(
          'Fetch.failRequest',
          { requestId: params.requestId, errorReason: 'Aborted' },
          source
        )
        .catch(() => undefined)
      failed.resolve(error instanceof BrowserOperationError ? error : denied())
    })
  }
  cdp.on('message', observe)
  try {
    await send('Page.enable', {}, session)
    if (url.startsWith('blob:')) {
      // No HTTP response to mark. Chromium preserves the fragment on both
      // native events without changing which blob this detached anchor reads.
      grant = { blob: url + '#' + randomUUID() }
      await send(
        'Runtime.callFunctionOn',
        {
          executionContextId: context,
          functionDeclaration:
            'function(url,name){const a=document.createElement("a");a.href=url;a.download=name;a.click()}',
          arguments: [{ value: grant.blob }, { value: media.filename }],
          userGesture: true
        },
        session
      )
    } else {
      await approve(url)
      const created = await send<{ result: { objectId?: string } }>(
        'Runtime.callFunctionOn',
        {
          executionContextId: context,
          functionDeclaration:
            'function(){const frame=document.createElement("iframe");frame.hidden=true;document.documentElement.append(frame);return frame}'
        },
        session
      )
      objectId = created.result.objectId
      if (!objectId) throw denied()
      const { node } = await send<{ node: { frameId?: string } }>(
        'DOM.describeNode',
        { objectId },
        session
      )
      frameId = node.frameId
      if (!frameId) throw denied()
      await send(
        'Fetch.enable',
        { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] },
        session
      )
      await send(
        'Runtime.callFunctionOn',
        {
          objectId,
          functionDeclaration: 'function(url){this.src=url}',
          arguments: [{ value: url }],
          userGesture: true
        },
        session
      )
    }
    const error = await Promise.race([options.mediaAccepted, failed.promise])
    if (error) throw error
  } finally {
    signal.removeEventListener('abort', abort)
    cdp.off('message', observe)
    if (objectId && cdp.isAttached()) {
      await cdp
        .sendCommand(
          'Runtime.callFunctionOn',
          { objectId, functionDeclaration: 'function(){this.remove()}' },
          session
        )
        .catch(() => undefined)
      await cdp.sendCommand('Fetch.disable', {}, session).catch(() => undefined)
    }
  }
}
