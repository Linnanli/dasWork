import { createRequire } from 'node:module'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const desktop = resolve(root, 'desktop-app')
const require = createRequire(resolve(desktop, 'package.json'))
const esbuild = require('esbuild')
const scratch = mkdtempSync(resolve(tmpdir(), 'daswork-governance-load-main-'))
let identity, service
try {
  const bytes = readFileSync(0, 'utf8')
  if (Buffer.byteLength(bytes) > 262144) throw new Error('INPUT_TOO_LARGE')
  const input = JSON.parse(bytes)
  const build = (name, path) => {
    const output = resolve(scratch, name + '.cjs')
    esbuild.buildSync({ entryPoints: [resolve(desktop, path)], outfile: output, platform: 'node', format: 'cjs', bundle: true, target: 'node22', logLevel: 'silent' })
    return require(output)
  }
  if (input.mode === 'sign') {
    const proof = build('proof', 'src/main/enterprise/governance/EnterpriseGovernanceLoadFeedback.ts')
    const pair = generateKeyPairSync('ed25519')
    const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' })
    const fingerprint = createHash('sha256').update(publicKey).digest('hex')
    const report = proof.governanceLoadFeedbackSchema.parse(input.report)
    const payload = proof.governanceLoadFeedbackPayload(report, input.owner, fingerprint)
    process.stdout.write(JSON.stringify({ report: { ...report, signature: sign(null, payload, pair.privateKey).toString('base64') }, publicKey: publicKey.toString('base64'), fingerprint, hash: proof.governanceLoadFeedbackHash(report), payload: payload.toString('base64') }) + '\n')
  } else if (input.mode === 'main') {
    const { EnterpriseExecutionIdentity } = build('identity', 'src/main/enterprise/EnterpriseExecutionIdentity.ts')
    const { EnterpriseGovernanceService } = build('service', 'src/main/enterprise/governance/EnterpriseGovernanceService.ts')
    identity = new EnterpriseExecutionIdentity({ allowLoopback: true })
    const receipts = [], pending = [], states = []
    identity.updateSession(input.session)
    service = new EnterpriseGovernanceService({ allowLoopback: true, onStatus: (status, owner) => {
      states.push(status.state)
      const operation = identity.reportGovernanceLoad(status, owner).then((receipt) => receipts.push(receipt)).catch(() => {})
      pending.push(operation)
    } })
    service.updateSession(input.session)
    const status = await service.refresh()
    await Promise.allSettled(pending)
    if (status.state !== 'FAILED' || !receipts.length) throw new Error('MAIN_FEEDBACK_NOT_OBSERVED')
    process.stdout.write(JSON.stringify({ states, receipts, currentProof: identity.currentProof, status }) + '\n')
  } else throw new Error('INVALID_MODE')
} finally {
  await service?.shutdown()
  await identity?.shutdown()
  esbuild.stop()
  rmSync(scratch, { recursive: true, force: true })
}
