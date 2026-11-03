import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--session'))
  throw new Error('Expected no arguments or --session')
const session = args[0] === '--session'
await access(resolve(root, '../management/backend/ruoyi-admin/target/ruoyi-admin.jar'))
const env = {
  ...process.env,
  [session ? 'DASWORK_ENTERPRISE_SESSION_REAL_E2E' : 'DASWORK_ENTERPRISE_AUTH_REAL_E2E']: '1'
}
if (!env.DASWORK_E2E_DOCKER_BIN && process.platform === 'darwin') {
  try {
    await access('/usr/local/bin/docker', constants.X_OK)
    env.DASWORK_E2E_DOCKER_BIN = '/usr/local/bin/docker'
  } catch {
    /* The fixture will use the configured PATH and report failure without substituting mocks. */
  }
}
const operations = [
  { binary: process.platform === 'win32' ? 'npm.cmd' : 'npm', args: ['run', 'build'] },
  {
    binary: process.execPath,
    args: [
      resolve(root, 'node_modules/@playwright/test/cli.js'),
      'test',
      `tests/e2e/enterprise-${session ? 'session' : 'auth'}.e2e.ts`,
      '--workers=1'
    ]
  }
]
for (const { binary, args } of operations) {
  await new Promise((resolveRun, reject) => {
    const child = spawn(binary, args, { cwd: root, env, stdio: 'inherit' })
    child.once('error', reject)
    child.once('close', (code, signal) =>
      code === 0
        ? resolveRun()
        : reject(new Error(`Enterprise auth verification failed (${code ?? signal})`))
    )
  })
}
