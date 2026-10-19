import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, stop } from 'esbuild'
import electron from 'electron'
/* eslint-disable @typescript-eslint/explicit-function-return-type -- Actual-runtime verifier. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'daswork-governance-current-'))
const report = {
  scope: 'actual-main-current-service-isolated-http-node-electron',
  runtimes: [],
  resourcesClosed: false,
  limitations: [
    'Session/account, policy documents, limits and qualification are explicit fixtures served by a local HTTP server.',
    'Actual service/loader/fixed SDK, fetch transport and Node/Electron main runtimes run; the full production UI and Java server are not started.',
    'No server feedback persistence, complete fleet counts, actual tool enforcement, model inference or release gate acceptance.'
  ]
}
try {
  const result = await build({
    absWorkingDir: desktop,
    entryPoints: {
      service: 'src/main/enterprise/governance/EnterpriseGovernanceService.ts',
      policy: 'src/main/enterprise/governance/EnterpriseGovernancePolicy.ts'
    },
    outdir: scratch,
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    bundle: true,
    external: ['js-yaml'],
    metafile: true,
    logLevel: 'silent'
  })
  const inputs = Object.keys(result.metafile.inputs)
  for (const file of ['policy.ts', 'types.ts', 'protocol-facets.ts'])
    assert(inputs.some((path) => path.endsWith('vendors/agt-policy-source/src/' + file)))
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  for (const runtime of process.argv.includes('--electron') ? ['Node', 'Electron'] : ['Node']) {
    const path = join(scratch, runtime + '.json'),
      userData = join(scratch, runtime)
    mkdirSync(userData)
    execFileSync(
      runtime === 'Node' ? process.execPath : electron,
      [
        join(desktop, 'scripts/fixtures/enterprise-governance-current-smoke.mjs'),
        join(scratch, 'service.cjs'),
        join(scratch, 'policy.cjs'),
        path,
        userData
      ],
      {
        cwd: desktop,
        env: environment,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )
    const observed = JSON.parse(readFileSync(path, 'utf8'))
    assert.deepEqual(observed.failures, [])
    assert.equal(observed.checks.length, 12)
    assert(observed.resourcesClosed)
    report.runtimes.push(observed)
  }
} finally {
  stop()
  rmSync(scratch, { recursive: true, force: true })
  report.resourcesClosed = true
  if (process.env.DASWORK_GOVERNANCE_CURRENT_REPORT)
    writeFileSync(
      resolve(process.env.DASWORK_GOVERNANCE_CURRENT_REPORT),
      JSON.stringify(report, null, 2) + '\n'
    )
}
console.log(JSON.stringify(report))
