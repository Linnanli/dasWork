import { createHash, randomUUID } from 'node:crypto'

type Source = {
  kind: 'attribute' | 'computedStyle' | 'resource'
  property: string
}
type InlineSvg = { markup: string; name: string }
type Observation = {
  entries: [string, Source[]][]
  inlineSvgs: InlineSvg[]
  truncated: boolean
}

// These two functions run in the main frame's isolated world, with no inputs
// from the tool. Keep only static SVG graphics, including when saved as files.
function staticSvg(input: SVGSVGElement | string, index = 0): InlineSvg | undefined {
  if (typeof input === 'string' && /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(input)) return
  const svg =
    typeof input === 'string'
      ? new DOMParser().parseFromString(input, 'image/svg+xml').documentElement
      : input
  if (svg.localName !== 'svg') return
  const tags =
    /^(svg|path|g|rect|circle|line|ellipse|polyline|polygon|title|defs|clipPath|linearGradient|radialGradient|stop|mask|use)$/
  const attributes =
    /^(id|class|role|aria-(label|hidden|labelledby)|focusable|viewBox|preserveAspectRatio|d|transform|points|x[12]?|y[12]?|r[xy]?|c[xy]|width|height|opacity|fill(-opacity|-rule)?|stroke(-width|-opacity|-linecap|-linejoin|-dasharray|-dashoffset|-miterlimit)?|offset|stop-(color|opacity)|clip-(path|rule)|mask|gradientUnits|gradientTransform)$/
  for (const node of [svg, ...svg.querySelectorAll('*')]) {
    if (!tags.test(node.localName) || node.namespaceURI !== 'http://www.w3.org/2000/svg') return
    for (const attr of node.attributes) {
      if (attr.name === 'xmlns' && attr.value === node.namespaceURI) continue
      if (attr.name === 'href' && /^#[\w.-]+$/.test(attr.value)) continue
      if (!attributes.test(attr.name) || /\\|:\/\//.test(attr.value)) return
      if (/url\(/i.test(attr.value) && !/^url\(\s*(['"]?)#[\w.-]+\1\s*\)$/i.test(attr.value)) return
    }
    for (const child of node.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) continue
      if (
        child.nodeType !== Node.TEXT_NODE ||
        (child.textContent?.trim() && node.localName !== 'title')
      )
        return
    }
  }
  const markup = new XMLSerializer().serializeToString(svg)
  const name =
    svg.getAttribute('aria-label') || svg.querySelector('title')?.textContent?.trim() || svg.id
  return { markup, name: name || 'svg-' + (index + 1) }
}

function observePageAssets(toSvg: typeof staticSvg): Observation {
  const entries = new Map<string, Source[]>()
  let truncated = false
  for (const resource of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    if (entries.size >= 512) {
      truncated = true
      break
    }
    if (resource.name.length <= 2048 && /^https?:\/\//i.test(resource.name))
      entries.set(resource.name, [{ kind: 'resource', property: resource.initiatorType }])
  }
  const add = (raw: string, source: Source): void => {
    if (!raw || !URL.canParse(raw, document.baseURI)) return
    const sources = entries.get(new URL(raw, document.baseURI).href)
    if (sources && sources.length < 8) sources.push(source)
  }
  const properties = [
    'background-image',
    'border-image-source',
    'cursor',
    'list-style-image',
    'mask-image'
  ]
  const inlineSvgs: InlineSvg[] = []
  let remaining = 64 * 1024
  let visited = 0
  for (const node of document.querySelectorAll('*')) {
    if (++visited > 10000) {
      truncated = true
      break
    }
    if (node instanceof SVGSVGElement && remaining > 0 && node.checkVisibility()) {
      const svg = toSvg(node, inlineSvgs.length)
      if (svg) {
        remaining -= svg.markup.length
        if (remaining >= 0) inlineSvgs.push(svg)
        else truncated = true
      }
    }
    if (node.matches('img,source,video,link,script,use')) {
      for (const attribute of node.attributes) {
        const property = attribute.name
        if (!['src', 'srcset', 'poster', 'href', 'xlink:href'].includes(property)) continue
        const source = { kind: 'attribute', property } as const
        if (property === 'srcset')
          for (const value of attribute.value.split(','))
            add(value.trim().split(/\s+/, 1)[0], source)
        else add(attribute.value, source)
      }
    }
    const style = getComputedStyle(node)
    for (const property of properties) {
      for (const match of style.getPropertyValue(property).matchAll(/url\(["']?([^"')]+)["']?\)/g))
        add(match[1], { kind: 'computedStyle', property })
    }
  }
  return { entries: [...entries], inlineSvgs, truncated }
}

export const pageAssetsExpression =
  '(' + observePageAssets.toString() + ')(' + staticSvg.toString() + ')'
export const svgFunction = staticSvg.toString()

export type PageAsset = {
  id: string
  name: string
  url: string
  kind: 'font' | 'image' | 'stylesheet' | 'video' | 'script' | 'other'
}
export type InventoryFile = {
  asset: PageAsset
  resource?: string
  markup?: string
  allowRetry?: boolean
}
export type Inventory = {
  pageUrl: string
  loaderId: string
  files: Map<string, InventoryFile>
}

function assetKind(path: string, initiator: string): PageAsset['kind'] {
  if (/\.(avif|gif|ico|jpe?g|png|svg|webp)$/i.test(path)) return 'image'
  if (/\.(mp4|mov|m4v|webm)$/i.test(path)) return 'video'
  if (/\.(otf|ttf|woff2?)$/i.test(path)) return 'font'
  if (/\.css$/i.test(path)) return 'stylesheet'
  if (/\.m?js$/i.test(path)) return 'script'
  switch (initiator) {
    case 'img':
      return 'image'
    case 'css':
      return 'stylesheet'
    case 'font':
    case 'script':
    case 'video':
      return initiator
    default:
      return 'other'
  }
}

function identifier(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16)
}

// Opaque IDs bind the original resource URL to this tab. Credentials, query
// strings and fragments must not enter tool output or a manifest.
export function inventoryOf(
  observed: Observation,
  pageUrl: string,
  loaderId: string
): {
  id: string
  output: string
  inventory: Inventory
} {
  const files: Inventory['files'] = new Map()
  const assets: (PageAsset & { sources: Source[] })[] = []
  const byKind = { font: 0, image: 0, other: 0, script: 0, stylesheet: 0, video: 0 }
  for (const [resource, sources] of observed.entries) {
    const parsed = URL.parse(resource)
    if (
      !parsed ||
      !['https:', 'http:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password
    )
      continue
    const url = parsed.origin + parsed.pathname
    const name = parsed.pathname.split('/').filter(Boolean).at(-1) || parsed.hostname
    const kind = assetKind(parsed.pathname, sources[0].property)
    const asset = { id: identifier(resource), url, name, kind }
    // Only retry requests observed as browser file loads. An arbitrary fetch,
    // XHR or beacon must not become a second GET because the URL ends in .png.
    const allowRetry = ['img', 'css', 'link', 'video'].includes(sources[0].property)
    files.set(asset.id, { asset, resource, allowRetry })
    assets.push({ ...asset, sources })
    byKind[kind]++
  }
  const inlineSvgs = observed.inlineSvgs.map(({ markup, name }, i) => {
    const id = identifier(i + ':' + markup)
    files.set(id, { asset: { id, url: 'inline-svg:' + id, name, kind: 'image' }, markup })
    return { id, name, markup }
  })
  const page = new URL(pageUrl)
  const output = {
    id: randomUUID(),
    pageUrl: page.origin + page.pathname,
    assets,
    inlineSvgs,
    summary: { byKind, inlineSvgCount: inlineSvgs.length, totalCount: assets.length },
    ...(observed.truncated && { truncated: true })
  }
  return { id: output.id, output: JSON.stringify(output), inventory: { files, pageUrl, loaderId } }
}

// Serialized into the isolated world. Keep the page's network origin, CORS
// and cookie rules. Never follow an unapproved redirect. A failed response is
// a per-file failure; no response body or URL is included in its diagnostic.
export async function retryAsset(
  url: string,
  limit: number
): Promise<
  { contentType: string; base64: string } | { failure: 'resource_unavailable' | 'size_limit' }
> {
  const response = await fetch(url, {
    credentials: 'include',
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    return { failure: 'resource_unavailable' }
  }
  const reader = response.body.getReader()
  const declared = Number(response.headers.get('content-length'))
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    if (size > limit || declared > limit) {
      await reader.cancel()
      return { failure: 'size_limit' }
    }
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    chunks.push(value)
  }
  if (!size) return { failure: 'resource_unavailable' }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  let base64 = ''
  for (let i = 0; i < size; i += 24576)
    base64 += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)))
  return {
    base64,
    contentType: response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
  }
}
