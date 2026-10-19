import type { GovernanceFeedbackOwner } from './EnterpriseGovernanceLoadFeedback'
import { z } from 'zod'
import { normalizeEnterpriseBaseUrl } from '../EnterpriseAuthService'
import { privateSessionSchema, type PrivateEnterpriseSession } from '../EnterpriseSessionStore'
import {
  governanceFactsSchema,
  governancePolicySchema,
  governanceStageActions,
  type GovernanceDecision,
  type GovernanceEvaluation
} from './EnterpriseGovernancePolicy'
import {
  EnterpriseGovernancePolicyLoader,
  type GovernancePolicyLoadStatus
} from './EnterpriseGovernancePolicyLoader'

const version = z.string().regex(/^[1-9][0-9]{0,18}$/)
const counter = z.string().regex(/^(0|[1-9][0-9]{0,18})$/)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const codes = z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,95}$/)).max(1024)
const scopeSchema = z
  .object({
    subjectType: z.enum(['ENTERPRISE', 'DEPARTMENT', 'USER']),
    subjectId: version,
    actions: z.array(governanceFactsSchema.shape.action).min(1).max(12)
  })
  .strict()
  .refine(
    (scope) =>
      new Set(scope.actions).size === scope.actions.length &&
      (scope.subjectType !== 'ENTERPRISE' || scope.subjectId === '1')
  )
const currentSchema = z
  .object({
    enterpriseId: z.string().uuid(),
    subjectId: version,
    sessionRef: z.string().uuid(),
    authorizationVersion: version,
    policyEpoch: version,
    controlVersion: counter,
    organizationVersion: counter,
    expiresAt: z.string().datetime({ offset: true }),
    targets: z
      .array(
        z
          .object({
            policyId: z.string().uuid(),
            revision: version,
            digest,
            scope: scopeSchema,
            document: z.unknown().nullable(),
            blockedReasons: codes
          })
          .strict()
      )
      .max(512),
    blockedReasons: codes
  })
  .strict()
type CurrentTargets = z.infer<typeof currentSchema>
type LoadedTarget = {
  target: CurrentTargets['targets'][number]
  loader: EnterpriseGovernancePolicyLoader
}
export type GovernanceSetLoadStatus = {
  state: GovernancePolicyLoadStatus['state']
  authority: Omit<CurrentTargets, 'targets' | 'blockedReasons'> | null
  targets: GovernancePolicyLoadStatus[]
  blockedReasons: string[]
}
type PolicyReference = { policyId: string; revision: string }
export type GovernanceSetEvaluation = Omit<GovernanceEvaluation, 'matches' | 'reasons'> & {
  matches: (GovernanceEvaluation['matches'][number] & PolicyReference)[]
  reasons: (GovernanceEvaluation['reasons'][number] & PolicyReference)[]
  policyEpoch: string | null
  authorizationVersion: string | null
}
type Snapshot = {
  value: CurrentTargets
  expiresAt: number
  signal: AbortSignal
}
const ranking: Record<GovernanceDecision, number> = {
  ALLOW: 0,
  WARN: 1,
  CONFIRM: 2,
  DENY: 3
}
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const uniqueCodes = (values: string[]): string[] => [...new Set(values)].sort().slice(0, 128)
const sessionKey = (session: PrivateEnterpriseSession): string =>
  JSON.stringify([
    session.baseUrl,
    session.token,
    session.enterpriseId,
    session.sessionRef,
    session.purpose,
    session.expiresAt,
    session.user
  ])

/** Authenticated current-target loader owned only by Main. A loaded decision is not execution permission. */
export class EnterpriseGovernanceService {
  private session?: PrivateEnterpriseSession
  private key?: string
  private controller?: AbortController
  private snapshot?: Snapshot
  private loaded: LoadedTarget[] = []
  private epoch = 0
  private closed = false
  private poll?: ReturnType<typeof setTimeout>
  private expiry?: ReturnType<typeof setTimeout>
  private readonly pending = new Set<Promise<GovernanceSetLoadStatus>>()
  // Bounded in-memory equivocation guard; server immutable publication remains authoritative across restart.
  private readonly seen = new Map<string, string>()
  private status: GovernanceSetLoadStatus = {
    state: 'UNLOADED',
    authority: null,
    targets: [],
    blockedReasons: []
  }

  constructor(
    private readonly options: {
      allowLoopback: boolean
      fetch?: typeof fetch
      onStatus?: (status: GovernanceSetLoadStatus, owner: GovernanceFeedbackOwner) => void
    }
  ) {}

  updateSession(input: PrivateEnterpriseSession | null): void {
    const parsed = privateSessionSchema.safeParse(input)
    const session =
      !this.closed &&
      parsed.success &&
      parsed.data.purpose === 'NORMAL' &&
      parsed.data.user.state === 'ACTIVE' &&
      Date.parse(parsed.data.expiresAt) > Date.now()
        ? parsed.data
        : undefined
    if (session && this.key === sessionKey(session)) return
    this.reset()
    this.session = session
    this.key = session ? sessionKey(session) : undefined
    if (session) {
      this.notify()
      this.schedule(0)
    }
  }

  loadStatus(): GovernanceSetLoadStatus {
    if (this.snapshot && !this.isCurrent(this.snapshot)) this.fail('POLICY_AUTHORITY_CHANGED')
    return structuredClone(this.status)
  }

  /** Refresh clears the old usable set before starting any request; newer refreshes supersede old ones. */
  refresh(): Promise<GovernanceSetLoadStatus> {
    this.reset()
    const epoch = this.epoch
    const session = this.session
    if (this.closed || !session || Date.parse(session.expiresAt) <= Date.now()) {
      this.fail('POLICY_AUTHORITY_UNAVAILABLE')
      return Promise.resolve(this.loadStatus())
    }
    const controller = new AbortController()
    this.controller = controller
    this.status.state = 'LOADING'
    this.notify()
    const operation = this.readAndLoad(session, epoch, controller)
    this.pending.add(operation)
    void operation.finally(() => this.pending.delete(operation))
    return operation
  }

  evaluate(input: unknown): GovernanceSetEvaluation {
    const snapshot = this.snapshot
    if (this.status.state !== 'LOADED' || !snapshot || !this.isCurrent(snapshot)) {
      if (snapshot) this.fail('POLICY_AUTHORITY_CHANGED')
      return this.deny('POLICY_SET_NOT_CURRENTLY_LOADED')
    }
    const facts = governanceFactsSchema.safeParse(input)
    if (!facts.success) return this.deny('INVALID_GOVERNANCE_FACTS')
    const applicable = this.loaded.filter(({ target }) =>
      target.scope.actions.includes(facts.data.action)
    )
    if (!applicable.length) return this.deny('NO_APPLICABLE_POLICY')
    const results = applicable.map(({ target, loader }) => ({
      reference: { policyId: target.policyId, revision: target.revision },
      result: loader.evaluate(facts.data)
    }))
    if (this.snapshot !== snapshot || !this.isCurrent(snapshot)) {
      this.fail('POLICY_AUTHORITY_CHANGED')
      return this.deny('POLICY_SET_NOT_CURRENTLY_LOADED')
    }
    const decision = results.reduce<GovernanceDecision>(
      (highest, { result }) =>
        ranking[result.decision] > ranking[highest] ? result.decision : highest,
      'ALLOW'
    )
    const highest = results.filter(({ result }) => result.decision === decision)
    return {
      decision,
      matches: results.flatMap(({ reference, result }) =>
        result.matches.map((match) => ({ ...match, ...reference }))
      ),
      reasons: highest.flatMap(({ reference, result }) =>
        result.reasons.map((reason) => ({ ...reason, ...reference }))
      ),
      faults: uniqueCodes(results.flatMap(({ result }) => [...result.faults])),
      confirmationTtlSeconds:
        decision === 'CONFIRM'
          ? Math.min(...highest.map(({ result }) => result.confirmationTtlSeconds!))
          : null,
      policyEpoch: snapshot.value.policyEpoch,
      authorizationVersion: snapshot.value.authorizationVersion
    }
  }

  async shutdown(): Promise<void> {
    this.closed = true
    this.updateSession(null)
    await Promise.allSettled([...this.pending])
    this.seen.clear()
  }

  private async readAndLoad(
    session: PrivateEnterpriseSession,
    epoch: number,
    controller: AbortController
  ): Promise<GovernanceSetLoadStatus> {
    const deadline = Date.now() + 5000
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
      const value = currentSchema.parse(
        await this.interruptible(this.read(session, controller.signal), controller.signal)
      )
      if (!this.owns(session, epoch, controller) || Date.now() >= deadline)
        throw new Error('POLICY_LOAD_INTERRUPTED')
      if (
        value.enterpriseId !== session.enterpriseId ||
        value.subjectId !== session.user.id ||
        value.sessionRef !== session.sessionRef ||
        new Set(value.targets.map((target) => target.policyId)).size !== value.targets.length
      )
        throw new Error('POLICY_IDENTITY_MISMATCH')
      const expiresAt = Math.min(
        Date.parse(value.expiresAt),
        Date.parse(session.expiresAt),
        deadline - 5000 + 30_000
      )
      if (expiresAt <= Date.now()) throw new Error('POLICY_AUTHORITY_EXPIRED')
      const { targets, blockedReasons, ...authority } = value
      this.status.authority = {
        ...authority,
        expiresAt: new Date(expiresAt).toISOString()
      }
      this.status.targets = [...targets]
        .sort((a, b) => compare(a.policyId, b.policyId))
        .map((target) => ({
          state: 'UNLOADED',
          policyId: target.policyId,
          revision: target.revision,
          digest: target.digest,
          reason: null
        }))
      const blockers = uniqueCodes([
        ...blockedReasons,
        ...targets.flatMap((target) => target.blockedReasons),
        ...(targets.length ? [] : ['NO_PUBLISHED_POLICY'])
      ])
      if (blockers.length) return this.fail('POLICY_TARGETS_BLOCKED', blockers)
      const snapshot: Snapshot = {
        value,
        expiresAt,
        signal: controller.signal
      }
      this.snapshot = snapshot
      const loaded: LoadedTarget[] = []
      const revisions = new Map<string, string>()
      for (const target of [...targets].sort((a, b) => compare(a.policyId, b.policyId))) {
        if (!this.isCurrent(snapshot) || Date.now() >= deadline)
          throw new Error('POLICY_LOAD_INTERRUPTED')
        const document = governancePolicySchema.parse(target.document)
        if (
          (target.scope.subjectType === 'USER' && target.scope.subjectId !== session.user.id) ||
          document.rules.some((rule) =>
            (rule.when.action
              ? [rule.when.action]
              : rule.stages.flatMap((stage) => [...governanceStageActions[stage]])
            ).some((action) => !target.scope.actions.includes(action))
          )
        )
          throw new Error('POLICY_SCOPE_MISMATCH')
        const revisionKey = `${value.enterpriseId}:${target.policyId}:${target.revision}`
        const previous = this.seen.get(revisionKey)
        if (previous && previous !== target.digest) throw new Error('POLICY_REVISION_REWRITTEN')
        revisions.set(revisionKey, target.digest)
        const loader = new EnterpriseGovernancePolicyLoader({
          currentAuthority: () =>
            this.isCurrent(snapshot)
              ? {
                  identity: {
                    enterpriseId: value.enterpriseId,
                    subjectId: value.subjectId,
                    sessionRef: value.sessionRef,
                    authorizationVersion: value.authorizationVersion,
                    policyId: target.policyId,
                    revision: target.revision,
                    digest: target.digest,
                    expiresAt
                  },
                  signal: snapshot.signal
                }
              : null,
          readPolicy: async () => document,
          timeoutMs: Math.max(1, deadline - Date.now())
        })
        loaded.push({ target, loader })
        this.loaded = loaded
        const status = await loader.refresh()
        if (!this.owns(session, epoch, controller)) return this.loadStatus()
        this.status.targets = this.status.targets.map((row) =>
          row.policyId === target.policyId ? status : row
        )
        if (status.state !== 'LOADED') throw new Error(status.reason ?? 'POLICY_LOAD_FAILED')
      }
      if (!this.isCurrent(snapshot) || Date.now() >= deadline)
        throw new Error('POLICY_LOAD_INTERRUPTED')
      if (new Set([...this.seen.keys(), ...revisions.keys()]).size > 4096)
        throw new Error('POLICY_REVISION_TRACKING_LIMIT')
      for (const [key, value] of revisions) this.seen.set(key, value)
      this.status.state = 'LOADED'
      this.notify()
      this.expiry = setTimeout(
        () => {
          if (this.snapshot === snapshot) this.fail('POLICY_AUTHORITY_EXPIRED')
        },
        Math.max(1, expiresAt - Date.now())
      )
      this.expiry.unref()
    } catch (error) {
      if (this.owns(session, epoch, controller)) {
        const allowed = new Set([
          'POLICY_IDENTITY_MISMATCH',
          'POLICY_SCOPE_MISMATCH',
          'POLICY_AUTHORITY_EXPIRED',
          'POLICY_REVISION_REWRITTEN',
          'POLICY_LOAD_INTERRUPTED',
          'POLICY_DIGEST_MISMATCH',
          'POLICY_SAMPLES_FAILED',
          'POLICY_REVISION_TRACKING_LIMIT'
        ])
        this.fail(
          error instanceof Error && allowed.has(error.message)
            ? error.message
            : 'POLICY_LOAD_FAILED'
        )
      }
    } finally {
      clearTimeout(timeout)
      if (this.owns(session, epoch, controller)) this.schedule(15_000)
    }
    return this.loadStatus()
  }

  private owns(
    session: PrivateEnterpriseSession,
    epoch: number,
    controller: AbortController
  ): boolean {
    return (
      !this.closed &&
      this.session === session &&
      this.epoch === epoch &&
      this.controller === controller
    )
  }
  private isCurrent(snapshot: Snapshot): boolean {
    return (
      !this.closed &&
      this.snapshot === snapshot &&
      !snapshot.signal.aborted &&
      this.session !== undefined &&
      this.key === sessionKey(this.session) &&
      Date.now() < snapshot.expiresAt &&
      Date.now() < Date.parse(this.session.expiresAt)
    )
  }
  private reset(): void {
    this.epoch++
    this.controller?.abort()
    this.controller = undefined
    if (this.poll) clearTimeout(this.poll)
    if (this.expiry) clearTimeout(this.expiry)
    this.poll = this.expiry = undefined
    this.snapshot = undefined
    for (const { loader } of this.loaded) loader.unload()
    this.loaded = []
    this.status = {
      state: 'UNLOADED',
      authority: null,
      targets: [],
      blockedReasons: []
    }
  }
  private fail(reason: string, blockers: string[] = []): GovernanceSetLoadStatus {
    this.snapshot = undefined
    this.controller?.abort()
    if (this.expiry) clearTimeout(this.expiry)
    this.expiry = undefined
    for (const { loader } of this.loaded) loader.unload()
    this.loaded = []
    this.status.state = 'FAILED'
    this.status.blockedReasons = uniqueCodes([reason, ...blockers])
    this.status.targets = this.status.targets.map((target) => ({
      ...target,
      state: 'FAILED',
      reason
    }))
    this.notify()
    return this.loadStatus()
  }
  private notify(): void {
    const session = this.session
    if (this.closed || !session || Date.parse(session.expiresAt) <= Date.now()) return
    try {
      this.options.onStatus?.(structuredClone(this.status), {
        enterpriseId: session.enterpriseId,
        sessionRef: session.sessionRef,
        subjectId: session.user.id
      })
    } catch {
      // Reporting cannot turn a policy result into permission or break the actual loader.
    }
  }
  private schedule(delay: number): void {
    if (this.poll) clearTimeout(this.poll)
    if (this.closed || !this.session || Date.parse(this.session.expiresAt) <= Date.now()) return
    this.poll = setTimeout(() => {
      void this.refresh()
    }, delay)
    this.poll.unref()
  }
  private deny(fault: string): GovernanceSetEvaluation {
    return {
      decision: 'DENY',
      matches: [],
      reasons: [],
      faults: [fault],
      confirmationTtlSeconds: null,
      policyEpoch: null,
      authorizationVersion: null
    }
  }
  private interruptible<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      const abort = (): void => {
        signal.removeEventListener('abort', abort)
        reject(new Error('POLICY_LOAD_INTERRUPTED'))
      }
      promise.then(
        (value) => {
          signal.removeEventListener('abort', abort)
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', abort)
          reject(error)
        }
      )
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
    })
  }
  private async read(session: PrivateEnterpriseSession, signal: AbortSignal): Promise<unknown> {
    const base = normalizeEnterpriseBaseUrl(session.baseUrl, this.options.allowLoopback)
    const response = await (this.options.fetch ?? fetch)(`${base}/desktop/ai/governance/current`, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${session.token}` },
      signal
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('POLICY_LOAD_FAILED')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('POLICY_LOAD_FAILED')
    const chunks: Uint8Array[] = []
    let bytes = 0
    try {
      for (;;) {
        if (signal.aborted) throw new Error('POLICY_LOAD_INTERRUPTED')
        const part = await reader.read()
        if (part.done) break
        bytes += part.value.length
        if (bytes > 3 * 1024 * 1024) throw new Error('POLICY_LOAD_FAILED')
        chunks.push(part.value)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
    return z
      .object({ code: z.literal(200), msg: z.string(), data: z.unknown() })
      .strict()
      .parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
      .data
  }
}
