import { createHash } from 'node:crypto'
import { z } from 'zod'
import { PolicyEngine } from '../../../../vendors/agt-policy-source/src/policy'
import { ConflictResolutionStrategy } from '../../../../vendors/agt-policy-source/src/types'

export const GOVERNANCE_ADAPTER = 'AGT_FLAT_RULES_V1' as const
export const GOVERNANCE_COMBINATION = 'DENY_CONFIRM_WARN_ALLOW_V1' as const
export const governanceDecisionSchema = z.enum(['DENY', 'CONFIRM', 'WARN', 'ALLOW'])
export type GovernanceDecision = z.infer<typeof governanceDecisionSchema>
export const governanceStageSchema = z.enum([
  'TASK_START',
  'INPUT_ASSEMBLY',
  'MODEL_PRE',
  'MODEL_POST',
  'TOOL_PRE',
  'TOOL_POST',
  'FINAL_OUTPUT',
  'CLOSE_INTERRUPT'
])
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
const version = z.string().regex(/^[1-9][0-9]{0,18}$/)
const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const action = z.enum([
  'TASK_ADMIT',
  'INPUT_BUILD',
  'MODEL_SEND',
  'MODEL_RECEIVE',
  'FILE_READ',
  'FILE_WRITE',
  'COMMAND_EXECUTE',
  'MCP_CALL',
  'PIPE_CALL',
  'ARTIFACT_LOAD',
  'OUTPUT_DELIVER',
  'TASK_CLOSE'
])
const factFields = {
  action,
  resourceRef: reference,
  workspaceRelation: z.enum(['INSIDE', 'OUTSIDE', 'NONE']),
  classification: z.enum(['PUBLIC', 'INTERNAL', 'RESTRICTED', 'UNKNOWN', 'SECRET']),
  destinationKind: z.enum(['LOCAL', 'MODEL', 'TOOL', 'USER']),
  destinationRef: reference,
  artifactState: z.enum(['APPROVED', 'REVOKED', 'UNKNOWN', 'NONE'])
}
/** Metadata constructed by the trusted execution owner; never an authorization in itself. */
export const governanceStageActions: Record<
  z.infer<typeof governanceStageSchema>,
  readonly z.infer<typeof action>[]
> = {
  TASK_START: ['TASK_ADMIT'],
  INPUT_ASSEMBLY: ['INPUT_BUILD', 'ARTIFACT_LOAD'],
  MODEL_PRE: ['MODEL_SEND'],
  MODEL_POST: ['MODEL_RECEIVE'],
  TOOL_PRE: ['FILE_READ', 'FILE_WRITE', 'COMMAND_EXECUTE', 'MCP_CALL', 'PIPE_CALL'],
  TOOL_POST: ['FILE_READ', 'FILE_WRITE', 'COMMAND_EXECUTE', 'MCP_CALL', 'PIPE_CALL'],
  FINAL_OUTPUT: ['OUTPUT_DELIVER'],
  CLOSE_INTERRUPT: ['TASK_CLOSE']
}
export const governanceFactsSchema = z
  .object({ stage: governanceStageSchema, ...factFields })
  .strict()
  .refine((facts) => governanceStageActions[facts.stage].includes(facts.action), {
    message: 'INVALID_STAGE_ACTION'
  })
export type GovernanceFacts = z.infer<typeof governanceFactsSchema>
const confirmation = z
  .object({
    scope: z.literal('operation'),
    ttlSeconds: z.number().int().min(1).max(300)
  })
  .strict()
const ruleSchema = z
  .object({
    ruleId: z.string().regex(/^[A-Z][A-Z0-9_-]{0,63}$/),
    stages: z.array(governanceStageSchema).min(1).max(8),
    when: z.object(factFields).partial().strict(),
    decision: governanceDecisionSchema,
    reason: z.string().trim().min(1).max(240),
    confirmation: confirmation.optional()
  })
  .strict()
  .superRefine((rule, context) => {
    if (
      rule.when.action &&
      rule.stages.some((stage) => !governanceStageActions[stage].includes(rule.when.action!))
    )
      context.addIssue({
        code: 'custom',
        message: 'INVALID_STAGE_ACTION',
        path: ['when', 'action']
      })
    if (new Set(rule.stages).size !== rule.stages.length)
      context.addIssue({
        code: 'custom',
        message: 'DUPLICATE_STAGE',
        path: ['stages']
      })
    if (rule.decision === 'CONFIRM') {
      if (!rule.confirmation)
        context.addIssue({
          code: 'custom',
          message: 'INVALID_CONFIRMATION_SCOPE',
          path: ['confirmation']
        })
      if (rule.stages.some((stage) => stage !== 'TOOL_PRE'))
        context.addIssue({
          code: 'custom',
          message: 'UNSUPPORTED_CONFIRMATION_STAGE',
          path: ['stages']
        })
    } else if (rule.confirmation)
      context.addIssue({
        code: 'custom',
        message: 'UNEXPECTED_CONFIRMATION',
        path: ['confirmation']
      })
  })
const limitsSchema = z
  .object({
    totalToolCalls: positive,
    concurrentToolCalls: positive,
    activeSeconds: positive,
    consecutiveTechnicalFailures: positive,
    cooldownSeconds: positive,
    probeConcurrency: positive
  })
  .strict()
  .superRefine((limits, context) => {
    if (
      limits.concurrentToolCalls > limits.totalToolCalls ||
      limits.probeConcurrency > limits.concurrentToolCalls
    )
      context.addIssue({ code: 'custom', message: 'INVALID_EXECUTION_LIMITS' })
  })
const sampleSchema = z
  .object({
    sampleId: reference,
    facts: governanceFactsSchema,
    expectedDecision: governanceDecisionSchema,
    expectedRuleIds: z.array(ruleSchema.shape.ruleId).max(256)
  })
  .strict()
export const governancePolicySchema = z
  .object({
    schemaVersion: z.literal(1),
    adapter: z.literal(GOVERNANCE_ADAPTER),
    combination: z.literal(GOVERNANCE_COMBINATION),
    enterpriseId: z.string().uuid(),
    policyId: z.string().uuid(),
    revision: version,
    limits: limitsSchema,
    rules: z.array(ruleSchema).min(1).max(256),
    samples: z.array(sampleSchema).min(2).max(512)
  })
  .strict()
export type GovernancePolicy = z.infer<typeof governancePolicySchema>
export type GovernanceConfigurationIssue = {
  field: string
  code: string
  ruleId?: string
}
export type GovernanceMatch = {
  ruleId: string
  decision: GovernanceDecision
  reason: string
}
export type GovernanceEvaluation = {
  decision: GovernanceDecision
  matches: readonly GovernanceMatch[]
  reasons: readonly { ruleId: string; reason: string }[]
  faults: readonly string[]
  confirmationTtlSeconds: number | null
}
const ranking: Record<GovernanceDecision, number> = {
  ALLOW: 0,
  WARN: 1,
  CONFIRM: 2,
  DENY: 3
}
const sdkActions = {
  ALLOW: 'allow',
  WARN: 'warn',
  CONFIRM: 'require_approval',
  DENY: 'deny'
} as const
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const denied = (fault: string): GovernanceEvaluation => ({
  decision: 'DENY',
  matches: [],
  reasons: [],
  faults: [fault],
  confirmationTtlSeconds: null
})

/** Canonical JSON for this closed, JSON-only contract; not a generic object serializer. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical(value[key]))
        .join(',') +
      '}'
    )
  return JSON.stringify(value)
}
export function governancePolicyDigest(policy: GovernancePolicy): string {
  return createHash('sha256')
    .update(canonical(governancePolicySchema.parse(policy)))
    .digest('hex')
}

export function parseGovernancePolicy(
  raw: unknown
): { ok: true; policy: GovernancePolicy } | { ok: false; issues: GovernanceConfigurationIssue[] } {
  const parsed = governancePolicySchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => {
        const field = issue.path.join('.')
        const code = field.endsWith('decision')
          ? 'UNSUPPORTED_DECISION'
          : field === 'combination'
            ? 'UNSUPPORTED_COMBINATION'
            : field.endsWith('confirmation.scope')
              ? 'INVALID_CONFIRMATION_SCOPE'
              : issue.code === 'custom'
                ? issue.message
                : 'INVALID_POLICY_FIELD'
        return { field, code }
      })
    }
  }
  const policy = parsed.data
  const issues: GovernanceConfigurationIssue[] = []
  const ruleIds = new Set<string>(),
    sampleIds = new Set<string>()
  for (const [index, rule] of policy.rules.entries()) {
    if (ruleIds.has(rule.ruleId))
      issues.push({
        field: `rules.${index}.ruleId`,
        code: 'DUPLICATE_RULE_ID',
        ruleId: rule.ruleId
      })
    ruleIds.add(rule.ruleId)
  }
  for (const [index, sample] of policy.samples.entries()) {
    if (sampleIds.has(sample.sampleId))
      issues.push({
        field: `samples.${index}.sampleId`,
        code: 'DUPLICATE_SAMPLE_ID'
      })
    sampleIds.add(sample.sampleId)
    if (
      new Set(sample.expectedRuleIds).size !== sample.expectedRuleIds.length ||
      sample.expectedRuleIds.some((id) => !ruleIds.has(id))
    )
      issues.push({
        field: `samples.${index}.expectedRuleIds`,
        code: 'INVALID_EXPECTED_RULE_IDS'
      })
  }
  for (const required of new Set<GovernanceDecision>([
    'ALLOW',
    'DENY',
    ...policy.rules.map((rule) => rule.decision)
  ]))
    if (!policy.samples.some((sample) => sample.expectedDecision === required))
      issues.push({ field: 'samples', code: `MISSING_${required}_SAMPLE` })
  return issues.length ? { ok: false, issues } : { ok: true, policy }
}

/** No SDK expressions, YAML, file loading, protocol facets, backend or SDK rate limits are exposed. */
export class EnterpriseGovernancePolicy {
  private readonly policy: GovernancePolicy
  readonly digest: string
  constructor(raw: unknown) {
    const parsed = parseGovernancePolicy(raw)
    if (!parsed.ok) throw new Error('INVALID_GOVERNANCE_POLICY')
    // Zod owns a defensive JSON-only copy. Caller mutation cannot change compiled rules or samples.
    this.policy = parsed.policy
    this.digest = governancePolicyDigest(this.policy)
  }
  evaluate(raw: unknown): GovernanceEvaluation {
    const parsed = governanceFactsSchema.safeParse(raw)
    if (!parsed.success) return denied('INVALID_GOVERNANCE_FACTS')
    const facts = parsed.data
    if (facts.classification === 'SECRET') return denied('SECRET_CONTENT_FORBIDDEN')
    if (facts.classification === 'UNKNOWN' && facts.destinationKind !== 'LOCAL')
      return denied('UNKNOWN_EGRESS_CLASSIFICATION')
    if (facts.artifactState === 'REVOKED' || facts.artifactState === 'UNKNOWN')
      return denied('ARTIFACT_NOT_ADMITTED')
    const started = performance.now()
    const matches: GovernanceMatch[] = []
    const ttl = new Map<string, number>()
    try {
      for (const rule of this.policy.rules) {
        if (!rule.stages.includes(facts.stage)) continue
        const engine = new PolicyEngine(undefined, ConflictResolutionStrategy.DenyOverrides)
        engine.loadPolicy({
          name: rule.ruleId,
          default_action: 'deny',
          rules: [
            {
              name: rule.ruleId,
              description: rule.reason,
              condition: { ...rule.when },
              ruleAction: sdkActions[rule.decision]
            }
          ]
        })
        if (performance.now() - started > 1000) return denied('GOVERNANCE_EVALUATION_TIMEOUT')
        const result = engine.evaluatePolicy(this.policy.policyId, {
          ...facts
        })
        if (performance.now() - started > 1000) return denied('GOVERNANCE_EVALUATION_TIMEOUT')
        if (result.matchedRule === undefined) {
          if (
            result.action !== 'deny' ||
            result.allowed !== false ||
            result.policyName !== undefined
          )
            return denied('UNEXPECTED_SDK_RESULT')
          continue
        }
        if (
          result.matchedRule !== rule.ruleId ||
          result.policyName !== rule.ruleId ||
          result.reason !== rule.reason ||
          result.action !== sdkActions[rule.decision] ||
          result.allowed !== ['ALLOW', 'WARN'].includes(rule.decision) ||
          result.rateLimited !== false ||
          !Array.isArray(result.approvers) ||
          result.approvers.length !== 0
        )
          return denied('UNEXPECTED_SDK_RESULT')
        matches.push({
          ruleId: rule.ruleId,
          decision: rule.decision,
          reason: rule.reason
        })
        if (rule.confirmation) ttl.set(rule.ruleId, rule.confirmation.ttlSeconds)
      }
    } catch {
      // Do not forward raw SDK errors or local context into metadata or the model.
      return denied('GOVERNANCE_EVALUATION_FAILED')
    }
    if (!matches.length) return denied('NO_MATCHING_RULE')
    matches.sort((a, b) => compare(a.ruleId, b.ruleId))
    const decision = matches.reduce<GovernanceDecision>(
      (value, match) => (ranking[match.decision] > ranking[value] ? match.decision : value),
      'ALLOW'
    )
    const highest = matches.filter((match) => match.decision === decision)
    return {
      decision,
      matches,
      reasons: highest.map(({ ruleId, reason }) => ({ ruleId, reason })),
      faults: [],
      confirmationTtlSeconds:
        decision === 'CONFIRM' ? Math.min(...highest.map((match) => ttl.get(match.ruleId)!)) : null
    }
  }
  validateSamples(): {
    passed: boolean
    results: {
      sampleId: string
      passed: boolean
      actual: GovernanceEvaluation
    }[]
  } {
    const results = this.policy.samples.map((sample) => {
      const actual = this.evaluate(sample.facts)
      const ids = actual.matches.map((match) => match.ruleId)
      return {
        sampleId: sample.sampleId,
        actual,
        passed:
          actual.decision === sample.expectedDecision &&
          canonical(ids) === canonical([...sample.expectedRuleIds].sort(compare))
      }
    })
    return { passed: results.every((result) => result.passed), results }
  }
}
