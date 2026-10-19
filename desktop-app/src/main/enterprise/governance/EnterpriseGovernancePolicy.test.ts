import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PolicyEngine } from '../../../../vendors/agt-policy-source/src/policy'
import {
  EnterpriseGovernancePolicy,
  GOVERNANCE_ADAPTER,
  GOVERNANCE_COMBINATION,
  governancePolicyDigest,
  parseGovernancePolicy,
  type GovernanceFacts,
  type GovernancePolicy
} from './EnterpriseGovernancePolicy'
import {
  EnterpriseGovernancePolicyLoader,
  type CurrentGovernanceAuthority
} from './EnterpriseGovernancePolicyLoader'

function facts(overrides: Partial<GovernanceFacts> = {}): GovernanceFacts {
  return {
    stage: 'TOOL_PRE',
    action: 'FILE_READ',
    resourceRef: 'workspace:1',
    workspaceRelation: 'INSIDE',
    classification: 'INTERNAL',
    destinationKind: 'LOCAL',
    destinationRef: 'local',
    artifactState: 'NONE',
    ...overrides
  }
}
function policy(): GovernancePolicy {
  return {
    schemaVersion: 1,
    adapter: GOVERNANCE_ADAPTER,
    combination: GOVERNANCE_COMBINATION,
    enterpriseId: randomUUID(),
    policyId: randomUUID(),
    revision: '1',
    limits: {
      totalToolCalls: 10,
      concurrentToolCalls: 2,
      activeSeconds: 600,
      consecutiveTechnicalFailures: 3,
      cooldownSeconds: 60,
      probeConcurrency: 1
    },
    rules: [
      {
        ruleId: 'READ-ALLOW',
        stages: ['TOOL_PRE', 'TOOL_POST'],
        when: { action: 'FILE_READ' },
        decision: 'ALLOW',
        reason: '允许已授权读取'
      },
      {
        ruleId: 'WRITE-ALLOW',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_WRITE' },
        decision: 'ALLOW',
        reason: '允许已授权写入'
      },
      {
        ruleId: 'OVERWRITE-CONFIRM',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_WRITE' },
        decision: 'CONFIRM',
        reason: '覆盖前仅本次确认',
        confirmation: { scope: 'operation', ttlSeconds: 120 }
      },
      {
        ruleId: 'OUTSIDE-DENY',
        stages: ['TOOL_PRE', 'TOOL_POST'],
        when: { workspaceRelation: 'OUTSIDE' },
        decision: 'DENY',
        reason: '目录未授权'
      },
      {
        ruleId: 'INTERNAL-WARN',
        stages: ['TOOL_PRE'],
        when: { resourceRef: 'workspace:warning' },
        decision: 'WARN',
        reason: '内部数据提示'
      }
    ],
    samples: [
      {
        sampleId: 'allow',
        facts: facts(),
        expectedDecision: 'ALLOW',
        expectedRuleIds: ['READ-ALLOW']
      },
      {
        sampleId: 'deny',
        facts: facts({ workspaceRelation: 'OUTSIDE' }),
        expectedDecision: 'DENY',
        expectedRuleIds: ['READ-ALLOW', 'OUTSIDE-DENY']
      },
      {
        sampleId: 'confirm',
        facts: facts({ action: 'FILE_WRITE' }),
        expectedDecision: 'CONFIRM',
        expectedRuleIds: ['WRITE-ALLOW', 'OVERWRITE-CONFIRM']
      },
      {
        sampleId: 'warn',
        facts: facts({ resourceRef: 'workspace:warning' }),
        expectedDecision: 'WARN',
        expectedRuleIds: ['READ-ALLOW', 'INTERNAL-WARN']
      }
    ]
  }
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('uses the actual pinned SDK for every applicable rule and merges all four product decisions', () => {
  const p = policy(),
    engine = new EnterpriseGovernancePolicy(p)
  const sdk = vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy')
  expect(engine.validateSamples().passed).toBe(true)
  expect(sdk).toHaveBeenCalledTimes(20)
  expect(engine.evaluate(facts({ action: 'FILE_WRITE' }))).toMatchObject({
    decision: 'CONFIRM',
    confirmationTtlSeconds: 120,
    reasons: [{ ruleId: 'OVERWRITE-CONFIRM', reason: '覆盖前仅本次确认' }],
    faults: []
  })
  const result = engine.evaluate(facts({ workspaceRelation: 'OUTSIDE' }))
  expect(result.matches.map((m) => m.ruleId)).toEqual(['OUTSIDE-DENY', 'READ-ALLOW'])
  expect(result.reasons).toEqual([{ ruleId: 'OUTSIDE-DENY', reason: '目录未授权' }])
})
it('is independent of rule order, retains same-rank reasons, and chooses the shortest confirmation lifetime', () => {
  const p = policy()
  p.rules.push({
    ...p.rules[2],
    ruleId: 'A-CONFIRM',
    reason: '第二个确认',
    confirmation: { scope: 'operation', ttlSeconds: 30 }
  })
  p.rules.push({ ...p.rules[3], ruleId: 'EXPORT-DENY', reason: '出口未授权' })
  const a = new EnterpriseGovernancePolicy(p),
    b = new EnterpriseGovernancePolicy({ ...p, rules: [...p.rules].reverse() })
  for (const input of [
    facts({ action: 'FILE_WRITE' }),
    facts({ workspaceRelation: 'OUTSIDE', action: 'FILE_WRITE' }),
    facts({ resourceRef: 'workspace:warning' })
  ])
    expect(a.evaluate(input)).toEqual(b.evaluate(input))
  expect(a.evaluate(facts({ action: 'FILE_WRITE' })).confirmationTtlSeconds).toBe(30)
  expect(a.evaluate(facts({ action: 'FILE_WRITE', workspaceRelation: 'OUTSIDE' }))).toMatchObject({
    decision: 'DENY',
    confirmationTtlSeconds: null,
    reasons: [
      { ruleId: 'EXPORT-DENY', reason: '出口未授权' },
      { ruleId: 'OUTSIDE-DENY', reason: '目录未授权' }
    ]
  })
})
it('fails closed on no match, unsupported inputs, missing metadata and SDK faults', () => {
  const engine = new EnterpriseGovernancePolicy(policy())
  expect(engine.evaluate(facts({ action: 'COMMAND_EXECUTE' })).faults).toEqual(['NO_MATCHING_RULE'])
  for (const input of [
    { ...facts(), action: 'FREE_SHELL' },
    { ...facts(), stage: 'MODEL_PRE' },
    { ...facts(), rawBody: 'private body' },
    { stage: 'TOOL_PRE' }
  ])
    expect(engine.evaluate(input)).toMatchObject({
      decision: 'DENY',
      faults: ['INVALID_GOVERNANCE_FACTS']
    })
  vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy').mockImplementation(() => {
    throw new Error('SECRET-SDK-ERROR')
  })
  expect(engine.evaluate(facts())).toEqual({
    decision: 'DENY',
    matches: [],
    reasons: [],
    faults: ['GOVERNANCE_EVALUATION_FAILED'],
    confirmationTtlSeconds: null
  })
})
it.each(['allow', 'log', 'review', undefined])(
  'rejects unexpected SDK action %s instead of promoting it',
  (unexpected) => {
    const engine = new EnterpriseGovernancePolicy(policy())
    vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy').mockReturnValue({
      allowed: true,
      action: unexpected,
      matchedRule: 'OUTSIDE-DENY',
      policyName: 'OUTSIDE-DENY',
      reason: 'forged',
      rateLimited: false,
      approvers: [],
      evaluatedAt: new Date()
    } as never)
    expect(engine.evaluate(facts())).toMatchObject({
      decision: 'DENY',
      faults: ['UNEXPECTED_SDK_RESULT']
    })
  }
)
it('denies secret content, unknown egress and revoked/unknown artifacts even under unconditional allow', () => {
  const p = policy()
  p.rules = [
    {
      ruleId: 'ALLOW',
      stages: ['TOOL_PRE'],
      when: {},
      decision: 'ALLOW',
      reason: '不能扩大授权'
    }
  ]
  p.samples = [
    { sampleId: 'allow', facts: facts(), expectedDecision: 'ALLOW', expectedRuleIds: ['ALLOW'] },
    {
      sampleId: 'deny',
      facts: facts({ classification: 'SECRET' }),
      expectedDecision: 'DENY',
      expectedRuleIds: []
    }
  ]
  const engine = new EnterpriseGovernancePolicy(p)
  for (const input of [
    facts({ classification: 'SECRET' }),
    facts({ classification: 'UNKNOWN', destinationKind: 'MODEL' }),
    facts({ classification: 'UNKNOWN', destinationKind: 'TOOL' }),
    facts({ classification: 'UNKNOWN', destinationKind: 'USER' }),
    facts({ artifactState: 'REVOKED' }),
    facts({ artifactState: 'UNKNOWN' })
  ])
    expect(engine.evaluate(input).decision).toBe('DENY')
  expect(engine.evaluate(facts({ classification: 'UNKNOWN' })).decision).toBe('ALLOW')
})
describe('configuration and sample publication prerequisites', () => {
  it.each([
    [
      'DUPLICATE_RULE_ID',
      (p) => {
        p.rules[1].ruleId = p.rules[0].ruleId
      }
    ],
    [
      'UNSUPPORTED_DECISION',
      (p) => {
        p.rules[0].decision = 'LOG_ONLY' as never
      }
    ],
    [
      'UNSUPPORTED_COMBINATION',
      (p) => {
        p.combination = 'priority_first_match' as never
      }
    ],
    [
      'INVALID_CONFIRMATION_SCOPE',
      (p) => {
        p.rules[2].confirmation!.scope = 'task' as never
      }
    ],
    [
      'UNSUPPORTED_CONFIRMATION_STAGE',
      (p) => {
        p.rules[2].stages = ['TOOL_POST']
      }
    ],
    [
      'INVALID_STAGE_ACTION',
      (p) => {
        p.rules[0].stages = ['TASK_START']
      }
    ],
    [
      'INVALID_EXECUTION_LIMITS',
      (p) => {
        p.limits.concurrentToolCalls = 11
      }
    ],
    [
      'INVALID_EXECUTION_LIMITS',
      (p) => {
        p.limits.probeConcurrency = 3
      }
    ],
    [
      'MISSING_CONFIRM_SAMPLE',
      (p) => {
        p.samples = p.samples.filter((s) => s.expectedDecision !== 'CONFIRM')
      }
    ],
    [
      'DUPLICATE_SAMPLE_ID',
      (p) => {
        p.samples[0].sampleId = p.samples[1].sampleId
      }
    ],
    [
      'INVALID_EXPECTED_RULE_IDS',
      (p) => {
        p.samples[0].expectedRuleIds = ['NOT-A-RULE']
      }
    ]
  ] satisfies [string, (p: GovernancePolicy) => void][])('blocks %s', (code, change) => {
    const p = policy()
    change(p)
    const result = parseGovernancePolicy(p)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues.some((issue) => issue.code === code)).toBe(true)
    expect(() => new EnterpriseGovernancePolicy(p)).toThrow('INVALID_GOVERNANCE_POLICY')
  })
  it.each([0, -1, null, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid finite limits %s',
    (value) => {
      const p = policy()
      p.limits.totalToolCalls = value as never
      expect(parseGovernancePolicy(p).ok).toBe(false)
    }
  )
  it('rejects SDK expressions, arbitrary properties, wildcards and caller execution options', () => {
    for (const field of [
      { condition: "resourceRef == '*'" },
      { priority: 100 },
      { enabled: false },
      { backend: 'http://untrusted' },
      { when: { resourceRef: '*' } }
    ]) {
      const p = policy()
      Object.assign(p.rules[0], field)
      expect(parseGovernancePolicy(p).ok).toBe(false)
    }
  })
  it('reports actual mismatching sample decisions and preserves parsed rules against caller mutation', () => {
    const p = policy(),
      engine = new EnterpriseGovernancePolicy(p),
      digest = engine.digest
    p.rules[0].decision = 'DENY'
    expect(engine.digest).toBe(digest)
    expect(engine.validateSamples().passed).toBe(true)
    const wrong = new EnterpriseGovernancePolicy(p).validateSamples()
    expect(wrong.passed).toBe(false)
    expect(wrong.results.find((r) => r.sampleId === 'warn')?.actual.decision).toBe('DENY')
  })
  it('canonicalizes object key order without mutating rule order or accepting unknown fields', () => {
    const p = policy(),
      shuffled = Object.fromEntries(Object.entries(p).reverse()) as GovernancePolicy
    expect(governancePolicyDigest(p)).toBe(governancePolicyDigest(shuffled))
    expect(governancePolicyDigest({ ...p, revision: '2' })).not.toBe(governancePolicyDigest(p))
    expect(() => governancePolicyDigest({ ...p, extra: true } as never)).toThrow()
  })
})

type PolicyFixture = {
  p: GovernancePolicy
  controller: AbortController
  current: CurrentGovernanceAuthority | null
  loader: EnterpriseGovernancePolicyLoader
  read: ReturnType<typeof vi.fn<() => Promise<GovernancePolicy>>>
}
function fixture(): PolicyFixture {
  const p = policy(),
    controller = new AbortController()
  let current: CurrentGovernanceAuthority | null = {
    signal: controller.signal,
    identity: {
      enterpriseId: p.enterpriseId,
      subjectId: '42',
      sessionRef: randomUUID(),
      authorizationVersion: '1',
      policyId: p.policyId,
      revision: p.revision,
      digest: governancePolicyDigest(p),
      expiresAt: Date.now() + 60_000
    }
  }
  const read = vi.fn(async () => p)
  const loader = new EnterpriseGovernancePolicyLoader({
    currentAuthority: () => current,
    readPolicy: read,
    timeoutMs: 100
  })
  return {
    p,
    loader,
    read,
    controller,
    get current() {
      return current
    },
    set current(value) {
      current = value
    }
  }
}
it('loads the exact current authority and does not mistake a decision for operation execution or approval', async () => {
  const f = fixture()
  expect(f.loader.evaluate(facts()).decision).toBe('DENY')
  expect(await f.loader.refresh()).toMatchObject({
    state: 'LOADED',
    digest: governancePolicyDigest(f.p)
  })
  expect(f.loader.evaluate(facts()).decision).toBe('ALLOW')
  expect(f.loader.evaluate(facts({ action: 'FILE_WRITE' })).decision).toBe('CONFIRM')
  f.loader.unload()
  expect(f.loader.evaluate(facts()).decision).toBe('DENY')
})
it.each([
  'enterpriseId',
  'subjectId',
  'sessionRef',
  'authorizationVersion',
  'policyId',
  'revision',
  'digest',
  'expiresAt'
] as const)('invalidates the loaded policy after current %s changes', async (key) => {
  const f = fixture()
  expect((await f.loader.refresh()).state).toBe('LOADED')
  const values = {
    enterpriseId: randomUUID(),
    subjectId: '43',
    sessionRef: randomUUID(),
    authorizationVersion: '2',
    policyId: randomUUID(),
    revision: '2',
    digest: '0'.repeat(64),
    expiresAt: Date.now() + 120_000
  }
  f.current = {
    ...f.current!,
    identity: { ...f.current!.identity, [key]: values[key] }
  }
  expect(f.loader.evaluate(facts())).toMatchObject({
    decision: 'DENY',
    faults: ['POLICY_NOT_CURRENTLY_LOADED']
  })
  expect(f.loader.loadStatus()).toMatchObject({
    state: 'FAILED',
    reason: 'POLICY_AUTHORITY_CHANGED'
  })
})
it('drops the old loaded policy before refresh and rejects late results after account change', async () => {
  const f = fixture()
  await f.loader.refresh()
  let resolve!: (value: GovernancePolicy) => void
  f.read.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r
      })
  )
  const pending = f.loader.refresh()
  await Promise.resolve()
  expect(f.loader.loadStatus().state).toBe('LOADING')
  expect(f.loader.evaluate(facts()).decision).toBe('DENY')
  f.current = null
  resolve(f.p)
  expect(await pending).toMatchObject({ state: 'FAILED' })
  expect(f.loader.evaluate(facts()).decision).toBe('DENY')
})
it('prevents an old refresh overwriting the new load, and aborts its source request', async () => {
  const f = fixture()
  let oldResolve!: (value: GovernancePolicy) => void
  let oldSignal!: AbortSignal
  f.read.mockImplementationOnce((...args: unknown[]) => {
    oldSignal = args[1] as AbortSignal
    return new Promise((r) => {
      oldResolve = r
    })
  })
  const old = f.loader.refresh()
  await Promise.resolve()
  expect((await f.loader.refresh()).state).toBe('LOADED')
  expect(oldSignal.aborted).toBe(true)
  oldResolve(f.p)
  await old
  expect(f.loader.loadStatus().state).toBe('LOADED')
  expect(f.loader.evaluate(facts()).decision).toBe('ALLOW')
})
it('rejects timeout and session abort even if the source ignores cancellation', async () => {
  vi.useFakeTimers()
  for (const stop of ['timeout', 'abort']) {
    const f = fixture()
    f.read.mockImplementation(() => new Promise(() => undefined))
    const pending = f.loader.refresh()
    if (stop === 'timeout') await vi.advanceTimersByTimeAsync(101)
    else f.controller.abort()
    expect(await pending).toMatchObject({
      state: 'FAILED',
      reason: 'POLICY_LOAD_INTERRUPTED'
    })
    expect(f.loader.evaluate(facts()).decision).toBe('DENY')
  }
})
it('refuses untrusted identity/digest, failed samples and failed current authority reads without old-policy fallback', async () => {
  for (const change of ['enterprise', 'revision', 'digest', 'samples', 'failure', 'expired']) {
    const f = fixture()
    await f.loader.refresh()
    if (change === 'enterprise') f.p.enterpriseId = randomUUID()
    if (change === 'revision') f.p.revision = '2'
    if (change === 'digest') f.p.rules[0].reason = 'changed'
    if (change === 'samples') {
      f.p.samples[0].expectedDecision = 'DENY'
      f.current!.identity.digest = governancePolicyDigest(f.p)
    }
    if (change === 'failure') f.read.mockRejectedValue(new Error('sensitive local source detail'))
    if (change === 'expired') f.current!.identity.expiresAt = Date.now() - 1
    expect((await f.loader.refresh()).state).toBe('FAILED')
    expect(f.loader.evaluate(facts()).decision).toBe('DENY')
    expect(JSON.stringify(f.loader.loadStatus())).not.toContain('sensitive')
  }
})
it('detects a rewritten already-seen revision even when the current source also supplies the new hash', async () => {
  const f = fixture()
  await f.loader.refresh()
  f.p.rules[0].reason = 'rewritten'
  f.current!.identity.digest = governancePolicyDigest(f.p)
  expect(await f.loader.refresh()).toMatchObject({
    state: 'FAILED',
    reason: 'POLICY_REVISION_REWRITTEN'
  })
})
it('rejects a synchronous source exception without leaking a late unhandled rejection', async () => {
  const f = fixture()
  f.read.mockImplementation(() => {
    throw new Error('sensitive-source-failure')
  })
  expect(await f.loader.refresh()).toMatchObject({ state: 'FAILED', reason: 'POLICY_LOAD_FAILED' })
  await Promise.resolve()
})
it('withholds a decision if fixed synchronous SDK work completes after its evaluation deadline', () => {
  const engine = new EnterpriseGovernancePolicy(policy())
  let clock = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  const original = PolicyEngine.prototype.evaluatePolicy
  vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy').mockImplementation(function (
    this: PolicyEngine,
    ...args
  ) {
    const result = original.apply(this, args)
    clock = 1001
    return result
  })
  expect(engine.evaluate(facts())).toMatchObject({
    decision: 'DENY',
    faults: ['GOVERNANCE_EVALUATION_TIMEOUT']
  })
})
it('validates each of the eight declared stages using matching explicit actions', () => {
  const p = policy()
  p.rules = [
    {
      ruleId: 'ALL-STAGES',
      stages: [
        'TASK_START',
        'INPUT_ASSEMBLY',
        'MODEL_PRE',
        'MODEL_POST',
        'TOOL_PRE',
        'TOOL_POST',
        'FINAL_OUTPUT',
        'CLOSE_INTERRUPT'
      ],
      when: {},
      decision: 'ALLOW',
      reason: '只裁决不执行'
    }
  ]
  p.samples = [
    {
      sampleId: 'allow',
      facts: facts(),
      expectedDecision: 'ALLOW',
      expectedRuleIds: ['ALL-STAGES']
    },
    {
      sampleId: 'deny',
      facts: facts({ classification: 'SECRET' }),
      expectedDecision: 'DENY',
      expectedRuleIds: []
    }
  ]
  const engine = new EnterpriseGovernancePolicy(p)
  for (const [stage, action] of [
    ['TASK_START', 'TASK_ADMIT'],
    ['INPUT_ASSEMBLY', 'INPUT_BUILD'],
    ['MODEL_PRE', 'MODEL_SEND'],
    ['MODEL_POST', 'MODEL_RECEIVE'],
    ['TOOL_PRE', 'FILE_READ'],
    ['TOOL_POST', 'FILE_READ'],
    ['FINAL_OUTPUT', 'OUTPUT_DELIVER'],
    ['CLOSE_INTERRUPT', 'TASK_CLOSE']
  ] as const)
    expect(engine.evaluate(facts({ stage, action })).decision).toBe('ALLOW')
})

it('rechecks current authority after evaluation and withholds a decision if it expired or changed during computation', async () => {
  for (const change of ['expired', 'authorization', 'aborted']) {
    const f = fixture()
    await f.loader.refresh()
    const original = PolicyEngine.prototype.evaluatePolicy
    const spy = vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy').mockImplementation(function (
      this: PolicyEngine,
      ...args
    ) {
      const result = original.apply(this, args)
      if (change === 'expired') f.current!.identity.expiresAt = Date.now() - 1
      if (change === 'authorization') f.current!.identity.authorizationVersion = '2'
      if (change === 'aborted') f.controller.abort()
      return result
    })
    expect(f.loader.evaluate(facts())).toMatchObject({
      decision: 'DENY',
      faults: ['POLICY_NOT_CURRENTLY_LOADED']
    })
    expect(f.loader.loadStatus().state).toBe('FAILED')
    spy.mockRestore()
  }
})
