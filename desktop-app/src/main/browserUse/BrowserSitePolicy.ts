import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import type { BrowserAction } from './browserTool'
import { BrowserOperationError } from '../../../vendors/browser-use'

type Managed = NonNullable<
  Awaited<ReturnType<CodexContextCatalogClient['readConfigRequirements']>>['requirements']
>
type Config = Awaited<ReturnType<CodexContextCatalogClient['readConfigForManagement']>>['config']
type PolicyInput = {
  managed: Pick<
    Managed,
    'allowBrowserAndComputerUse' | 'network' | 'browserUse' | 'featureRequirements'
  > | null
  configured: Config['browser_use']
  profile?: { enabled?: boolean; denied: string[] }
}

export type BrowserPolicyReader = (signal: AbortSignal) => Promise<PolicyInput>

// The selected permissions profile is a JSON extension of the generated Config.
// Only its restrictions can narrow the managed network policy.
function networkProfile(config: Config): PolicyInput['profile'] {
  const key = config.default_permissions
  const profiles = config.permissions
  if (
    typeof key !== 'string' ||
    !profiles ||
    typeof profiles !== 'object' ||
    Array.isArray(profiles)
  )
    return
  const profile = profiles[key.trim()]
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return
  const net = profile.network
  if (!net || typeof net !== 'object' || Array.isArray(net)) return
  const domains = net.domains
  const legacy = net.denied_domains ?? net.deniedDomains
  const denied =
    domains && typeof domains === 'object' && !Array.isArray(domains)
      ? Object.keys(domains).filter((name) => domains[name] === 'deny')
      : Array.isArray(legacy)
        ? legacy.filter((name): name is string => typeof name === 'string')
        : []
  return { enabled: typeof net.enabled === 'boolean' ? net.enabled : undefined, denied }
}

// Only Main receives the two generated protocol results. Keep unrelated model,
// proxy and account configuration out of the workspace and all tool responses.
export function browserPolicyReader(client: CodexContextCatalogClient): BrowserPolicyReader {
  return async (signal) => {
    const [{ requirements }, { config }] = await Promise.all([
      client.readConfigRequirements({ signal }),
      client.readConfigForManagement({}, { signal })
    ])
    if (requirements === undefined || !config) throw new Error('policy_response_invalid')
    return {
      managed: requirements && {
        allowBrowserAndComputerUse: requirements.allowBrowserAndComputerUse,
        browserUse: requirements.browserUse,
        featureRequirements: requirements.featureRequirements,
        network: requirements.network
      },
      configured: config.browser_use,
      profile: networkProfile(config)
    }
  }
}

function canonicalHost(host: string): string {
  return host
    .toLowerCase()
    .replace(/\.+$/u, '')
    .replace(/^\[|\]$/gu, '')
}

// Match glob characters without compiling policy text to a regular expression.
function matches(pattern: string, host: string): boolean {
  let i = 0,
    j = 0,
    star = -1,
    start = 0
  while (i < host.length) {
    if (pattern[j] === '?' || pattern[j] === host[i]) {
      i++
      j++
    } else if (pattern[j] === '*') {
      star = j++
      start = i
    } else if (star >= 0) {
      j = star + 1
      i = ++start
    } else return false
  }
  while (pattern[j] === '*') j++
  return j === pattern.length
}

function domainMatches(domain: string, host: string): boolean {
  if (domain.startsWith('**.'))
    return matches(domain.slice(3), host) || matches(domain.slice(1), host)
  return matches(domain, host)
}

function originKey(pattern: string, url: URL): string | undefined {
  if (!/^https?:\/\/[^/?#@%\\\s]+$/iu.test(pattern) || pattern.endsWith(':')) return
  let rule: URL
  try {
    rule = new URL(pattern)
  } catch {
    return
  }
  if (rule.protocol !== url.protocol || rule.port !== url.port) return
  const domain = canonicalHost(rule.hostname)
  return domainMatches(domain, canonicalHost(url.hostname)) ? domain : undefined
}

// Network domain globs do not include a port. In contrast, browser grants
// bind to the normalized scheme, host and port of the actual URL.
function networkDenied({ managed, profile }: PolicyInput, url: URL): boolean {
  const host = canonicalHost(url.hostname)
  const match = (entry: string): boolean =>
    domainMatches(canonicalHost(entry.trim().replace(/^(\[[^\]]+\]|[^:]+):\d+$/u, '$1')), host)
  if (profile?.enabled === false || profile?.denied.some(match)) return true
  const network = managed?.network
  if (!network) return false
  if (network.enabled === false) return true
  let allowed = false
  if (network.domains) {
    for (const [domain, permission] of Object.entries(network.domains)) {
      if (!match(domain)) continue
      if (permission === 'deny') return true
      if (permission === 'allow') allowed = true
    }
  } else {
    if (network.deniedDomains?.some(match)) return true
    allowed = !!network.allowedDomains?.some(match)
  }
  return !!network.managedAllowedDomainsOnly && !allowed
}

// Match once per source and origin. Duplicate normalized entries cannot
// override a restrictive default, but an explicit denial always applies.
function restrictions<T extends object>(
  rules: Record<string, T | undefined> | null | undefined,
  defaults: T | null | undefined,
  url: URL
): <K extends keyof T>(field: K, restriction: T[K]) => boolean {
  const unique = new Map<string, T>()
  const duplicates = new Set<string>()
  const applicable: T[] = []
  for (const [pattern, rule] of Object.entries(rules ?? {})) {
    const key = originKey(pattern, url)
    if (!key || !rule) continue
    applicable.push(rule)
    if (unique.has(key)) duplicates.add(key)
    unique.set(key, rule)
  }
  for (const key of duplicates) unique.delete(key)
  return (field, restriction) => {
    if (applicable.some((rule) => rule[field] === restriction)) return true
    for (const rule of unique.values()) if (rule[field] != null) return false
    return defaults?.[field] === restriction
  }
}

export class BrowserSitePolicy {
  private input: PolicyInput = { managed: null, configured: null }
  private loaded: boolean
  private readonly decisions = new Map<string, ReturnType<BrowserSitePolicy['resolve']>>()

  constructor(readonly read?: BrowserPolicyReader) {
    this.loaded = !read
  }

  async refresh(signal: AbortSignal): Promise<void> {
    if (!this.read) return
    this.loaded = false
    this.decisions.clear()
    try {
      this.input = await this.read(signal)
      signal.throwIfAborted()
      this.loaded = true
    } catch {
      signal.throwIfAborted()
      throw new BrowserOperationError(
        'policy_unavailable: browser configuration could not be read.'
      )
    }
    if (this.input.managed?.allowBrowserAndComputerUse === false)
      throw new BrowserOperationError('navigation_denied: browser disabled by policy.')
  }

  get ready(): boolean {
    return this.loaded && this.input.managed?.allowBrowserAndComputerUse !== false
  }

  get history(): boolean {
    return (
      this.ready &&
      this.input.managed?.browserUse?.allowHistoryAccess !== false &&
      this.input.configured?.allow_history_access !== false
    )
  }

  enabled(feature: 'webmcp' | 'cdp'): boolean {
    const managed = this.input.managed
    return (
      this.ready &&
      (feature === 'cdp'
        ? managed?.featureRequirements?.browser_use_full_cdp_access !== false
        : managed?.browserUse?.allowWebmcp !== false)
    )
  }

  private resolve(origin: string): {
    denied: boolean
    turnOnly: boolean
    uploads: boolean
    downloads: boolean
    cdp: boolean
  } {
    const url = new URL(origin)
    const { managed, configured } = this.input
    const rules = managed?.browserUse
    const enterprise = restrictions(rules?.origins, rules?.defaultOriginPolicy, url)
    const local = restrictions(configured?.origins, configured?.default_origin_policy, url)
    const blocked = (field: 'access' | 'uploads' | 'downloads' | 'fullCdpAccess'): boolean =>
      enterprise(field, 'deny') ||
      local(field === 'fullCdpAccess' ? 'full_cdp_access' : field, 'deny')
    return {
      denied:
        managed?.allowBrowserAndComputerUse === false ||
        networkDenied(this.input, url) ||
        blocked('access'),
      turnOnly: enterprise('accessApprovalLifetime', 'turn'),
      uploads: !blocked('uploads'),
      downloads: !blocked('downloads'),
      cdp: !blocked('fullCdpAccess')
    }
  }

  site(origin: string): ReturnType<BrowserSitePolicy['resolve']> {
    const cached = this.decisions.get(origin)
    if (cached) return cached
    const value = this.resolve(origin)
    this.decisions.set(origin, value)
    return value
  }

  permits(url: string): boolean {
    return (
      this.ready &&
      (url === 'about:blank' ||
        (/^https?:\/\//i.test(url) && !this.site(new URL(url).origin).denied))
    )
  }

  assert(url: string, action?: BrowserAction): void {
    if (!this.permits(url))
      throw new BrowserOperationError('navigation_denied: site blocked by policy.')
    if (!action || url === 'about:blank') return
    const site = this.site(new URL(url).origin)
    let needed: 'uploads' | 'downloads' | 'cdp' | undefined
    switch (action.action) {
      case 'waitForEvent':
        needed = action.event === 'filechooser' ? 'uploads' : 'downloads'
        break
      case 'setFiles':
        needed = 'uploads'
        break
      case 'downloadPath':
      case 'downloadMedia':
        needed = 'downloads'
        break
      case 'pageAssets':
        if (action.method === 'bundle') needed = 'downloads'
        break
      case 'cdp':
        needed = 'cdp'
    }
    if (needed && !site[needed]) throw new BrowserOperationError('permission_denied: ' + needed)
  }
}
