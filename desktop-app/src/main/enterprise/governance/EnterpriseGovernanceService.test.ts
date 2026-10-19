import { governanceLoadStatusSchema } from './EnterpriseGovernanceLoadFeedback'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PolicyEngine } from '../../../../vendors/agt-policy-source/src/policy'
import { EnterpriseGovernanceService } from './EnterpriseGovernanceService'
import {
  governancePolicyDigest,
  type GovernanceFacts,
  type GovernancePolicy,
  type GovernanceDecision
} from './EnterpriseGovernancePolicy'
import type { PrivateEnterpriseSession } from '../EnterpriseSessionStore'

let service: EnterpriseGovernanceService, session: PrivateEnterpriseSession
const transport = vi.fn<typeof fetch>()
const facts = (extra: Partial<GovernanceFacts> = {}): GovernanceFacts => ({
  stage: 'TOOL_PRE',
  action: 'FILE_READ',
  resourceRef: 'file:normal',
  workspaceRelation: 'INSIDE',
  classification: 'INTERNAL',
  destinationKind: 'LOCAL',
  destinationRef: 'local',
  artifactState: 'NONE',
  ...extra
})
function policy(decision: GovernanceDecision = 'ALLOW', ttl = 120): GovernancePolicy {
  const document: GovernancePolicy = {
    schemaVersion: 1,
    adapter: 'AGT_FLAT_RULES_V1',
    combination: 'DENY_CONFIRM_WARN_ALLOW_V1',
    enterpriseId: session.enterpriseId,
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
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ' },
        decision: 'ALLOW',
        reason: '允许已授权读取'
      },
      {
        ruleId: 'OUTSIDE-DENY',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ', workspaceRelation: 'OUTSIDE' },
        decision: 'DENY',
        reason: '外部目录拒绝'
      },
      {
        ruleId: 'MERGE',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ', resourceRef: 'file:restricted' },
        decision,
        reason: '当前规则',
        ...(decision === 'CONFIRM'
          ? { confirmation: { scope: 'operation' as const, ttlSeconds: ttl } }
          : {})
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
        sampleId: 'merge',
        facts: facts({ resourceRef: 'file:restricted' }),
        expectedDecision: decision,
        expectedRuleIds: ['MERGE', 'READ-ALLOW']
      }
    ]
  }
  return document
}
function current(documents: GovernancePolicy[] = [policy()]): {
  enterpriseId: string
  subjectId: string
  sessionRef: string
  authorizationVersion: string
  policyEpoch: string
  controlVersion: string
  organizationVersion: string
  expiresAt: string
  blockedReasons: string[]
  targets: {
    policyId: string
    revision: string
    digest: string
    scope: {
      subjectType: 'ENTERPRISE' | 'USER' | 'DEPARTMENT'
      subjectId: string
      actions: GovernanceFacts['action'][]
    }
    document: GovernancePolicy | null
    blockedReasons: string[]
  }[]
} {
  return {
    enterpriseId: session.enterpriseId,
    subjectId: session.user.id,
    sessionRef: session.sessionRef,
    authorizationVersion: '1',
    policyEpoch: '2',
    controlVersion: '2',
    organizationVersion: '1',
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    blockedReasons: documents.length ? [] : ['NO_PUBLISHED_POLICY'],
    targets: documents.map((document) => ({
      policyId: document.policyId,
      revision: document.revision,
      digest: governancePolicyDigest(document),
      scope: {
        subjectType: 'ENTERPRISE',
        subjectId: '1',
        actions: ['FILE_READ']
      },
      document,
      blockedReasons: []
    }))
  }
}
const response = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: '', data }))
beforeEach(() => {
  session = {
    baseUrl: 'https://enterprise.test',
    token: 'private-unit-token',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    user: {
      id: '7',
      login: 'member',
      name: 'Member',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    }
  }
  transport.mockReset()
  transport.mockImplementation(async () => response(current()))
  service = new EnterpriseGovernanceService({
    allowLoopback: false,
    fetch: transport
  })
  service.updateSession(session)
})
afterEach(async () => {
  await service.shutdown()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('loads actual SDK-backed targets only from the fixed private authenticated control route', async () => {
  const value = current()
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).state).toBe('LOADED')
  expect(transport).toHaveBeenCalledWith(
    'https://enterprise.test/desktop/ai/governance/current',
    expect.objectContaining({
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer private-unit-token' }
    })
  )
  expect(service.evaluate(facts()).decision).toBe('ALLOW')
  expect(JSON.stringify(service.loadStatus())).not.toContain(session.token)
  expect(JSON.stringify(service.loadStatus())).not.toContain('rules')
})
it('loads every applicable policy and qualifies repeated rule IDs by immutable policy identity', async () => {
  const a = policy('WARN'),
    b = policy('CONFIRM', 15),
    c = policy('DENY')
  const value = current([b, c, a])
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).targets).toHaveLength(3)
  const result = service.evaluate(facts({ resourceRef: 'file:restricted' }))
  expect(result.decision).toBe('DENY')
  expect(result.confirmationTtlSeconds).toBeNull()
  expect(result.matches).toHaveLength(6)
  expect(result.reasons).toEqual([
    {
      policyId: c.policyId,
      revision: '1',
      ruleId: 'MERGE',
      reason: '当前规则'
    }
  ])
  expect(result.matches.map((match) => `${match.policyId}:${match.ruleId}`)).toEqual(
    result.matches.map((match) => `${match.policyId}:${match.ruleId}`).sort()
  )
})
it('combines confirmations using the shortest current TTL and is independent of target ordering', async () => {
  const a = policy('CONFIRM', 300),
    b = policy('CONFIRM', 15),
    value = current([a, b])
  transport.mockResolvedValueOnce(response(value))
  await service.refresh()
  const result = service.evaluate(facts({ resourceRef: 'file:restricted' }))
  expect(result.confirmationTtlSeconds).toBe(15)
  value.targets.reverse()
  transport.mockResolvedValueOnce(response(value))
  await service.refresh()
  expect(service.evaluate(facts({ resourceRef: 'file:restricted' }))).toEqual(result)
})
it('evaluates only the action scopes in the complete loaded set and denies ungoverned actions', async () => {
  const read = policy(),
    write = policy('DENY')
  for (const rule of write.rules) rule.when.action = 'FILE_WRITE'
  for (const sample of write.samples) sample.facts.action = 'FILE_WRITE'
  const value = current([read, write])
  value.targets[1].scope.actions = ['FILE_WRITE']
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).state).toBe('LOADED')
  expect(service.evaluate(facts({ resourceRef: 'file:restricted' })).decision).toBe('ALLOW')
  expect(service.evaluate(facts({ action: 'COMMAND_EXECUTE' })).faults).toEqual([
    'NO_APPLICABLE_POLICY'
  ])
  expect(service.evaluate(facts({ classification: 'SECRET' })).decision).toBe('DENY')
})
it('clears the entire old set before refresh and never retains an allow on source failure', async () => {
  await service.refresh()
  expect(service.evaluate(facts()).decision).toBe('ALLOW')
  transport.mockRejectedValueOnce(new Error('raw-sensitive-detail'))
  const pending = service.refresh()
  expect(service.evaluate(facts()).decision).toBe('DENY')
  expect((await pending).blockedReasons).toEqual(['POLICY_LOAD_FAILED'])
  expect(JSON.stringify(service.loadStatus())).not.toContain('raw-sensitive-detail')
})
it('reports an empty set and withdrawn qualification as blocked without loading any documents', async () => {
  transport.mockResolvedValueOnce(response(current([])))
  expect((await service.refresh()).blockedReasons).toContain('NO_PUBLISHED_POLICY')
  const value = current()
  value.targets[0].document = null
  value.targets[0].blockedReasons = ['ENTRY_COVERAGE_SOURCE_NOT_CONNECTED']
  transport.mockResolvedValueOnce(response(value))
  const status = await service.refresh()
  expect(status.state).toBe('FAILED')
  expect(status.blockedReasons).toContain('ENTRY_COVERAGE_SOURCE_NOT_CONNECTED')
  expect(service.evaluate(facts()).decision).toBe('DENY')
})
it('rejects duplicate targets and cross-enterprise, subject or session responses', async () => {
  for (const field of ['enterpriseId', 'subjectId', 'sessionRef'] as const) {
    const value = current()
    value[field] = field === 'subjectId' ? '8' : randomUUID()
    transport.mockResolvedValueOnce(response(value))
    expect((await service.refresh()).blockedReasons).toContain('POLICY_IDENTITY_MISMATCH')
  }
  const value = current()
  value.targets.push(value.targets[0])
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_IDENTITY_MISMATCH')
})
it('rejects a wrong user scope or rules outside the frozen action scope', async () => {
  const value = current()
  value.targets[0].scope = {
    subjectType: 'USER',
    subjectId: '999',
    actions: ['FILE_READ']
  }
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_SCOPE_MISMATCH')
  value.targets[0].scope = {
    subjectType: 'ENTERPRISE',
    subjectId: '1',
    actions: ['FILE_WRITE']
  }
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_SCOPE_MISMATCH')
})
it('withholds partial success when one policy has a bad digest or failing sample', async () => {
  const value = current([policy(), policy()])
  value.targets[1].digest = 'a'.repeat(64)
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_DIGEST_MISMATCH')
  expect(service.evaluate(facts()).decision).toBe('DENY')
  const wrong = policy()
  wrong.samples[0].expectedRuleIds = []
  transport.mockResolvedValueOnce(response(current([wrong])))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_SAMPLES_FAILED')
})
it('refuses rewriting an already loaded immutable policy revision across refreshes', async () => {
  const p = policy(),
    value = current([p])
  transport.mockResolvedValueOnce(response(value))
  await service.refresh()
  p.rules[0].reason = '改写'
  const changed = current([p])
  transport.mockResolvedValueOnce(response(changed))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_REVISION_REWRITTEN')
})
it('changes current authorization and policy epoch only after a complete fresh load', async () => {
  const value = current()
  transport.mockResolvedValueOnce(response(value))
  await service.refresh()
  value.authorizationVersion = '3'
  value.policyEpoch = '4'
  transport.mockResolvedValueOnce(response(value))
  await service.refresh()
  expect(service.evaluate(facts())).toMatchObject({
    authorizationVersion: '3',
    policyEpoch: '4'
  })
})
it('expires loaded authority and clamps server expiry to the local and private-session deadlines', async () => {
  vi.useFakeTimers()
  const value = current()
  value.expiresAt = new Date(Date.now() + 86400_000).toISOString()
  transport.mockResolvedValueOnce(response(value))
  const status = await service.refresh()
  expect(Date.parse(status.authority!.expiresAt)).toBeLessThanOrEqual(Date.now() + 30_000)
  vi.setSystemTime(Date.now() + 30_001)
  expect(service.evaluate(facts()).decision).toBe('DENY')
  expect(service.loadStatus().state).toBe('FAILED')
})
it('does not accept already expired server authority', async () => {
  const value = current()
  value.expiresAt = new Date(Date.now() - 1).toISOString()
  transport.mockResolvedValueOnce(response(value))
  expect((await service.refresh()).blockedReasons).toContain('POLICY_AUTHORITY_EXPIRED')
})
it('cannot reuse state after logout, password-change requirement, expiry or account disable', async () => {
  for (const next of [
    null,
    { ...session, purpose: 'PASSWORD_CHANGE' as const },
    { ...session, expiresAt: new Date(1).toISOString() },
    { ...session, user: { ...session.user, state: 'DISABLED' as const } }
  ]) {
    service.updateSession(session)
    await service.refresh()
    service.updateSession(next)
    expect(service.evaluate(facts()).decision).toBe('DENY')
    const calls = transport.mock.calls.length
    expect((await service.refresh()).state).toBe('FAILED')
    expect(transport.mock.calls).toHaveLength(calls)
  }
})
it('keeps identical refreshed sessions but immediately clears a changed private owner', async () => {
  await service.refresh()
  service.updateSession(structuredClone(session))
  expect(service.loadStatus().state).toBe('LOADED')
  service.updateSession({ ...session, token: 'replacement-token' })
  expect(service.loadStatus().state).toBe('UNLOADED')
})
it('does not allow caller mutation of private session input or returned metadata', async () => {
  session.token = 'mutated-input'
  await service.refresh()
  expect(transport.mock.calls[0][1]!.headers).toEqual({
    Authorization: 'Bearer private-unit-token'
  })
  const status = service.loadStatus()
  status.targets[0].digest = 'a'.repeat(64)
  expect(service.loadStatus().targets[0].digest).not.toBe('a'.repeat(64))
  expect(service.evaluate(facts()).decision).toBe('ALLOW')
})
it('ignores a late old response when a newer refresh wins', async () => {
  const old = current(),
    fresh = current()
  let finish!: (response: Response) => void
  transport.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const first = service.refresh()
  await vi.waitFor(() => expect(finish).toBeDefined())
  transport.mockResolvedValueOnce(response(fresh))
  expect((await service.refresh()).state).toBe('LOADED')
  finish(response(old))
  await first
  expect(service.loadStatus().targets[0].policyId).toBe(fresh.targets[0].policyId)
})
it('interrupts even an uncooperative transport and closes pending loads on shutdown', async () => {
  vi.useFakeTimers()
  transport.mockImplementationOnce(() => new Promise(() => {}))
  const pending = service.refresh()
  await vi.advanceTimersByTimeAsync(5001)
  expect((await pending).state).toBe('FAILED')
  expect(service.evaluate(facts()).decision).toBe('DENY')
  transport.mockImplementationOnce(() => new Promise(() => {}))
  const next = service.refresh()
  await service.shutdown()
  expect((await next).state).toBe('UNLOADED')
})
it('automatically polls on session adoption and stops after logout', async () => {
  vi.useFakeTimers()
  service.updateSession(null)
  service.updateSession(session)
  await vi.advanceTimersByTimeAsync(0)
  expect(service.loadStatus().state).toBe('LOADED')
  const before = transport.mock.calls.length
  await vi.advanceTimersByTimeAsync(15000)
  expect(transport.mock.calls.length).toBe(before + 1)
  service.updateSession(null)
  await vi.advanceTimersByTimeAsync(60000)
  expect(transport.mock.calls.length).toBe(before + 1)
})
it('rechecks the complete current owner after SDK computation before returning any allow', async () => {
  await service.refresh()
  const original = PolicyEngine.prototype.evaluatePolicy
  vi.spyOn(PolicyEngine.prototype, 'evaluatePolicy').mockImplementation(function (
    this: PolicyEngine,
    ...args
  ) {
    const result = original.apply(this, args)
    service.updateSession(null)
    return result
  })
  expect(service.evaluate(facts()).decision).toBe('DENY')
})
it('sanitizes unknown fields, invalid UTF-8, missing bodies, oversized bodies and HTTP failures', async () => {
  for (const invalid of [
    response({ ...current(), qualified: true }),
    new Response(new Uint8Array([255])),
    new Response(null),
    new Response('x'.repeat(3 * 1024 * 1024 + 1)),
    new Response('raw-sensitive-error', { status: 401 }),
    new Response('raw-sensitive-error', { status: 500 })
  ]) {
    transport.mockResolvedValueOnce(invalid)
    const result = await service.refresh()
    expect(result.state).toBe('FAILED')
    expect(JSON.stringify(result)).not.toContain('raw-sensitive')
  }
})

it('emits cloned actual lifecycle feedback only for the current owner and isolates observer failure', async () => {
  await service.shutdown()
  const states: string[] = []
  service = new EnterpriseGovernanceService({
    allowLoopback: false,
    fetch: transport,
    onStatus: (status, owner) => {
      expect(owner).toEqual({
        enterpriseId: session.enterpriseId,
        sessionRef: session.sessionRef,
        subjectId: session.user.id
      })
      expect(governanceLoadStatusSchema.safeParse(status).success).toBe(true)
      states.push(status.state)
      status.state = 'FAILED'
      status.targets.length = 0
      throw new Error('observer failure')
    }
  })
  service.updateSession(session)
  expect((await service.refresh()).state).toBe('LOADED')
  expect(states).toEqual(['UNLOADED', 'LOADING', 'LOADED'])
  transport.mockResolvedValueOnce(new Response('{}', { status: 401 }))
  expect((await service.refresh()).state).toBe('FAILED')
  expect(states.slice(-2)).toEqual(['LOADING', 'FAILED'])
  const before = states.length
  service.updateSession(null)
  await service.shutdown()
  expect(states).toHaveLength(before)
})

it('emits a failed load report when the actual authority expires', async () => {
  await service.shutdown()
  vi.useFakeTimers()
  const states: string[] = []
  const value = current()
  value.expiresAt = new Date(Date.now() + 1000).toISOString()
  transport.mockImplementation(async () => response(value))
  service = new EnterpriseGovernanceService({
    allowLoopback: false,
    fetch: transport,
    onStatus: (status) => {
      governanceLoadStatusSchema.parse(status)
      states.push(status.state)
    }
  })
  service.updateSession(session)
  expect((await service.refresh()).state).toBe('LOADED')
  await vi.advanceTimersByTimeAsync(1001)
  expect(states).toEqual(['UNLOADED', 'LOADING', 'LOADED', 'FAILED'])
  expect(service.loadStatus().blockedReasons).toEqual(['POLICY_AUTHORITY_EXPIRED'])
})
