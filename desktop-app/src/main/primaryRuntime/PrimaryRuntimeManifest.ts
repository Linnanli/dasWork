import { readFile } from 'node:fs/promises'

import { assertRuntimeBundleManifest } from '../../../../primary-runtime/bundle-manifest.mjs'

import type { PrimaryRuntimeManifest } from './primaryRuntimeTypes'

export const PRIMARY_RUNTIME_MANIFEST_FILENAME = 'runtime.json'

export async function readPrimaryRuntimeManifest(path: string): Promise<PrimaryRuntimeManifest> {
  const raw = JSON.parse(await readFile(path, 'utf8')) as unknown
  return parsePrimaryRuntimeManifest(raw)
}

export function parsePrimaryRuntimeManifest(input: unknown): PrimaryRuntimeManifest {
  return assertRuntimeBundleManifest(input, { allowSynthetic: true }) as PrimaryRuntimeManifest
}
