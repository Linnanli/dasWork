import { randomUUID } from 'node:crypto'
import { pluginPageScheme } from '../../shared/pluginPages'
import type { NativePluginPages } from '../codexRun/NativePluginPages'
import { fields } from './pageTargets'

type Contents = Awaited<ReturnType<NativePluginPages['readResource']>>['contents']

// Grant only exact HTTPS origins explicitly supplied by the resource. No
// wildcard sources, local schemes, nested frames, workers or top navigation.
function sources(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return [
    ...new Set(
      value.flatMap((item) => {
        if (typeof item !== 'string') return []
        const url = URL.parse(item)
        return url?.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          !url.hostname.includes('*') &&
          (item === url.origin || item === url.origin + '/')
          ? [url.origin]
          : []
      })
    )
  ].join(' ')
}

// This build assumes access to storage and a provider selection from the
// first-party bridge. Select the public GitHub route only, giving the plugin
// no account data. Its own pull_requests.account tool resolves authentication.
// Drop this adapter when the independent launch path handles both itself.
const reviewBootstrap = `<script>(() => {
  window.addEventListener('code-review-account-changed', () => {
    if (window.codeReviewAccount?.provider === null) window.codeReviewAccount = {provider:'github'}
  }, {once:true})
  const data = new Map()
  Object.defineProperty(window, 'localStorage', {value: {
    get length() { return data.size },
    key(i) { return Array.from(data.keys())[i] ?? null },
    getItem(key) { return data.get(String(key)) ?? null },
    setItem(key, value) { data.set(String(key), String(value)) },
    removeItem(key) { data.delete(String(key)) },
    clear() { data.clear() }
  }})
})()</script>`

export function pluginDocument(
  contents: Contents,
  uri: string,
  options?: { codeReview?: boolean }
): { html: string; url: string; policy: string } {
  const content = contents.find((c) => c.uri === uri)
  if (!content || !/^text\/html(?:\+skybridge)?(?:\s*;|$)/i.test(content.mimeType ?? ''))
    throw Error('PLUGIN_INVALID_DOCUMENT')
  const html =
    'text' in content ? content.text : Buffer.from(content.blob, 'base64').toString('utf8')
  if (!html.trim() || Buffer.byteLength(html) > 12 * 1024 * 1024)
    throw Error('PLUGIN_INVALID_DOCUMENT')
  const meta = fields(content._meta)
  const csp = fields(fields(meta.ui).csp ?? meta['openai/widgetCSP'])
  const domains = csp.resourceDomains ?? csp.resource_domains
  // Some apps assemble their modules from resources/read in the opaque frame.
  // Grant blob URLs only for declared assets, never as network destinations.
  const blobs = Array.isArray(domains) && domains.includes('blob:')
  const assets = (blobs ? 'blob: ' : '') + sources(domains)
  const connect = sources(csp.connectDomains ?? csp.connect_domains)
  const policy = [
    "default-src 'none'",
    'sandbox allow-scripts',
    "base-uri 'none'",
    "form-action 'none'",
    "script-src 'unsafe-inline' " + assets,
    "style-src 'unsafe-inline' " + assets,
    'img-src data: blob: ' + assets,
    'font-src data: ' + assets,
    'media-src blob: ' + assets,
    'connect-src ' + (connect || "'none'"),
    options?.codeReview && blobs ? 'worker-src blob:' : "worker-src 'none'",
    "frame-src 'none'"
  ].join('; ')
  return {
    url: pluginPageScheme + '://' + randomUUID() + '/index.html',
    html: options?.codeReview ? html.replace('<head>', '<head>' + reviewBootstrap) : html,
    policy
  }
}

export function documentResponse(doc: ReturnType<typeof pluginDocument>): Response {
  return new Response(doc.html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': doc.policy,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), display-capture=()',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
