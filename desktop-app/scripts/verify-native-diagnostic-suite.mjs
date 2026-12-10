import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { verifyNativeDiagnosticToolRoundTrip } from './verify-native-diagnostic-tool-roundtrip.mjs'

const report = await verifyNativeDiagnosticToolRoundTrip({ fullSuite: true })
if (process.argv[2])
  writeFileSync(resolve(process.argv[2]), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
console.log(
  JSON.stringify({
    status: report.status,
    checks: report.checks,
    failures: report.failures,
    nativeModelExchanges: report.exchanges.length,
    fullSuiteExecuted: report.fullSuiteExecuted,
    paidProviderCalls: 0
  })
)
if (report.status !== 'PASSED') process.exitCode = 1
