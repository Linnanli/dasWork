import { z } from 'zod'
import {
  EnterpriseGovernancePolicy,
  governancePolicySchema,
  type GovernanceEvaluation
} from './EnterpriseGovernancePolicy'

export const governancePolicyAuthoritySchema = z
  .object({
    enterpriseId: z.string().uuid(),
    subjectId: z.string().regex(/^[1-9][0-9]{0,19}$/),
    sessionRef: z.string().uuid(),
    authorizationVersion: z.string().regex(/^[1-9][0-9]{0,18}$/),
    policyId: z.string().uuid(),
    revision: z.string().regex(/^[1-9][0-9]{0,18}$/),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    expiresAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()
export type GovernancePolicyAuthority = z.infer<typeof governancePolicyAuthoritySchema>
export type CurrentGovernanceAuthority = {
  identity: GovernancePolicyAuthority
  signal: AbortSignal
}
export type GovernancePolicyLoadStatus = {
  state: 'UNLOADED' | 'LOADING' | 'LOADED' | 'FAILED'
  policyId: string | null
  revision: string | null
  digest: string | null
  reason: string | null
}
const identityKey = (identity: GovernancePolicyAuthority): string =>
  JSON.stringify([
    identity.enterpriseId,
    identity.subjectId,
    identity.sessionRef,
    identity.authorizationVersion,
    identity.policyId,
    identity.revision,
    identity.digest,
    identity.expiresAt
  ])

/**
 * Main-only loader. Both callbacks must belong to the current authenticated business owner.
 * A document's self-reported hash/version or Renderer input is not a trusted authority.
 * There is deliberately no default policy, local allow fallback or execution/approval API.
 */
export class EnterpriseGovernancePolicyLoader {
  private epoch = 0
  private controller?: AbortController
  private loaded?: {
    policy: EnterpriseGovernancePolicy
    key: string
    authority: GovernancePolicyAuthority
  }
  private status: GovernancePolicyLoadStatus = {
    state: 'UNLOADED',
    policyId: null,
    revision: null,
    digest: null,
    reason: null
  }
  // In-memory equivocation guard only; persistent immutable publication belongs to the server.
  private readonly seen = new Map<string, string>()
  constructor(
    private readonly options: {
      currentAuthority(): CurrentGovernanceAuthority | null
      readPolicy(authority: GovernancePolicyAuthority, signal: AbortSignal): Promise<unknown>
      timeoutMs?: number
    }
  ) {
    if (
      options.timeoutMs !== undefined &&
      (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 30000)
    )
      throw new Error('INVALID_GOVERNANCE_TIMEOUT')
  }
  loadStatus(): GovernancePolicyLoadStatus {
    if (this.loaded && !this.matchesCurrent(this.loaded.key)) this.fail('POLICY_AUTHORITY_CHANGED')
    return { ...this.status }
  }
  unload(): void {
    this.epoch++
    this.controller?.abort()
    this.controller = undefined
    this.loaded = undefined
    this.status = {
      state: 'UNLOADED',
      policyId: null,
      revision: null,
      digest: null,
      reason: null
    }
  }
  async refresh(): Promise<GovernancePolicyLoadStatus> {
    this.unload()
    const epoch = this.epoch
    const current = this.current()
    if (!current) return this.fail('POLICY_AUTHORITY_UNAVAILABLE')
    const authority = current.identity
    const key = identityKey(authority)
    const controller = new AbortController()
    this.controller = controller
    this.status = {
      state: 'LOADING',
      policyId: authority.policyId,
      revision: authority.revision,
      digest: authority.digest,
      reason: null
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const abort = (): void => controller.abort()
    current.signal.addEventListener('abort', abort, { once: true })
    let abortListener: (() => void) | undefined
    try {
      const deadline = Date.now() + (this.options.timeoutMs ?? 5000)
      const raw = await new Promise<unknown>((resolve, reject) => {
        abortListener = (): void => reject(new Error('POLICY_LOAD_INTERRUPTED'))
        controller.signal.addEventListener('abort', abortListener, { once: true })
        timer = setTimeout(abort, this.options.timeoutMs ?? 5000)
        // The rejection handler is attached before invoking the source, including synchronous failures.
        Promise.resolve()
          .then(() => {
            if (controller.signal.aborted || !this.matchesCurrent(key))
              throw new Error('POLICY_AUTHORITY_CHANGED')
            return this.options.readPolicy({ ...authority }, controller.signal)
          })
          .then(resolve, reject)
      })
      if (epoch !== this.epoch || controller.signal.aborted || !this.matchesCurrent(key))
        throw new Error('POLICY_AUTHORITY_CHANGED')
      const document = governancePolicySchema.parse(raw)
      if (
        document.enterpriseId !== authority.enterpriseId ||
        document.policyId !== authority.policyId ||
        document.revision !== authority.revision
      )
        throw new Error('POLICY_IDENTITY_MISMATCH')
      const policy = new EnterpriseGovernancePolicy(document)
      if (policy.digest !== authority.digest) throw new Error('POLICY_DIGEST_MISMATCH')
      const revisionKey = `${authority.enterpriseId}:${authority.policyId}:${authority.revision}`
      const previousDigest = this.seen.get(revisionKey)
      if (previousDigest && previousDigest !== policy.digest)
        throw new Error('POLICY_REVISION_REWRITTEN')
      if (!policy.validateSamples().passed) throw new Error('POLICY_SAMPLES_FAILED')
      // The SDK subset is synchronous and bounded; reject late completion too, before any consumer receives a decision.
      if (
        Date.now() >= deadline ||
        epoch !== this.epoch ||
        controller.signal.aborted ||
        !this.matchesCurrent(key)
      )
        throw new Error('POLICY_LOAD_INTERRUPTED')
      this.seen.set(revisionKey, policy.digest)
      this.loaded = { policy, key, authority }
      this.status = {
        state: 'LOADED',
        policyId: authority.policyId,
        revision: authority.revision,
        digest: authority.digest,
        reason: null
      }
    } catch (error) {
      if (epoch === this.epoch) {
        const allowedReasons = new Set([
          'POLICY_IDENTITY_MISMATCH',
          'POLICY_DIGEST_MISMATCH',
          'POLICY_REVISION_REWRITTEN',
          'POLICY_SAMPLES_FAILED',
          'POLICY_LOAD_INTERRUPTED',
          'POLICY_AUTHORITY_CHANGED'
        ])
        this.fail(
          error instanceof Error && allowedReasons.has(error.message)
            ? error.message
            : 'POLICY_LOAD_FAILED'
        )
      }
    } finally {
      if (timer) clearTimeout(timer)
      current.signal.removeEventListener('abort', abort)
      if (abortListener) controller.signal.removeEventListener('abort', abortListener)
      controller.abort()
      if (this.controller === controller) this.controller = undefined
    }
    return this.loadStatus()
  }
  evaluate(facts: unknown): GovernanceEvaluation {
    const loaded = this.loaded
    if (!loaded || !this.matchesCurrent(loaded.key)) {
      if (loaded) this.fail('POLICY_AUTHORITY_CHANGED')
      return {
        decision: 'DENY',
        matches: [],
        reasons: [],
        faults: ['POLICY_NOT_CURRENTLY_LOADED'],
        confirmationTtlSeconds: null
      }
    }
    const result = loaded.policy.evaluate(facts)
    if (this.loaded !== loaded || !this.matchesCurrent(loaded.key)) {
      this.fail('POLICY_AUTHORITY_CHANGED')
      return {
        decision: 'DENY',
        matches: [],
        reasons: [],
        faults: ['POLICY_NOT_CURRENTLY_LOADED'],
        confirmationTtlSeconds: null
      }
    }
    return result
  }
  private current(): CurrentGovernanceAuthority | null {
    try {
      const current = this.options.currentAuthority()
      const parsed = governancePolicyAuthoritySchema.safeParse(current?.identity)
      if (
        !current ||
        current.signal.aborted ||
        !parsed.success ||
        parsed.data.expiresAt <= Date.now()
      )
        return null
      return { identity: parsed.data, signal: current.signal }
    } catch {
      return null
    }
  }
  private matchesCurrent(key: string): boolean {
    const current = this.current()
    return current !== null && identityKey(current.identity) === key
  }
  private fail(reason: string): GovernancePolicyLoadStatus {
    this.loaded = undefined
    this.status = {
      state: 'FAILED',
      policyId: this.status.policyId,
      revision: this.status.revision,
      digest: this.status.digest,
      reason
    }
    return { ...this.status }
  }
}
