import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Test runner only. No HTTP, authority injection, execution or production entry is installed.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const desktop = resolve(root, 'desktop-app')
const require = createRequire(resolve(desktop, 'package.json'))
const esbuild = require('esbuild')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const locked = {
  'src/policy.ts': 'b16169b4cf4e6baa789d04954ee579326e34e20ab46e8ba19678446b42c430d2',
  'src/types.ts': '4ebd3e9f9f5ecc668d6f277c02fc4cb0d87371acd956971060a85ce70da3cdda',
  'src/protocol-facets.ts': '087e19b4658c33b50d298075649a00e8d6586bf26d49ec080ad31498ebe9641c',
  LICENSE: '7df20dcdf9197e9945c14858d41c60f11b52b93e5b69e2b63416b874d598d322'
}
const scratch = mkdtempSync(resolve(tmpdir(), 'daswork-governance-conformance-'))
try {
  const vendor = resolve(desktop, 'vendors/agt-policy-source')
  const manifest = JSON.parse(readFileSync(resolve(vendor, 'upstream.json'), 'utf8'))
  if (JSON.stringify(manifest).indexOf('5233029078c6d90ed2d9e4bc6875e87e504291dd') < 0) throw new Error('SOURCE_COMMIT_MISMATCH')
  for (const [path, digest] of Object.entries(locked)) {
    if (sha(readFileSync(resolve(vendor, path))) !== digest) throw new Error('SOURCE_HASH_MISMATCH')
  }
  const entry = resolve(desktop, 'src/main/enterprise/governance/EnterpriseGovernancePolicy.ts')
  const bundle = resolve(scratch, 'policy.cjs')
  const built = esbuild.buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: bundle,
    external: ['js-yaml'], metafile: true, logLevel: 'silent' })
  const inputs = Object.keys(built.metafile.inputs)
  for (const path of Object.keys(locked).filter((path) => path.startsWith('src/'))) {
    if (!inputs.some((input) => input.endsWith('vendors/agt-policy-source/' + path))) throw new Error('SOURCE_NOT_BUNDLED')
  }
  const { EnterpriseGovernancePolicy } = require(bundle)
  const input = readFileSync(0, 'utf8')
  if (Buffer.byteLength(input) > 4_194_304) throw new Error('INPUT_TOO_LARGE')
  const cases = JSON.parse(input)
  if (!Array.isArray(cases) || cases.length > 128) throw new Error('INVALID_CORPUS')
  const results = cases.map(({ document, facts }) => {
    const policy = new EnterpriseGovernancePolicy(document)
    return { digest: policy.digest, samples: policy.validateSamples().results, evaluations: facts.map((fact) => policy.evaluate(fact)) }
  })
  process.stdout.write(JSON.stringify({ sourceCommit: '5233029078c6d90ed2d9e4bc6875e87e504291dd', sourceHashes: locked,
    adapterSha256: sha(readFileSync(entry)), results }) + '\n')
} finally {
  esbuild.stop()
  rmSync(scratch, { recursive: true, force: true })
}
