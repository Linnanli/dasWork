import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import {
  browserRuleOrigin,
  type BrowserSiteRules,
  type BrowserRuleLock,
  type BrowserRuleCell,
  type BrowserRuleCells,
  type BrowserSettingsPolicy,
  type BrowserManage,
  type AiPermission,
  type AiDecision
} from '../../shared/browserWorkspaceApi'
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
  const rule = browserRuleOrigin(pattern)
  if (!rule) return
  if (rule.protocol !== url.protocol || rule.port !== url.port) return
  const domain = canonicalHost(rule.hostname)
  return domainMatches(domain, canonicalHost(url.hostname)) ? domain : undefined
}

// Network domain globs do not include a port. In contrast, browser grants
// bind to the normalized scheme, host and port of the actual URL.
function networkLock({ managed, profile }: PolicyInput, url?: URL): BrowserRuleLock | undefined {
  const host = url && canonicalHost(url.hostname)
  const match = (entry: string): boolean =>
    !!host &&
    domainMatches(canonicalHost(entry.trim().replace(/^(\[[^\]]+\]|[^:]+):\d+$/u, '$1')), host)
  if (profile?.enabled === false || profile?.denied.some(match)) return 'network'
  const network = managed?.network
  if (!network) return
  if (network.enabled === false) return 'managed'
  let allowed = false
  if (network.domains) {
    for (const [domain, permission] of Object.entries(network.domains)) {
      if (!match(domain)) continue
      if (permission === 'deny') return 'managed'
      if (permission === 'allow') allowed = true
    }
  } else {
    if (network.deniedDomains?.some(match)) return 'managed'
    allowed = !!network.allowedDomains?.some(match)
  }
  if (network.managedAllowedDomainsOnly && !allowed) return 'managed'
  return undefined
}

// Match once per source and origin. Duplicate normalized entries cannot
// override a restrictive default, but an explicit denial always applies.
function restrictions<T extends object>(
  rules: Record<string, T | undefined> | null | undefined,
  defaults: T | null | undefined,
  url?: URL
): <K extends keyof T>(field: K, restriction: T[K]) => boolean {
  if (!url) return (field, restriction) => defaults?.[field] === restriction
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

function matchingDecision(
  rules: BrowserSiteRules,
  url: URL,
  field: AiPermission
): AiDecision | undefined {
  let decision: AiDecision | undefined
  for (const rule of rules.ai.exceptions) {
    if (rule.permission !== field || !originKey(rule.origin, url)) continue
    if (rule.decision === 'block') return 'block'
    if (decision !== 'ask') decision = rule.decision
  }
  return decision
}

function userDecision(
  rules: BrowserSiteRules,
  url: URL,
  field: AiPermission,
  allowGlobal: boolean
): AiDecision {
  const decision = matchingDecision(rules, url, field)
  const fallback = rules.ai.defaults[field]
  return decision ?? (!allowGlobal && fallback === 'allow' ? 'ask' : fallback)
}
// Thread grants can outlive their turn's managed snapshot. Distinguish an
// explicit site approval from an inherited approval even when both say allow.
export function accessRuleChanged(
  previous: BrowserSiteRules,
  next: BrowserSiteRules,
  origin: string
): boolean {
  const url = new URL(origin)
  const host = url.hostname.replace(/\.+$/, '')
  if (previous.ai.restricted.includes(host) !== next.ai.restricted.includes(host)) return true
  const before = matchingDecision(previous, url, 'access')
  const after = matchingDecision(next, url, 'access')
  return before !== after || (!after && previous.ai.defaults.access !== next.ai.defaults.access)
}

export class BrowserSitePolicy {
  private input: PolicyInput = { managed: null, configured: null }
  private loaded: boolean
  // A refresh after a prompt must retain the other origins of the same transfer.
  private readonly origins = new Set<string>()
  private readonly decisions = new Map<string, ReturnType<BrowserSitePolicy['resolve']>>()

  constructor(
    readonly read?: BrowserPolicyReader,
    private readonly local?: () => BrowserSiteRules | undefined
  ) {
    this.loaded = !read
  }

  async load(signal: AbortSignal): Promise<void> {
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
  }

  async refresh(signal: AbortSignal): Promise<void> {
    await this.load(signal)
    if (this.input.managed?.allowBrowserAndComputerUse === false)
      throw new BrowserOperationError('navigation_denied: browser disabled by policy.')
  }

  checkEnabled(): void {
    if (this.local && !this.local()?.preferences.enabled)
      throw new BrowserOperationError('browser_disabled: AI 浏览器控制已关闭或设置不可用。')
  }

  // Compare the same managed snapshot on both sides. A global approval can
  // be disabled even when a per-site approval is still permitted.
  invalidatePermissions(previous: BrowserSiteRules, next: BrowserSiteRules): boolean {
    const changed = [...this.origins].some((origin) => {
      const before = this.decisions.get(origin) ?? this.resolve(origin, previous)
      const after = this.resolve(origin, next)
      if (before.denied || after.denied) return before.denied !== after.denied
      return (
        before.saved.access !== after.saved.access ||
        before.saved.uploads !== after.saved.uploads ||
        before.saved.downloads !== after.saved.downloads
      )
    })
    if (changed) this.decisions.clear()
    return changed
  }
  get ready(): boolean {
    return this.loaded && this.input.managed?.allowBrowserAndComputerUse !== false
  }

  private get controlLock(): BrowserRuleLock | undefined {
    if (!this.loaded) return 'unavailable'
    if (this.input.managed?.allowBrowserAndComputerUse === false) return 'managed'
    return undefined
  }

  private get historyLock(): BrowserRuleLock | undefined {
    if (this.controlLock) return this.controlLock
    if (this.input.managed?.browserUse?.allowHistoryAccess === false) return 'managed'
    if (this.input.configured?.allow_history_access === false) return 'configured'
    return undefined
  }

  get history(): boolean {
    return !this.historyLock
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

  private evaluate(
    prefs?: BrowserSiteRules,
    origin?: string,
    mandatoryHosts?: ReadonlySet<string>
  ): {
    fields: BrowserRuleCells
    turnOnly: boolean
    cdp: boolean
  } {
    const url = origin ? new URL(origin) : undefined
    const { managed, configured } = this.input
    const rules = managed?.browserUse
    const enterprise = restrictions(rules?.origins, rules?.defaultOriginPolicy, url)
    const local = restrictions(configured?.origins, configured?.default_origin_policy, url)
    const host = url?.hostname.replace(/\.+$/, '')
    const lock =
      this.controlLock ??
      networkLock(this.input, url) ??
      (host && mandatoryHosts?.has(host)
        ? 'managed'
        : host && prefs?.ai.restricted.includes(host)
          ? 'restricted'
          : undefined)
    const turnOnly = enterprise('accessApprovalLifetime', 'turn')
    const allowGlobal = rules?.allowGlobalPersistentApproval !== false
    const noPersistent =
      turnOnly || enterprise('persistentApproval', false) || (!origin && !allowGlobal)
    const field = (key: AiPermission): BrowserRuleCell => {
      const reason =
        lock ??
        (enterprise(key, 'deny') ? 'managed' : local(key, 'deny') ? 'configured' : undefined)
      if (reason) return { value: 'block', lock: reason, noPersistent }
      const saved =
        url && prefs
          ? userDecision(prefs, url, key, allowGlobal)
          : (prefs?.ai.defaults[key] ?? 'ask')
      const value = noPersistent && saved === 'allow' ? 'ask' : saved
      return { value, noPersistent }
    }
    const access = field('access')
    const transfer = (key: 'uploads' | 'downloads'): BrowserRuleCell =>
      access.value === 'block' ? { value: 'block', lock: 'access', noPersistent } : field(key)
    return {
      fields: { access, downloads: transfer('downloads'), uploads: transfer('uploads') },
      turnOnly,
      cdp: !enterprise('fullCdpAccess', 'deny') && !local('full_cdp_access', 'deny')
    }
  }

  settings(
    prefs: BrowserSiteRules,
    mandatoryHosts: ReadonlySet<string> = new Set()
  ): BrowserSettingsPolicy {
    const origins = new Set(prefs.ai.exceptions.map((entry) => entry.origin))
    for (const layer of [this.input.managed?.browserUse?.origins, this.input.configured?.origins]) {
      for (const key of Object.keys(layer ?? {})) {
        const origin = browserRuleOrigin(key)?.origin
        if (origin) origins.add(origin)
      }
    }
    const sites = [...origins].map((origin) => {
      const { fields } = this.evaluate(prefs, origin, mandatoryHosts)
      for (const entry of prefs.ai.exceptions) {
        if (entry.origin !== origin) continue
        const cell = fields[entry.permission]
        if (!cell.lock && cell.value === 'block' && entry.decision !== 'block')
          cell.lock = 'otherRule'
      }
      return { origin, fields }
    })
    return {
      control: this.controlLock,
      history: this.historyLock,
      defaults: this.evaluate(prefs).fields,
      sites,
      mandatoryHosts: [...mandatoryHosts]
    }
  }

  // Reuse the runtime decision for newly typed sites, which might not yet
  // have an entry in the settings view (e.g. a managed wildcard).
  changeLock(
    command: BrowserManage['command'],
    prefs: BrowserSiteRules,
    mandatoryHosts?: ReadonlySet<string>
  ): BrowserRuleLock | undefined {
    if (command.action === 'historyAccess' && command.enabled) return this.historyLock
    if (command.action === 'preference' && command.patch.enabled) return this.controlLock
    if (command.action === 'restricted' && mandatoryHosts?.has(command.host)) return 'managed'
    if (command.action !== 'aiDefault' && command.action !== 'aiException') return
    const origin = command.action === 'aiException' ? command.origin : undefined
    const cell = this.evaluate(prefs, origin, mandatoryHosts).fields[command.permission]
    if (cell.lock) return cell.lock
    if (cell.noPersistent && command.decision === 'allow') return 'managed'
    return undefined
  }

  private resolve(
    origin: string,
    prefs = this.local?.()
  ): {
    saved: Record<AiPermission, AiDecision>
    denied: boolean
    turnOnly: boolean
    uploads: boolean
    downloads: boolean
    cdp: boolean
  } {
    const { fields, turnOnly, cdp } = this.evaluate(prefs, origin)
    const saved = {
      access: fields.access.value,
      uploads: fields.uploads.value,
      downloads: fields.downloads.value
    }
    return {
      saved,
      denied: (this.local !== undefined && !prefs?.preferences.enabled) || saved.access === 'block',
      turnOnly,
      uploads: saved.uploads !== 'block',
      downloads: saved.downloads !== 'block',
      cdp
    }
  }

  site(origin: string): ReturnType<BrowserSitePolicy['resolve']> {
    const cached = this.decisions.get(origin)
    if (cached) return cached
    this.origins.add(origin)
    const value = this.resolve(origin)
    this.decisions.set(origin, value)
    return value
  }

  // Tab discovery does not grant access or make this origin part of the task.
  canDescribe(url: string): boolean {
    if (url === 'about:blank') return true
    if (!this.ready || !/^https?:\/\//i.test(url)) return false
    const origin = new URL(url).origin
    return !(this.decisions.get(origin) ?? this.resolve(origin)).denied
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
