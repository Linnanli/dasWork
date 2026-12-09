import { chmod, copyFile, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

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

/** Fixtures own their controls even when production starts them with a private environment. */
export async function configureAppServerFixture(
  directory: string,
  environment?: NodeJS.ProcessEnv
): Promise<string | undefined> {
  const entry = environment?.CODEX_APP_SERVER_BIN
  if (!entry?.endsWith('.mjs')) return

  const controls = Object.entries(environment ?? {}).filter(
    ([key, value]) => key.startsWith('DASWORK_E2E_') && typeof value === 'string'
  )
  if (controls.length === 0) return

  const fixtureDirectory = await mkdtemp(join(directory, 'server-fixture-'))
  const executable = join(fixtureDirectory, 'launch.mjs')
  await writeFile(
    executable,
    [
      '#!/usr/bin/env node',
      `Object.assign(process.env, ${JSON.stringify(Object.fromEntries(controls))})`,
      `await import(${JSON.stringify(pathToFileURL(entry).href)})`,
      ''
    ].join('\n'),
    { mode: 0o700 }
  )
  return executable
}
