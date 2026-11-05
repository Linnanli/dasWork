import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readRealModelSmokeConfig } from './lib/real-model-smoke-config.mjs'

const appRoot = resolve(import.meta.dirname, '..')

readRealModelSmokeConfig(process.env, 'development')
run('npm', ['run', 'build'])
run('npx', ['playwright', 'test', 'tests/e2e/release-llm.e2e.ts', '--reporter=line'], {
  DASWORK_REAL_LLM_RUNTIME: 'development'
})

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function run(command, args, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv }
  // This checks the normal Codex CLI launch path, not a test-only executable override.
  delete env.CODEX_APP_SERVER_BIN
  const result = spawnSync(command, args, {
    cwd: appRoot,
    env,
    stdio: 'inherit'
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
