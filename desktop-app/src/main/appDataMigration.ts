import { randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

export const LEGACY_APP_DATA_NAMES = ['desktop-app', 'dasCowork', 'DasCowork', 'dascowork'] as const
const MIGRATION_MARKER = '.daswork-migration.json'
// The previous package/product name selected this OS encryption identity.
export const LEGACY_ENCRYPTION_APP_NAME = 'desktop-app'

export function appDataEncryptionName(path: string): string | undefined {
  try {
    const marker = JSON.parse(readFileSync(join(path, MIGRATION_MARKER), 'utf8')) as {
      version?: unknown
      encryptionAppName?: unknown
    }
    return marker.version === 1 && marker.encryptionAppName === LEGACY_ENCRYPTION_APP_NAME
      ? LEGACY_ENCRYPTION_APP_NAME
      : undefined
  } catch {
    return undefined
  }
}

/** Copies application state once; the old directory remains a recovery copy. */
export function migrateAppData(input: {
  target: string
  legacyPaths: readonly string[]
  onError(error: unknown): void
}): string {
  const target = resolve(input.target)
  if (existsSync(target) && readdirSync(target).length > 0) return target
  const source = input.legacyPaths
    .map((path) => resolve(path))
    .find(
      (path) =>
        path !== target &&
        existsSync(path) &&
        lstatSync(path).isDirectory() &&
        !lstatSync(path).isSymbolicLink() &&
        readdirSync(path).length > 0
    )
  if (!source) {
    mkdirSync(target, { recursive: true, mode: 0o700 })
    return target
  }

  const staging = join(dirname(target), `.daswork-migration-${randomUUID()}`)
  try {
    cpSync(source, staging, {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
      filter: (path) => !basename(path).startsWith('Singleton')
    })
    writeFileSync(
      join(staging, MIGRATION_MARKER),
      JSON.stringify({ version: 1, encryptionAppName: LEGACY_ENCRYPTION_APP_NAME }),
      { mode: 0o600 }
    )
    if (existsSync(target)) rmdirSync(target)
    renameSync(staging, target)
    return target
  } catch (error) {
    try {
      rmSync(staging, { recursive: true, force: true })
    } catch {
      // Cleanup failure must not prevent opening the untouched legacy state.
    }
    input.onError(error)
    // Keep existing settings usable and retry the copy on a later startup.
    return source
  }
}
