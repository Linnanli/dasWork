import { chmod, copyFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type AppServerFixture = {
  pidPath: string
  heldSteerRequestPath?: string
  originalTurnCompletedPath?: string
  heldThreadStartPath?: string
  releaseThreadStartPath?: string
  requestLogPath?: string
}

/** Test controls live next to the test executable, outside the native environment. */
export async function installAppServerFixture(
  directory: string,
  controls: AppServerFixture
): Promise<NodeJS.ProcessEnv> {
  const entry = 'app-server-process-wrapper.mjs'
  const executablePath = join(directory, entry)
  await copyFile(join(__dirname, entry), executablePath)
  await chmod(executablePath, 0o700)
  await writeFile(
    join(directory, 'app-server-fixture.json'),
    JSON.stringify({
      ...controls,
      codexCommand: process.env.DASWORK_E2E_REAL_CODEX_BIN || 'codex'
    }),
    { mode: 0o600 }
  )
  return { CODEX_APP_SERVER_BIN: executablePath }
}
