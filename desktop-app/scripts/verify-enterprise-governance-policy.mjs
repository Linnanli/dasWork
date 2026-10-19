import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import electronExecutable from 'electron'
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable provenance and runtime verifier. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vendor = join(desktop, 'vendors/agt-policy-source')
const fixed = {
  'src/policy.ts': 'b16169b4cf4e6baa789d04954ee579326e34e20ab46e8ba19678446b42c430d2',
  'src/types.ts': '4ebd3e9f9f5ecc668d6f277c02fc4cb0d87371acd956971060a85ce70da3cdda',
  'src/protocol-facets.ts': '087e19b4658c33b50d298075649a00e8d6586bf26d49ec080ad31498ebe9641c',
  LICENSE: '7df20dcdf9197e9945c14858d41c60f11b52b93e5b69e2b63416b874d598d322',
  'upstream-package.json': '0add0d95f8a137e03007efac5a4d8e792d6651e3da679b44b7493cc18e378de1'
}
const scratch = mkdtempSync(join(tmpdir(), 'daswork-governance-policy-'))
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  scope: 'locked-source-policy-adapter-isolated-node-electron-bundle',
  commit: '5233029078c6d90ed2d9e4bc6875e87e504291dd',
  sourceHashes: {},
  bundledInputs: [],
  runtimes: [],
  failures: [],
  resourcesClosed: false,
  limitations: [
    'Exact unmodified official source subset only, not a full SDK installation or SDK dependency installation.',
    'Policy documents, limits and current authenticated authority are explicit isolated fixtures. Real adapter/loader/SDK and Node/Electron runtimes are exercised.',
    'This separately bundles the production adapter source. It is not wiring into the production Electron entry, A08 policy publication/loading API, tool enforcement, OS sandbox, approvals or all eight-stage integration.',
    'No inference, paid request, production policy publication, migration, deployment or release gate acceptance.'
  ]
}
try {
  const provenance = JSON.parse(readFileSync(join(vendor, 'upstream.json'), 'utf8'))
  assert.equal(provenance.commit, report.commit)
  assert.equal(provenance.upstreamVersion, '5.0.0')
  assert.deepEqual(provenance.files, fixed)
  for (const [file, digest] of Object.entries(fixed)) {
    report.sourceHashes[file] = createHash('sha256')
      .update(readFileSync(join(vendor, file)))
      .digest('hex')
    assert.equal(report.sourceHashes[file], digest, `Fixed official source changed: ${file}`)
  }
  const result = await build({
    absWorkingDir: desktop,
    entryPoints: {
      policy: 'src/main/enterprise/governance/EnterpriseGovernancePolicy.ts',
      loader: 'src/main/enterprise/governance/EnterpriseGovernancePolicyLoader.ts'
    },
    outdir: scratch,
    outExtension: { '.js': '.cjs' },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    external: ['js-yaml'],
    metafile: true,
    logLevel: 'silent'
  })
  report.bundledInputs = Object.keys(result.metafile.inputs)
    .filter((path) => !path.startsWith('node_modules/'))
    .sort()
  for (const file of ['policy.ts', 'types.ts', 'protocol-facets.ts'])
    assert(
      report.bundledInputs.includes(`vendors/agt-policy-source/src/${file}`),
      `Source not in bundle: ${file}`
    )
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  const fixture = join(desktop, 'scripts/fixtures/enterprise-governance-policy-smoke.mjs')
  for (const runtime of process.argv.includes('--electron') ? ['Node', 'Electron'] : ['Node']) {
    const path = join(scratch, `${runtime}.json`),
      userData = join(scratch, runtime)
    mkdirSync(userData)
    const executable = runtime === 'Electron' ? electronExecutable : process.execPath
    execFileSync(
      executable,
      [fixture, join(scratch, 'policy.cjs'), join(scratch, 'loader.cjs'), path, userData],
      {
        cwd: desktop,
        env: environment,
        timeout: 30000,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 1024 * 1024
      }
    )
    const observed = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(observed.runtime, runtime)
    assert.deepEqual(observed.failures, [])
    assert.equal(observed.checks.length, 10)
    report.runtimes.push(observed)
  }
} catch (error) {
  report.failures.push(String(error))
  process.exitCode = 1
} finally {
  rmSync(scratch, { recursive: true, force: true })
  report.resourcesClosed = true
}
if (process.env.DASWORK_GOVERNANCE_POLICY_REPORT)
  writeFileSync(
    resolve(process.env.DASWORK_GOVERNANCE_POLICY_REPORT),
    JSON.stringify(report, null, 2) + '\n'
  )
console.log(
  JSON.stringify({
    passed: !report.failures.length,
    runtimes: report.runtimes.map((r) => ({ runtime: r.runtime, checks: r.checks.length })),
    failures: report.failures,
    resourcesClosed: report.resourcesClosed
  })
)
