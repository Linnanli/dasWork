// Actual Node/Electron and real HTTP transport. All policies, accounts and qualification are explicit fixtures.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated actual-runtime fixture. */
const require = createRequire(import.meta.url)
const [servicePath, policyPath, resultPath, userData] = process.argv.slice(2)
const { EnterpriseGovernanceService } = require(servicePath)
const { governancePolicyDigest } = require(policyPath)
const report = {
  runtime: process.versions.electron ? 'Electron' : 'Node',
  checks: [],
  failures: [],
  resourcesClosed: false
}
let app,
  service,
  server,
  session,
  payload,
  status = 200,
  hold = false,
  arrivals = 0
const facts = {
  stage: 'TOOL_PRE',
  action: 'FILE_READ',
  resourceRef: 'file:normal',
  workspaceRelation: 'INSIDE',
  classification: 'INTERNAL',
  destinationKind: 'LOCAL',
  destinationRef: 'local',
  artifactState: 'NONE'
}
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const check = (name, fn) => {
  fn()
  report.checks.push(name)
}
function policy(decision = 'ALLOW', ttl = 120) {
  return {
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
        ruleId: 'READ',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ' },
        decision: 'ALLOW',
        reason: '公开合成允许'
      },
      {
        ruleId: 'OUTSIDE',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ', workspaceRelation: 'OUTSIDE' },
        decision: 'DENY',
        reason: '公开合成拒绝'
      },
      {
        ruleId: 'SPECIAL',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_READ', resourceRef: 'file:special' },
        decision,
        reason: '公开合成规则',
        ...(decision === 'CONFIRM' ? { confirmation: { scope: 'operation', ttlSeconds: ttl } } : {})
      }
    ],
    samples: [
      { sampleId: 'allow', facts, expectedDecision: 'ALLOW', expectedRuleIds: ['READ'] },
      {
        sampleId: 'deny',
        facts: { ...facts, workspaceRelation: 'OUTSIDE' },
        expectedDecision: 'DENY',
        expectedRuleIds: ['READ', 'OUTSIDE']
      },
      {
        sampleId: 'special',
        facts: { ...facts, resourceRef: 'file:special' },
        expectedDecision: decision,
        expectedRuleIds: ['READ', 'SPECIAL']
      }
    ]
  }
}
function current(documents) {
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
      scope: { subjectType: 'ENTERPRISE', subjectId: '1', actions: ['FILE_READ'] },
      document,
      blockedReasons: []
    }))
  }
}
async function until(test) {
  const deadline = Date.now() + 3000
  while (!test()) {
    if (Date.now() >= deadline) throw new Error('FIXTURE_WAIT_EXPIRED')
    await sleep(10)
  }
}
async function run() {
  server = createServer((request, response) => {
    assert.equal(request.url, '/desktop/ai/governance/current')
    assert.equal(request.method, 'GET')
    assert.equal(request.headers.authorization, 'Bearer fixture-private-token')
    arrivals++
    if (hold) return
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    response.end(JSON.stringify({ code: 200, msg: '', data: payload }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  session = {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    token: 'fixture-private-token',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    user: {
      id: '7',
      login: 'fixture',
      name: 'Fixture',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    }
  }
  service = new EnterpriseGovernanceService({ allowLoopback: true })
  payload = current([policy(), policy('WARN')])
  service.updateSession(session)
  await service.refresh()
  check('actual HTTP and fixed SDK load the complete set', () => {
    assert.equal(service.loadStatus().state, 'LOADED')
    assert.equal(service.loadStatus().targets.length, 2)
    assert.equal(service.evaluate(facts).decision, 'ALLOW')
  })
  check('same rule IDs retain original policy identity', () => {
    const matches = service.evaluate(facts).matches
    assert.equal(matches.length, 2)
    assert.equal(new Set(matches.map((match) => match.policyId)).size, 2)
  })
  payload = current([policy('CONFIRM', 300), policy('CONFIRM', 15)])
  await service.refresh()
  check('multi-policy confirmation uses shortest TTL', () =>
    assert.equal(
      service.evaluate({ ...facts, resourceRef: 'file:special' }).confirmationTtlSeconds,
      15
    )
  )
  payload = current([policy('CONFIRM'), policy('DENY')])
  await service.refresh()
  check('a deny overrides all other policies', () =>
    assert.equal(service.evaluate({ ...facts, resourceRef: 'file:special' }).decision, 'DENY')
  )
  payload.targets[0].document = null
  payload.targets[0].blockedReasons = ['ENTRY_COVERAGE_SOURCE_NOT_CONNECTED']
  await service.refresh()
  check('missing qualification withholds the whole usable set', () => {
    assert.equal(service.loadStatus().state, 'FAILED')
    assert.equal(service.evaluate(facts).decision, 'DENY')
  })
  payload = current([])
  await service.refresh()
  check('empty publication set cannot become loaded', () =>
    assert(service.loadStatus().blockedReasons.includes('NO_PUBLISHED_POLICY'))
  )
  payload = current([policy()])
  payload.authorizationVersion = '2'
  payload.policyEpoch = '3'
  await service.refresh()
  check('fresh authority versions are preserved', () => {
    assert.equal(service.evaluate(facts).authorizationVersion, '2')
    assert.equal(service.evaluate(facts).policyEpoch, '3')
  })
  check('metadata excludes private token and policy bodies', () => {
    const text = JSON.stringify(service.loadStatus())
    assert(!text.includes(session.token))
    assert(!text.includes('rules'))
  })
  payload = current([policy()])
  payload.expiresAt = new Date(Date.now() + 500).toISOString()
  await service.refresh()
  await sleep(550)
  check('authority expiry invalidates an actual loaded SDK set', () =>
    assert.equal(service.evaluate(facts).decision, 'DENY')
  )
  status = 401
  await service.refresh()
  check('authentication anomaly terminates this load', () =>
    assert.equal(service.loadStatus().state, 'FAILED')
  )
  status = 200
  payload = current([policy()])
  const before = arrivals
  service.updateSession(null)
  service.updateSession(session)
  await until(() => service.loadStatus().state === 'LOADED')
  check('normal session adoption starts the production refresh path', () =>
    assert(arrivals > before)
  )
  hold = true
  const count = arrivals
  const pending = service.refresh()
  await until(() => arrivals > count)
  await service.shutdown()
  await pending
  check('shutdown aborts pending real HTTP and clears policy state', () =>
    assert.equal(service.loadStatus().state, 'UNLOADED')
  )
}
if (process.versions.electron) {
  app = require('electron').app
  app.setPath('userData', userData)
  app.disableHardwareAcceleration()
}
Promise.resolve(app?.whenReady())
  .then(run)
  .catch((error) => {
    report.failures.push(String(error))
  })
  .finally(async () => {
    await service?.shutdown()
    if (server) {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
    report.resourcesClosed = true
    writeFileSync(resultPath, JSON.stringify(report, null, 2) + '\n')
    if (app) app.exit(report.failures.length ? 1 : 0)
    else process.exitCode = report.failures.length ? 1 : 0
  })
