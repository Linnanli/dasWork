import { BrowserOperationError } from '../../../vendors/browser-use'

export type SiteStatus = 'restricted' | 'clear' | 'unavailable'
export type SiteLookup = (hostname: string, signal: AbortSignal) => Promise<unknown>
type Entry = { until: number; status: SiteStatus }
type Usage = 'tool' | 'annotation'
type Bucket = { cached: Map<string, Entry>; pending: Map<string, Promise<SiteStatus>> }
const bucket = (): Bucket => ({
  cached: new Map<string, Entry>(),
  pending: new Map<string, Promise<SiteStatus>>()
})

// One instance per account and classifier. Only a host classifier is accepted.
// The caller must recheck the document after awaiting this shared request.
export class BrowserSiteStatus {
  private readonly buckets = { tool: bucket(), annotation: bucket() }

  constructor(
    private readonly lookup?: SiteLookup,
    private readonly local?: (host: string) => boolean,
    readonly mandatory: ReadonlySet<string> = new Set()
  ) {}

  private known(host: string, usage: Usage): SiteStatus | undefined {
    if (this.mandatory.has(host) || this.local?.(host)) return 'restricted'
    const hit = this.buckets[usage].cached.get(host)
    return hit && hit.until > Date.now() ? hit.status : undefined
  }

  // Synchronous rechecks must also respect configured hosts before any lookup.
  isRestricted(url: string): boolean {
    const host = URL.parse(url)?.hostname.replace(/\.+$/, '')
    return !!host && this.known(host, 'tool') === 'restricted'
  }

  check(url: string, usage: Usage): Promise<SiteStatus> {
    const parsed = URL.parse(url)
    if (!parsed || !/^https?:$/.test(parsed.protocol)) return Promise.resolve('unavailable')
    const host = parsed.hostname.replace(/\.+$/, '')
    const status = this.known(host, usage)
    if (status || !this.lookup) return Promise.resolve(status ?? 'clear')
    const { cached, pending } = this.buckets[usage]
    const existing = pending.get(host)
    if (existing) return existing
    if (pending.size >= 64) return Promise.resolve('unavailable')
    const request = this.query(host, this.lookup).then((status) => {
      pending.delete(host)
      if (status !== 'unavailable') {
        cached.delete(host)
        if (cached.size >= 512) cached.delete(cached.keys().next().value!)
        cached.set(host, { status, until: Date.now() + 86400000 })
      }
      return status
    })
    pending.set(host, request)
    return request
  }

  async assertTool(url: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    const status = await this.check(url, 'tool')
    signal.throwIfAborted()
    if (status === 'restricted')
      throw new BrowserOperationError('site_status_blocked: restricted site.')
  }

  private async query(host: string, lookup: SiteLookup): Promise<SiteStatus> {
    const stop = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          stop.abort()
          resolve(undefined)
        }, 2500)
      })
      const result = await Promise.race([lookup(host, stop.signal), timeout])
      if (result === true) return 'restricted'
      if (result === false) return 'clear'
    } catch {
      // Provider failure cannot grant a site or bypass the local policy.
    } finally {
      clearTimeout(timer)
    }
    return 'unavailable'
  }
}

// Optional offline source for managed deployments. No browser URL is sent
// outside Main. A remote provider requires a separately authorized integration.
export function configuredSiteStatus(
  hosts?: string,
  local?: (host: string) => boolean
): BrowserSiteStatus | undefined {
  if (!hosts?.trim() && !local) return
  const restricted = new Set<string>()
  for (const host of (hosts || '').split(',').filter(Boolean)) {
    const parsed = URL.parse('https://' + host.trim())
    if (
      !parsed ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      console.warn('browser_site_status: invalid_host')
      continue
    }
    restricted.add(parsed.hostname.replace(/\.+$/, ''))
  }
  return new BrowserSiteStatus(undefined, local, restricted)
}
