// Isolated runtime fixture. The policy document and current business authority are explicit fixtures.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated actual-runtime fixture. */
const [policyPath, loaderPath, resultPath, userData] = process.argv.slice(2)
const {
  EnterpriseGovernancePolicy,
  GOVERNANCE_ADAPTER,
  GOVERNANCE_COMBINATION,
  governancePolicyDigest
} = require(policyPath)
const { EnterpriseGovernancePolicyLoader } = require(loaderPath)
const report = {
  runtime: process.versions.electron ? 'Electron' : 'Node',
  versions: { node: process.versions.node, electron: process.versions.electron ?? null },
  checks: [],
  failures: []
}
const check = (id, fn) => {
  fn()
  report.checks.push(id)
}
async function run() {
  const base = {
    stage: 'TOOL_PRE',
    action: 'FILE_READ',
    resourceRef: 'workspace:sample',
    workspaceRelation: 'INSIDE',
    classification: 'INTERNAL',
    destinationKind: 'LOCAL',
    destinationRef: 'local',
    artifactState: 'NONE'
  }
  const doc = {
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
        ruleId: 'ALLOW',
        stages: ['TOOL_PRE'],
        when: {},
        decision: 'ALLOW',
        reason: '合成样例允许'
      },
      {
        ruleId: 'OUTSIDE-DENY',
        stages: ['TOOL_PRE'],
        when: { workspaceRelation: 'OUTSIDE' },
        decision: 'DENY',
        reason: '拒绝越界'
      },
      {
        ruleId: 'WRITE-CONFIRM',
        stages: ['TOOL_PRE'],
        when: { action: 'FILE_WRITE' },
        decision: 'CONFIRM',
        reason: '仅本次确认',
        confirmation: { scope: 'operation', ttlSeconds: 90 }
      }
    ],
    samples: [
      { sampleId: 'read', facts: base, expectedDecision: 'ALLOW', expectedRuleIds: ['ALLOW'] },
      {
        sampleId: 'outside',
        facts: { ...base, workspaceRelation: 'OUTSIDE' },
        expectedDecision: 'DENY',
        expectedRuleIds: ['ALLOW', 'OUTSIDE-DENY']
      },
      {
        sampleId: 'write',
        facts: { ...base, action: 'FILE_WRITE' },
        expectedDecision: 'CONFIRM',
        expectedRuleIds: ['ALLOW', 'WRITE-CONFIRM']
      }
    ]
  }
  const policy = new EnterpriseGovernancePolicy(doc)
  check('actual SDK product sample validation', () =>
    assert.equal(policy.validateSamples().passed, true)
  )
  check('deny beats allow and confirmation', () =>
    assert.equal(
      policy.evaluate({ ...base, action: 'FILE_WRITE', workspaceRelation: 'OUTSIDE' }).decision,
      'DENY'
    )
  )
  check('confirmation is a decision without execution or reusable approval', () =>
    assert.deepEqual(policy.evaluate({ ...base, action: 'FILE_WRITE' }).confirmationTtlSeconds, 90)
  )
  check('unknown egress rejected', () =>
    assert.equal(
      policy.evaluate({ ...base, classification: 'UNKNOWN', destinationKind: 'MODEL' }).decision,
      'DENY'
    )
  )
  check('secret content rejected', () =>
    assert.equal(policy.evaluate({ ...base, classification: 'SECRET' }).decision, 'DENY')
  )
  const owner = {
    identity: {
      enterpriseId: doc.enterpriseId,
      subjectId: '42',
      sessionRef: randomUUID(),
      authorizationVersion: '1',
      policyId: doc.policyId,
      revision: doc.revision,
      digest: governancePolicyDigest(doc),
      expiresAt: Date.now() + 60000
    },
    signal: new AbortController().signal
  }
  const loader = new EnterpriseGovernancePolicyLoader({
    currentAuthority: () => owner,
    readPolicy: async () => doc
  })
  check('unloaded adapter defaults deny', () =>
    assert.equal(loader.evaluate(base).decision, 'DENY')
  )
  const loaded = await loader.refresh()
  check('exact fixture authority loads the real adapter', () =>
    assert.equal(loaded.state, 'LOADED')
  )
  check('loaded policy returns actual allow', () =>
    assert.equal(loader.evaluate(base).decision, 'ALLOW')
  )
  owner.identity.authorizationVersion = '2'
  check('changed authority invalidates old policy', () =>
    assert.equal(loader.evaluate(base).decision, 'DENY')
  )
  owner.identity.authorizationVersion = '1'
  doc.rules[0].reason = '同版本改写'
  owner.identity.digest = governancePolicyDigest(doc)
  const replaced = await loader.refresh()
  check('same-revision rewrite refused', () =>
    assert.equal(replaced.reason, 'POLICY_REVISION_REWRITTEN')
  )
  loader.unload()
}
let app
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
  .finally(() => {
    writeFileSync(resultPath, JSON.stringify(report, null, 2) + '\n')
    if (app) app.exit(report.failures.length ? 1 : 0)
    else process.exitCode = report.failures.length ? 1 : 0
  })
